import { CENTER_X, CENTER_Y, CIRCLE_R, PITCH_L } from './consts';
import { emit } from './events';
import { attackX, dist, opp, toLocal, toWorld } from './geom';
import { bestPass, launchPass } from './actions';
import { clearIntents, kickBall, setIntent } from './ball';
import { shoot } from './resolve';
import { tacMods } from './tactics';
import { designatedTaker } from './instructions';
import type { MatchState } from './types';

/** 把双方摆回各自半场，准备开球 */
export function setupKickoff(s: MatchState): void {
  const side = s.nextKickoff;
  const other = opp(side);
  s.lostAt = [-100, -100];
  s.counterUntil = [0, 0]; // 开球后不继承上一次球权的反击窗口
  clearIntents(s);
  const kickers = s.players
    .filter((q) => q.side === side && q.onPitch && q.role !== 'GK')
    .sort((a, b) => b.slotU - a.slotU || Math.abs(a.slotW-CENTER_Y) - Math.abs(b.slotW-CENTER_Y));
  // 极端情况（被罚下太多）兜底：随便找个还在场上的人开球
  const taker = kickers[0] ?? s.players.find((q) => q.side === side && q.onPitch) ?? null;
  const mate = kickers[1] ?? null;
  if (!taker) {
    // 一方没人了，比赛直接结束
    s.phase = 'full';
    s.done = true;
    emit(s, 'full', side, -1, '全场结束');
    return;
  }

  for (const pl of s.players) {
    if (!pl.onPitch) continue;
    pl.vx = 0;
    pl.vy = 0;
    pl.tx = pl.x;
    pl.ty = pl.y;
    pl.stun = 0;
    if (pl.role === 'GK') {
      [pl.x, pl.y] = toWorld(s, pl.side, 5, CENTER_Y);
      continue;
    }
    let u = Math.min(pl.slotU * 0.9, 49);
    let w = CENTER_Y + (pl.slotW - CENTER_Y) * 0.92;
    if (pl.side === other) u = Math.min(u, CENTER_X - CIRCLE_R - 0.5);
    if (pl.id === taker.id) {
      u = CENTER_X - 0.4;
      w = CENTER_Y - 0.3;
    } else if (mate && pl.id === mate.id) {
      u = CENTER_X - 2.5;
      w = CENTER_Y + 3.5;
    } else if (pl.side === side && u > CENTER_X - 1) {
      u = CENTER_X - 1;
    }
    [pl.x, pl.y] = toWorld(s, pl.side, u, w);
  }

  const b = s.ball;
  b.x = CENTER_X;
  b.y = CENTER_Y;
  b.z = 0;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.mode = 'dead';
  b.owner = -1;
  b.flight = null;
  s.restart = { type: 'kickoff', side, x: CENTER_X, y: CENTER_Y, taker: taker.id, at: s.t + s.p.kickoffPause };
  s.phase = 'dead';
  s.possSide = side;
  s.chainPasses = 0;
  s.presser = -1;
  s.cover = -1;
  s.cut = true;
  emit(s, 'kickoff', side, taker.id, '开球');
}

function crossIntoBox(
  s: MatchState,
  taker: { id: number; side: 0 | 1; x: number; y: number; st: { passes: number; passMetres: number } },
  corner: boolean,
): void {
  const rng = s.rng;
  const side = taker.side;
  let localU = PITCH_L - rng.range(5.5, 11);
  let localW = CENTER_Y + rng.range(-6, 6);
  if (corner) {
    const routine = s.setPieces[side].cornerRoutine;
    const [, ballW] = toLocal(s, side, taker.x, taker.y);
    const sign = ballW < CENTER_Y ? -1 : 1;
    if (routine === 'near') {
      localU = PITCH_L - rng.range(4.8, 6.8);
      localW = CENTER_Y + sign * rng.range(4.2, 6.4);
    } else if (routine === 'far') {
      localU = PITCH_L - rng.range(5.0, 7.2);
      localW = CENTER_Y - sign * rng.range(4.8, 7.0);
    } else if (routine === 'spot') {
      localU = PITCH_L - rng.range(9.5, 12.0);
      localW = CENTER_Y + rng.range(-2.0, 2.0);
    }
  }
  const [tx, ty] = toWorld(s, side, localU, localW);
  let actor = -1;
  let bd = 1e9;
  for (const q of s.players) {
    if (q.side !== side || !q.onPitch || q.role === 'GK' || q.id === taker.id) continue;
    const d = dist(q.x, q.y, tx, ty);
    if (d < bd) {
      bd = d;
      actor = q.id;
    }
  }
  const d = dist(taker.x, taker.y, tx, ty);
  s.stats[side].passMetres += d;
  taker.st.passMetres += d;
  taker.st.passes++;
  s.stats[side].passes++;
  s.ball.lastTouchSide = side;
  s.ball.lastTouchPlayer = taker.id;
  kickBall(s, tx, ty, 2.1, Math.max(1.3, d / 15), {
    kind: 'air',
    action: 'header',
    actor,
    passKind: 'cross',
    from: taker.id,
    to: actor,
    corner,
  });
  if (actor >= 0) setIntent(s, s.players[actor], 'receive', tx, ty, 3);
}

