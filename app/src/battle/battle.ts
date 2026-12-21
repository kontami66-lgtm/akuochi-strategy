import { BALANCE } from '../data/balance';
import { TOWN_DEFS, UNIT_TYPES, WAVE_PATTERN, heroineDef, townDef } from '../data/defs';
import {
  allies, clamp, demonKingMax, facilityMult, hpRatio, log, ownedCount, poolTotal, prisoners,
} from '../domain/state';
import type {
  Ally, Battle, BattleUnit, GameState, Heroine, MetaState, Policy, UnitType,
} from '../domain/types';
import { gainExp } from '../engine/growth';
import type { Rng } from '../engine/rng';

/**
 * 戦闘：横隊の押し合い（試作v4.11の感触を移植）。
 * 物理（stepBattle）は1/30秒刻みで座標だけを進め、ダメージの後処理
 * （捕縛・死亡・負傷・制圧・報酬）はこのファイルの解決関数が受ける。
 * 座標などの一時状態は BattleSim に持ち、セーブしない。
 */

export const BW = 780;
export const BH = 500;
export const SDT = 1 / 30;
const BCELL = 18;
const BCOLS = Math.ceil(BW / BCELL) + 1;
const BROWS = Math.ceil(BH / BCELL) + 1;
const V0 = 34;
const FLEE = 0.97;
const CHASE = 1.0;
const AURA = 40;
const DMG_SCALE = 1.1;
const HH = 0.4; // ヒロイン同士のダメージ倍率
// 見た目の半径。実判定（押し合い・攻撃距離）は COLLISION_SCALE 倍でひとまわり大きい。
const TYPE_R: Record<UnitType, number> = {
  goblin: 4.8, soldier: 4.8, orc: 6.0, knight: 6.0, ogre: 7.4, paladin: 7.4,
};
const COLLISION_SCALE = 1.3;

type Side = 0 | 1;

export interface Body {
  kind: 'mob' | 'heroine' | 'demon';
  side: Side;
  unit: BattleUnit | null;
  heroineId: string | null;
  x: number; y: number; homeX: number; homeY: number;
  r: number; vr: number; m: number;
  atk: number; def: number; cmd: number; speed: number;
  cd: number; cdm: number; fl: number;
  slow: number; slowAmt: number;
  fleeing: boolean;
  target: Body | null;
  duel: string | null; dt: number; duelStart: number;
  startHpRatio: number;
}

export interface BattleSim {
  bodies: Body[];
  step: number;
  defLineX: number;
}

const blog = (b: Battle, msg: string) => {
  b.log.unshift(msg);
  b.log = b.log.slice(0, 30);
};

export const aliveUnits = (b: Battle, side: Side): BattleUnit[] =>
  (side === 0 ? b.allyUnits : b.enemyUnits).filter((u) => u.hp > 0 && !u.escaped);
export const unitSummary = (b: Battle, side: Side): string => {
  const counts = new Map<UnitType, number>();
  for (const u of aliveUnits(b, side)) counts.set(u.type, (counts.get(u.type) ?? 0) + 1);
  return [...counts].map(([t, n]) => `${UNIT_TYPES[t].name}${n}`).join('・') || 'なし';
};

function heroineAtk(h: Heroine): number {
  return 3 + h.stats.might * 0.25 + h.stats.magic * 0.1;
}
function heroineDefense(h: Heroine): number {
  return 2 + h.stats.might * 0.12 + h.stats.skill * 0.08;
}
const soulWeaken = (meta: MetaState, id: string) =>
  Math.max(BALANCE.soulWeakenMin, 1 - (meta.soul[id] ?? 0) * BALANCE.soulWeakenPer);

// ---- 編成と開始 ----

export const invadable = (h: Heroine): h is Ally =>
  h.kind === 'ally' && !h.deployment && !h.injured && h.role !== 'rest';

export function recommended(g: GameState, scale: number): string[] {
  const avail = allies(g).filter(invadable).sort((a, b) =>
    Number(a.role === 'training') - Number(b.role === 'training')
    || (b.stats.command + b.stats.might + hpRatio(b) * 10) - (a.stats.command + a.stats.might + hpRatio(a) * 10));
  const n = clamp(Math.round(scale / 30), 0, avail.length);
  return avail.slice(0, Math.max(avail.length ? 1 : 0, n)).map((h) => h.id);
}

function makeUnit(type: UnitType, origin: string | null): BattleUnit {
  const d = UNIT_TYPES[type];
  return { type, hp: d.hp, maxHp: d.hp, origin, escaped: false };
}

