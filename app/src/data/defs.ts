import type { FacilityId, RaceId, Role, StatKey, Stats, UnitType } from '../domain/types';

export const STAT_NAMES: Record<StatKey, string> = {
  might: '武力', magic: '魔力', command: '指揮', skill: '技巧',
};

export const RACES: Record<RaceId, { name: string; stat: StatKey; desc: string; roles: Role[] }> = {
  demon: { name: '悪魔化', stat: 'might', desc: '武力が伸びる。城勤務向き', roles: ['castle'] },
  fox: { name: '妖狐化', stat: 'magic', desc: '魔力が伸びる。城勤務・工作向き', roles: ['castle', 'ops'] },
  vampire: { name: '吸血鬼化', stat: 'command', desc: '指揮が伸びる。内政向き', roles: ['domestic'] },
  slime: { name: 'スライム化', stat: 'skill', desc: '技巧が伸びる。工作・内政向き', roles: ['ops', 'domestic'] },
};

export const ROLES: Record<Role, string> = {
  castle: '城勤務', ops: '工作', domestic: '内政', training: '訓練', rest: '休養',
};

/** 自動配置の対象になる常設配置（訓練・休養は対象外）。 */
export const AUTO_ROLES: Role[] = ['castle', 'ops', 'domestic'];
export const ROLE_STATS: Partial<Record<Role, [StatKey, StatKey]>> = {
  castle: ['might', 'magic'],
  ops: ['skill', 'magic'],
  domestic: ['command', 'skill'],
};

export interface HeroineDef { id: string; name: string; job: string; stats: Stats }
const h = (id: string, name: string, job: string, s: [number, number, number, number]): HeroineDef => ({
  id, name, job, stats: { might: s[0], magic: s[1], command: s[2], skill: s[3] },
});

export const HEROINE_DEFS: HeroineDef[] = [
  h('h1', 'ミリア', '村の剣士', [14, 6, 8, 7]),
  h('h2', 'セラ', '見習い魔法使い', [6, 15, 7, 9]),
  h('h3', 'ルーナ', '弓使い', [12, 8, 7, 13]),
  h('h4', 'カリン', '騎士見習い', [17, 5, 12, 6]),
  h('h5', 'ユフィ', '神官', [8, 17, 11, 8]),
  h('h6', 'ノア', '盗賊', [11, 7, 6, 18]),
  h('h7', 'エリカ', '騎士団長', [22, 9, 19, 10]),
  h('h8', 'フィオ', '宮廷魔術師', [9, 24, 14, 12]),
  h('h9', 'アリア', '聖騎士', [25, 15, 18, 11]),
  h('h10', 'シオン', '暗殺者', [20, 10, 9, 25]),
  h('h11', 'レイナ', '王女騎士', [27, 14, 26, 14]),
  h('h12', 'セレス', '大神官', [16, 30, 22, 15]),
  h('h13', 'ミント', '薬師', [5, 12, 6, 14]),
  h('h14', 'ソラ', '風読み', [10, 10, 8, 15]),
  h('h15', 'ガーネット', '槍使い', [18, 4, 10, 8]),
  h('h16', 'ベル', '鍛冶師', [19, 6, 13, 12]),
  h('h17', 'リリィ', '学園の天才', [7, 22, 12, 16]),
  h('h18', 'ヴァイオレット', '近衛騎士', [24, 10, 20, 12]),
  h('h19', 'ティナ', '見習い狩人', [9, 5, 6, 10]),
  h('h20', 'ハナ', '木こりの娘', [12, 3, 5, 6]),
  h('h21', 'ココ', '羊飼い', [6, 9, 7, 8]),
  h('h22', 'マリン', '渡し守', [10, 6, 9, 9]),
  h('h23', 'ロゼ', '宿場の踊り子', [8, 8, 10, 14]),
  h('h24', 'ネリ', '行商人', [6, 7, 13, 12]),
  h('h25', 'サラ', '港の見張り番', [13, 7, 11, 10]),
  h('h26', 'エマ', '修道女見習い', [6, 14, 9, 8]),
];
export const heroineDef = (id: string): HeroineDef => HEROINE_DEFS.find((d) => d.id === id)!;

