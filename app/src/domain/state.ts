import { BALANCE } from '../data/balance';
import { FACILITIES, HEROINE_DEFS, TOWN_DEFS, type TownDef } from '../data/defs';
import type { Ally, FacilityId, GameState, Heroine, MetaState, Prisoner, Stats, UnitType } from './types';

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function newMeta(): MetaState {
  return { version: 1, loop: 1, alloc: { hp: 0, cap: 0, troops: 0, magic: 0 }, soul: {}, best: 0 };
}

export function demonKingMax(meta: MetaState): number {
  return BALANCE.demon.hp + meta.alloc.hp * BALANCE.demon.hpPerAlloc;
}

/** 町の守備編成。rankで上位兵の比率が決まる。 */
export function townPoolInit(t: TownDef): Partial<Record<UnitType, number>> {
  const r = townRatios(t);
  const paladin = Math.round(t.troops * r.paladin);
  const knight = Math.round(t.troops * r.knight);
  return { soldier: Math.max(0, t.troops - knight - paladin), knight, paladin };
}
export function townRatios(t: TownDef): Record<'soldier' | 'knight' | 'paladin', number> {
  const paladin = t.rank >= 1.25 ? 0.08 : t.rank >= 1.15 ? 0.03 : 0;
  const knight = clamp((t.rank - 0.85) * 0.9, 0, 0.45);
  return { soldier: 1 - knight - paladin, knight, paladin };
}

export function newGame(meta: MetaState): GameState {
  const g: GameState = {
    version: 1,
    time: 0,
    magic: BALANCE.start.magic,
    material: BALANCE.start.material,
    troopPool: { goblin: BALANCE.start.troops },
    troopCredit: 0,
    demonHp: demonKingMax(meta),
    towns: {},
    heroines: {},
    prisonQueue: [],
    facilities: { workshop: 0, barracks: 0, manafurnace: 0, defense: 0, infirmary: 0, training: 0 },
    battles: [],
    lastBattleLog: [],
    raidTimer: BALANCE.raid.firstAt,
    raidCount: 0,
    defensePolicy: 'normal',
    events: [],
    over: false,
    clear: false,
  };
  for (const t of TOWN_DEFS) g.towns[t.id] = { owned: false, work: 0, pool: townPoolInit(t), credit: 0 };
  for (const d of HEROINE_DEFS) {
    const town = TOWN_DEFS.find((t) => t.heroines.includes(d.id))!;
    const init = enemyInit(d.id);
    g.heroines[d.id] = {
      id: d.id, kind: 'enemy', townId: town.id, level: init.level, exp: 0,
      stats: init.stats, hp: init.maxHp, maxHp: init.maxHp,
    };
  }
  log(g, '魔王が復活した。まずは近くの町を攻め、ヒロインを捕らえよう。');
  return g;
}

// 敵ヒロインの初期レベル・能力値・HP。後半の町ほど高レベルで強い。
export function enemyInit(id: string): { level: number; stats: Stats; maxHp: number } {
  const d = HEROINE_DEFS.find((x) => x.id === id)!;
  const townIdx = TOWN_DEFS.findIndex((t) => t.heroines.includes(id));
  const slot = TOWN_DEFS[townIdx].heroines.indexOf(id);
  const level = 1 + Math.floor(townIdx * BALANCE.heroine.levelPerTown) + slot;
  const growth = 1 + (level - 1) * BALANCE.heroine.statGrowthPerLevel;
  const stats: Stats = {
    might: Math.round(d.stats.might * growth),
    magic: Math.round(d.stats.magic * growth),
    command: Math.round(d.stats.command * growth),
    skill: Math.round(d.stats.skill * growth),
  };
  const maxHp = Math.round(
    BALANCE.heroine.hpBase + stats.might * BALANCE.heroine.hpPerMight
    + level * BALANCE.heroine.hpPerLevel,
  );
  return { level, stats, maxHp };
}

export function log(g: GameState, msg: string): void {
  g.events.unshift(msg);
  g.events = g.events.slice(0, 40);
}

// ---- 導出値（保存しない） ----

export const allies = (g: GameState): Ally[] =>
  Object.values(g.heroines).filter((h): h is Ally => h.kind === 'ally');
export const prisoners = (g: GameState): Prisoner[] =>
  g.prisonQueue.map((id) => g.heroines[id]).filter((h): h is Prisoner => h?.kind === 'prisoner');
export const ownedCount = (g: GameState): number =>
  Object.values(g.towns).filter((t) => t.owned).length;
export const poolTotal = (pool: Partial<Record<UnitType, number>>): number =>
  Object.values(pool).reduce((a, b) => a + (b ?? 0), 0);
export const hpRatio = (h: Heroine): number => h.hp / h.maxHp;

export function troopCap(g: GameState, meta: MetaState): number {
  const c = BALANCE.troopCap;
  return c.base + ownedCount(g) * c.perTown + g.facilities.barracks * c.perBarracksLv + meta.alloc.troops * c.perAlloc;
}

export function facilityCost(g: GameState, k: FacilityId): number | null {
  const lv = g.facilities[k];
  if (lv >= BALANCE.facility.maxLv) return null;
  return Math.round((FACILITIES[k].baseCost * BALANCE.facility.costGrowth ** lv) / 5) * 5;
}

/** 内政担当の施設配分は導出する。指揮の高い順に優先順位へ1人ずつ、余れば2周目。 */
export function facilityStaff(g: GameState): Record<FacilityId, Ally[]> {
  const staff: Record<FacilityId, Ally[]> = {
    workshop: [], barracks: [], manafurnace: [], defense: [], infirmary: [], training: [],
  };
  const dom = allies(g)
    .filter((h) => h.role === 'domestic' && !h.deployment && !h.injured)
    .sort((a, b) => b.stats.command - a.stats.command);
  const open = (Object.keys(FACILITIES) as FacilityId[])
    .filter((k) => k !== 'defense' || g.facilities.defense > 0)
    .sort((a, b) => priority(a) - priority(b));
  dom.forEach((h, i) => staff[open[i % open.length]].push(h));
  return staff;
}
const priority = (k: FacilityId) =>
  ['workshop', 'barracks', 'manafurnace', 'defense', 'infirmary', 'training'].indexOf(k);

function facPower(h: Ally, k: FacilityId): number {
  return h.stats.command + (k === 'manafurnace' ? h.stats.magic * 0.5 : k === 'training' ? h.stats.might * 0.5 : 0);
}

/** 施設ごとの内政ブースト倍率。 */
export function facilityMult(g: GameState): Record<FacilityId, number> {
  const staff = facilityStaff(g);
  const out = {} as Record<FacilityId, number>;
  for (const k of Object.keys(staff) as FacilityId[]) {
    out[k] = 1 + staff[k].reduce(
      (s, h, i) => s + facPower(h, k) * BALANCE.facility.boostCoef / (1 + BALANCE.facility.boostDecay * i),
      0,
    );
  }
  return out;
}
