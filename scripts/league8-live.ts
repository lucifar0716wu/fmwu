/**
 * 8 队联赛现场直播：到点后在服务端按 16× 逐 tick 推进比赛，供客户端按服务器 t 进入观看。
 * 客户端只读初始快照 + 当前 t，之后本地继续同一引擎；服务端是权威赛果来源。
 */
import type { DatabaseSync } from 'node:sqlite';
import type { RadarProfile } from '../src/data/radar';
import type { LeagueTeamForMatch } from '../src/data/league8Match';
import { snapshot, type DbFixture } from './league8-db';
import { matchSnapshot, prepareFixtureMatch, saveFinishedFixture, simulateFixture, storedEvents } from './league8-runner';
import { awardFixturePacks } from './league8-packs';
import {
  advance, applyTeamTalk, clearOppositionInstructions, setDualFormation, setFormation, setOppositionInstruction,
  setPlayerZone, setSetPieceRoutine, setSetPieceTaker, setTacticRole, setTactics, substitute, swapPositions,
} from '../src/engine/engine';
import { captureOfficialFrame, type OfficialFrame } from '../src/engine/official';
import { fmtMatchMinute } from '../src/ui/format';
import type { CornerRoutine, Duty, EventType, MatchState, SetPieceKind, Side, TacticRoleId, Tactics, Team, TeamTalkTone } from '../src/engine/types';
import type { InstructionPatch } from '../src/engine/instructions';

const LIVE_SPEED = Math.max(1, Number(process.env.LEAGUE8_LIVE_SPEED) || 16);
const LIVE_GRACE_MS = 15 * 60_000;
const LIVE_STATE_INTERVAL_MS = 500;
const LIVE_FRAME_INTERVAL_GAME = 1.6;

type LiveMatch = {
  fixture: DbFixture;
  home: LeagueTeamForMatch;
  away: LeagueTeamForMatch;
  homeTeam: Team;
  awayTeam: Team;
  s: MatchState;
  lastWall: number;
  lastWrite: number;
  frames: OfficialFrame[];
  lastFrameT: number;
};

const liveMatches = new Map<number, LiveMatch>();

const LIVE_EVENT_LABEL: Partial<Record<EventType, string>> = {
  goal: '进球', shot: '射门', save: '扑救', post: '击中门框', penalty: '点球',
  card: '得牌', sub: '换人', injury: '伤退', var: 'VAR', half: '半场', full: '全场',
};

function lastLiveEvent(s: MatchState, home: LeagueTeamForMatch, away: LeagueTeamForMatch) {
  for (let i = s.events.length - 1; i >= 0; i--) {
    const e = s.events[i];
    const label = LIVE_EVENT_LABEL[e.type];
    if (!label) continue;
    const team = e.side === 0 ? home : away;
    const player = e.player >= 0 ? s.players[e.player]?.name ?? '' : '';
    return {
      type: e.type, side: e.side,
      minute: fmtMatchMinute(e.clock, e.half),
      teamShort: team.short,
      player,
      text: `${fmtMatchMinute(e.clock, e.half)} ${team.short} ${label}${player ? ` ${player}` : ''}`,
    };
  }
  return null;
}

function liveState(live: Pick<LiveMatch, 's' | 'home' | 'away'>, nowIso: string) {
  const { s, home, away } = live;
  return {
    status: 'live' as const,
    t: s.t, clock: s.clock, half: s.half, phase: s.phase,
    minute: fmtMatchMinute(s.clock, s.half),
    homeGoals: s.stats[0].goals, awayGoals: s.stats[1].goals,
    lastEvent: lastLiveEvent(s, home, away),
    updatedAt: nowIso,
  };
}

function teamPicks(state: ReturnType<typeof snapshot>, teamId: string, profiles: Map<string, RadarProfile>) {
  const team = state.teams.find((t) => t.id === teamId);
  if (!team) return null;
  const picked = team.picks.map((p) => profiles.get(p.playerId)).filter((p): p is RadarProfile => !!p);
  return { team, profiles: picked };
}

