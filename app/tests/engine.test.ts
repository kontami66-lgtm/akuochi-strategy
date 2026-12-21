import { describe, expect, it } from 'vitest';
import { autoAssign, setRole } from '../src/domain/commands';
import { allies, facilityCost, newGame, newMeta, poolTotal, prisoners } from '../src/domain/state';
import type { Ally, Heroine } from '../src/domain/types';
import { createRng } from '../src/engine/rng';
import { tick } from '../src/engine/tick';

function makeAlly(g: ReturnType<typeof newGame>, id: string, role: Ally['role']): Ally {
  const h = g.heroines[id];
  const ally: Ally = {
    id, kind: 'ally', race: 'demon', role, locked: false, deployment: null,
    injured: false, returnRole: null,
    level: h.level, exp: h.exp, stats: { ...h.stats }, hp: h.maxHp, maxHp: h.maxHp,
  };
  g.heroines[id] = ally;
  return ally;
}

describe('newGame', () => {
  it('町16・ヒロイン26が敵として配置される', () => {
    const g = newGame(newMeta());
    expect(Object.keys(g.towns)).toHaveLength(16);
    expect(Object.values(g.heroines).every((h) => h.kind === 'enemy')).toBe(true);
    expect(poolTotal(g.troopPool)).toBe(80);
  });
});

describe('tick', () => {
  it('資源が増え、兵が上限へ向けて生産される', () => {
    const meta = newMeta();
    const g = newGame(meta);
    const rng = createRng(1);
    for (let i = 0; i < 120; i++) tick(g, meta, rng);
    expect(g.magic).toBeGreaterThan(60);
    expect(g.material).toBeGreaterThan(40);
    expect(poolTotal(g.troopPool)).toBeGreaterThan(80);
    expect(poolTotal(g.troopPool)).toBeLessThanOrEqual(90);
  });

  it('捕虜の悪堕ちが完了して眷属になる', () => {
    const meta = newMeta();
    const g = newGame(meta);
    const h = g.heroines['h1'];
    g.heroines['h1'] = { ...h, kind: 'prisoner', race: 'fox', boost: true, progress: 99 } as Heroine;
    g.prisonQueue = ['h1'];
    g.magic = 500;
    const rng = createRng(2);
    for (let i = 0; i < 60 && prisoners(g).length; i++) tick(g, meta, rng);
    expect(g.heroines['h1'].kind).toBe('ally');
    const ally = g.heroines['h1'] as Ally;
    expect(ally.race).toBe('fox');
    expect(ally.hp).toBe(ally.maxHp);
    expect(meta.soul['h1']).toBe(1);
    expect(g.prisonQueue).toHaveLength(0);
  });

  it('傷ついた眷属は療養へ回り、回復したら元の配置に戻る', () => {
    const meta = newMeta();
    const g = newGame(meta);
    const ally = makeAlly(g, 'h1', 'domestic');
    ally.hp = ally.maxHp * 0.5;
    const rng = createRng(3);
    tick(g, meta, rng);
    expect(ally.role).toBe('rest');
    expect(ally.returnRole).toBe('domestic');
    for (let i = 0; i < 300 && ally.role === 'rest'; i++) tick(g, meta, rng);
    expect(ally.role).toBe('domestic');
  });
});

describe('autoAssign', () => {
  it('手動固定と訓練中の子は動かさない', () => {
    const g = newGame(newMeta());
    const locked = makeAlly(g, 'h1', 'domestic');
    setRole(g, 'h1', 'domestic');
    const trainee = makeAlly(g, 'h2', 'training');
    makeAlly(g, 'h3', 'castle');
    makeAlly(g, 'h4', 'castle');
    autoAssign(g);
    expect(locked.role).toBe('domestic');
    expect(trainee.role).toBe('training');
    expect(allies(g)).toHaveLength(4);
  });
});

describe('facilityCost', () => {
  it('約1.55倍ずつ増えて最大Lvで止まる', () => {
    const g = newGame(newMeta());
    expect(facilityCost(g, 'workshop')).toBe(25);
    g.facilities.workshop = 1;
    expect(facilityCost(g, 'workshop')).toBe(40);
    g.facilities.workshop = 10;
    expect(facilityCost(g, 'workshop')).toBeNull();
  });
});
