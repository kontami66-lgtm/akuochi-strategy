import { BALANCE } from '../data/balance';
import { RACES, TOWN_DEFS, heroineDef } from '../data/defs';
import { placeNewAlly } from '../domain/commands';
import {
  allies, clamp, facilityMult, hpRatio, log, ownedCount, poolTotal, prisoners, townRatios, troopCap,
} from '../domain/state';
import type { Ally, GameState, MetaState, Prisoner, UnitType } from '../domain/types';
import type { Rng } from './rng';

/**
 * 1tick = 1秒。処理順はここに固定する：
 * 療養の出入り → 収入 → 兵の生産・守備回復 → 成長と回復 → 悪堕ち → 訓練
 * （工作・襲撃・戦闘は次フェーズでこの順序の中に組み込む）
 */
export function tick(g: GameState, meta: MetaState, rng: Rng): void {
  if (g.over) return;
  g.time++;
  const fm = facilityMult(g);
  const owned = ownedCount(g);

  restAndReturn(g);

  const inc = BALANCE.income;
  g.magic += (inc.magicBase + owned * inc.magicPerTown + g.facilities.manafurnace * inc.magicPerFurnaceLv) * fm.manafurnace
    + meta.alloc.magic * inc.magicPerAlloc;
  g.material += (inc.materialBase + owned * inc.materialPerTown + g.facilities.workshop * inc.materialPerWorkshopLv) * fm.workshop;

  produceTroops(g, meta, rng, fm.barracks);
  recoverTowns(g, rng);

  for (const h of allies(g)) {
    if (h.deployment) continue;
    gainExp(g, h, BALANCE.exp.perTickAlly, rng);
    if (h.role === 'rest') {
      h.hp = Math.min(h.maxHp, h.hp + h.maxHp * BALANCE.heal.restRatio * (1 + g.facilities.infirmary * BALANCE.heal.perInfirmaryLv) * fm.infirmary);
      if (hpRatio(h) > 0.6) h.injured = false;
    } else {
      h.hp = Math.min(h.maxHp, h.hp + h.maxHp * BALANCE.heal.naturalRatio);
    }
  }
  for (const h of Object.values(g.heroines)) {
    if (h.kind === 'enemy' && h.hp > 0) {
      h.hp = Math.min(h.maxHp, h.hp + h.maxHp * BALANCE.heal.enemyRatio);
    }
  }

  prisonTick(g, meta, rng);
  trainingTick(g, fm.training, rng);
}

/** 勝手な再編成はしない。療養への移動と回復後の復帰だけ行う。 */
function restAndReturn(g: GameState): void {
  const soon = g.raidTimer < BALANCE.rest.raidSoonSec;
  for (const h of allies(g)) {
    if (h.deployment) continue;
    if (h.role !== 'rest' && (h.injured || hpRatio(h) < BALANCE.rest.enterBelow)) {
      h.returnRole = h.role;
      h.role = 'rest';
    } else if (h.role === 'rest' && h.returnRole && !h.injured
      && hpRatio(h) >= (soon ? BALANCE.rest.returnAtRaidSoon : BALANCE.rest.returnAt)) {
      h.role = h.returnRole;
      h.returnRole = null;
    }
  }
}

function deployedAllyTroops(g: GameState): number {
  return allies(g).reduce((s, h) => s + (h.deployment?.type === 'ops' ? h.deployment.troops : 0), 0);
}

function productionRatios(g: GameState): Partial<Record<UnitType, number>> {
  const lv = g.facilities.barracks;
  const orc = lv < 5 ? 0 : clamp(0.12 + (lv - 5) * 0.05, 0, 0.45);
  const ogre = lv < 10 ? 0 : clamp(0.08 + (lv - 10) * 0.04, 0, 0.3);
  return { goblin: 1 - orc - ogre, orc, ogre };
}

function pickByRatios(ratios: Partial<Record<UnitType, number>>, rng: Rng): UnitType {
  let r = rng.next();
  for (const [k, v] of Object.entries(ratios)) {
    r -= v ?? 0;
    if (r <= 0) return k as UnitType;
  }
  return Object.keys(ratios)[0] as UnitType;
}