function startLive(
  db: DatabaseSync, fixture: DbFixture,
  home: LeagueTeamForMatch, away: LeagueTeamForMatch,
  homeProfiles: RadarProfile[], awayProfiles: RadarProfile[],
  nowIso: string, log: (msg: string) => void,
): void {
  if (liveMatches.has(fixture.id)) return;
  const { s, homeTeam, awayTeam } = prepareFixtureMatch(home, away, homeProfiles, awayProfiles, fixture.seed);
  const snapshotData = matchSnapshot(s, fixture, home, away, homeTeam, awayTeam, false);
  const live: LiveMatch = {
    fixture, home, away, homeTeam, awayTeam, s,
    lastWall: Date.now(), lastWrite: Date.now(),
    frames: [captureOfficialFrame(s, true)], lastFrameT: s.t,
  };
  const changed = db.prepare(`UPDATE fixtures SET live_started_at=?, live_json=?, live_state_json=?,
    home_goals=NULL, away_goals=NULL, events_json='[]', scorers_json='[]', stats_json='{}', replay_json=NULL
    WHERE id=? AND played=0 AND live_started_at IS NULL`).run(
    nowIso, JSON.stringify(snapshotData), JSON.stringify(liveState(live, nowIso)), fixture.id,
  );
  if (!changed.changes) return;
  liveMatches.set(fixture.id, live);
  log(`live matchday ${fixture.matchday}: ${home.short} vs ${away.short}`);
}

function finishOrphan(db: DatabaseSync, fixture: DbFixture, home: LeagueTeamForMatch, away: LeagueTeamForMatch,
  homeProfiles: RadarProfile[], awayProfiles: RadarProfile[], log: (msg: string) => void): void {
  if (liveMatches.has(fixture.id)) return;
  const r = simulateFixture(db, fixture, home, away, homeProfiles, awayProfiles);
  log(`recovered live fixture ${fixture.id}: ${r.homeGoals}-${r.awayGoals}`);
}

/** 到点开球：正常的 11:00 档进入直播；服务重启时遗留的直播直接补完，超时未开赛的也直接模拟。 */
export function startDueLiveFixtures(
  db: DatabaseSync, profiles: Map<string, RadarProfile>, now = new Date(),
  log: (msg: string) => void = console.log,
): number {
  const state = snapshot(db);
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  let started = 0;
  for (const f of state.fixtures) {
    if (f.played) continue;
    const homeData = teamPicks(state, f.home_id, profiles);
    const awayData = teamPicks(state, f.away_id, profiles);
    if (!homeData || !awayData || homeData.profiles.length < 11 || awayData.profiles.length < 11) continue;
    if (f.live_started_at) {
      // 服务端重启时内存中的直播状态丢失；用现有阵容补完，避免永远卡在“直播中”。
      if (!liveMatches.has(f.id)) {
        finishOrphan(db, f, homeData.team as LeagueTeamForMatch, awayData.team as LeagueTeamForMatch,
          homeData.profiles, awayData.profiles, log);
      }
      continue;
    }
    if (!f.scheduled_at || f.scheduled_at > nowIso) continue;
    const scheduledMs = Date.parse(f.scheduled_at);
    if (!Number.isFinite(scheduledMs) || nowMs - scheduledMs > LIVE_GRACE_MS) {
      const r = simulateFixture(db, f, homeData.team as LeagueTeamForMatch, awayData.team as LeagueTeamForMatch,
        homeData.profiles, awayData.profiles);
      log(`late fixture ${f.id}: ${homeData.team.short} ${r.homeGoals}-${r.awayGoals} ${awayData.team.short}`);
      continue;
    }
    startLive(db, f, homeData.team as LeagueTeamForMatch, awayData.team as LeagueTeamForMatch,
      homeData.profiles, awayData.profiles, nowIso, log);
    started++;
  }
  return started;
}

/** 按真实时间推进所有正在直播的比赛；客户端按相同 16× 和进球庆祝 1× 步进。 */
export function tickLiveFixtures(
  db: DatabaseSync, nowMs = Date.now(), log: (msg: string) => void = console.log,
): void {
  const nowIso = new Date(nowMs).toISOString();
  for (const [id, live] of liveMatches) {
    const dt = Math.min(0.2, Math.max(0, (nowMs - live.lastWall) / 1000));
    live.lastWall = nowMs;
    if (dt > 0) {
      // 和客户端观赛循环一致：进球庆祝阶段按 1×，其余 16×。
      advance(live.s, dt * (live.s.phase === 'goal' ? 1 : LIVE_SPEED));
    }
    if (live.s.t - live.lastFrameT >= LIVE_FRAME_INTERVAL_GAME || live.s.done) {
      live.frames.push(captureOfficialFrame(live.s, live.frames.length % 10 === 0));
      live.lastFrameT = live.s.t;
    }
    if (live.s.done) {
      const r = saveFinishedFixture(db, live.fixture, live.s, live.home, live.away, live.homeTeam, live.awayTeam, live.frames);
      try { awardFixturePacks(db, { ...live.fixture, home_goals: r.homeGoals, away_goals: r.awayGoals }); }
      catch (e) { log(`pack award failed ${id}: ${(e as Error).message}`); }
      log(`live finished ${id}: ${live.home.short} ${r.homeGoals}-${r.awayGoals} ${live.away.short}`);
      liveMatches.delete(id);
      continue;
    }
    if (nowMs - live.lastWrite >= LIVE_STATE_INTERVAL_MS) {
      db.prepare('UPDATE fixtures SET live_state_json=? WHERE id=? AND played=0')
        .run(JSON.stringify(liveState(live, nowIso)), id);
      live.lastWrite = nowMs;
    }
  }
}

