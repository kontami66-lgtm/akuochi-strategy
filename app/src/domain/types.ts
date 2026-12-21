// 状態の正はここで定義する型だけ。導出できる値（担当施設・兵総数など）は保存しない。

export type StatKey = 'might' | 'magic' | 'command' | 'skill';
export type RaceId = 'demon' | 'fox' | 'vampire' | 'slime';
export type Role = 'castle' | 'ops' | 'domestic' | 'training' | 'rest';
export type FacilityId = 'workshop' | 'barracks' | 'manafurnace' | 'defense' | 'infirmary' | 'training';
export type UnitType = 'goblin' | 'orc' | 'ogre' | 'soldier' | 'knight' | 'paladin';
export type Policy = 'capture' | 'normal';

export type Stats = Record<StatKey, number>;

/** 一時的な出先。配置（role）とは別に持ち、終われば配置に戻る。 */
export type Deployment =
  | { type: 'battle'; battleId: string }
  | { type: 'ops'; townId: string; troops: number; timer: number };

interface HeroineBase {
  id: string;
  level: number;
  exp: number;
  stats: Stats;
  hp: number;
  maxHp: number;
}

/** ヒロインの状態は排他的。矛盾した組み合わせは型で作れない。 */
export type Heroine =
  | (HeroineBase & { kind: 'enemy'; townId: string })
  | (HeroineBase & { kind: 'prisoner'; race: RaceId; boost: boolean; progress: number })
  | (HeroineBase & {
      kind: 'ally';
      race: RaceId;
      role: Role;
      /** 手動配置の固定。自動配置で動かさない。 */
      locked: boolean;
      deployment: Deployment | null;
      injured: boolean;
      /** 療養（role='rest'）から戻る先。手動休養では null。 */
      returnRole: Role | null;
    })
  | (HeroineBase & { kind: 'dead' });

export type Ally = Extract<Heroine, { kind: 'ally' }>;
export type Prisoner = Extract<Heroine, { kind: 'prisoner' }>;

export interface TownState {
  owned: boolean;
  /** 潜入度 0..1 */
  work: number;
  pool: Partial<Record<UnitType, number>>;
  credit: number;
}

export interface BattleUnit {
  type: UnitType;
  hp: number;
  maxHp: number;
  /** 出身の町。生存者はここへ戻る。味方は null。 */
  origin: string | null;
  escaped: boolean;
}

/** 戦闘の永続状態。座標などの一時状態（BattleSim）はセーブしない。 */
export interface Battle {
  id: string;
  type: 'invasion' | 'defense';
  townId: string | null;
  policy: Policy;
  allyIds: string[];
  enemyIds: string[];
  /** 療養中で出撃しなかった敵ヒロイン。町制圧時に確保判定する。 */
  restingIds: string[];
  allyUnits: BattleUnit[];
  enemyUnits: BattleUnit[];
  allyMax: number;
  enemyMax: number;
  /** 開戦時の戦力（残存率の分母）。 */
  str0: [number, number] | null;
  breakE: number;
  time: number;
  retreating: 'ally' | 'enemy' | null;
  done: boolean;
  log: string[];
}

export interface GameState {
  version: 1;
  time: number;
  magic: number;
  material: number;
  troopPool: Partial<Record<UnitType, number>>;
  troopCredit: number;
  demonHp: number;
  towns: Record<string, TownState>;
  heroines: Record<string, Heroine>;
  prisonQueue: string[];
  facilities: Record<FacilityId, number>;
  battles: Battle[];
  lastBattleLog: string[];
  raidTimer: number;
  raidCount: number;
  defensePolicy: Policy;
  events: string[];
  over: boolean;
  clear: boolean;
}

/** 周回をまたぐ状態。 */
export interface MetaState {
  version: 1;
  loop: number;
  alloc: { hp: number; cap: number; troops: number; magic: number };
  soul: Record<string, number>;
  best: number;
}
