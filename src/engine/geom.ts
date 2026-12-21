import { BOX_DEPTH, BOX_HALF_W, PITCH_L, PITCH_W } from './consts';
import type { MatchState, Player, Side } from './types';

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const dist = (ax: number, ay: number, bx: number, by: number): number => Math.hypot(ax - bx, ay - by);
export const pdist = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.hypot(a.x - b.x, a.y - b.y);
export const opp = (side: Side): Side => (side === 0 ? 1 : 0);

/** 点 (px,py) 到线段 (ax,ay)-(bx,by) 的距离，以及投影参数 t∈[0,1] */
export function segDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { d: number; t: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 1e-9 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = clamp(t, 0, 1);
  return { d: Math.hypot(px - (ax + dx * t), py - (ay + dy * t)), t };
}

/** 队伍局部坐标（u: 自家球门→对方球门 0..105，w: 0..68）→ 世界坐标 */
export function toWorld(s: MatchState, side: Side, u: number, w: number): [number, number] {
  return s.dir[side] > 0 ? [u, w] : [PITCH_L - u, PITCH_W - w];
}

/** 世界坐标 → 队伍局部坐标 */
export function toLocal(s: MatchState, side: Side, x: number, y: number): [number, number] {
  return s.dir[side] > 0 ? [x, y] : [PITCH_L - x, PITCH_W - y];
}

/** 进攻目标球门的 x */
export const attackX = (s: MatchState, side: Side): number => (s.dir[side] > 0 ? PITCH_L : 0);
/** 自家球门的 x */
export const ownX = (s: MatchState, side: Side): number => (s.dir[side] > 0 ? 0 : PITCH_L);

export function nearestOpp(
  s: MatchState,
  side: Side,
  x: number,
  y: number,
  excludeGK: boolean,
): { p: Player; d: number } | null {
  let best: Player | null = null;
  let bd = 1e9;
  for (const o of s.players) {
    if (o.side === side || !o.onPitch) continue;
    if (excludeGK && o.role === 'GK') continue;
    const d = dist(o.x, o.y, x, y);
    if (d < bd) {
      bd = d;
      best = o;
    }
  }
  return best ? { p: best, d: bd } : null;
}

export function closestMate(
  s: MatchState,
  side: Side,
  x: number,
  y: number,
  exceptId: number,
  noGK: boolean,
): { p: Player; d: number } | null {
  let best: Player | null = null;
  let bd = 1e9;
  for (const o of s.players) {
    if (o.side !== side || !o.onPitch || o.id === exceptId) continue;
    if (noGK && o.role === 'GK') continue;
    const d = dist(o.x, o.y, x, y);
    if (d < bd) {
      bd = d;
      best = o;
    }
  }
  return best ? { p: best, d: bd } : null;
}

export const outOfPlay = (x: number, y: number): boolean => x < 0 || x > PITCH_L || y < 0 || y > PITCH_W;

/** (x,y) 是否在以 gx 为底线的禁区内 */
export const inBox = (x: number, y: number, gx: number): boolean =>
  Math.abs(gx - x) <= BOX_DEPTH && Math.abs(y - PITCH_W / 2) <= BOX_HALF_W;