function takeFromPool(
  pool: Partial<Record<UnitType, number>>, count: number, origin: string | null, rng: Rng,
): BattleUnit[] {
  const units: BattleUnit[] = [];
  for (let i = 0; i < count; i++) {
    const total = poolTotal(pool);
    if (total <= 0) break;
    let r = rng.next() * total;
    let picked = (Object.keys(pool) as UnitType[]).find((k) => (pool[k] ?? 0) > 0)!;
    for (const k of Object.keys(pool) as UnitType[]) {
      r -= pool[k] ?? 0;
      if (r <= 0 && (pool[k] ?? 0) > 0) { picked = k; break; }
    }
    pool[picked] = (pool[picked] ?? 0) - 1;
    units.push(makeUnit(picked, origin));
  }
  return units;
}

let battleSeq = 0;
function newBattle(partial: Partial<Battle> & Pick<Battle, 'type' | 'townId' | 'policy'>): Battle {
  return {
    id: `b${Date.now()}-${battleSeq++}`,
    allyIds: [], enemyIds: [], restingIds: [],
    allyUnits: [], enemyUnits: [], allyMax: 0, enemyMax: 0,
    str0: null, breakE: 0, time: 0, retreating: null, done: false, log: [],
    ...partial,
  };
}

export function startInvasion(
  g: GameState, townId: string, scale: number, policy: Policy, pickedIds: string[], rng: Rng,
): Battle | null {
  const t = townDef(townId);
  if (g.towns[t.id].owned || g.over) return null;
  const troops = Math.floor(poolTotal(g.troopPool) * scale / 100);
  if (troops < 10) return null;
  const picked = pickedIds.filter((id) => invadable(g.heroines[id]));
  const allyUnits = takeFromPool(g.troopPool, troops, null, rng);
  const enemyUnits = takeFromPool(g.towns[t.id].pool, poolTotal(g.towns[t.id].pool), t.id, rng);

  const inTown = Object.values(g.heroines).filter(
    (h) => h.kind === 'enemy' && h.townId === t.id && !deployedInBattle(g, h.id),
  );
  const resting = inTown.filter((h) => h.hp < h.maxHp * 0.35);
  const enemyIds = inTown.filter((h) => h.hp >= h.maxHp * 0.35).map((h) => h.id);

  const b = newBattle({
    type: 'invasion', townId: t.id, policy,
    allyIds: picked, enemyIds, restingIds: resting.map((h) => h.id),
    allyUnits, enemyUnits, allyMax: allyUnits.length, enemyMax: enemyUnits.length,
  });
  for (const id of picked) {
    const h = g.heroines[id] as Ally;
    h.deployment = { type: 'battle', battleId: b.id };
  }
  g.battles.push(b);
  blog(b, `${t.name}攻略戦が始まった。敵は${unitSummary(b, 1)}${enemyIds.length ? `と${enemyIds.map((id) => heroineDef(id).name).join('、')}` : ''}`);
  for (const h of resting) blog(b, `${heroineDef(h.id).name}は傷の療養中で出てこない`);
  log(g, `${t.name}へ侵攻開始（兵力${troops}・${policy === 'capture' ? '捕獲優先' : '通常'}）`);
  return b;
}

const deployedInBattle = (g: GameState, id: string): boolean =>
  g.battles.some((b) => b.allyIds.includes(id) || b.enemyIds.includes(id));

export function threatLevel(g: GameState): number {
  return Math.floor(g.time / 240 + ownedCount(g) * 2 + allies(g).length * 0.7 + prisoners(g).length * 0.4);
}

export function startRaid(g: GameState, rng: Rng): Battle | null {
  const wave = WAVE_PATTERN[g.raidCount % WAVE_PATTERN.length];
  const towns = TOWN_DEFS.filter((t) => !g.towns[t.id].owned);
  const available = towns.reduce((s, t) => s + Math.floor(poolTotal(g.towns[t.id].pool) * 0.6), 0);
  if (available < 20) {
    log(g, '討伐軍は兵力が足りず結成できなかった');
    return null;
  }
  g.raidCount++;
  const desired = Math.floor((38 + threatLevel(g) * 7 + g.raidCount * 5) * wave.mult);
  let enemyUnits: BattleUnit[] = [];
  for (const t of towns) {
    if (enemyUnits.length >= desired) break;
    const take = Math.min(desired - enemyUnits.length, Math.floor(poolTotal(g.towns[t.id].pool) * 0.6));
    if (take > 0) enemyUnits = enemyUnits.concat(takeFromPool(g.towns[t.id].pool, take, t.id, rng));
  }
  const poolH = Object.values(g.heroines)
    .filter((h) => h.kind === 'enemy' && !deployedInBattle(g, h.id)
      && !g.towns[h.townId].owned && h.hp >= h.maxHp * 0.35)
    .sort((a, b) => TOWN_DEFS.findIndex((t) => t.id === (a as { townId: string }).townId)
      - TOWN_DEFS.findIndex((t) => t.id === (b as { townId: string }).townId));
  const n = clamp(wave.heroines + (threatLevel(g) >= 10 ? 1 : 0), 1, 4);
  const enemyIds = poolH.slice(0, n).map((h) => h.id);
  const allyIds = allies(g)
    .filter((h) => h.role === 'castle' && !h.deployment && !h.injured)
    .map((h) => h.id);
  const allyUnits = takeFromPool(g.troopPool, poolTotal(g.troopPool), null, rng);

  const b = newBattle({
    type: 'defense', townId: null, policy: g.defensePolicy,
    allyIds, enemyIds, allyUnits, enemyUnits,
    allyMax: allyUnits.length, enemyMax: enemyUnits.length,
  });
  for (const id of allyIds) (g.heroines[id] as Ally).deployment = { type: 'battle', battleId: b.id };
  g.battles.push(b);
  blog(b, `討伐軍が魔王城に攻め込んできた！ 敵は${unitSummary(b, 1)}`);
  log(g, `⚠ 討伐軍襲撃（第${g.raidCount}波・${wave.name}・兵力${enemyUnits.length}／脅威度${threatLevel(g)}）`);
  return b;
}