export function liveMatchCount(): number {
  return liveMatches.size;
}

/** 服务器权威视觉帧与当前事件；客户端只用于渲染。 */
export function liveFrameData(id: number, from = 0) {
  const live = liveMatches.get(id);
  if (!live) return null;
  const nowIso = new Date().toISOString();
  const events = storedEvents(live.s, live.fixture, live.homeTeam, live.awayTeam);
  return {
    frames: live.frames.slice(Math.max(0, from)),
    totalFrames: live.frames.length,
    events,
    live: liveState(live, nowIso),
  };
}

export type LiveAction =
  | { type: 'formation'; name: string }
  | { type: 'dualFormation'; name: string }
  | { type: 'tactics'; patch: Partial<Tactics> }
  | { type: 'sub'; offId: number; onId: number; reason?: string }
  | { type: 'swapPos'; aId: number; bId: number }
  | { type: 'role'; playerId: number; role: TacticRoleId; duty: Duty }
  | { type: 'zone'; playerId: number; col: number; row: number }
  | { type: 'opposition'; defenderId: number; targetId: number; patch: InstructionPatch }
  | { type: 'clearOpposition'; defenderId?: number }
  | { type: 'taker'; kind: SetPieceKind; playerId: number }
  | { type: 'routine'; routine: CornerRoutine }
  | { type: 'talk'; tone: TeamTalkTone };

/** 把玩家临场动作应用到服务器权威比赛状态；返回是否被接受。 */
export function applyMatchAction(s: MatchState, side: Side, action: LiveAction): { ok: boolean; error?: string } {
  if (s.done) return { ok: false, error: '比赛已结束' };
  const own = (id: number) => s.players[id]?.side === side;
  const opponent = (id: number) => s.players[id] && s.players[id].side !== side;
  try {
    let ok = false;
    switch (action.type) {
      case 'formation':
        ok = setFormation(s, side, String(action.name || ''));
        break;
      case 'dualFormation':
        ok = setDualFormation(s, side, String(action.name || ''));
        break;
      case 'tactics':
        setTactics(s, side, action.patch || {}, '玩家临场调整');
        ok = true;
        break;
      case 'sub': {
        const off = Number(action.offId), on = Number(action.onId);
        if (!own(off) || !own(on)) return { ok: false, error: '只能换自己的球员' };
        ok = substitute(s, off, on, action.reason || '玩家临场换人');
        break;
      }
      case 'swapPos': {
        const a = Number(action.aId), b = Number(action.bId);
        if (!own(a) || !own(b)) return { ok: false, error: '只能调整自己的球员' };
        ok = swapPositions(s, a, b);
        break;
      }
      case 'role':
        if (!own(Number(action.playerId))) return { ok: false, error: '只能调整自己的球员' };
        ok = setTacticRole(s, Number(action.playerId), action.role, action.duty);
        break;
      case 'zone':
        if (!own(Number(action.playerId))) return { ok: false, error: '只能调整自己的球员' };
        ok = setPlayerZone(s, Number(action.playerId), Number(action.col), Number(action.row));
        break;
      case 'opposition': {
        const defender = Number(action.defenderId), target = Number(action.targetId);
        if (!own(defender) || !opponent(target)) return { ok: false, error: '只能调整自己的防守球员盯防对方球员' };
        ok = setOppositionInstruction(s, side, defender, target, action.patch || {});
        break;
      }
      case 'clearOpposition': {
        const defender = action.defenderId === undefined ? -1 : Number(action.defenderId);
        if (defender >= 0 && !own(defender)) return { ok: false, error: '只能清除自己球员的指令' };
        clearOppositionInstructions(s, side, defender);
        ok = true;
        break;
      }
      case 'taker':
        ok = setSetPieceTaker(s, side, action.kind, Number(action.playerId));
        break;
      case 'routine':
        setSetPieceRoutine(s, side, { cornerRoutine: action.routine });
        ok = true;
        break;
      case 'talk':
        ok = applyTeamTalk(s, side, action.tone);
        break;
      default:
        return { ok: false, error: '未知动作' };
    }
    if (!ok) return { ok: false, error: '当前状态不允许该动作' };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export function applyLiveAction(id: number, side: Side, action: LiveAction): { ok: boolean; error?: string } {
  const live = liveMatches.get(id);
  if (!live) return { ok: false, error: '比赛不在直播中' };
  return applyMatchAction(live.s, side, action);
}
