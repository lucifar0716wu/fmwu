import type { MatchState, Side, Tactics, TeamStats } from './types';

/** 服务器权威比赛的 2D 视觉帧；客户端只渲染，不参与演算。 */
export interface OfficialFrame {
  t: number;
  clock: number;
  half: 1 | 2;
  phase: MatchState['phase'];
  added: [number, number];
  dir: [number, number];
  possSide: Side;
  /** x, y, z, owner, mode */
  ball: [number, number, number, number, string];
  formation: [string, string];
  tactics: [Tactics, Tactics];
  subs?: [number, number];
  /** 每名球员 4 个值：x, y, onPitch, sentOff；顺序与初始化时的 s.players 一致 */
  players: number[];
  /** 每队 [goals, shots, onTarget, xg, reds] */
  stats: [number[], number[]];
  /** 每 10 帧带一次完整 TeamStats，供数据页使用 */
  fullStats?: [TeamStats, TeamStats];
}

export function officialFrameKeyStats(s: MatchState): [number[], number[]] {
  return [0, 1].map((side) => {
    const st = s.stats[side];
    return [st.goals, st.shots, st.onTarget, Number(st.xg.toFixed(3)), st.reds];
  }) as [number[], number[]];
}

export function captureOfficialFrame(s: MatchState, includeFullStats = false): OfficialFrame {
  const players: number[] = [];
  for (const p of s.players) {
    players.push(+p.x.toFixed(2), +p.y.toFixed(2), p.onPitch ? 1 : 0, p.sentOff ? 1 : 0);
  }
  return {
    t: s.t,
    clock: s.clock,
    half: s.half,
    phase: s.phase,
    added: [s.added[0], s.added[1]],
    dir: [s.dir[0], s.dir[1]],
    possSide: s.possSide,
    ball: [s.ball.x, s.ball.y, s.ball.z, s.ball.owner, s.ball.mode],
    formation: [s.formation[0], s.formation[1]],
    tactics: [structuredClone(s.tactics[0]), structuredClone(s.tactics[1])],
    subs: [s.subsUsed[0], s.subsUsed[1]],
    players,
    stats: officialFrameKeyStats(s),
    ...(includeFullStats ? { fullStats: structuredClone(s.stats) as [TeamStats, TeamStats] } : {}),
  };
}