/** 死球结束，主罚人把球踢出去 */
export function executeRestart(s: MatchState): void {
  const r = s.restart;
  if (!r) return;
  s.restart = null;
  s.phase = 'play';
  const p = s.p;
  const rng = s.rng;
  const side = r.side;
  let taker = s.players[r.taker];
  // 死球等待期主罚人可能被换下/罚下：优先改用玩家指定且仍合法的定位球主罚人
  if (!taker || !taker.onPitch || taker.sentOff) {
    const designated = r.type === 'penalty' || r.type === 'corner' || r.type === 'freekick'
      ? s.players[designatedTaker(s, side, r.type)]
      : undefined;
    if (designated && designated.onPitch && !designated.sentOff) taker = designated;
  }
  if (!taker || !taker.onPitch || taker.sentOff) {
    const replacement =
      s.players.find((q) => q.side === side && q.onPitch && q.role !== 'GK' && q.stun <= s.t) ??
      s.players.find((q) => q.side === side && q.onPitch);
    if (!replacement) return; // 全队无人可用，交由上层兜底
    taker = replacement;
    r.taker = replacement.id;
  }
  const b = s.ball;
  taker.x = r.x;
  taker.y = r.y;
  taker.vx = 0;
  taker.vy = 0;
  b.x = r.x;
  b.y = r.y;
  b.z = 0;
  b.mode = 'held';
  b.owner = taker.id;
  b.lastTouchSide = side;
  b.lastTouchPlayer = taker.id;
  s.possSide = side;
  s.chainPasses = 0;
  s.lastPassFrom = -1;
  s.lastPassTo = -1;
  s.lastPassT = -100;
  s.decideAt = s.t + 0.5;

  const gx = attackX(s, side);
  const dGoal = dist(r.x, r.y, gx, CENTER_Y);
  const [ru, rw] = toLocal(s, side, r.x, r.y);

  for (const pl of s.players) {
    if (pl.intentKind === 'box' || pl.intentKind === 'wall') pl.intentUntil = s.t + (r.type === 'penalty' ? 0.1 : 1.5);
  }
  if (r.type === 'penalty') {
    shoot(s, taker, 'penalty');
    return;
  }
  if (r.type === 'corner') {
    if (s.setPieces[side].cornerRoutine === 'short') {
      const ch = bestPass(s, taker, 99, 24, 2, true);
      if (ch && ch.m.role !== 'GK') {
        launchPass(s, taker, ch);
        return;
      }
    }
    crossIntoBox(s, taker, true);
    return;
  }
  if (r.type === 'freekick') {
    if (dGoal < 30 && Math.abs(rw - CENTER_Y) < 22 && rng.chance(p.fkShoot)) {
      shoot(s, taker, 'freekick');
      return;
    }
    if (ru > 70 && rng.chance(p.fkCross)) {
      crossIntoBox(s, taker, false);
      return;
    }
  }
  // 球门球分配：有时直接找中前场的长传，有时交给后卫短传组织
  if (r.type === 'goalkick' && taker.role === 'GK' && rng.chance(tacMods(s, side).gkLongRate)) {
    const mates = s.players.filter(
      (q) => q.side === side && q.onPitch && q.id !== taker.id && q.role !== 'GK' && s.t >= q.stun,
    );
    const advanced = mates.filter((q) => q.role === 'FWD' || q.role === 'MID');
    const outlets = (advanced.length ? advanced : mates).slice().sort(
      (a, b) => toLocal(s, side, b.x, b.y)[0] - toLocal(s, side, a.x, a.y)[0],
    );
    if (outlets.length) {
      launchPass(s, taker, { m: outlets[0], score: 0, prob: 1, off: false, lofted: true, cross: false });
      return;
    }
  }
  const throwIn = r.type === 'throwin';
  const ch = bestPass(s, taker, 99, throwIn ? 24 : 55, throwIn ? 4 : 5, throwIn || r.type === 'goalkick');
  // 界外球、球门球直接发出的球不存在越位
  if (ch && (throwIn || r.type === 'goalkick')) ch.off = false;
  if (ch) {
    launchPass(s, taker, ch, throwIn);
    return;
  }
  // 兜底：传给最近的无球队友
  let mate = null;
  let bd = 1e9;
  for (const q of s.players) {
    if (q.side !== side || !q.onPitch || q.id === taker.id) continue;
    const d = dist(q.x, q.y, taker.x, taker.y);
    if (d < bd) {
      bd = d;
      mate = q;
    }
  }
  if (mate) {
    launchPass(s, taker, { m: mate, score: 0, prob: 1, off: false, lofted: bd > 28, cross: false }, throwIn);
  }
}
