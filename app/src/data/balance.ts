// バランス数値はここに集約する。出発点は試作v4.11の値。
export const BALANCE = {
  start: { magic: 60, material: 40, troops: 80 },
  demon: { hp: 120, hpPerAlloc: 25, atk: 14, def: 6, healOnDefenseWin: 0.3 },
  troopCap: { base: 90, perTown: 25, perBarracksLv: 20, perAlloc: 15 },
  income: {
    magicBase: 0.35, magicPerTown: 0.12, magicPerFurnaceLv: 0.1, magicPerAlloc: 0.15,
    materialBase: 0.18, materialPerTown: 0.07, materialPerWorkshopLv: 0.04,
  },
  troopRegen: { base: 0.0035, perBarracksLv: 0.00035, perTown: 0.0002 },
  townRegen: { base: 0.0025, perRank: 0.001, workSlowdown: 0.5 },
  facility: { maxLv: 10, costGrowth: 1.55, boostCoef: 0.015, boostDecay: 0.85 },
  training: { exp: 0.48, cost: 0.5, pow: 1.5, perLv: 0.15 },
  exp: { perTickAlly: 0.12, perTickBattle: 0.6, needPerLv: 30, otherStatChance: 0.3 },
  heal: { restRatio: 0.02, perInfirmaryLv: 0.3, naturalRatio: 0.0004, enemyRatio: 0.002 },
  rest: { enterBelow: 0.75, returnAt: 0.9, returnAtRaidSoon: 0.8, raidSoonSec: 45 },
  prison: {
    baseSpeed: 0.55, wardenSpeedCoef: 0.18, wardenEfficiencyCoef: 0.015,
    queueDecay: 0.7, boostSpeed: 3.5, costNormal: 0.25, costBoost: 1.5,
    resistPerStat: 0.012, resistPerTown: 0.04, resistPerAlly: 0.03, resistPow: 1.6,
    soulSpeedPer: 0.25,
  },
  corruption: { statGain: 4, maxHpGain: 10 },
  // 撤退判断：士気スコア M = 残存率 × min(1.5, 敵戦力/味方戦力) が
  // 決意ラインを下回ると、その不足分に比例して崩壊が進む（なめらかな蓄積）。
  // 攻め側（魔王城防衛の討伐軍）はラインが高く早めに退き、
  // 守り側（侵攻される町）はラインが低く粘る。
  retreat: {
    attackerResolve: 0.48, defenderResolve: 0.32,
    accumulate: 3, decay: 0.5, breakAt: 2, lossGate: 0.2,
  },
  capture: {
    base: 0.28, policyBonus: 0.18, majorityMax: 0.18, workCoef: 0.12,
    soulCoef: 0.05, allocCoef: 0.03, enemySkillCoef: 0.006, min: 0.05, max: 0.95,
    techniqueMain: 0.009, techniqueSub: 0.0035, techniqueMax: 0.3,
    // 味方＋捕虜が少ない序盤は捕縛率に下限がかかる（0人で100%、1人ごとに25pt下がる）
    rosterFloorStep: 0.25,
  },
  allyDeathChance: 0.12,
  // 敵ヒロインは町の進行度でレベルが決まり、能力値が伸びる。
  // 序盤はゴブリンでも削れる硬さにし、後半ほど硬くなる。
  heroine: {
    hpBase: 30, hpPerMight: 1.5, hpPerLevel: 1.5,
    statGrowthPerLevel: 0.05, levelPerTown: 1.2,
    mobDamageScale: 0.42, // 雑兵→ヒロインのダメージ倍率
    mobTargetPreference: 0.8, // 味方雑兵が敵ヒロインを狙う優先度（小さいほど優先）
    enemyFleeHpRatio: 0.3, // 敵ヒロインが単独で離脱し始めるHP割合
    enemyFleeStartRatio: 0.85, // 開戦時HPに対する割合も下回ったら離脱
    heroineFleeSpeed: 1.24, // 逃げるヒロインの速度倍率（追う雑兵より少し速い）
  },
  raid: { firstAt: 200 },
  soulWeakenPer: 0.05,
  soulWeakenMin: 0.5,
} as const;
