<script lang="ts">
  import { onMount } from 'svelte';
  import { FACILITIES, FACILITY_PRIORITY, RACES, ROLES, STAT_NAMES, TOWN_DEFS, heroineDef } from '../data/defs';
  import { autoAssign, movePrisonQueue, setPrisonRace, setRole, toggleBoost, toggleLock, upgradeFacility } from '../domain/commands';
  import { allies, demonKingMax, facilityCost, facilityStaff, newGame, newMeta, ownedCount, poolTotal, prisoners, troopCap } from '../domain/state';
  import type { FacilityId, GameState, MetaState, RaceId, Role } from '../domain/types';
  import { createRng } from '../engine/rng';
  import { tick } from '../engine/tick';
  import { clearSave, loadGame, saveGame } from '../save/save';

  let meta = $state<MetaState>(newMeta());
  let game = $state<GameState>(newGame(meta));
  let tab = $state<'map' | 'heroines' | 'prison'>('map');
  let speed = $state(1);
  let paused = $state(false);
  const rng = createRng();

  onMount(() => {
    loadGame().then((saved) => {
      if (saved) { meta = saved.meta; game = saved.game; }
    }).catch(() => {});
    const timer = setInterval(() => {
      if (paused) return;
      for (let i = 0; i < speed; i++) tick(game, meta, rng);
    }, 1000);
    const saver = setInterval(() => saveGame({ game, meta }).catch(() => {}), 5000);
    return () => { clearInterval(timer); clearInterval(saver); };
  });

  const save = () => saveGame({ game, meta }).catch(() => {});
  async function resetAll() {
    if (!confirm('セーブを消して最初から始めますか？')) return;
    await clearSave().catch(() => {});
    meta = newMeta();
    game = newGame(meta);
    save();
  }
  const roleList = Object.keys(ROLES) as Role[];
  const raceList = Object.keys(RACES) as RaceId[];
</script>

<header>
  <h1>魔王復活 <span>作り直し版 v0.1 — 経営フェーズ</span></h1>
  <div class="res">
    <b>🔮 魔力 {Math.floor(game.magic)}</b>
    <b>🧱 資材 {Math.floor(game.material)}</b>
    <b>👹 兵力 {poolTotal(game.troopPool)}/{troopCap(game, meta)}</b>
    <b>🏰 領地 {ownedCount(game)}/{TOWN_DEFS.length}</b>
    <b>😈 魔王HP {Math.ceil(game.demonHp)}/{demonKingMax(meta)}</b>
    <b>⏳ 襲撃まで {game.raidTimer}秒</b>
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
</nav>

<main>
  {#if tab === 'map'}
    <div class="map">
      <div class="castle" style="left:8%;top:50%"><div class="ic">🏰</div>魔王城</div>
      {#each TOWN_DEFS as t}
        <div class="town" class:owned={game.towns[t.id].owned} style="left:{t.x}%;top:{t.y}%">
          <div class="ic">{game.towns[t.id].owned ? '🏴' : '🏘'}</div>
          {t.name}<br>
          <span class="muted">守備 {poolTotal(game.towns[t.id].pool)}</span>
        </div>
      {/each}
    </div>
    <p class="muted">侵攻・戦闘は次フェーズで実装します。</p>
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
      <p class="muted">まだ眷属がいません。戦闘でヒロインを捕らえて悪堕ちさせましょう（戦闘は次フェーズ）。</p>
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
  {:else}
    {#if prisoners(game).length === 0}
      <p class="muted">捕虜はいません。</p>
    {/if}
    <div class="grid">
      {#each prisoners(game) as h, i}
        <div class="card">
          <h3>{i + 1}. {heroineDef(h.id).name} <span class="muted">{heroineDef(h.id).job}</span></h3>
          <div class="row">
            <select value={h.race} onchange={(e) => { setPrisonRace(game, h.id, (e.target as HTMLSelectElement).value as RaceId); save(); }}>
              {#each raceList as r}<option value={r}>{RACES[r].name}（{STAT_NAMES[RACES[r].stat]}）</option>{/each}
            </select>
            <button class:on={h.boost} onclick={() => { toggleBoost(game, h.id); save(); }}>
              魔力ブースト {h.boost ? 'ON' : 'OFF'}
            </button>
            <button onclick={() => { movePrisonQueue(game, h.id, -1); save(); }}>↑</button>
            <button onclick={() => { movePrisonQueue(game, h.id, 1); save(); }}>↓</button>
          </div>
          <p class="muted">{RACES[h.race].desc}。悪堕ちは自動で進みます。</p>
        </div>
      {/each}
    </div>
  {/if}

  <div class="panel">
    <h3>出来事</h3>
    <div class="log">
      {#each game.events as e}<div>{e}</div>{/each}
    </div>
  </div>
</main>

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
  .town { position: absolute; transform: translate(-50%, -50%); width: 74px; text-align: center; background: rgba(33,26,48,.92); border: 1px solid #45365e; border-radius: 10px; padding: 5px 2px; font-size: 12px; }
  .town.owned { border-color: #b388ff; background: rgba(74,48,128,.95); }
  .town .ic { font-size: 18px; line-height: 1; }
  .castle { position: absolute; transform: translate(-50%, -50%); text-align: center; font-size: 12px; }
  .castle .ic { font-size: 30px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 10px; }
  .card { background: #2a213d; border: 1px solid #45365e; border-radius: 10px; padding: 10px; }
  .card h3 { margin: 0 0 4px; font-size: 15px; }
  .stats { font-size: 12px; color: #b8a9cc; display: flex; gap: 8px; flex-wrap: wrap; margin: 4px 0; }
  select { background: #211a30; color: #f0e9f7; border: 1px solid #45365e; border-radius: 6px; padding: 4px; }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .log { background: #120d1c; border: 1px solid #45365e; border-radius: 8px; padding: 8px; height: 150px; overflow-y: auto; font-size: 13px; line-height: 1.6; }
  .tag { display: inline-block; border: 1px solid #45365e; border-radius: 999px; padding: 1px 8px; font-size: 11px; color: #b8a9cc; }
  @media (max-width: 640px) { .map { height: 380px; } .town { width: 62px; font-size: 11px; } }
</style>