export interface TownDef { id: string; name: string; x: number; y: number; troops: number; rank: number; heroines: string[] }
export const TOWN_DEFS: TownDef[] = [
  { id: 't11', name: '枯れ井戸の村', x: 17, y: 30, troops: 15, rank: 0.7, heroines: ['h19'] },
  { id: 't12', name: '木こりの集落', x: 12, y: 85, troops: 22, rank: 0.72, heroines: ['h20'] },
  { id: 't13', name: '羊飼いの丘', x: 36, y: 86, troops: 28, rank: 0.75, heroines: ['h21'] },
  { id: 't1', name: 'ミル村', x: 22, y: 72, troops: 35, rank: 0.8, heroines: ['h1'] },
  { id: 't14', name: '川辺の渡し場', x: 20, y: 52, troops: 42, rank: 0.82, heroines: ['h22'] },
  { id: 't2', name: 'ハーブの町', x: 34, y: 45, troops: 50, rank: 0.85, heroines: ['h2', 'h13'] },
  { id: 't15', name: '街道の宿場町', x: 43, y: 24, troops: 58, rank: 0.87, heroines: ['h23', 'h24'] },
  { id: 't3', name: '風車の町', x: 30, y: 18, troops: 70, rank: 0.9, heroines: ['h3', 'h14'] },
  { id: 't16', name: '港町', x: 58, y: 56, troops: 80, rank: 0.92, heroines: ['h25', 'h26'] },
  { id: 't4', name: '石橋の町', x: 48, y: 66, troops: 95, rank: 0.95, heroines: ['h4', 'h15'] },
  { id: 't5', name: '聖堂都市', x: 52, y: 34, troops: 120, rank: 1.0, heroines: ['h5', 'h6'] },
  { id: 't6', name: '鉄の町', x: 64, y: 80, troops: 150, rank: 1.05, heroines: ['h7', 'h16'] },
  { id: 't7', name: '学園都市', x: 66, y: 14, troops: 180, rank: 1.1, heroines: ['h8', 'h17'] },
  { id: 't8', name: '要塞都市', x: 78, y: 52, troops: 230, rank: 1.15, heroines: ['h9', 'h10'] },
  { id: 't9', name: '王都近郊', x: 88, y: 24, troops: 300, rank: 1.25, heroines: ['h11', 'h18'] },
  { id: 't10', name: '王都', x: 92, y: 72, troops: 380, rank: 1.35, heroines: ['h12'] },
];
export const townDef = (id: string): TownDef => TOWN_DEFS.find((t) => t.id === id)!;

export const UNIT_TYPES: Record<UnitType, { name: string; hp: number; atk: number; def: number; speed: number; color: string }> = {
  goblin: { name: 'ゴブリン', hp: 30, atk: 3, def: 1, speed: 1.7, color: '#7fd6a4' },
  orc: { name: 'オーク', hp: 100, atk: 8, def: 4, speed: 1.15, color: '#3f9e63' },
  ogre: { name: 'オーガ', hp: 220, atk: 14, def: 7, speed: 0.85, color: '#2e7d4f' },
  soldier: { name: '兵士', hp: 30, atk: 3, def: 1, speed: 1.45, color: '#e0a44c' },
  knight: { name: '騎士', hp: 85, atk: 7, def: 5, speed: 1.25, color: '#ef6a7a' },
  paladin: { name: '聖騎士', hp: 180, atk: 12, def: 8, speed: 1.05, color: '#f2c96b' },
};

export const FACILITIES: Record<FacilityId, { name: string; baseCost: number; desc: string }> = {
  workshop: { name: '工房', baseCost: 25, desc: '資材 +0.04/秒' },
  barracks: { name: '兵舎', baseCost: 30, desc: '兵上限+20・生産加速。Lv5でオーク、Lv10でオーガ' },
  manafurnace: { name: '魔力炉', baseCost: 25, desc: '魔力 +0.10/秒' },
  defense: { name: '防衛設備', baseCost: 35, desc: '防衛戦で攻撃+2%・防御+0.4/Lv' },
  infirmary: { name: '診療所', baseCost: 20, desc: '療養の回復速度+30%/Lv' },
  training: { name: '訓練所', baseCost: 30, desc: '訓練の効率+15%/Lv' },
};
/** 内政担当の配分優先順位（固定）。 */
export const FACILITY_PRIORITY: FacilityId[] = ['workshop', 'barracks', 'manafurnace', 'defense', 'infirmary', 'training'];

export const WAVE_PATTERN = [
  { name: '小規模', mult: 0.55, heroines: 1, interval: 170 },
  { name: '小規模', mult: 0.65, heroines: 1, interval: 180 },
  { name: '中規模', mult: 0.95, heroines: 2, interval: 220 },
  { name: '小規模', mult: 0.7, heroines: 1, interval: 170 },
  { name: '中規模', mult: 1.05, heroines: 2, interval: 230 },
  { name: '大規模', mult: 1.55, heroines: 3, interval: 320 },
] as const;