export function retreatBattle(g: GameState, battleId: string): void {
  const b = g.battles.find((x) => x.id === battleId);
  if (!b || b.type !== 'invasion' || b.retreating) return;
  b.retreating = 'ally';
  blog(b, '撤退開始。マップ端まで後退する（追撃を受ける）');
}

// ---- 初期配置 ----

export function createSim(g: GameState, meta: MetaState, b: Battle): BattleSim {
  const sim: BattleSim = {
    bodies: [],
    step: 0,
    defLineX: b.type === 'invasion' ? BW / 2 + 70 : BW / 2 - 70,
  };
  layoutArmy(g, meta, b, sim, 0);
  layoutArmy(g, meta, b, sim, 1);
  if (!b.str0) b.str0 = [strengthOf(g, b, 0), strengthOf(g, b, 1)];
  return sim;
}

function layoutArmy(g: GameState, meta: MetaState, b: Battle, sim: BattleSim, side: Side): void {
  const units = (side === 0 ? b.allyUnits : b.enemyUnits)
    .filter((u) => u.hp > 0 && !u.escaped)
    .sort((a, c) => c.maxHp - a.maxHp); // 重い兵ほど前列
  const ids = (side === 0 ? b.allyIds : b.enemyIds).filter((id) => g.heroines[id].hp > 0);
  const demon = side === 0 && b.type === 'defense' && g.demonHp > 0;
  const tot = units.length + ids.length + (demon ? 1 : 0);
  if (!tot) return;
  const avgR = units.length ? units.reduce((q, u) => q + TYPE_R[u.type], 0) / units.length : 4.8;
  const d = Math.max(avgR * COLLISION_SCALE * 2.05, 11);
  const maxW = Math.floor((BH - 24) / d);
  const maxRanks = Math.floor((BW / 2 - 130) / d);
  const w = Math.min(maxW, Math.max(12, Math.round(Math.sqrt(tot * 3)), Math.ceil(tot / maxRanks)));
  const r0 = Math.min(w, tot);
  const hSlot = new Map<number, string>();
  ids.forEach((id, i) => {
    let k = Math.min(r0 - 1, Math.floor(((i + 0.5) * r0) / ids.length));
    while (hSlot.has(k)) k = (k + 1) % tot;
    hSlot.set(k, id);
  });
  let dSlot = -1;
  if (demon) {
    const lastRank = Math.ceil(tot / w) - 1;
    const inLast = tot - lastRank * w;
    dSlot = lastRank * w + Math.floor(inLast / 2);
    while (hSlot.has(dSlot)) dSlot = lastRank * w + ((dSlot - lastRank * w + 1) % inLast);
  }
  const defLv = b.type === 'defense' ? g.facilities.defense * facilityMult(g).defense : 0;
  let mi = 0;
  for (let i = 0; i < tot; i++) {
    const rank = Math.floor(i / w);
    const k = i % w;
    const inR = Math.min(w, tot - rank * w);
    const y = BH / 2 + (k - (inR - 1) / 2) * d;
    const x = side === 0 ? BW / 2 - 70 - rank * d : BW / 2 + 70 + rank * d;
    const base: Body = {
      kind: 'mob', side, unit: null, heroineId: null,
      x, y, homeX: x, homeY: y, r: 4.8 * COLLISION_SCALE, vr: 4.8, m: 1,
      atk: 0, def: 0, cmd: 0, speed: 1.45,
      cd: Math.random(), cdm: 1, fl: 0, slow: 0, slowAmt: 0.5,
      fleeing: false, target: null, duel: null, dt: 0, duelStart: 0, startHpRatio: 1,
    };
    if (hSlot.has(i)) {
      const id = hSlot.get(i)!;
      const h = g.heroines[id];
      sim.bodies.push({
        ...base, kind: 'heroine', heroineId: id, r: 8.6 * COLLISION_SCALE, vr: 8.6, m: 10, cdm: 0.8,
        atk: heroineAtk(h) * (side === 0 ? 1 + defLv * 0.02 : soulWeaken(meta, id)),
        def: heroineDefense(h) + (side === 0 ? defLv * 0.4 : 0),
        cmd: h.stats.command, startHpRatio: hpRatio(h),
      });
    } else if (i === dSlot) {
      sim.bodies.push({
        ...base, kind: 'demon', r: 10.2 * COLLISION_SCALE, vr: 10.2, m: 16,
        atk: BALANCE.demon.atk + meta.alloc.hp * 1.5, def: BALANCE.demon.def,
      });
    } else {
      const u = units[mi++];
      if (!u) continue;
      const t = UNIT_TYPES[u.type];
      sim.bodies.push({
        ...base, unit: u, r: TYPE_R[u.type] * COLLISION_SCALE, vr: TYPE_R[u.type], m: (TYPE_R[u.type] / 4.8) ** 2,
        atk: t.atk * (side === 0 ? 1 + defLv * 0.02 : 1),
        def: t.def + (side === 0 ? defLv * 0.4 : 0),
        speed: t.speed,
      });
    }
  }
}

