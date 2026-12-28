import { recordActivity } from './activity';
import { observeTransition } from './transitions';
import { recordProcess } from './process';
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
import { resolveTeamTalksAtHalfStart } from './talks';
import { finalizeRatings } from './ratings';
export { finalizeRatings, rating, eligible, ranked } from './ratings';
export { setTactics } from './tactics';
export {
  setOppositionInstruction,
  clearOppositionInstructions,
  setSetPieceTaker,
  setSetPieceRoutine,
} from './instructions';
export { applyTeamTalk, TALK_OPTIONS, TALK_GRACE_SEC, talkLabel, activeTeamTalk, defaultTalkTone } from './talks';
export type { InstructionPatch } from './instructions';
import type { MatchState, Side } from './types';

export { createMatch } from './state';
export { substitute } from './substitute';
export { DEFAULT_PARAMS } from './params';
export { RNG } from './rng';
export { demoTeams, makeTeam } from './teams';
export { flightPos } from './ball';
export { FORMATIONS, ROLE_IDX } from './formations';
export { setFormation, swapPositions, setPlayerZone, resetPlayerZone, resetAllZones, setTacticRole, lineupOf, benchOf, unavailableOf, FORMATION_NAMES } from './squad';
export { setDualFormation, hasDualFormation, syncPhase } from './phases';
export { formationTarget } from './movement';
export { clampTactics, DEFAULT_TACTICS, MENTALITY_LABELS, TRANSITION_LABELS, DEF_TRANSITION_LABELS, CROSS_LABELS, SHOT_LABELS, DRIBBLE_LABELS, GK_LABELS, TRAP_LABELS, DEF_LINE_LABELS, PASS_STYLE_LABELS, CHANNEL_LABELS, PATIENCE_LABELS, OVERLAP_LABELS } from './tactics';
export type { Slot } from './formations';
export type { TacMods } from './tactics';

export function startMatch(s: MatchState): void {
  recordProcess(s,true);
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
    finalizeRatings(s);
    emit(s, 'full', s.possSide, -1, '全场结束');
  }
  recordProcess(s,true);
  recordTimeline(s, true);
}

function startSecondHalf(s: MatchState): void {
  s.half = 2;
  s.counterUntil = [0, 0];
  s.dir = [-s.dir[0], -s.dir[1]];
  s.halfStartT = s.t;
  s.halfBreak = s.t - (s.events.find(e=>e.type==='half')?.t ?? HALF_SEC);
  s.clock = HALF_SEC;
  s.halfEndClock = 2 * HALF_SEC + s.added[1] * 60;
  s.nextKickoff = s.firstKick === 0 ? 1 : 0;
  resolveTeamTalksAtHalfStart(s);
  setupKickoff(s);
}

/** 按正式比赛分钟记录走势点，第一、二半场之间不因加时计时回拨。 */
function recordTimeline(s: MatchState, replaceCurrent = false): void {
  const minute = s.half === 1
    ? Math.min(45, Math.floor(s.clock / 60))
    : 45 + Math.floor((s.clock - HALF_SEC) / 60);
  const last = s.timeline[s.timeline.length - 1];
  if (last && minute <= last.minute && !replaceCurrent) return;
  const point = {
    minute,
    elapsed: s.t - s.halfBreak,
    score: [s.stats[0].goals, s.stats[1].goals] as [number, number],
    xg: [s.stats[0].xg, s.stats[1].xg] as [number, number],
    shots: [s.stats[0].shots, s.stats[1].shots] as [number, number],
    possessionTicks: [s.possTicks[0], s.possTicks[1]] as [number, number],
  };
  if (!last || minute > last.minute) s.timeline.push(point);
  else if (replaceCurrent && minute === last.minute) s.timeline[s.timeline.length - 1] = point;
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
    case 'play': {
      recordActivity(s);
      s.possTicks[s.possSide]++;
      const previous = s.possessionRuns.at(-1);
      if (previous && previous.side === s.possSide && previous.endTick === s.matchTicks) {
        previous.endTick++;
      } else {
        s.possessionRuns.push({startTick:s.matchTicks,endTick:s.matchTicks+1,side:s.possSide});
      }
      updateBall(s);
      if (s.phase === 'play') {
        updateCarrier(s);
        if (s.phase === 'play') updateDuels(s);
      }
      break;
    }
  }
  if (s.phase !== 'half' && s.halfStartT !== s.t) s.matchTicks++;
  if(s.transition)observeTransition(s);
  syncPhase(s);
  updateMovement(s);
  // AI 球队自动换人/变阵（只对 aiSides=true 的一侧生效）
  updateAI(s);
  recordProcess(s);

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
      const penalty = s.restart?.type === 'penalty';
      if (!shotLive && !penalty && (!danger || s.clock >= s.halfEndClock + 45)) endHalf(s);
    }
  }
  recordTimeline(s);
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
  if (!s.done && !s.restart && s.phase === 'dead' && s.t === 0) startMatch(s);
  let n = 0;
  while (!s.done && n < maxTicks) {
    tick(s);
    n++;
  }
}

export function possession(s: MatchState, side: Side): number {
  const tot = s.possTicks[0] + s.possTicks[1];
  return tot > 0 ? s.possTicks[side] / tot : 0.5;
}
