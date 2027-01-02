/**
 * 单机生涯：比赛结束后的结果暂存。
 *
 * 生涯页在开赛时会被比赛画面卸载，所以不能依赖页面内的轮询去记录结果；
 * 比赛引擎结束时把结果写到 localStorage，玩家回到生涯页时再统一结算
 * （模拟本轮其他比赛、写赛果、伤病、评分、推进轮次）。
 */
import type { CareerMatchOutcome } from './careerMatch';

export type PendingCareerResult = {
  saveId: string;
  home: string;
  away: string;
  homeGoals: number;
  awayGoals: number;
  outcome: CareerMatchOutcome;
  /** 本场射门/射正/xG，用于赛后日志与复盘 */
  stats?: {
    home: { shots: number; onTarget: number; xg: number };
    away: { shots: number; onTarget: number; xg: number };
  };
  at: string;
};

const KEY = 'fm-career-pending-v1';

export function savePendingCareerResult(result: PendingCareerResult): void {
  try { localStorage.setItem(KEY, JSON.stringify(result)); } catch { /* 存满时忽略 */ }
}

export function loadPendingCareerResult(): PendingCareerResult | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingCareerResult;
    if (!parsed || !parsed.home || !parsed.away || !parsed.outcome) return null;
    return parsed;
  } catch { return null; }
}

export function clearPendingCareerResult(): void {
  try { localStorage.removeItem(KEY); } catch { /* 忽略 */ }
}
