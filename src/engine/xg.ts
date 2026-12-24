import { GOAL_HALF, PITCH_W } from './consts';
import { attackX } from './geom';
import type { MatchState, Side } from './types';

/** 从 (x,y) 看球门两个门柱张开的角度（弧度） */
export function goalAngle(x: number, y: number, gx: number): number {
  const dx = Math.abs(gx - x);
  const a1 = Math.atan2(PITCH_W / 2 - GOAL_HALF - y, dx);
  const a2 = Math.atan2(PITCH_W / 2 + GOAL_HALF - y, dx);
  let a = Math.abs(a2 - a1);
  if (a > Math.PI) a = 2 * Math.PI - a;
  return a;
}

/** 运动战射门的 xG：距离衰减 × 角度系数 × 压力修正 */
export function shotXg(s: MatchState, side: Side, x: number, y: number, pressure: number): number {
  const p = s.p;
  const gx = attackX(s, side);
  const d = Math.hypot(gx - x, PITCH_W / 2 - y);
  const ang = goalAngle(x, y, gx);
  let xg = p.xgFree * Math.exp(-p.xgDecay * Math.max(0, d - 5)) * Math.min(ang / p.xgAngleNorm, p.xgAngleMax);
  xg *= 1 - (1 - p.xgPressured) * Math.max(0, Math.min(1, pressure));
  return xg;
}
