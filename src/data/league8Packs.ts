import type { RadarProfile } from './radar';
import { toAttributes } from './sofascore';
import { ATTR_KEYS } from '../ui/labels';

export type PackTypeId =
  | 'choice5' | 'triple3' | 'single'
  | 'epl' | 'laliga' | 'seriea' | 'bundesliga' | 'ligue1' | 'icon'
  | 'epl185' | 'epl200' | 'laliga185' | 'laliga200'
  | 'seriea185' | 'bundesliga185' | 'ligue1_175'
  | 'icon220' | 'icon230' | 'icon220three'
  | 'strong';

export type PackDef = {
  id: PackTypeId;
  name: string;
  /** 开包时展示/抽取的候选卡数量 */
  size: number;
  /** 实际拿到手的卡数量；1 表示选一张，等于 size 表示全拿 */
  take: number;
  /** 0 表示不保证；220 表示至少一张卡的总能力 >= 220 */
  guaranteeMinAbility: number;
  /** 限定联赛（EPL/LALIGA/SERIEA/BUNDESLIGA/LIGUE1/ICON） */
  league?: string;
  /** 限定来源（fc27-icon / fc27-hero） */
  source?: string;
  /** 可选：按档位覆盖权重，用于败者强援包 */
  weights?: Record<string, number>;
};

export const PACK_DEFS: Record<PackTypeId, PackDef> = {
  choice5: { id: 'choice5', name: '五选一', size: 5, take: 1, guaranteeMinAbility: 0 },
  triple3: { id: 'triple3', name: '三连包', size: 3, take: 3, guaranteeMinAbility: 0 },
  single: { id: 'single', name: '待处理单卡包', size: 1, take: 1, guaranteeMinAbility: 0 },
  epl: { id: 'epl', name: '英超包', size: 5, take: 1, guaranteeMinAbility: 0, league: 'EPL' },
  laliga: { id: 'laliga', name: '西甲包', size: 5, take: 1, guaranteeMinAbility: 0, league: 'LALIGA' },
  seriea: { id: 'seriea', name: '意甲包', size: 5, take: 1, guaranteeMinAbility: 0, league: 'SERIEA' },
  bundesliga: { id: 'bundesliga', name: '德甲包', size: 5, take: 1, guaranteeMinAbility: 0, league: 'BUNDESLIGA' },
  ligue1: { id: 'ligue1', name: '法甲包', size: 5, take: 1, guaranteeMinAbility: 0, league: 'LIGUE1' },
  icon: { id: 'icon', name: '传奇英雄包', size: 5, take: 1, guaranteeMinAbility: 0, league: 'ICON' },
  epl185: { id: 'epl185', name: '英超185+保证包', size: 5, take: 1, guaranteeMinAbility: 185, league: 'EPL' },
  epl200: { id: 'epl200', name: '英超200+保证包', size: 5, take: 1, guaranteeMinAbility: 200, league: 'EPL' },
  laliga185: { id: 'laliga185', name: '西甲185+保证包', size: 5, take: 1, guaranteeMinAbility: 185, league: 'LALIGA' },
  laliga200: { id: 'laliga200', name: '西甲200+保证包', size: 5, take: 1, guaranteeMinAbility: 200, league: 'LALIGA' },
  seriea185: { id: 'seriea185', name: '意甲185+保证包', size: 5, take: 1, guaranteeMinAbility: 185, league: 'SERIEA' },
  bundesliga185: { id: 'bundesliga185', name: '德甲185+保证包', size: 5, take: 1, guaranteeMinAbility: 185, league: 'BUNDESLIGA' },
  icon220: { id: 'icon220', name: '传奇220+保证包', size: 5, take: 1, guaranteeMinAbility: 220, league: 'ICON' },
  icon230: { id: 'icon230', name: '传奇230+保证包', size: 5, take: 1, guaranteeMinAbility: 230, league: 'ICON' },
  ligue1_175: { id: 'ligue1_175', name: '法甲175+保证包', size: 5, take: 1, guaranteeMinAbility: 175, league: 'LIGUE1' },
  icon220three: { id: 'icon220three', name: '传奇220+保证包（三选一）', size: 3, take: 1, guaranteeMinAbility: 220, league: 'ICON' },
  strong: {
    id: 'strong', name: '败者强援包', size: 5, take: 1, guaranteeMinAbility: 0,
    weights: { S: 0.012, A: 0.06, B: 0.12, C: 0.21, D: 0.25, E: 0.348 },
  },
};

/** 1、2 轮已补发普通包；第 3 轮起改为当轮联赛主题包。 */
export const REWARD_PACKS: Record<'win' | 'draw' | 'loss', PackTypeId[]> = {
  win: ['choice5', 'triple3'],
  draw: ['choice5'],
  loss: ['strong', 'triple3'],
};

export const ROUND_THEME_PACKS: Record<number, PackTypeId> = {
  3: 'epl', 4: 'laliga', 5: 'seriea', 6: 'bundesliga', 7: 'ligue1',
  8: 'epl', 9: 'laliga', 10: 'seriea', 11: 'bundesliga', 12: 'ligue1',
  13: 'epl', 14: 'laliga',
};

export function rewardPacksForRound(round: number, result: 'win' | 'draw' | 'loss'): PackTypeId[] {
  if (round <= 2) return REWARD_PACKS[result];
  const theme = ROUND_THEME_PACKS[round] ?? 'epl';
  return result === 'win' ? [theme, 'triple3'] : result === 'draw' ? [theme] : ['strong', 'triple3'];
}

export type PackTier = {
  id: string;
  label: string;
  min: number;
  max: number;
  /** 单张卡进入该档位的权重 */
  weight: number;
};

/** 总能力 = 五项属性之和；230+ 只有 14 人，220+ 共 68 人。 */
export const PACK_TIERS: PackTier[] = [
  { id: 'S', label: '230+', min: 230, max: 999, weight: 0.005 },
  { id: 'A', label: '220-229', min: 220, max: 229.999, weight: 0.025 },
  { id: 'B', label: '210-219', min: 210, max: 219.999, weight: 0.07 },
  { id: 'C', label: '200-209', min: 200, max: 209.999, weight: 0.15 },
  { id: 'D', label: '190-199', min: 190, max: 199.999, weight: 0.2 },
  { id: 'E', label: '190 以下', min: -Infinity, max: 189.999, weight: 0.55 },
];

export function packAbility(p: RadarProfile): number {
  return ATTR_KEYS.reduce((sum, key) => sum + toAttributes(p)[key], 0);
}

export type PackOption = {
  playerId: string;
  priceEur: number;
  ability: number;
  tier: string;
};

export type PackRow = {
  id: number;
  teamId: string;
  packType: PackTypeId;
  options: PackOption[];
  status: 'pending' | 'opened';
  sourceFixtureId: number | null;
  sourceResult: string | null;
  createdAt: string;
  openedAt: string | null;
  pickIndex: number | null;
};
