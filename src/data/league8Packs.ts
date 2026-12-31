import type { RadarProfile } from './radar';
import { toAttributes } from './sofascore';
import { ATTR_KEYS } from '../ui/labels';

export type PackTypeId = 'choice5' | 'triple3' | 'guarantee220';

export type PackDef = {
  id: PackTypeId;
  name: string;
  /** 开包时展示/抽取的候选卡数量 */
  size: number;
  /** 实际拿到手的卡数量；1 表示选一张，等于 size 表示全拿 */
  take: number;
  /** 0 表示不保证；220 表示至少一张卡的总能力 >= 220 */
  guaranteeMinAbility: number;
};

export const PACK_DEFS: Record<PackTypeId, PackDef> = {
  choice5: { id: 'choice5', name: '五选一', size: 5, take: 1, guaranteeMinAbility: 0 },
  triple3: { id: 'triple3', name: '三连包', size: 3, take: 3, guaranteeMinAbility: 0 },
  guarantee220: { id: 'guarantee220', name: '220+ 保证包', size: 5, take: 1, guaranteeMinAbility: 220 },
};

/** 每场结果发什么包。以后加 220+ 保证包时，只需在这里分配来源。 */
export const REWARD_PACKS: Record<'win' | 'draw' | 'loss', PackTypeId[]> = {
  win: ['choice5', 'triple3'],
  draw: ['choice5'],
  loss: ['triple3'],
};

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
