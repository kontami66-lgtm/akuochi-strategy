<script lang="ts">
  import { onMount } from 'svelte';
  import { FACILITIES, FACILITY_PRIORITY, RACES, ROLES, STAT_NAMES, TOWN_DEFS, heroineDef } from '../data/defs';
  import { autoAssign, corruptionStage, reorderPrisonQueue, setPrisonRace, setRole, toggleBoost, toggleLock, upgradeFacility } from '../domain/commands';
  import { allies, demonKingMax, facilityCost, facilityStaff, newGame, newMeta, ownedCount, poolTotal, prisoners, troopCap } from '../domain/state';
  import type { FacilityId, GameState, MetaState, RaceId, Role } from '../domain/types';
  import { createRng } from '../engine/rng';
  import { tick } from '../engine/tick';
  import {
    BH, BW, SDT, aliveUnits, bodyHp, createSim, invadable, recommended,
    retreatBattle, startInvasion, stepBattle, unitSummary, type BattleSim,
  } from '../battle/battle';
  import { UNIT_TYPES, townDef } from '../data/defs';
  import type { Policy } from '../domain/types';
  import { opsRatio, opsers, riskLabel } from '../engine/ops';
  import { ALLOC_LABELS, applyReincarnation, totalAllocPoints, type AllocKey } from '../domain/reincarnation';
  import { clearSave, loadGame, saveGame } from '../save/save';

  let meta = $state<MetaState>(newMeta());
  let game = $state<GameState>(newGame(meta));
  let tab = $state<'map' | 'heroines' | 'prison' | 'battle'>('map');
  let selectedTown = $state('t11');
  let scale = $state(60);
  let policy = $state<Policy>('capture');
  let picked = $state<string[] | null>(null);
  let battleId = $state<string | null>(null);
  const sims = new Map<string, BattleSim>();
  let canvas = $state<HTMLCanvasElement | null>(null);
  let speed = $state(1);
  let paused = $state(false);
  const rng = createRng();
  let dragId = $state<string | null>(null);
  let dropId = $state<string | null>(null);

  function dragStart(e: PointerEvent, id: string) {
    dragId = id;
    dropId = id;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function dragMove(e: PointerEvent) {
    if (!dragId) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-prison-id]');
    if (el) dropId = el.getAttribute('data-prison-id');
  }
  function dragEnd() {
    if (dragId && dropId && dragId !== dropId) {
      reorderPrisonQueue(game, dragId, dropId);
      save();
    }
    dragId = null;
    dropId = null;
  }

  onMount(() => {
    loadGame().then((saved) => {
      if (saved) { meta = saved.meta; game = saved.game; }
    }).catch(() => {});
    const timer = setInterval(() => {
      if (paused) return;
      for (let i = 0; i < speed; i++) tick(game, meta, rng);
    }, 1000);
    const saver = setInterval(() => saveGame({ game, meta }).catch(() => {}), 5000);
    let last = performance.now();
    let acc = 0;
    const phys = setInterval(() => {
      const now = performance.now();
      const dt = Math.min(1, (now - last) / 1000);
      last = now;
      if (paused || game.over) return;
      acc += dt * speed;
      let n = 0;
      while (acc >= SDT && n < 40) {
        for (const b of game.battles) {
          if (!sims.has(b.id)) sims.set(b.id, createSim(game, meta, b));
          stepBattle(game, meta, b, sims.get(b.id)!, rng);
        }
        acc -= SDT;
        n++;
      }
      if (acc > SDT * 40) acc = 0;
      drawBattle();
    }, 33);
    return () => { clearInterval(timer); clearInterval(saver); clearInterval(phys); };
  });

  const save = () => saveGame({ game, meta }).catch(() => {});
  async function resetAll() {
    if (!confirm('セーブを消して最初から始めますか？')) return;
    await clearSave().catch(() => {});
    meta = newMeta();
    game = newGame(meta);
    save();
  }
  const currentBattle = () => game.battles.find((b) => b.id === battleId) ?? game.battles[0];
  function invade() {
    const b = startInvasion(game, selectedTown, scale, policy, picked ?? recommended(game, scale), rng);
    if (b) {
      battleId = b.id;
      picked = null;
      tab = 'battle';
      save();
    } else {
      alert('兵力が足りない（最低10体必要）');
    }
  }
  function togglePick(id: string) {
    const cur = (picked ?? recommended(game, scale)).slice();
    const i = cur.indexOf(id);
    if (i >= 0) cur.splice(i, 1); else cur.push(id);
    picked = cur;
  }
  function drawBattle() {
    const b = currentBattle();
    if (!canvas || !b) return;
    if (!sims.has(b.id)) sims.set(b.id, createSim(game, meta, b));
    const sim = sims.get(b.id)!;
    const ctx = canvas.getContext('2d')!;
    const k = canvas.width / BW;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const o of sim.bodies) {
      if (bodyHp(game, o) <= 0) continue;
      const x = o.x * k;
      const y = o.y * k;
      if (o.kind === 'mob') {
        ctx.globalAlpha = 0.4 + 0.6 * Math.max(0, Math.min(1, o.unit!.hp / o.unit!.maxHp));
        ctx.fillStyle = o.fl > 0 ? '#fff' : UNIT_TYPES[o.unit!.type].color;
        ctx.beginPath(); ctx.arc(x, y, o.vr * k, 0, 7); ctx.fill();
      } else {
        ctx.globalAlpha = 1;
        if (o.kind === 'heroine' && o.duel && o.dt > 0) {
          const p = sim.bodies.find((q) => q.heroineId === o.duel);
          if (p) {
            ctx.strokeStyle = '#f2c96b'; ctx.lineWidth = 2.5;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(p.x * k, p.y * k); ctx.stroke();
          }
        }
        ctx.fillStyle = o.fl > 0 ? '#fff' : o.kind === 'demon' ? '#ef6a7a' : o.side === 0 ? '#b388ff' : '#f2c96b';
        ctx.beginPath(); ctx.arc(x, y, o.vr * k, 0, 7); ctx.fill();
        ctx.strokeStyle = '#f0e9f7'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = '#14101d';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(o.kind === 'demon' ? '魔' : heroineDef(o.heroineId!).name[0], x, y + 4);
        if (o.kind === 'heroine') {
          const h = game.heroines[o.heroineId!];
          const q = Math.max(0, Math.min(1, h.hp / h.maxHp));
          ctx.fillStyle = '#120d1c'; ctx.fillRect(x - 14, y - o.vr * k - 8, 28, 5);
          ctx.fillStyle = q < 0.25 ? '#ef6a7a' : '#7fd6a4';
          ctx.fillRect(x - 14, y - o.vr * k - 8, 28 * q, 5);
          if (o.fleeing) { ctx.fillStyle = '#fff'; ctx.fillText('退', x, y - o.vr * k - 11); }
        }
      }
    }
    ctx.globalAlpha = 1;
  }
  let showReinc = $state(false);
  let alloc = $state({ hp: 0, cap: 0, troops: 0, magic: 0 });
  let allocInitFor = $state(-1);
  $effect(() => {
    if ((game.over || showReinc) && allocInitFor !== meta.loop) {
      alloc = { ...meta.alloc };
      allocInitFor = meta.loop;
    }
  });
  function reincarnate() {
    const next = applyReincarnation(game, meta, alloc);
    if (!next) return;
    game = next;
    showReinc = false;
    allocInitFor = -1;
    sims.clear();
    tab = 'map';
    save();
  }
  const roleList = Object.keys(ROLES) as Role[];
  const raceList = Object.keys(RACES) as RaceId[];