function produceTroops(g: GameState, meta: MetaState, rng: Rng, barracksMult: number): void {
  const cap = troopCap(g, meta);
  const deficit = cap - (poolTotal(g.troopPool) + deployedAllyTroops(g));
  if (deficit <= 0) return;
  const r = BALANCE.troopRegen;
  g.troopCredit += deficit * (r.base + g.facilities.barracks * r.perBarracksLv + ownedCount(g) * r.perTown) * barracksMult;
  const ratios = productionRatios(g);
  while (g.troopCredit >= 1 && poolTotal(g.troopPool) + deployedAllyTroops(g) < cap) {
    g.troopCredit -= 1;
    const t = pickByRatios(ratios, rng);
    g.troopPool[t] = (g.troopPool[t] ?? 0) + 1;
  }
}

function recoverTowns(g: GameState, rng: Rng): void {
  for (const t of TOWN_DEFS) {
    const ts = g.towns[t.id];
    if (ts.owned) continue;
    const deficit = t.troops - poolTotal(ts.pool);
    if (deficit <= 0) continue;
    const r = BALANCE.townRegen;
    ts.credit += deficit * (r.base + t.rank * r.perRank) * (1 - r.workSlowdown * ts.work);
    const ratios = townRatios(t);
    while (ts.credit >= 1 && poolTotal(ts.pool) < t.troops) {
      ts.credit -= 1;
      const ut = pickByRatios(ratios, rng);
      ts.pool[ut] = (ts.pool[ut] ?? 0) + 1;
    }
  }
}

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

function corruptionResistance(g: GameState, h: Prisoner): number {
  const p = BALANCE.prison;
  const total = Object.values(h.stats).reduce((a, b) => a + b, 0);
  return 1 + Math.max(0, total - 40) * p.resistPerStat + ownedCount(g) * p.resistPerTown + allies(g).length * p.resistPerAlly;
}

function prisonTick(g: GameState, meta: MetaState, rng: Rng): void {
  const active = prisoners(g);
  if (!active.length) return;
  const p = BALANCE.prison;
  // 城勤務者の魔力合計が速度と消費効率を上げる。出撃中は数えない。
  const warden = allies(g)
    .filter((h) => h.role === 'castle' && !h.deployment)
    .reduce((s, h) => s + h.stats.magic, 0);
  const total = p.baseSpeed + Math.sqrt(warden) * p.wardenSpeedCoef;
  const efficiency = 1 / (1 + warden * p.wardenEfficiencyCoef);

  active.forEach((h, i) => {
    const resist = corruptionResistance(g, h);
    const share = 1 / (1 + i * p.queueDecay);
    const cost = (h.boost ? p.costBoost : p.costNormal) * resist ** p.resistPow * efficiency * (0.4 + 0.6 * share);
    const paid = Math.min(g.magic, cost);
    g.magic -= paid;
    const fuel = cost > 0 ? paid / cost : 1;
    let speed = (total * share * (h.boost ? p.boostSpeed : 1) / resist) * (0.25 + 0.75 * fuel);
    speed *= 1 + (meta.soul[h.id] ?? 0) * p.soulSpeedPer;
    h.progress += speed * rng.range(0.8, 1.25);
    if (h.progress >= 100) completeCorruption(g, meta, h);
  });
}

function completeCorruption(g: GameState, meta: MetaState, h: Prisoner): void {
  g.prisonQueue = g.prisonQueue.filter((id) => id !== h.id);
  const ally: Ally = {
    id: h.id, kind: 'ally', race: h.race, role: 'castle', locked: false,
    deployment: null, injured: false, returnRole: null,
    level: h.level, exp: h.exp, stats: { ...h.stats },
    maxHp: h.maxHp + BALANCE.corruption.maxHpGain, hp: 0,
  };
  ally.stats[RACES[h.race].stat] += BALANCE.corruption.statGain;
  ally.hp = ally.maxHp;
  g.heroines[h.id] = ally;
  meta.soul[h.id] = (meta.soul[h.id] ?? 0) + 1;
  placeNewAlly(g, ally);
  log(g, `💜 ${heroineDef(h.id).name}が${RACES[h.race].name}して眷属になった！`);
}

function trainingTick(g: GameState, trainingMult: number, rng: Rng): void {
  const tr = allies(g).filter((h) => h.role === 'training' && !h.deployment && !h.injured);
  if (!tr.length) return;
  const t = BALANCE.training;
  const cost = t.cost * tr.length ** t.pow;
  const paid = Math.min(g.magic, cost);
  g.magic -= paid;
  const amount = t.exp * (1 + g.facilities.training * t.perLv) * trainingMult * (paid / cost);
  for (const h of tr) gainExp(g, h, amount, rng);
}
