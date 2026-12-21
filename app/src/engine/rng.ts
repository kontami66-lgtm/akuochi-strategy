/** 種付き乱数。シミュレーション確認を再現できるよう、乱数は必ずここを通す。 */
export interface Rng {
  next(): number;
  range(min: number, max: number): number;
  chance(p: number): boolean;
}

export function createRng(seed = (Math.random() * 2 ** 31) | 0): Rng {
  let s = seed | 0;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min, max) => min + next() * (max - min),
    chance: (p) => next() < p,
  };
}