export function bodyHp(g: GameState, body: Body): number {
  if (body.kind === 'mob') return body.unit!.hp;
  if (body.kind === 'demon') return g.demonHp;
  return g.heroines[body.heroineId!].hp;
}

function strengthOf(g: GameState, b: Battle, side: Side): number {
  const units = side === 0 ? b.allyUnits : b.enemyUnits;
  const ids = side === 0 ? b.allyIds : b.enemyIds;
  let v = units.reduce((a, u) => a + (u.hp > 0 && !u.escaped ? u.hp : 0), 0)
    + ids.reduce((a, id) => a + Math.max(0, g.heroines[id].hp), 0);
  if (side === 0 && b.type === 'defense') v += Math.max(0, g.demonHp);
  return v;
}

// ---- ダメージ解決 ----

// 味方＋捕虜が少ない序盤の捕縛率下限（0人で100%）
function rosterFloor(g: GameState): number {
  const roster = allies(g).length + prisoners(g).length;
  return Math.max(0, 1 - roster * BALANCE.capture.rosterFloorStep);
}

function captureTechniqueBonus(g: GameState, b: Battle): number {
  const c = BALANCE.capture;
  const tech = b.allyIds.map((id) => g.heroines[id].stats.skill).sort((a, x) => x - a);
  if (!tech.length) return 0;
  return Math.min(c.techniqueMax, tech[0] * c.techniqueMain
    + tech.slice(1).reduce((s, v) => s + v, 0) * c.techniqueSub);
}

function damageAlly(g: GameState, b: Battle, id: string, dmg: number, rng: Rng): void {
  const h = g.heroines[id];
  if (h.kind !== 'ally' || h.hp <= 0) return;
  h.hp -= dmg;
  if (h.hp > 0) return;
  h.hp = 0;
  b.allyIds = b.allyIds.filter((x) => x !== id);
  if (rng.chance(BALANCE.allyDeathChance)) {
    g.heroines[id] = {
      id, kind: 'dead', level: h.level, exp: h.exp, stats: h.stats, hp: 0, maxHp: h.maxHp,
    };
    blog(b, `${heroineDef(id).name}は戦死した…`);
    log(g, `✝ ${heroineDef(id).name}が戦死した`);
  } else {
    h.injured = true;
    h.returnRole = h.role === 'rest' ? h.returnRole : h.role;
    h.role = 'rest';
    blog(b, `${heroineDef(id).name}は負傷して戦線を離脱した`);
  }
}

