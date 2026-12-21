import { describe, expect, it } from 'vitest';
import { corruptionStage, reorderPrisonQueue } from '../src/domain/commands';
import { newGame, newMeta } from '../src/domain/state';

describe('牢獄キュー', () => {
  it('ドラッグ＆ドロップの並び替えができる', () => {
    const g = newGame(newMeta());
    g.prisonQueue = ['h1', 'h2', 'h3', 'h4'];
    reorderPrisonQueue(g, 'h4', 'h2');
    expect(g.prisonQueue).toEqual(['h1', 'h4', 'h2', 'h3']);
    reorderPrisonQueue(g, 'h1', 'h3');
    expect(g.prisonQueue).toEqual(['h4', 'h2', 'h3', 'h1']);
    reorderPrisonQueue(g, 'h2', 'h2');
    expect(g.prisonQueue).toEqual(['h4', 'h2', 'h3', 'h1']);
  });
  it('進行度は様子のテキストで示す', () => {
    expect(corruptionStage(0)).toContain('抵抗');
    expect(corruptionStage(50)).toContain('染まり');
    expect(corruptionStage(95)).toContain('生まれ変わる');
  });
});
