import { HALF_SEC, TICK } from './consts';
import { emit } from './events';
import { attackX, dist } from './geom';
import { updateCarrier } from './actions';
import { updateAI } from './ai';
import { updateBall } from './ball';
import { updateDuels } from './duels';
import { updateMovement } from './movement';
import { syncPhase } from './phases';
import { awardPendingOffside } from './resolve';
import { executeRestart, setupKickoff } from './setpieces';
import { clampTactics } from './tactics';
import type { MatchState, Player, Side, Tactics } from './types';

export { createMatch } from './state';
export { substitute } from './substitute';
export { DEFAULT_PARAMS } from './params';
export { RNG } from './rng';
export { demoTeams, makeTeam } from './teams';
export { flightPos } from './ball';
export { FORMATIONS, ROLE_IDX } from './formations';
export { setFormation, swapPositions, setPlayerZone, resetPlayerZone, resetAllZones, setTacticRole, lineupOf, benchOf, unavailableOf, FORMATION_NAMES } from './squad';
export { setDualFormation, hasDualFormation, syncPhase } from './phases';
export { clampTactics, DEFAULT_TACTICS, MENTALITY_LABELS, TRANSITION_LABELS, DEF_TRANSITION_LABELS, CROSS_LABELS, SHOT_LABELS, DRIBBLE_LABELS, GK_LABELS, TRAP_LABELS, DEF_LINE_LABELS, PASS_STYLE_LABELS, CHANNEL_LABELS, PATIENCE_LABELS, OVERLAP_LABELS } from './tactics';
export type { Slot } from './formations';
export type { TacMods } from './tactics';

export function startMatch(s: MatchState): void {
  s.nextKickoff = s.firstKick;
  setupKickoff(s);
}

function endHalf(s: MatchState): void {
  const b = s.ball;
  s.offsidePending = null;
  b.mode = 'dead';
  b.owner = -1;
  b.flight = null;
  s.restart = null;
  if (s.half === 1) {
    s.phase = 'half';
    s.phaseUntil = s.t + s.p.halfPause;
    emit(s, 'half', s.possSide, -1, '半场结束');
  } else {
    s.phase = 'full';
    s.done = true;
    emit(s, 'full', s.possSide, -1, '全场结束');
  }
}

function startSecondHalf(s: MatchState): void {
  s.half = 2;
  s.counterUntil = [0, 0];
  s.dir = [-s.dir[0], -s.dir[1]];
  s.halfStartT = s.t;
  s.clock = HALF_SEC;
  s.halfEndClock = 2 * HALF_SEC + s.added[1] * 60;
  s.nextKickoff = s.firstKick === 0 ? 1 : 0;
  setupKickoff(s);
}

function tick(s: MatchState): void {
  if (s.done) return;
  s.t += TICK;
  if (s.phase !== 'half' && s.phase !== 'full') s.clock += TICK;

  switch (s.phase) {
    case 'goal':
      if (s.t >= s.phaseUntil) setupKickoff(s);
      break;
    case 'half':
      if (s.t >= s.phaseUntil) startSecondHalf(s);
      break;
    case 'dead':
      if (s.restart && s.t >= s.restart.at) executeRestart(s);
      break;
    case 'play':
      s.possTicks[s.possSide]++;
      updateBall(s);
      if (s.phase === 'play') {
        updateCarrier(s);
        if (s.phase === 'play') updateDuels(s);
      }
      break;
  }
  syncPhase(s);
  updateMovement(s);
  // AI 球队自动换人/变阵（只对 aiSides=true 的一侧生效）
  updateAI(s);

  // 延迟举旗：等一段时间再判越位；如果这段时间里射门进球，交给 resolveShot 的 VAR 处理
  if (s.offsidePending) {
    if (s.phase !== 'play') s.offsidePending = null;
    else if (s.t >= s.offsidePending.expires) {
      const shotLive = s.ball.mode === 'flight' && !!s.ball.flight?.shot;
      if (!shotLive) awardPendingOffside(s);
    }
  }

  if (s.phase !== 'half' && s.phase !== 'full') {
    if (s.clock >= s.halfEndClock) {
      const shotLive = s.ball.mode === 'flight' && !!s.ball.flight?.shot;
      const danger =
        s.phase === 'play' && (shotLive || dist(s.ball.x, s.ball.y, attackX(s, s.possSide), 34) < 35);
      // 进球庆祝、死球补时最多再拖 45 秒，不能无限拖下去
      if (!danger || s.clock >= s.halfEndClock + 45) endHalf(s);
    }
  }
}

/** 推进 dt 秒（内部按 TICK 固定步长走），返回实际走了几步 */
export function advance(s: MatchState, dt: number): number {
  s.acc += dt;
  let n = 0;
  while (s.acc >= TICK && !s.done && n < 60) {
    tick(s);
    s.acc -= TICK;
    n++;
  }
  if (s.acc > TICK) s.acc = 0;
  return n;
}

/** 批量模拟用：直接踢到终场 */
export function runToEnd(s: MatchState, maxTicks = 200000): void {
  let n = 0;
  while (!s.done && n < maxTicks) {
    tick(s);
    n++;
  }
}

/** 比赛中改战术（心态 / 逼抢 / 节奏），下一 tick 起生效 */
export function setTactics(s: MatchState, side: Side, patch: Partial<Tactics>): Tactics {
  const next = clampTactics(patch, s.tactics[side]);
  const prev = s.tactics[side];
  s.tactics[side] = next;
  // 切到「保持阵型」时立即清掉进行中的反击窗口，避免残留跑位加成
  if (prev.attackTransition >= 0.25 && next.attackTransition < 0.25) s.counterUntil[side] = 0;
  if (JSON.stringify(prev) !== JSON.stringify(next)) {
    emit(s, 'tactic', side, -1, `${s.teams[side].name} 调整战术`);
  }
  return next;
}

/** 由个人统计折算评分（3..10） */
export function rating(pl: Player): number {
  const st = pl.st;
  const acc = st.passes > 5 ? st.passesOk / st.passes : 0.8;
  let r =
    6.5 +
    1.0 * st.goals +
    0.6 * st.assists +
    0.25 * st.keyPasses +
    0.2 * st.onTarget +
    0.12 * st.saves +
    0.1 * (st.tackles + st.interceptions) +
    0.04 * st.clearances +
    0.8 * (acc - 0.8) -
    0.2 * st.miscontrols -
    0.08 * st.fouls -
    0.3 * st.yellows -
    1.5 * st.reds;
  r = Math.max(3, Math.min(10, r));
  return Math.round(r * 10) / 10;
}

export function possession(s: MatchState, side: Side): number {
  const tot = s.possTicks[0] + s.possTicks[1];
  return tot > 0 ? s.possTicks[side] / tot : 0.5;
}