function damageEnemy(g: GameState, meta: MetaState, b: Battle, id: string, dmg: number, rng: Rng): void {
  const h = g.heroines[id];
  if (h.kind !== 'enemy' || h.hp <= 0) return;
  h.hp -= dmg;
  if (h.hp > 0) return;
  h.hp = 0;
  b.enemyIds = b.enemyIds.filter((x) => x !== id);
  // HP0では捕縛か死亡のみ。逃走はない。
  const c = BALANCE.capture;
  // 戦力比が大きいほど捕まえやすく、劣勢では捕まえにくい（tanhで頭打ち）
  const majority = Math.tanh(Math.log(Math.max(1, strengthOf(g, b, 0)) / Math.max(1, strengthOf(g, b, 1))));
  const work = b.townId ? g.towns[b.townId].work : 0;
  const rate = Math.max(rosterFloor(g), clamp(
    c.base + (b.policy === 'capture' ? c.policyBonus : 0) + majority * c.majorityMax
    + work * c.workCoef + (meta.soul[id] ?? 0) * c.soulCoef + meta.alloc.cap * c.allocCoef
    + captureTechniqueBonus(g, b) - h.stats.skill * c.enemySkillCoef,
    c.min, c.max,
  ));
  if (rng.chance(rate)) {
    g.heroines[id] = {
      id, kind: 'prisoner', race: 'demon', boost: false, progress: 0,
      level: h.level, exp: h.exp, stats: h.stats, hp: 0, maxHp: h.maxHp,
    };
    if (!g.prisonQueue.includes(id)) g.prisonQueue.push(id);
    blog(b, `⛓ ${heroineDef(id).name}を捕縛した！`);
    log(g, `⛓ ${heroineDef(id).name}を捕らえた。牢獄で悪堕ち先を選ぼう`);
  } else {
    g.heroines[id] = {
      id, kind: 'dead', level: h.level, exp: h.exp, stats: h.stats, hp: 0, maxHp: h.maxHp,
    };
    blog(b, `${heroineDef(id).name}は力尽きて倒れた…`);
    log(g, `✝ 敵ヒロイン${heroineDef(id).name}が死亡した`);
  }
}

function hit(
  g: GameState, meta: MetaState, b: Battle, u: Body, v: Body, aura: Body[][], rng: Rng,
): void {
  let dmg = (u.atk * u.atk / (u.atk + v.def)) * rng.range(0.75, 1.25) * DMG_SCALE;
  if (u.kind === 'mob') {
    let m = 1;
    for (const o of aura[u.side]) {
      if (Math.abs(o.x - u.x) < AURA && Math.abs(o.y - u.y) < AURA) {
        m = Math.max(m, 1 + Math.min(0.4, o.cmd * 0.012));
      }
    }
    dmg *= m;
  }
  if (v.kind !== 'mob') dmg *= u.kind !== 'mob' ? HH : BALANCE.heroine.mobDamageScale;
  if (b.policy === 'capture' && u.side === 0 && v.side === 1) dmg *= v.kind !== 'mob' ? 0.88 : 0.96;
  v.fl = 0.1;
  // 攻撃を受けると足が止まる。撤退中は特に強く止まる。
  if (v.kind === 'heroine') {
    if (v.fleeing) { v.slow = Math.max(v.slow, 0.4); v.slowAmt = 0.4; } else { v.slow = 0.5; v.slowAmt = 0.35; }
  } else if (v.fleeing) { v.slow = 0.45; v.slowAmt = 0.28; }
  else { v.slow = 0.15; v.slowAmt = 0.5; }

  if (v.kind === 'demon') {
    g.demonHp = Math.max(0, g.demonHp - dmg);
    if (g.demonHp <= 0 && !g.over) {
      g.over = true;
      log(g, '😈 魔王は討たれた…');
    }
  } else if (v.kind === 'heroine') {
    if (v.side === 0) damageAlly(g, b, v.heroineId!, dmg, rng);
    else damageEnemy(g, meta, b, v.heroineId!, dmg, rng);
  } else {
    v.unit!.hp -= dmg;
  }
  if (u.kind === 'heroine' && v.kind === 'heroine') {
    if (!(u.dt > 0) || u.duel !== v.heroineId) u.duelStart = b.time;
    if (!(v.dt > 0) || v.duel !== u.heroineId) v.duelStart = b.time;
    u.duel = v.heroineId; u.dt = 1.2;
    v.duel = u.heroineId; v.dt = 1.2;
  }
}

function escapeHeroine(g: GameState, b: Battle, body: Body): void {
  const id = body.heroineId!;
  const h = g.heroines[id];
  if (body.side === 1) {
    b.enemyIds = b.enemyIds.filter((x) => x !== id);
    blog(b, `${heroineDef(id).name}は戦場を離脱して逃げ延びた`);
  } else {
    if (h.kind === 'ally') {
      h.deployment = null;
      if (h.hp < h.maxHp * 0.5) {
        h.injured = true;
        h.returnRole = h.role === 'rest' ? h.returnRole : h.role;
        h.role = 'rest';
      }
    }
    b.allyIds = b.allyIds.filter((x) => x !== id);
    blog(b, `${heroineDef(id).name}は後退して戦場を離れた`);
  }
  body.fleeing = false;
}

// ---- 物理ステップ（1/30秒） ----

const head = new Int32Array(BCOLS * BROWS);
let nxt = new Int32Array(2048);
const cell = (v: number, m: number) => Math.min(m - 1, Math.max(0, (v / BCELL) | 0));
function grid(A: Body[]): void {
  head.fill(-1);
  if (nxt.length < A.length) nxt = new Int32Array(A.length * 2);
  for (let i = 0; i < A.length; i++) {
    const c = cell(A[i].x, BCOLS) + cell(A[i].y, BROWS) * BCOLS;
    nxt[i] = head[c];
    head[c] = i;
  }
}

