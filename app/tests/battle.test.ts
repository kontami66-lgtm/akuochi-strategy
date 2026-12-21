import { describe, expect, it } from 'vitest';
import {
  SDT, createSim, startInvasion, startRaid, stepBattle,
} from '../src/battle/battle';
import { newGame, newMeta, poolTotal } from '../src/domain/state';
import { createRng } from '../src/engine/rng';
import { tick } from '../src/engine/tick';

/** 戦闘が終わるまで物理と1秒判定を回す。 */
function runUntilDone(g: ReturnType<typeof newGame>, meta: ReturnType<typeof newMeta>, seed: number) {
  const rng = createRng(seed);
  const sims = new Map(g.battles.map((b) => [b.id, createSim(g, meta, b)]));
  let seconds = 0;
  while (g.battles.length && seconds < 900) {
    for (let i = 0; i < 30; i++) {
      for (const b of g.battles) stepBattle(g, meta, b, sims.get(b.id)!, rng);
    }
    tick(g, meta, rng);
    seconds++;
  }
  return seconds;
}

describe('侵攻', () => {
  it('兵をプールから出し、戦闘が決着して兵が戻る', () => {
    const meta = newMeta();
    const g = newGame(meta);
    const rng = createRng(10);
    const b = startInvasion(g, 't11', 100, 'capture', [], rng);
    expect(b).not.toBeNull();
    expect(poolTotal(g.troopPool)).toBe(0);
    const seconds = runUntilDone(g, meta, 11);
    expect(g.battles).toHaveLength(0);
    expect(seconds).toBeLessThan(900);
    // 生存兵はプールへ戻り、町の守備も出身町へ戻る（制圧時は避難先へ）
    expect(poolTotal(g.troopPool)).toBeGreaterThan(0);
    console.log(`枯れ井戸の村戦: ${seconds}秒, 制圧=${g.towns['t11'].owned}, ティナ=${g.heroines['h19'].kind}`);
  });

  it('ミル村戦の捕縛・死亡・逃走の分布（規模60%・捕獲優先・味方ヒロインなし）', () => {
    const outcomes = { prisoner: 0, dead: 0, enemy: 0 };
    let totalSec = 0;
    for (let seed = 0; seed < 30; seed++) {
      const meta = newMeta();
      const g = newGame(meta);
      startInvasion(g, 't1', 60, 'capture', [], createRng(seed));
      totalSec += runUntilDone(g, meta, 1000 + seed);
      outcomes[g.heroines['h1'].kind as keyof typeof outcomes]++;
    }
    console.log(`ミル村戦30回: 平均${(totalSec / 30).toFixed(0)}秒`, outcomes);
    expect(outcomes.prisoner + outcomes.dead + outcomes.enemy).toBe(30);
  });
});

describe('戦闘中の表示対象', () => {
  it('捕縛・死亡したヒロインは戦闘の参加者リストに残らない', () => {
    const meta = newMeta();
    const g = newGame(meta);
    startInvasion(g, 't1', 100, 'capture', [], createRng(30));
    const rng = createRng(31);
    const sims = new Map(g.battles.map((b) => [b.id, createSim(g, meta, b)]));
    let seconds = 0;
    while (g.battles.length && seconds < 900) {
      for (let i = 0; i < 30; i++) {
        for (const b of g.battles) stepBattle(g, meta, b, sims.get(b.id)!, rng);
      }
      for (const b of g.battles) {
        for (const id of b.enemyIds) expect(g.heroines[id].kind).toBe('enemy');
        for (const id of b.allyIds) expect(g.heroines[id].kind).toBe('ally');
      }
      tick(g, meta, rng);
      seconds++;
    }
    expect(g.battles).toHaveLength(0);
  });
});

describe('討伐軍', () => {
  it('襲撃が始まり、防衛戦が決着する', () => {
    const meta = newMeta();
    const g = newGame(meta);
    const b = startRaid(g, createRng(20));
    expect(b).not.toBeNull();
    expect(b!.type).toBe('defense');
    const seconds = runUntilDone(g, meta, 21);
    console.log(`防衛戦: ${seconds}秒, 魔王HP=${Math.ceil(g.demonHp)}, over=${g.over}`);
    expect(g.battles).toHaveLength(0);
  });
});

describe('物理ステップ', () => {
  it('SDTは1/30秒', () => {
    expect(SDT).toBeCloseTo(1 / 30);
  });
});
