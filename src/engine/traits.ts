import type { Attributes, Role, TraitId } from './types';

export const TRAIT_LABEL: Record<TraitId, string> = {
  longShot: '远射',
  dribbler: '盘带',
  cutInside: '内切',
  lateRun: '后插上',
  presser: '逼抢',
  setPiece: '定位球',
  aerialThreat: '制空',
  targetMan: '支点',
};

export const TRAIT_HINT: Record<TraitId, string> = {
  longShot: '更愿意在禁区外起脚远射',
  dribbler: '更愿意自己带球推进',
  cutInside: '带球时倾向于从边路向内切',
  lateRun: '球队进攻时更常前插到禁区',
  presser: '无球时更积极地逼抢',
  setPiece: '更常主罚定位球，任意球质量更高',
  aerialThreat: '争顶和角球抢点更有威胁',
  targetMan: '回撤到球前接应，做支点',
};

const avg = (a: number, b: number, c: number): number => (a + b + c) / 3;

/** 有些特质比较稀缺，单独放宽/收紧门槛 */
const THRESHOLD: Partial<Record<TraitId, number>> = {
  lateRun: 11.4,
  targetMan: 10.8,
};

/**
 * 根据球员属性推导习惯。数据层没有现成的 FM 特质，
 * 所以这里用「属性 + 位置」做低风险估算，每个球员最多 2 个。
 */
export function deriveTraits(attr: Attributes, role: Role): TraitId[] {
  if (role === 'GK') return [];
  const scores: [TraitId, number][] = [];
  const add = (id: TraitId, score: number, roles: Role[]): void => {
    if (roles.includes(role)) scores.push([id, score]);
  };

  add('dribbler', avg(attr.dribbling, attr.firstTouch, attr.offBall), ['DEF', 'MID', 'FWD']);
  add('longShot', avg(attr.finishing, attr.vision, attr.composure), ['MID', 'FWD']);
  add('cutInside', avg(attr.dribbling, attr.finishing, attr.offBall), ['MID', 'FWD']);
  add('lateRun', avg(attr.offBall, attr.workRate, attr.composure), ['MID']);
  add('presser', avg(attr.workRate, attr.defending, attr.anticipation), ['DEF', 'MID']);
  add('setPiece', avg(attr.passing, attr.composure, attr.vision), ['MID', 'FWD']);
  add('aerialThreat', avg(attr.aerial, attr.strength, attr.offBall), ['DEF', 'FWD']);
  add('targetMan', avg(attr.strength, attr.aerial, attr.firstTouch), ['FWD']);

  return scores
    .filter(([id, score]) => score >= (THRESHOLD[id] ?? 12.2))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([id]) => id);
}