export function stepBattle(
  g: GameState, meta: MetaState, b: Battle, sim: BattleSim, rng: Rng,
): void {
  if (b.done || g.over) return;
  sim.step++;
  const A = sim.bodies.filter((o) => bodyHp(g, o) > 0 && !(o.unit?.escaped));
  const rt = [b.retreating === 'ally', b.retreating === 'enemy'];
  const aura = [
    A.filter((o) => o.kind === 'heroine' && o.side === 0),
    A.filter((o) => o.kind === 'heroine' && o.side === 1),
  ];

  const foes: Body[][] = [A.filter((o) => o.side === 1), A.filter((o) => o.side === 0)];
  const capture = b.policy === 'capture';
  for (const u of A) {
    u.cd -= SDT;
    u.fl -= SDT;
    u.slow = Math.max(0, u.slow - SDT);
    if (u.kind === 'heroine') u.dt -= SDT;
    const dirx = u.side === 0 ? 1 : -1;
    const slowF = u.slow > 0 ? u.slowAmt : 1;
    let flee = false;
    if (u.kind === 'heroine') {
      const h = g.heroines[u.heroineId!];
      if (u.side === 1) {
        flee = u.fleeing || rt[1]
          || (h.hp < h.maxHp * BALANCE.heroine.enemyFleeHpRatio && h.hp < h.maxHp * u.startHpRatio * BALANCE.heroine.enemyFleeStartRatio);
      } else {
        flee = u.fleeing || rt[0]
          || (h.hp < h.maxHp * 0.45 && h.hp < h.maxHp * u.startHpRatio * 0.8);
      }
      if (flee) u.fleeing = true;
    } else if (u.kind === 'mob') {
      flee = rt[u.side];
    }
    if (flee) {
      u.fleeing = true;
      const fsp = (u.kind === 'heroine' ? V0 * BALANCE.heroine.heroineFleeSpeed
        : V0 * clamp(u.speed / 1.45, 0.75, 1.15) * FLEE) * slowF;
      u.x -= dirx * fsp * SDT;
      continue;
    }

    // 一番近い敵へまっすぐ向かう。待機位置や受け止めラインは持たない。
    // 狙いの再計算は数ステップに1回（相手が倒れたら即時）。
    let best: Body | null = u.target;
    let bd = 1e18;
    const retarget = !best || bodyHp(g, best) <= 0 || best.unit?.escaped || sim.step % 5 === 0;
    if (retarget) {
      best = null;
      for (const v of foes[u.side]) {
      if (bodyHp(g, v) <= 0 || v.unit?.escaped) continue;
      const ex = v.x - u.x;
      const ey = v.y - u.y;
      let q = ex * ex + ey * ey;
      if (q < 120 * 120) {
        if (u.kind === 'heroine' && v.kind === 'heroine') q *= 0.35;
        if (u.kind === 'mob' && u.side === 0 && v.kind === 'heroine') q *= BALANCE.heroine.mobTargetPreference;
        if (capture && u.side === 0 && v.kind === 'heroine' && v.side === 1) q *= 0.55;
      }
        if (q < bd) { bd = q; best = v; }
      }
      // 狙いをころころ変えない：今の相手が十分近ければ続ける
      if (u.target && u.target !== best && bodyHp(g, u.target) > 0 && !u.target.unit?.escaped) {
        const ex = u.target.x - u.x;
        const ey = u.target.y - u.y;
        if (ex * ex + ey * ey < bd * 1.7) best = u.target;
      }
      u.target = best;
    }

    const sp0 = u.kind !== 'mob' ? V0 : V0 * clamp(u.speed / 1.45, 0.75, 1.15);
    let mx = dirx;
    let my = 0;
    let sp = sp0;
    if (u.kind === 'demon') {
      if (best && Math.hypot(best.x - u.x, best.y - u.y) <= u.r + best.r + 2.5 && u.cd <= 0) {
        u.cd = u.cdm;
        hit(g, meta, b, u, best, aura, rng);
      }
      const ex = u.homeX - u.x;
      const ey = u.homeY - u.y;
      const dd = Math.hypot(ex, ey);
      if (dd > 4) { mx = ex / dd; my = ey / dd; sp = sp0 * 0.45; } else sp = 0;
    } else if (best) {
      const ex = best.x - u.x;
      const ey = best.y - u.y;
      const dd = Math.hypot(ex, ey) || 1;
      mx = ex / dd;
      my = ey / dd;
      if (dd <= u.r + best.r + 2.5) {
        sp = sp0 * 0.12; // 殴りながらの押し込みは控えめに
        if (u.cd <= 0) { u.cd = u.cdm; hit(g, meta, b, u, best, aura, rng); }
      } else if (rt[best.side]) {
        sp = sp0 * CHASE;
      }
    } else {
      sp = 0;
    }
    u.x += mx * sp * slowF * SDT;
    u.y += my * sp * slowF * SDT;
  }

  // 質量つき押し合い。ヒロインは押し流されにくい（特に上下）。
  for (let it = 0; it < 3; it++) {
    grid(A);
    for (let i = 0; i < A.length; i++) {
      const u = A[i];
      const cx = cell(u.x, BCOLS);
      const cy = cell(u.y, BROWS);
      for (let gy = Math.max(0, cy - 1); gy <= Math.min(BROWS - 1, cy + 1); gy++) {
        for (let gx = Math.max(0, cx - 1); gx <= Math.min(BCOLS - 1, cx + 1); gx++) {
          for (let j = head[gx + gy * BCOLS]; j >= 0; j = nxt[j]) {
            if (j <= i) continue;
            const v = A[j];
            const ex = v.x - u.x;
            const ey = v.y - u.y;
            const d2 = ex * ex + ey * ey;
            const rs = u.r + v.r;
            if (d2 >= rs * rs) continue;
            const d = Math.sqrt(d2) || 0.01;
            const p = (rs - d) * 0.35;
            const nx = ex / d || 0;
            const ny = ey / d || (rng.next() - 0.5);
            const su = (1 / u.m) / (1 / u.m + 1 / v.m);
            const sv = 1 - su;
            u.x -= nx * p * su * (u.kind === 'heroine' ? 0.6 : 1);
            u.y -= ny * p * su * (u.kind === 'heroine' ? 0.3 : 1);
            v.x += nx * p * sv * (v.kind === 'heroine' ? 0.6 : 1);
            v.y += ny * p * sv * (v.kind === 'heroine' ? 0.3 : 1);
          }
        }
      }
    }
  }

  const esc: Body[] = [];
  for (const u of A) {
    const edge = u.x <= 2 || u.x >= BW - 2;
    if (u.kind === 'heroine') {
      if (u.fleeing && bodyHp(g, u) > 0 && edge) esc.push(u);
    } else if (u.kind === 'mob' && u.unit!.hp > 0 && rt[u.side] && edge) {
      u.unit!.escaped = true;
    }
    u.x = clamp(u.x, 0, BW);
    u.y = clamp(u.y, u.r, BH - u.r);
  }
  for (const o of esc) escapeHeroine(g, b, o);
  b.allyUnits = b.allyUnits.filter((u) => u.hp > 0);
  b.enemyUnits = b.enemyUnits.filter((u) => u.hp > 0);
  sim.bodies = sim.bodies.filter((o) => bodyHp(g, o) > 0 && !o.unit?.escaped
    && !(o.kind === 'heroine' && !b.allyIds.includes(o.heroineId!) && !b.enemyIds.includes(o.heroineId!)));
}

