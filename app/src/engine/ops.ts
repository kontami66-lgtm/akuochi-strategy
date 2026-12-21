import { TOWN_DEFS, heroineDef, townDef, type TownDef } from '../data/defs';
import { allies, clamp, log, poolTotal } from '../domain/state';
import type { Ally, GameState } from '../domain/types';
import type { Rng } from './rng';

/**
 * 工作：工作担当は兵を率いて人類の町に潜入する（試作v4.11を移植）。
 * 潜入度は捕縛率を上げ、町の守備回復を遅らせる。
 * 技巧と町の難易度の比で危険度が決まり、失敗すると兵の損失・負傷・まれに死亡。
 */

const OPS_W = [1, 0.5, 0.35, 0.25, 0.2, 0.15];

export function townDifficulty(g: GameState, t: TownDef): number {
  const eTech = Math.max(0, ...Object.values(g.heroines)
    .filter((h) => h.kind === 'enemy' && h.townId === t.id)
    .map((h) => h.stats.skill));
  return 4 + t.rank * 6 + eTech * 0.9 + poolTotal(g.towns[t.id].pool) / 80;
}

export const opsers = (g: GameState, townId: string): Ally[] =>
  allies(g).filter((h) => h.deployment?.type === 'ops' && h.deployment.townId === townId);

export const opsSquadSize = (h: Ally): number =>
  clamp(Math.round(2 + h.stats.command / 5), 3, 8);

function teamSkill(list: Ally[]): number {
  return list.map((h) => h.stats.skill).sort((a, b) => b - a)
    .reduce((s, v, i) => s + v * (OPS_W[i] ?? 0.1), 0);
}

/** チームの技巧 ÷ 町の難易度（部隊の充足も反映）。1.15以上でほぼ安全。 */
export function opsRatio(g: GameState, townId: string, list: Ally[]): number {
  if (!list.length) return 0;
  const cover = list.reduce((s, h) => s + (h.deployment?.type === 'ops'
    ? Math.min(1, h.deployment.troops / Math.max(1, opsSquadSize(h))) : 1), 0) / list.length;
  return teamSkill(list) / townDifficulty(g, townDef(townId)) * (0.75 + 0.25 * cover);
}

export const riskLabel = (r: number): string =>
  r >= 1.15 ? '安全' : r >= 0.9 ? 'やや危険' : r >= 0.6 ? '危険' : '非常に危険';

function takeSquad(g: GameState, n: number): number {
  let got = 0;
  for (const k of ['goblin', 'orc', 'ogre'] as const) {
    const t = Math.min(n - got, g.troopPool[k] ?? 0);
    g.troopPool[k] = (g.troopPool[k] ?? 0) - t;
    got += t;
  }
  return got;
}

export function recallOps(g: GameState, h: Ally): void {
  if (h.deployment?.type !== 'ops') return;
  g.troopPool.goblin = (g.troopPool.goblin ?? 0) + h.deployment.troops;
  h.deployment = null;
}

function startOps(g: GameState, h: Ally, townId: string, rng: Rng): void {
  const n = Math.max(0, Math.min(opsSquadSize(h), poolTotal(g.troopPool) - 10)); // 守備用に10は残す
  h.deployment = { type: 'ops', townId, troops: takeSquad(g, n), timer: Math.floor(rng.range(4, 10)) };
}

const opsEligible = (h: Ally): boolean =>
  h.role === 'ops' && h.deployment?.type !== 'battle' && !h.injured && h.hp >= h.maxHp * 0.5;

function planOps(g: GameState, rng: Rng): void {
  const ops = allies(g).filter(opsEligible);
  const un = TOWN_DEFS.filter((t) => !g.towns[t.id].owned)
    .sort((a, b) => townDifficulty(g, a) - townDifficulty(g, b));
  if (!ops.length || !un.length) return;
  const imp = new Map(un.map((t, i) => [t.id, 0.75 ** i]));
  const teams = new Map<string, Ally[]>(un.map((t) => [t.id, []]));
  const target = new Map<string, string>();
  for (const h of [...ops].sort((a, b) => b.stats.skill - a.stats.skill)) {
    let best = un[0].id;
    let bs = -1;
    for (const t of un) {
      const cur = teams.get(t.id)!;
      const r0 = cur.length ? opsRatio(g, t.id, cur) : 0;
      const r1 = opsRatio(g, t.id, [...cur, h]);
      const open = 1 - g.towns[t.id].work;
      const gain = Math.min(r1, 1.3) - Math.min(r0, 1.3);
      const danger = clamp(1.15 - r1, 0, 1);
      let sc = imp.get(t.id)! * (0.15 + open) * (gain + 0.1) * (1 - danger * 0.85);
      if (h.deployment?.type === 'ops' && h.deployment.townId === t.id) sc *= 1.15;
      if (sc > bs) { bs = sc; best = t.id; }
    }
    teams.get(best)!.push(h);
    target.set(h.id, best);
  }
  for (const h of ops) {
    if (h.deployment?.type === 'ops') h.deployment.townId = target.get(h.id)!;
    else startOps(g, h, target.get(h.id)!, rng);
  }
}

