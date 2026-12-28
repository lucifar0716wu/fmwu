import { recordProcess } from './process';
import { HALF_SEC } from './consts';
import type { EventType, MatchEvent, MatchState, Side } from './types';

/** 各类停表事件给补时增加的时间（秒） */
const STOPPAGE_SEC: Partial<Record<EventType, number>> = {
  goal: 20,
  card: 8,
  sub: 15,
  injury: 20,
  var: 25,
  penalty: 8,
};

function addStoppage(s: MatchState, sec: number): void {
  if (s.phase === 'half' || s.phase === 'full') return;
  const i = s.half - 1;
  const next = Math.min(9 * 60, s.stoppage[i] + sec);
  s.stoppage[i] = next;
  s.added[i] = Math.max(1, Math.ceil(next / 60));
  s.halfEndClock = (s.half === 1 ? HALF_SEC : 2 * HALF_SEC) + s.added[i] * 60;
}

export function emit(
  s: MatchState,
  type: EventType,
  side: Side,
  player: number,
  detail: string,
  x: number = s.ball.x,
  y: number = s.ball.y,
  xg = 0,
  second = -1,
  card: '' | 'yellow' | 'red' = '',
): MatchEvent {
  const ev: MatchEvent = {
    id: s.events.length,
    t: s.t,
    clock: s.clock,
    half: s.half,
    type,
    side,
    player,
    second,
    x,
    y,
    xg,
    card,
    detail,
  };
  if(type==='tactic') recordProcess(s,true);
  s.events.push(ev);
  const add = STOPPAGE_SEC[type];
  if (add) addStoppage(s, add);
  return ev;
}

export const nm = (s: MatchState, id: number): string => (id >= 0 && s.players[id] ? s.players[id].name : '');
