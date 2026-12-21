import { BALANCE } from '../data/balance';
import { RACES, heroineDef } from '../data/defs';
import { log } from '../domain/state';
import type { Ally, GameState } from '../domain/types';
import type { Rng } from './rng';

export function gainExp(g: GameState, h: Ally, amount: number, rng: Rng): void {
  h.exp += amount;
  const need = h.level * BALANCE.exp.needPerLv;
  if (h.exp < need) return;
  h.exp -= need;
  h.level++;
  const raceStat = RACES[h.race].stat;
  for (const k of Object.keys(h.stats) as (keyof typeof h.stats)[]) {
    if (k === raceStat || rng.chance(BALANCE.exp.otherStatChance)) h.stats[k]++;
  }
  h.maxHp += 5;
  h.hp = Math.min(h.maxHp, h.hp + 5);
  log(g, `⬆ ${heroineDef(h.id).name}がLv${h.level}になった`);
}
