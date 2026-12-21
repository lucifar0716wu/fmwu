/**
 * 基于引擎 16 项能力（1–20）的位置加权综合评分，满分五星。
 * 只用于展示，不参与任何比赛计算。
 */
import type { Attributes, Role } from '../engine/types';
import { ATTR_KEYS } from './labels';

type W = Partial<Record<keyof Attributes, number>>;

/** 每个位置的关键能力权重；未列出的项用 base 权重 */
const BASE: W = {
  stamina: 1.0,
  workRate: 1.0,
  composure: 0.9,
  anticipation: 0.9,
  firstTouch: 0.9,
  vision: 0.8,
  strength: 0.7,
  pace: 0.7,
};

const BY_ROLE: Record<Role, W> = {
  GK: {
    keeping: 3.0, aerial: 2.2, anticipation: 2.0, composure: 1.8,
    firstTouch: 1.0, vision: 1.0, passing: 1.0,
  },
  DEF: {
    defending: 3.0, aerial: 2.0, strength: 1.8, pace: 1.6,
    anticipation: 1.6, workRate: 1.2,
  },
  MID: {
    passing: 2.4, vision: 2.2, offBall: 1.8, firstTouch: 1.8,
    workRate: 1.6, dribbling: 1.2, defending: 1.0,
  } as W,
  FWD: {
    finishing: 3.0, dribbling: 2.2, offBall: 2.0, pace: 1.8,
    crossing: 1.2, firstTouch: 1.4, aerial: 1.0,
  } as W,
};

/** 按位置加权算出 1–20 的综合能力分 */
export function abilityScore(attr: Attributes, role: Role): number {
  const special = BY_ROLE[role] ?? {};
  let sum = 0;
  let weight = 0;
  for (const k of ATTR_KEYS) {
    const w = (special[k] ?? BASE[k] ?? 0.5) + 0.5; // 所有项保底 0.5，避免完全忽略
    sum += attr[k] * w;
    weight += w;
  }
  return weight > 0 ? sum / weight : 0;
}

/**
 * 加权能力分 → 五星（满分 5），保留一位小数。
 * 用真实数据分布校准：能力分中位≈9.8→约3星，顶级≈15.6→5星。
 */
export function abilityStars(attr: Attributes, role: Role): number {
  const s = 1 + (abilityScore(attr, role) - 5.5) * 0.45;
  return Math.max(1, Math.min(5, Math.round(s * 10) / 10));
}

/** 生成星级字符串：满星★、半星用「半」字、空星☆（半星字符字体支持差，用文字更稳） */
export function starString(stars: number): string {
  const full = Math.floor(stars);
  const half = stars - full >= 0.5;
  return '★'.repeat(full) + (half ? '半' : '') + '☆'.repeat(Math.max(0, 5 - full - (half ? 1 : 0)));
}
