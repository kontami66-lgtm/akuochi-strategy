import { allies, newGame, ownedCount, prisoners } from './state';
import type { GameState, MetaState } from './types';

export type AllocKey = keyof MetaState['alloc'];
export const ALLOC_LABELS: Record<AllocKey, string> = {
  hp: '魔王の体躯（HP・攻撃少し）',
  cap: '闇の威圧（捕縛率）',
  troops: '魔物の繁殖（兵力上限）',
  magic: '魔力の器（魔力生産）',
};

/** この周回で得られる転生ポイント。 */
export function reincPoints(g: GameState): number {
  return 2 + ownedCount(g) * 2 + allies(g).length + prisoners(g).length;
}

/** 振り分け可能な総ポイント（既存の配分＋今回の獲得）。転生画面で全て振り直せる。 */
export function totalAllocPoints(g: GameState, meta: MetaState): number {
  return Object.values(meta.alloc).reduce((a, b) => a + b, 0) + reincPoints(g);
}

/**
 * 転生を実行する。引き継ぐのは転生強化（alloc）と魂の汚染のみ。
 * alloc の合計が総ポイントと一致しない場合は実行しない。
 */
export function applyReincarnation(
  g: GameState, meta: MetaState, alloc: MetaState['alloc'],
): GameState | null {
  if (!g.over && !g.clear) return null;
  if (Object.values(alloc).reduce((a, b) => a + b, 0) !== totalAllocPoints(g, meta)) return null;
  if (Object.values(alloc).some((v) => v < 0)) return null;
  meta.best = Math.max(meta.best, ownedCount(g));
  meta.alloc = { ...alloc };
  meta.loop++;
  return newGame(meta);
}