export function opsTick(g: GameState, rng: Rng): void {
  const unowned = TOWN_DEFS.some((t) => !g.towns[t.id].owned);
  let replan = g.time % 45 === 0;
  for (const h of allies(g)) {
    const ok = opsEligible(h) && unowned;
    if (h.deployment?.type === 'ops' && !ok) recallOps(g, h);
    else if (h.deployment?.type === 'ops' && g.towns[h.deployment.townId].owned) replan = true;
    else if (!h.deployment && ok) replan = true;
  }
  if (replan) planOps(g, rng);

  for (const t of TOWN_DEFS) {
    const ts = g.towns[t.id];
    if (ts.owned) continue;
    const team = opsers(g, t.id);
    if (!team.length) {
      ts.work = Math.max(0, ts.work - 0.0015);
      continue;
    }
    const r = opsRatio(g, t.id, team);
    ts.work = Math.min(1, ts.work + 0.006 * clamp(r, 0.3, 2));
    for (const h of [...team]) {
      if (h.deployment?.type !== 'ops') continue;
      h.deployment.timer -= 1;
      if (h.deployment.timer <= 0) {
        h.deployment.timer = Math.floor(rng.range(9, 14));
        opsIncident(g, h, t, r, rng);
      }
    }
  }
}

function opsIncident(g: GameState, h: Ally, t: TownDef, r: number, rng: Rng): void {
  if (h.deployment?.type !== 'ops') return;
  const dep = h.deployment;
  const name = heroineDef(h.id).name;
  const d = clamp(1.15 - r, 0, 1);
  const size = opsSquadSize(h);
  if (dep.troops < size && poolTotal(g.troopPool) > 20) {
    dep.troops += takeSquad(g, Math.min(2, size - dep.troops)); // 補充
  }
  if (!rng.chance(0.03 + d * 0.55)) return;
  const sev = rng.next() + d * 0.6;
  if (sev < 0.5) {
    const lost = Math.min(dep.troops, Math.ceil(dep.troops * rng.range(0.1, 0.25)));
    dep.troops -= lost;
    if (lost > 0) log(g, `🕵 ${name}の潜入部隊が${t.name}で見つかりかけた（兵${lost}を失う）`);
    return;
  }
  const heavy = sev >= 0.9;
  const lost = Math.min(dep.troops, Math.ceil(dep.troops * (heavy ? rng.range(0.6, 0.9) : rng.range(0.3, 0.55))));
  dep.troops -= lost;
  g.towns[t.id].work = Math.max(0, g.towns[t.id].work - (heavy ? 0.25 : 0.1));
  if (heavy && rng.chance(clamp((d - 0.35) * 0.5, 0, 0.3))) {
    recallOps(g, h);
    g.heroines[h.id] = {
      id: h.id, kind: 'dead', level: h.level, exp: h.exp, stats: h.stats, hp: 0, maxHp: h.maxHp,
    };
    log(g, `✝ ${name}は${t.name}への潜入中に命を落とした…（兵${lost}も失う）`);
    return;
  }
  h.hp = Math.max(1, h.hp - h.maxHp * (heavy ? rng.range(0.3, 0.55) : rng.range(0.15, 0.3)));
  log(g, `⚠ ${name}の潜入部隊が${t.name}で露見した（兵${lost}を失い、${name}は負傷）`);
  if (heavy || h.hp < h.maxHp * 0.5) {
    h.injured = true;
    h.returnRole = 'ops';
    h.role = 'rest';
    recallOps(g, h);
  }
}
