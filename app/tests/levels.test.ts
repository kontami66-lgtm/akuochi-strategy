import { describe, expect, it } from 'vitest';
import { TOWN_DEFS, heroineDef } from '../src/data/defs';
import { enemyInit, newGame, newMeta } from '../src/domain/state';

describe('敵ヒロインのレベル', () => {
  it('後半の町ほど高レベルで、序盤は柔らかい', () => {
    const g = newGame(newMeta());
    const levels = TOWN_DEFS.map((t) => Math.max(...t.heroines.map((id) => enemyInit(id).level)));
    for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1]);
    expect(levels[0]).toBe(1);
    expect(levels[levels.length - 1]).toBeGreaterThanOrEqual(18);
    const tina = g.heroines['h19'];
    const miria = g.heroines['h1'];
    const celes = g.heroines['h12'];
    console.log(`ティナ Lv${tina.level} HP${tina.maxHp} / ミリア Lv${miria.level} HP${miria.maxHp} / セレス Lv${celes.level} HP${celes.maxHp} 武力${celes.stats.might}`);
    expect(tina.maxHp).toBeLessThan(55);
    expect(celes.maxHp).toBeGreaterThan(miria.maxHp * 1.5);
    expect(heroineDef('h12').name).toBe('セレス');
  });
});
