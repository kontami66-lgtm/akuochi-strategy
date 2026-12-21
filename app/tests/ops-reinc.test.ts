import { describe, expect, it } from 'vitest';
import { setRole } from '../src/domain/commands';
import {
  applyReincarnation, reincPoints, totalAllocPoints,
} from '../src/domain/reincarnation';
import { newGame, newMeta, poolTotal } from '../src/domain/state';
import type { Ally } from '../src/domain/types';
import { opsers } from '../src/engine/ops';
import { createRng } from '../src/engine/rng';
import { tick } from '../src/engine/tick';

function makeAlly(g: ReturnType<typeof newGame>, id: string, role: Ally['role']): Ally {
  const h = g.heroines[id];
  const ally: Ally = {
    id, kind: 'ally', race: 'slime', role, locked: false, deployment: null,
    injured: false, returnRole: null,
    level: h.level, exp: h.exp, stats: { ...h.stats }, hp: h.maxHp, maxHp: h.maxHp,
  };
  g.heroines[id] = ally;
  return ally;
}

describe('工作', () => {
  it('工作担当が潜入して潜入度が進み、配置変更で帰還する', () => {
    const meta = newMeta();
    const g = newGame(meta);
    const ally = makeAlly(g, 'h6', 'ops'); // ノア：技巧18
    const rng = createRng(5);
    for (let i = 0; i < 60; i++) tick(g, meta, rng);
    expect(ally.deployment?.type).toBe('ops');
    const townId = ally.deployment?.type === 'ops' ? ally.deployment.townId : '';
    expect(opsers(g, townId)).toContain(ally);
    expect(g.towns[townId].work).toBeGreaterThan(0);
    const before = poolTotal(g.troopPool);
    setRole(g, 'h6', 'domestic');
    expect(ally.deployment).toBeNull();
    expect(poolTotal(g.troopPool)).toBeGreaterThanOrEqual(before);
    console.log(`潜入先=${townId} 潜入度=${Math.round(g.towns[townId].work * 100)}%`);
  });
});

describe('転生', () => {
  it('ポイント計算と振り直し、魂の汚染の引き継ぎ', () => {
    const meta = newMeta();
    meta.alloc = { hp: 1, cap: 0, troops: 0, magic: 0 };
    meta.soul = { h1: 2 };
    const g = newGame(meta);
    g.towns['t11'].owned = true;
    makeAlly(g, 'h1', 'castle');
    g.over = true;
    expect(reincPoints(g)).toBe(2 + 2 + 1);
    expect(totalAllocPoints(g, meta)).toBe(1 + 5);
    // 合計が合わない配分は実行できない
    expect(applyReincarnation(g, meta, { hp: 0, cap: 0, troops: 0, magic: 0 })).toBeNull();
    const next = applyReincarnation(g, meta, { hp: 0, cap: 3, troops: 2, magic: 1 });
    expect(next).not.toBeNull();
    expect(meta.loop).toBe(2);
    expect(meta.best).toBe(1);
    expect(meta.alloc).toEqual({ hp: 0, cap: 3, troops: 2, magic: 1 });
    expect(meta.soul['h1']).toBe(2);
    expect(next!.heroines['h1'].kind).toBe('enemy');
    expect(next!.over).toBe(false);
  });

  it('ゲームオーバーでもクリアでもなければ転生できない', () => {
    const meta = newMeta();
    const g = newGame(meta);
    expect(applyReincarnation(g, meta, { hp: 2, cap: 0, troops: 0, magic: 0 })).toBeNull();
  });
});