// ---- 1秒ごとの判定と決着 ----

export function battleSecond(g: GameState, meta: MetaState, b: Battle, rng: Rng): void {
  if (b.done || g.over) return;
  b.time++;
  if (!b.str0) b.str0 = [strengthOf(g, b, 0), strengthOf(g, b, 1)];
  for (const id of b.allyIds) {
    const h = g.heroines[id];
    if (h.kind === 'ally') gainExp(g, h, BALANCE.exp.perTickBattle, rng);
  }
  const aS = strengthOf(g, b, 0);
  const eS = strengthOf(g, b, 1);
  const rem = eS / Math.max(1, b.str0[1]);
  const morale = rem * Math.min(1.5, eS / Math.max(1, aS));
  const resolve = b.type === 'defense' ? BALANCE.retreat.attackerResolve : BALANCE.retreat.defenderResolve;
  const deficit = Math.max(0, (resolve - morale) / resolve);
  const lossGate = Math.min(1, (1 - rem) / BALANCE.retreat.lossGate);
  b.breakE = deficit > 0
    ? b.breakE + deficit * BALANCE.retreat.accumulate * lossGate
    : Math.max(0, b.breakE - BALANCE.retreat.decay);
  const eTroops = aliveUnits(b, 1).length;
  const aTroops = aliveUnits(b, 0).length;
  if (!b.retreating && (eTroops + b.enemyIds.length <= 0 || b.breakE >= BALANCE.retreat.breakAt)) {
    b.retreating = 'enemy';
    blog(b, b.type === 'defense' ? '討伐軍が不利を悟り、退却し始めた' : '敵軍が不利を悟り、撤退し始めた。追撃の好機だ');
  }
  if (b.time > 420 && !b.retreating && (b.type === 'defense' || eS < aS)) {
    b.retreating = 'enemy';
    blog(b, '戦線が膠着したため、敵が撤退し始めた');
  }
  const eLeft = b.enemyIds.filter((id) => g.heroines[id].hp > 0).length;
  const aLeft = b.allyIds.filter((id) => g.heroines[id].hp > 0).length;
  if (b.retreating === 'enemy' && eTroops <= Math.max(3, b.enemyMax * 0.05) && eLeft === 0) endBattle(g, meta, b, 'win', rng);
  else if (b.retreating === 'ally' && aTroops <= Math.max(3, b.allyMax * 0.05) && aLeft === 0) endBattle(g, meta, b, 'lose', rng);
  else if (eTroops <= 0 && eLeft === 0) endBattle(g, meta, b, 'win', rng);
  else if (b.type === 'invasion' && aTroops <= 0 && aLeft === 0) endBattle(g, meta, b, 'lose', rng);
}

