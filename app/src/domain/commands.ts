import { AUTO_ROLES, RACES, ROLE_STATS, TOWN_DEFS } from '../data/defs';
import { allies, clamp, facilityCost, hpRatio, log, ownedCount, prisoners } from './state';
import type { Ally, FacilityId, GameState, RaceId, Role } from './types';

/** 画面からの操作はすべてコマンド経由。状態を直接書き換えない。 */

export function setRole(g: GameState, id: string, role: Role): void {
  const h = g.heroines[id];
  if (h?.kind !== 'ally' || h.deployment?.type === 'battle') return;
  if (h.deployment?.type === 'ops') {
    g.troopPool.goblin = (g.troopPool.goblin ?? 0) + h.deployment.troops;
    h.deployment = null;
  }
  h.role = role;
  h.returnRole = null;
  h.locked = role !== 'rest';
}

export function toggleLock(g: GameState, id: string): void {
  const h = g.heroines[id];
  if (h?.kind === 'ally' && AUTO_ROLES.includes(h.role)) h.locked = !h.locked;
}

export function upgradeFacility(g: GameState, k: FacilityId): boolean {
  const cost = facilityCost(g, k);
  if (cost === null || g.material < cost) return false;
  g.material -= cost;
  g.facilities[k]++;
  return true;
}

export function setPrisonRace(g: GameState, id: string, race: RaceId): void {
  const h = g.heroines[id];
  if (h?.kind === 'prisoner') h.race = race;
}

export function toggleBoost(g: GameState, id: string): void {
  const h = g.heroines[id];
  if (h?.kind === 'prisoner') h.boost = !h.boost;
}

export function movePrisonQueue(g: GameState, id: string, dir: -1 | 1): void {
  const i = g.prisonQueue.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= g.prisonQueue.length) return;
  [g.prisonQueue[i], g.prisonQueue[j]] = [g.prisonQueue[j], g.prisonQueue[i]];
}

// ドラッグ＆ドロップ：id の囚人を targetId の位置へ移す
export function reorderPrisonQueue(g: GameState, id: string, targetId: string): void {
  const from = g.prisonQueue.indexOf(id);
  const to = g.prisonQueue.indexOf(targetId);
  if (from < 0 || to < 0 || from === to) return;
  g.prisonQueue.splice(from, 1);
  g.prisonQueue.splice(to, 0, id);
}

// 進行度は数字で見せず、様子で示す
export function corruptionStage(progress: number): string {
  if (progress < 15) return 'まだ強く抵抗している。「……絶対に、屈しない」';
  if (progress < 35) return '闇の力に揺らぎ始めている。「やめて……私の心に、入ってこないで」';
  if (progress < 55) return '心が染まりつつある。「ああ……この力、悪くないかも」';
  if (progress < 75) return 'もう半分は魔族の心。「魔王様……私、どうなってしまうの」';
  if (progress < 90) return '堕ちる寸前。「早く……私を、あなたのものにして」';
  return 'まもなく生まれ変わる。「魔王様に、すべてを捧げます」';
}

// ---- 自動配置 ----

function roleScore(h: Ally, role: Role): number {
  const [main, sub] = ROLE_STATS[role]!;
  let score = h.stats[main] * 1.4 + h.stats[sub] * 0.6;
  if (RACES[h.race].roles.includes(role)) score += 8;
  return score;
}

/**
 * プレイヤーが実行したときだけ組み替える。
 * 固定（手動）・訓練・療養・出撃中は動かさない。比較優位で割り振る。
 */
export function autoAssign(g: GameState): void {
  const movable = allies(g).filter(
    (h) => !h.deployment && !h.locked && AUTO_ROLES.includes(h.role) && !h.injured && hpRatio(h) >= 0.75,
  );
  if (!movable.length) return;

  const unowned = TOWN_DEFS.filter((t) => !g.towns[t.id].owned);
  const p = prisoners(g).length;
  const weight: Record<string, number> = { castle: 1, ops: 1, domestic: 1 };
  if (g.raidTimer < 90) weight.castle *= 1.8;
  if (allies(g).length <= 2) weight.castle *= 1.3;
  if (!unowned.length) weight.ops = 0;
  else {
    const open = unowned.slice(0, 4).reduce((s, t) => s + 1 - g.towns[t.id].work, 0);
    weight.ops = clamp(0.35 + open * 0.3, 0.35, 1.3);
  }
  if (g.material < 40 && g.magic < 40) weight.domestic *= 1.25;

  const fixedCount: Record<string, number> = { castle: 0, ops: 0, domestic: 0 };
  for (const h of allies(g)) {
    if (!movable.includes(h) && AUTO_ROLES.includes(h.role) && !h.deployment) fixedCount[h.role]++;
  }
  const total = movable.length + Object.values(fixedCount).reduce((a, b) => a + b, 0);
  const wSum = AUTO_ROLES.reduce((s, r) => s + weight[r], 0) || 1;
  const quota: Record<string, number> = {};
  for (const r of AUTO_ROLES) quota[r] = Math.max(0, Math.round((total * weight[r]) / wSum) - fixedCount[r]);
  // 捕虜がいる間は城勤務の最低人数を確保する
  if (p > 0) quota.castle = Math.max(quota.castle, Math.min(Math.round(p * 0.6 + 0.4), movable.length));
  let diff = movable.length - AUTO_ROLES.reduce((s, r) => s + quota[r], 0);
  while (diff !== 0) {
    const r = AUTO_ROLES.reduce((best, r) => (weight[r] > weight[best] ? r : best), 'castle' as Role);
    if (diff > 0) { quota[r]++; diff--; }
    else if (quota[r] > 0) { quota[r]--; diff++; }
    else break;
  }

  const mean: Record<string, number> = {};
  for (const r of AUTO_ROLES) {
    mean[r] = movable.reduce((s, h) => s + roleScore(h, r), 0) / movable.length || 1;
  }
  const pairs = movable.flatMap((h) =>
    AUTO_ROLES.filter((r) => quota[r] > 0).map((r) => ({
      h, r, a: (roleScore(h, r) / mean[r]) * (h.role === r ? 1.1 : 1),
    })),
  ).sort((x, y) => y.a - x.a);
  const done = new Set<string>();
  for (const { h, r } of pairs) {
    if (done.has(h.id) || quota[r] <= 0) continue;
    h.role = r;
    quota[r]--;
    done.add(h.id);
  }
  log(g, `🔄 自動配置を実行（領地 ${ownedCount(g)}/${TOWN_DEFS.length}）`);
}

/** 新しい眷属だけを配置する。既存の配置は崩さない。 */
export function placeNewAlly(g: GameState, h: Ally): void {
  const counts: Record<string, number> = { castle: 0, ops: 0, domestic: 0 };
  for (const o of allies(g)) if (o !== h && AUTO_ROLES.includes(o.role)) counts[o.role]++;
  h.role = AUTO_ROLES.reduce((best, r) =>
    roleScore(h, r) / (1 + counts[r]) > roleScore(h, best) / (1 + counts[best]) ? r : best,
  'castle' as Role);
  h.locked = false;
}
