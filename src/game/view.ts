import type { MatchState } from '../engine/types';

/** A snapshot of the participants and the time remaining, without retaining
 * the mutable flight. Replays must keep their own cue even after a substitution. */
export interface AerialCue {
  runner: number;
  marker: number;
  keeper: number;
  x: number;
  y: number;
  seconds: number;
}

export function aerialCue(s: MatchState): AerialCue | undefined {
  const flight = s.ball.flight;
  if (s.phase !== 'play' || s.ball.mode !== 'flight' || flight?.action !== 'header' || !flight.duel) return;
  const seconds = flight.t0 + flight.T - s.t;
  if (seconds < 0 || seconds > 1.25) return;
  const {runner, marker} = flight.duel;
  const crossingSide = s.players[flight.from].side;
  const keeper = s.players.find(p => p.onPitch && p.side !== crossingSide && p.role === 'GK' &&
    Math.hypot(p.tx - flight.x1, p.ty - flight.y1) < .05 && p.stun <= s.t && p.noBallUntil <= s.t);
  return {runner, marker, keeper:keeper?.id ?? -1, x:flight.x1, y:flight.y1, seconds};
}

/**
 * 渲染插值缓冲。
 *
 * 引擎固定 0.1 s 一步，渲染 60 fps：每走一步引擎之前 markPrev()，走完之后 commit(s)，
 * 画的时候用「距离上一步过了多久 / TICK」在两步之间插值（画面比引擎状态晚不到一步）。
 * 瞬移（开球摆位、换人上场、定位球）不插值。
 */
export const view = {
  n: 0,
  ready: false,
  /** 当前步的位置 */
  x: new Float32Array(0),
  y: new Float32Array(0),
  /** 上一步的位置 */
  px: new Float32Array(0),
  py: new Float32Array(0),
  angle: new Float32Array(0),
  previousAngle: new Float32Array(0),
  /** 上一步时是否在场上（没上过场的球员上一帧位置是脏的，不拿来插值） */
  on: new Uint8Array(0),
  bx: 0,
  by: 0,
  bz: 0,
  bpx: 0,
  bpy: 0,
  bpz: 0,
};

function alloc(n: number): void {
  view.n = n;
  view.x = new Float32Array(n);
  view.y = new Float32Array(n);
  view.px = new Float32Array(n);
  view.py = new Float32Array(n);
  view.angle = new Float32Array(n);
  view.previousAngle = new Float32Array(n);
  view.on = new Uint8Array(n);
}

function ensure(s: MatchState): void {
  if (view.n !== s.players.length) alloc(s.players.length);
}

/** 只做显示插值。低速时保留最后朝向，运动时沿短弧转身。 */
export function facingAngle(vx: number, vy: number, previous: number): number {
  return vx * vx + vy * vy > .16 ? Math.atan2(vy, vx) : previous;
}

export function turnAngle(a: number, b: number, fraction: number): number {
  const delta = b - a;
  return a + Math.atan2(Math.sin(delta), Math.cos(delta)) * fraction;
}

/** 换了一场比赛：丢掉旧缓冲 */
export function reset(s: MatchState): void {
  view.n = -1;
  view.ready = false;
  resync(s);
}

/** 引擎要求硬切（开球摆位等）或一次跳过了很多步：上一步 = 当前步，不插值 */
export function resync(s: MatchState): void {
  ensure(s);
  const players = s.players;
  const { x, y, px, py, on } = view;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    x[i] = px[i] = p.x;
    y[i] = py[i] = p.y;
    view.angle[i] = view.previousAngle[i] = facingAngle(p.vx, p.vy, s.dir[p.side] > 0 ? 0 : Math.PI);
    on[i] = p.onPitch && !p.sentOff ? 1 : 0;
  }
  const b = s.ball;
  view.bx = view.bpx = b.x;
  view.by = view.bpy = b.y;
  view.bz = view.bpz = b.z;
  view.ready = true;
}

/** 走引擎之前调用：当前步 → 上一步 */
export function markPrev(): void {
  view.px.set(view.x);
  view.py.set(view.y);
  view.previousAngle.set(view.angle);
  view.bpx = view.bx;
  view.bpy = view.by;
  view.bpz = view.bz;
}

/** 引擎走完一步之后调用：记下这一步的位置；瞬移的球员不插值 */
export function commit(s: MatchState): void {
  ensure(s);
  const players = s.players;
  const { x, y, px, py, on } = view;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const vis = p.onPitch && !p.sentOff ? 1 : 0;
    const jump = Math.abs(p.x - x[i]) + Math.abs(p.y - y[i]) > 2.5;
    x[i] = p.x;
    y[i] = p.y;
    view.angle[i] = facingAngle(p.vx, p.vy, view.previousAngle[i]);
    if (jump || !on[i] || !vis) {
      view.angle[i] = view.previousAngle[i] = facingAngle(p.vx, p.vy, s.dir[p.side] > 0 ? 0 : Math.PI);
      px[i] = p.x;
      py[i] = p.y;
    }
    on[i] = vis;
  }
  const b = s.ball;
  const bjump = Math.abs(b.x - view.bx) + Math.abs(b.y - view.by) > 6;
  view.bx = b.x;
  view.by = b.y;
  view.bz = b.z;
  if (bjump) {
    view.bpx = b.x;
    view.bpy = b.y;
    view.bpz = b.z;
  }
}