function endBattle(
  g: GameState, meta: MetaState, b: Battle, result: 'win' | 'lose', rng: Rng,
): void {
  b.done = true;
  for (const u of b.allyUnits) {
    if (u.hp > 0) g.troopPool[u.type] = (g.troopPool[u.type] ?? 0) + 1;
  }
  for (const id of b.allyIds) {
    const h = g.heroines[id];
    if (h.kind === 'ally') h.deployment = null;
  }
  const refuge = TOWN_DEFS.find((t) => !g.towns[t.id].owned && t.id !== b.townId);
  for (const u of b.enemyUnits) {
    if (u.hp <= 0) continue;
    let dest = u.origin ?? b.townId;
    if (b.type === 'invasion' && result === 'win' && dest === b.townId) dest = refuge?.id ?? null;
    if (dest && g.towns[dest]) g.towns[dest].pool[u.type] = (g.towns[dest].pool[u.type] ?? 0) + 1;
  }

  if (b.type === 'invasion' && b.townId) {
    const t = townDef(b.townId);
    if (result === 'win') {
      g.towns[t.id].owned = true;
      const nextRefuge = TOWN_DEFS.find((x) => !g.towns[x.id].owned);
      for (const h of Object.values(g.heroines)) {
        if (h.kind !== 'enemy' || h.townId !== t.id || deployedInBattle(g, h.id)) continue;
        if (b.restingIds.includes(h.id)) {
          const c = BALANCE.capture;
          const rate = !nextRefuge ? 1 : Math.max(rosterFloor(g), clamp(
            0.38 + (0.35 - hpRatio(h)) * 0.8 + (b.policy === 'capture' ? 0.1 : 0)
            + g.towns[t.id].work * c.workCoef + (meta.soul[h.id] ?? 0) * c.soulCoef
            + meta.alloc.cap * c.allocCoef + captureTechniqueBonus(g, b) - h.stats.skill * c.enemySkillCoef,
            0.1, 0.9,
          ));
          if (rng.chance(rate)) {
            g.heroines[h.id] = {
              id: h.id, kind: 'prisoner', race: 'demon', boost: false, progress: 0,
              level: h.level, exp: h.exp, stats: h.stats, hp: h.hp, maxHp: h.maxHp,
            };
            if (!g.prisonQueue.includes(h.id)) g.prisonQueue.push(h.id);
            blog(b, `⛓ 療養中だった${heroineDef(h.id).name}を確保した！`);
            log(g, `⛓ 療養中だった${heroineDef(h.id).name}を確保した。牢獄で悪堕ち先を選ぼう`);
            continue;
          }
          blog(b, `${heroineDef(h.id).name}は療養中だったが、混乱に乗じて${nextRefuge!.name}へ逃れた`);
        }
        if (nextRefuge) {
          h.townId = nextRefuge.id;
          h.hp = Math.max(h.hp, h.maxHp * 0.5);
          log(g, `${heroineDef(h.id).name}は${nextRefuge.name}へ逃れた`);
        }
      }
      const rewardMagic = 15 + t.troops * 0.05;
      const rewardMaterial = 20 + t.troops * 0.08;
      g.magic += rewardMagic;
      g.material += rewardMaterial;
      blog(b, `${t.name}を陥落させた！ 魔力+${Math.floor(rewardMagic)} 資材+${Math.floor(rewardMaterial)}`);
      log(g, `🏴 ${t.name}を制圧した（領地 ${ownedCount(g)}/${TOWN_DEFS.length}）`);
      if (ownedCount(g) >= TOWN_DEFS.length) {
        g.clear = true;
        log(g, '👑 大陸制覇！');
      }
    } else {
      blog(b, `${t.name}攻略は失敗した`);
      log(g, `${t.name}攻略に失敗した`);
    }
  } else {
    blog(b, '魔王城を守り切った');
    log(g, '🛡 討伐軍を退けた');
    g.demonHp = Math.min(demonKingMax(meta), g.demonHp + demonKingMax(meta) * BALANCE.demon.healOnDefenseWin);
  }
  g.battles = g.battles.filter((x) => x.id !== b.id);
  g.lastBattleLog = b.log;
}