</script>

<header>
  <h1>魔王復活 <span>作り直し版 v0.3 — 工作・転生フェーズ</span></h1>
  <div class="res">
    <b>🔮 魔力 {Math.floor(game.magic)}</b>
    <b>🧱 資材 {Math.floor(game.material)}</b>
    <b>👹 兵力 {poolTotal(game.troopPool)}/{troopCap(game, meta)}</b>
    <b>🏰 領地 {ownedCount(game)}/{TOWN_DEFS.length}</b>
    <b>😈 魔王HP {Math.ceil(game.demonHp)}/{demonKingMax(meta)}</b>
    {#if allies(game).some((h) => h.role === 'ops')}
      <b>⏳ 襲撃まで {game.raidTimer}秒</b>
    {:else}
      <b>⏳ 襲撃時期不明（工作で判明）</b>
    {/if}
    <b>🔁 {meta.loop}周目</b>
  </div>
  <div class="row">
    <button class:on={paused} onclick={() => (paused = !paused)}>{paused ? '▶ 再開' : '⏸ 停止'}</button>
    {#each [1, 2, 4] as s}
      <button class:on={speed === s && !paused} onclick={() => { speed = s; paused = false; }}>{s}倍速</button>
    {/each}
    <button onclick={resetAll}>最初から</button>
  </div>
</header>

<nav>
  <button class:on={tab === 'map'} onclick={() => (tab = 'map')}>地図・施設</button>
  <button class:on={tab === 'heroines'} onclick={() => (tab = 'heroines')}>ヒロイン（{allies(game).length}）</button>
  <button class:on={tab === 'prison'} onclick={() => (tab = 'prison')}>牢獄（{prisoners(game).length}）</button>
  <button class:on={tab === 'battle'} onclick={() => (tab = 'battle')}>戦闘（{game.battles.length}）</button>
</nav>

<main>
  {#if tab === 'map'}
    <div class="map">
      <div class="castle" style="left:8%;top:50%"><div class="ic">🏰</div>魔王城</div>
      {#each TOWN_DEFS as t}
        <button class="town" class:owned={game.towns[t.id].owned} class:sel={selectedTown === t.id}
          style="left:{t.x}%;top:{t.y}%" onclick={() => { selectedTown = t.id; picked = null; }}>
          <div class="ic">{game.towns[t.id].owned ? '🏴' : '🏘'}</div>
          {t.name}<br>
          <span class="muted">守備 {poolTotal(game.towns[t.id].pool)}</span>
        </button>
      {/each}
    </div>
    {#if !game.towns[selectedTown].owned}
      <div class="panel">
        <h3>{townDef(selectedTown).name}へ侵攻</h3>
        <p class="muted">
          守備 {poolTotal(game.towns[selectedTown].pool)}体
          {#each Object.values(game.heroines).filter((h) => h.kind === 'enemy' && h.townId === selectedTown) as h}
            ・{heroineDef(h.id).name} Lv{h.level}（{heroineDef(h.id).job}）
          {/each}
        </p>
        <p class="muted">
          潜入工作 {Math.round(game.towns[selectedTown].work * 100)}%（捕縛率アップ・守備回復を妨害）
          {#if opsers(game, selectedTown).length}
            ・潜入中：{opsers(game, selectedTown).map((h) => heroineDef(h.id).name).join('、')}
            ・危険度 {riskLabel(opsRatio(game, selectedTown, opsers(game, selectedTown)))}
          {/if}
        </p>
        <div class="bar"><i style="width:{game.towns[selectedTown].work * 100}%"></i></div>
        <label class="muted">進行戦力 {scale}%（{Math.floor(poolTotal(game.troopPool) * scale / 100)}体）</label>
        <input type="range" min="10" max="100" step="10" bind:value={scale} onchange={() => (picked = null)} style="width:100%">
        <div class="row">
          <button class:on={policy === 'capture'} onclick={() => (policy = 'capture')}>捕獲優先</button>
          <button class:on={policy === 'normal'} onclick={() => (policy = 'normal')}>通常</button>
          <span class="muted">方針は作戦開始時に決定（戦闘中は変更できない）</span>
        </div>
        {#if allies(game).filter(invadable).length}
          <p class="muted">参加ヒロイン（おすすめ編成済み、タップで入れ替え）</p>
          <div class="row">
            {#each allies(game).filter(invadable) as h}
              <button class:on={(picked ?? recommended(game, scale)).includes(h.id)} onclick={() => togglePick(h.id)}>
                {heroineDef(h.id).name}
              </button>
            {/each}
          </div>
        {/if}
        <button class="primary" style="margin-top:8px" onclick={invade}>侵攻開始</button>
      </div>
    {/if}
    <div class="panel">
      <h3>魔王城防衛の方針</h3>
      <div class="row">
        <button class:on={game.defensePolicy === 'capture'} onclick={() => { game.defensePolicy = 'capture'; save(); }}>捕獲優先</button>
        <button class:on={game.defensePolicy === 'normal'} onclick={() => { game.defensePolicy = 'normal'; save(); }}>通常</button>
        <span class="muted">城勤務の子が防衛戦に参加します。襲撃まで{game.raidTimer}秒。</span>
      </div>
    </div>
    <div class="grid">
      {#each FACILITY_PRIORITY as k}
        {@const cost = facilityCost(game, k)}
        <div class="card">
          <h3>{FACILITIES[k].name} Lv{game.facilities[k]}</h3>
          <p class="muted">{FACILITIES[k].desc}</p>
          <p class="muted">担当：{facilityStaff(game)[k].map((h) => heroineDef(h.id).name).join('、') || 'なし'}</p>
          <button disabled={cost === null || game.material < cost}
            onclick={() => { if (upgradeFacility(game, k as FacilityId)) save(); }}>
            {cost === null ? '最大Lv' : `強化（資材${cost}）`}
          </button>
        </div>
      {/each}
    </div>
  {:else if tab === 'heroines'}
    <div class="row" style="margin-bottom:8px">
      <button class="primary" onclick={() => { autoAssign(game); save(); }}>自動配置を実行</button>
      <span class="muted">押した時だけ、得意分野を見て割り振り直します。手動配置と訓練は固定。</span>
    </div>
    {#if allies(game).length === 0}
      <p class="muted">まだ眷属がいません。地図から町へ侵攻してヒロインを捕らえましょう。</p>
    {/if}
    <div class="grid">
      {#each allies(game) as h}
        <div class="card">
          <h3>{heroineDef(h.id).name} <span class="tag">{RACES[h.race].name}</span> Lv{h.level}</h3>
          <div class="stats">
            {#each Object.entries(STAT_NAMES) as [k, name]}
              <span>{name} {h.stats[k as keyof typeof h.stats]}</span>
            {/each}
            <span>HP {Math.ceil(h.hp)}/{h.maxHp}</span>
          </div>
          {#if h.deployment?.type === 'ops'}
            <p class="muted">🕵 {townDef(h.deployment.townId).name}に潜入中（兵{h.deployment.troops}）</p>
          {:else if h.deployment?.type === 'battle'}
            <p class="muted">⚔ 出撃中</p>
          {/if}
          <div class="row">
            <select value={h.role} onchange={(e) => { setRole(game, h.id, (e.target as HTMLSelectElement).value as Role); save(); }}>
              {#each roleList as r}<option value={r}>{ROLES[r]}</option>{/each}
            </select>
            <button class:on={h.locked} onclick={() => { toggleLock(game, h.id); save(); }}>
              {h.locked ? '🔒 固定中' : '固定する'}
            </button>
          </div>
        </div>
      {/each}
    </div>
  {:else if tab === 'prison'}
    {#if prisoners(game).length === 0}
      <p class="muted">捕虜はいません。</p>
    {/if}
    <p class="muted">悪堕ちは自動で進みます。左のつまみをドラッグして順番を入れ替えられます（前ほど優先）。</p>
    <div class="grid">
      {#each prisoners(game) as h, i (h.id)}
        <div class="card" data-prison-id={h.id}
          class:dragging={dragId === h.id} class:drop-target={dragId && dropId === h.id && dragId !== h.id}>
          <h3>
            <button class="drag-handle" title="ドラッグで順番変更" aria-label="ドラッグで順番変更"
              onpointerdown={(e) => dragStart(e, h.id)} onpointermove={dragMove}
              onpointerup={dragEnd} onpointercancel={dragEnd}>⠿</button>
            {i + 1}. {heroineDef(h.id).name} <span class="muted">{heroineDef(h.id).job} Lv{h.level}</span>
          </h3>
          <p class="muted">武力{h.stats.might} 魔力{h.stats.magic} 指揮{h.stats.command} 技巧{h.stats.skill}</p>
          <p>{corruptionStage(h.progress)}</p>
          <div class="row race-row">
            {#each raceList as r}
              <button class:on={h.race === r} onclick={() => { setPrisonRace(game, h.id, r); save(); }}>
                {RACES[r].name}<br><span class="muted">{STAT_NAMES[RACES[r].stat]}↑</span>
              </button>
            {/each}
          </div>
          <div class="row" style="margin-top:8px">
            <button class:on={h.boost} onclick={() => { toggleBoost(game, h.id); save(); }}>
              魔力ブースト {h.boost ? 'ON' : 'OFF'}
            </button>
            <span class="muted">{RACES[h.race].desc}</span>
          </div>
        </div>
      {/each}
    </div>
  {:else if tab === 'battle'}
    {#if game.battles.length}
      <div class="row" style="margin-bottom:10px">
        {#each game.battles as b}
          <button class:on={currentBattle()?.id === b.id} onclick={() => (battleId = b.id)}>
            {b.type === 'defense' ? '🛡 魔王城防衛' : `🏴 ${townDef(b.townId!).name}攻略`}
          </button>
        {/each}
      </div>
      {#if currentBattle()}
        {@const b = currentBattle()!}
        <div class="panel">
          <canvas bind:this={canvas} width={BW} height={BH}
            style="width:100%;aspect-ratio:{BW}/{BH};background:#171126;border:1px solid #45365e;border-radius:10px"></canvas>
          <p class="muted">左：魔族軍／右：人類軍。各ユニットは一番近い敵へ向かって戦う。大きい丸はヒロイン（金の線＝一騎打ち）。逃げる側は追う側より少し遅く、攻撃を受けると足が止まる。</p>
          <div class="vs">
            <div>
              <h3>魔族軍 <span class="tag">{b.policy === 'capture' ? '捕獲優先' : '通常'}</span></h3>
              <p class="muted">{unitSummary(b, 0)}（計{aliveUnits(b, 0).length}体）</p>
              {#each b.allyIds.filter((id) => game.heroines[id].hp > 0) as id}
                <p class="muted">{heroineDef(id).name} HP {Math.ceil(game.heroines[id].hp)}/{game.heroines[id].maxHp}</p>
              {/each}
              {#if b.type === 'defense'}<p class="muted">魔王 HP {Math.ceil(game.demonHp)}/{demonKingMax(meta)}</p>{/if}
            </div>
            <div>
              <h3>人類軍</h3>
              <p class="muted">{unitSummary(b, 1)}（計{aliveUnits(b, 1).length}体）</p>
              {#each b.enemyIds.filter((id) => game.heroines[id].hp > 0) as id}
                <p class="muted">{heroineDef(id).name} Lv{game.heroines[id].level} HP {Math.ceil(game.heroines[id].hp)}/{game.heroines[id].maxHp}</p>
              {/each}
            </div>
          </div>
          <div class="row" style="margin-top:10px">
            {#if b.type === 'invasion'}
              <button class="danger" disabled={!!b.retreating} onclick={() => { retreatBattle(game, b.id); save(); }}>撤退</button>
            {:else}
              <span class="muted">魔王城防衛は撤退できない</span>
            {/if}
          </div>
          <div class="log" style="margin-top:10px">
            {#each b.log as l}<div>{l}</div>{/each}
          </div>
        </div>
      {/if}
    {:else}
      <div class="panel">
        <p class="muted">進行中の戦闘はありません。地図から町を選んで侵攻しましょう。</p>
        {#if game.lastBattleLog.length}
          <h3>直近の戦闘記録</h3>
          <div class="log">{#each game.lastBattleLog as l}<div>{l}</div>{/each}</div>
        {/if}
      </div>
    {/if}
  {/if}

  <div class="panel">
    <h3>出来事</h3>
    <div class="log">
      {#each game.events as e}<div>{e}</div>{/each}
    </div>
  </div>
</main>

{#if game.clear && !game.over}
  <div class="panel" style="max-width:980px;margin:0 auto 12px">
    <h3>👑 大陸制覇！</h3>
    <p class="muted">このまま眺めるか、転生して次の周回でより速く制圧できるか試してみよう。</p>
    <button class="primary" onclick={() => (showReinc = true)}>転生する</button>
  </div>
{/if}

{#if game.over || showReinc}
  {@const total = totalAllocPoints(game, meta)}
  {@const used = Object.values(alloc).reduce((a, b) => a + b, 0)}
  <div class="overlay">
    <div class="box">
      <h2>{game.over ? '魔王は討たれた…' : '大陸制覇！'}</h2>
      <p class="muted">
        {meta.loop}周目終了。制圧した町 {ownedCount(game)}/{TOWN_DEFS.length}（最高 {Math.max(meta.best, ownedCount(game))}/{TOWN_DEFS.length}）<br>
        転生ポイント <b>{total - used}</b> / {total} を振り分けて、次の周回へ。
        全ポイントをロスなしで振り直せます。魂の汚染は引き継がれ、堕とした子ほど次は堕ちやすくなります。
      </p>
      {#each Object.keys(ALLOC_LABELS) as k}
        <div class="alloc">
          <span>{ALLOC_LABELS[k as AllocKey]}</span>
          <span>
            <button onclick={() => (alloc[k as AllocKey] = Math.max(0, alloc[k as AllocKey] - 1))}>−</button>
            <b>{alloc[k as AllocKey]}</b>
            <button onclick={() => { if (used < total) alloc[k as AllocKey]++; }}>＋</button>
          </span>
        </div>
      {/each}
      <div class="row" style="margin-top:10px">
        <button onclick={() => (alloc = { hp: 0, cap: 0, troops: 0, magic: 0 })}>リセット</button>
        <button class="primary" disabled={used !== total} onclick={reincarnate}>転生して再開</button>
        {#if !game.over}<button onclick={() => (showReinc = false)}>やめる</button>{/if}
      </div>
    </div>
  </div>
{/if}

<style>
  :global(body) { margin: 0; background: #14101d; color: #f0e9f7; font-family: "Hiragino Kaku Gothic ProN", "Noto Sans JP", sans-serif; }
  header { position: sticky; top: 0; background: rgba(20,16,29,.95); border-bottom: 1px solid #45365e; padding: 8px 12px; z-index: 5; }
  h1 { font-size: 18px; margin: 0 0 6px; letter-spacing: .1em; }
  h1 span { color: #b388ff; font-size: 12px; letter-spacing: 0; }
  .res { display: flex; flex-wrap: wrap; gap: 6px; font-size: 13px; margin-bottom: 6px; }
  .res b { background: #2a213d; border: 1px solid #45365e; border-radius: 999px; padding: 3px 10px; font-weight: 600; }
  nav { display: flex; gap: 6px; padding: 10px 12px 0; max-width: 980px; margin: auto; }
  nav button { flex: 1; }
  main { max-width: 980px; margin: auto; padding: 12px; }
  button { background: #2a213d; color: #f0e9f7; border: 1px solid #45365e; border-radius: 8px; padding: 8px 12px; cursor: pointer; font-size: 14px; }
  button.on { background: #5b3a9e; border-color: #b388ff; }
  button.primary { background: #5b3a9e; border-color: #b388ff; font-weight: 700; }
  button:disabled { opacity: .4; cursor: default; }
  .panel { background: #211a30; border: 1px solid #45365e; border-radius: 12px; padding: 12px; margin-top: 12px; }
  .muted { color: #b8a9cc; font-size: 13px; }
  .map { position: relative; height: 420px; background: linear-gradient(160deg, #241a38, #191226 60%, #201631); border: 1px solid #45365e; border-radius: 12px; overflow: hidden; }
  .town.sel { outline: 2px solid #f2c96b; }
  .vs { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  button.danger { background: #6e2432; border-color: #ef6a7a; }
  .town { position: absolute; transform: translate(-50%, -50%); width: 74px; text-align: center; background: rgba(33,26,48,.92); border: 1px solid #45365e; border-radius: 10px; padding: 5px 2px; font-size: 12px; }
  .town.owned { border-color: #b388ff; background: rgba(74,48,128,.95); }
  .town .ic { font-size: 18px; line-height: 1; }
  .castle { position: absolute; transform: translate(-50%, -50%); text-align: center; font-size: 12px; }
  .castle .ic { font-size: 30px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
  .card { background: #2a213d; border: 1px solid #45365e; border-radius: 10px; padding: 10px; }
  .card.dragging { opacity: 0.45; }
  .card.drop-target { border-color: #b388ff; box-shadow: 0 0 0 2px #b388ff inset; }
  .drag-handle { cursor: grab; touch-action: none; padding: 2px 8px; margin-right: 4px; }
  .drag-handle:active { cursor: grabbing; }
  .race-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
  .race-row button { padding: 8px 2px; line-height: 1.3; }
  .card h3 { margin: 0 0 4px; font-size: 15px; }
  .stats { font-size: 12px; color: #b8a9cc; display: flex; gap: 8px; flex-wrap: wrap; margin: 4px 0; }
  select { background: #211a30; color: #f0e9f7; border: 1px solid #45365e; border-radius: 6px; padding: 4px; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .log { background: #120d1c; border: 1px solid #45365e; border-radius: 8px; padding: 8px; height: 150px; overflow-y: auto; font-size: 13px; line-height: 1.6; }
  .bar { height: 10px; background: #120d1c; border-radius: 999px; overflow: hidden; border: 1px solid #45365e; margin: 4px 0 8px; }
  .bar > i { display: block; height: 100%; background: #b388ff; }
  .overlay { position: fixed; inset: 0; background: rgba(8,5,14,.88); display: flex; align-items: center; justify-content: center; z-index: 20; padding: 16px; }
  .overlay .box { background: #211a30; border: 1px solid #b388ff; border-radius: 14px; padding: 20px; max-width: 520px; width: 100%; }
  .alloc { display: flex; justify-content: space-between; align-items: center; margin: 8px 0; }
  .tag { display: inline-block; border: 1px solid #45365e; border-radius: 999px; padding: 1px 8px; font-size: 11px; color: #b8a9cc; }
  @media (max-width: 640px) { .map { height: 380px; } .town { width: 62px; font-size: 11px; } }
</style>
