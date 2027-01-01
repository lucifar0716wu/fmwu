/**
 * 8 队联赛：服务端模拟已到开赛时间的轮次，保存赛果、进球者、统计、逐事件录像和可重放的比赛快照。
 * 由 league8-server.ts 定时调用；也可直接运行 scripts/league8-sim-due.ts。
 */
import { readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { sourceFromBundle, type RadarProfile } from '../src/data/radar';
import { buildLeagueMatchTeam, leagueOffSetupOf, type LeagueTeamForMatch } from '../src/data/league8Match';
import { snapshot, type DbFixture } from './league8-db';
import { createMatch, DEFAULT_PARAMS, runToEnd, setDualFormation, startMatch } from '../src/engine/engine';
import { FORMATIONS } from '../src/engine/formations';
import { zoneCenter } from '../src/engine/zones';
import { roleGroupForZone } from '../src/engine/lineupGroups';
import { effectiveRoleMods } from '../src/engine/roles';
import { fmtMatchMinute } from '../src/ui/format';
import type { Duty, EventType, MatchState, Side, TacticRoleId, Tactics, Team } from '../src/engine/types';

export function loadLeagueMatchProfiles(): Map<string, RadarProfile> {
  const active = sourceFromBundle(JSON.parse(readFileSync('public/data/radar.json', 'utf8')));
  const legends = sourceFromBundle(JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8')));
  return new Map([...active.all(), ...legends.all()].map((p) => [p.id, p]));
}

function applyOffSetup(s: MatchState, side: Side, off?: ReturnType<typeof leagueOffSetupOf>): void {
  if (!off || !s.formationOff[side]) return;
  const offSlots = FORMATIONS[s.formationOff[side]];
  if (!offSlots) return;
  off.starters.forEach((radarId, i) => {
    const p = s.players.find((q) => q.side === side && q.meta?.radarId === radarId);
    const slot = offSlots[i];
    if (!p || !slot) return;
    const snap = s.offSlots[side][p.id];
    if (!snap) return;
    const z = off.zones[i];
    const [u, w] = z ? zoneCenter(z.col, z.row) : [slot.u, slot.w];
    const group = roleGroupForZone(slot.role, slot.group, z);
    const savedRole = off.roles[i];
    s.offSlots[side][p.id] = {
      ...snap, slotU: u, slotW: w, homeU: slot.u, homeW: slot.w,
      slotRole: slot.role, roleGroup: group,
      ...(savedRole ? {
        tacticRole: savedRole.role,
        duty: savedRole.duty,
        roleMods: effectiveRoleMods(group, savedRole.role, savedRole.duty, slot.role),
      } : {}),
    };
  });
}

/** 构造一场联赛比赛的引擎状态；联赛自动比赛和现场直播共用，保证两者输入一致。 */
export function prepareFixtureMatch(
  home: LeagueTeamForMatch, away: LeagueTeamForMatch,
  homeProfiles: RadarProfile[], awayProfiles: RadarProfile[], seed: number,
): { s: MatchState; homeTeam: Team; awayTeam: Team } {
  const homeTeam: Team | null = buildLeagueMatchTeam(home, homeProfiles);
  const awayTeam: Team | null = buildLeagueMatchTeam(away, awayProfiles);
  if (!homeTeam || !awayTeam) throw Error('incomplete lineup');
  const s = createMatch([homeTeam, awayTeam], seed, DEFAULT_PARAMS, 0);
  s.aiSides = [true, true];
  s.aiTactics = [!!home.aiTactics, !!away.aiTactics];
  s.aiSubs = [!!home.aiSubs, !!away.aiSubs];
  s.tactics[0] = { ...s.tactics[0], ...(home.tactics as Partial<Tactics>) };
  s.tactics[1] = { ...s.tactics[1], ...(away.tactics as Partial<Tactics>) };
  startMatch(s);
  for (const side of [0, 1] as Side[]) {
    if (s.formationOff[side]) setDualFormation(s, side, s.formationOff[side]);
  }
  applyOffSetup(s, 0, leagueOffSetupOf(home));
  applyOffSetup(s, 1, leagueOffSetupOf(away));
  return { s, homeTeam, awayTeam };
}

/** 当场局面快照：用于现场直播/动画重演；不含最终比分时也可作为直播初始快照。 */
export function matchSnapshot(
  s: MatchState, fixture: Pick<DbFixture, 'id' | 'matchday' | 'seed'>,
  home: LeagueTeamForMatch, away: LeagueTeamForMatch, homeTeam: Team, awayTeam: Team,
  includeResult = true,
) {
  return {
    version: 1,
    fixtureId: fixture.id,
    matchday: fixture.matchday,
    seed: fixture.seed,
    kickoffSide: 0,
    home: homeTeam,
    away: awayTeam,
    homeTactics: home.tactics,
    awayTactics: away.tactics,
    homeOff: leagueOffSetupOf(home),
    awayOff: leagueOffSetupOf(away),
    ...(includeResult ? { result: { homeGoals: s.stats[0].goals, awayGoals: s.stats[1].goals } } : {}),
  };
}

export type StoredScorer = {
  side: Side; minute: string; player: string; playerId?: string;
  assist: string; assistId?: string; teamId: string; xg: number;
};

export function storedScorers(
  s: MatchState, fixture: Pick<DbFixture, 'home_id' | 'away_id'>,
): StoredScorer[] {
  return s.events.filter((e) => e.type === 'goal').map((e) => {
    const player = s.players[e.player];
    const second = e.second >= 0 ? s.players[e.second] : undefined;
    return {
      side: e.side,
      minute: fmtMatchMinute(e.clock, e.half),
      player: player?.name ?? '',
      playerId: player?.meta?.radarId,
      assist: second?.name ?? '',
      assistId: second?.meta?.radarId,
      teamId: e.side === 0 ? fixture.home_id : fixture.away_id,
      xg: Number(e.xg.toFixed(2)),
    };
  });
}

export type StoredMatchEvent = {
  id: number; t: number; clock: number; half: 1 | 2; minute: string;
  type: EventType; side: Side;
  teamId: string; teamName: string; teamShort: string; teamColor: string;
  player: string; playerId?: string; second: string; secondId?: string;
  detail: string; xg: number; card: string; score: [number, number];
  shotKind?: string; result?: string; oneOnOne?: boolean;
};

/** 逐事件录像：保存全部比赛事件的展示字段和当时比分，不依赖未来引擎重演。 */
export function storedEvents(
  s: MatchState, fixture: Pick<DbFixture, 'home_id' | 'away_id'>, homeTeam: Team, awayTeam: Team,
): StoredMatchEvent[] {
  const score: [number, number] = [0, 0];
  return s.events.map((e) => {
    if (e.type === 'goal') score[e.side]++;
    const player = e.player >= 0 ? s.players[e.player] : undefined;
    const second = e.second >= 0 ? s.players[e.second] : undefined;
    const team = e.side === 0 ? homeTeam : awayTeam;
    return {
      id: e.id, t: e.t, clock: e.clock, half: e.half,
      minute: fmtMatchMinute(e.clock, e.half),
      type: e.type, side: e.side,
      teamId: e.side === 0 ? fixture.home_id : fixture.away_id,
      teamName: team.name, teamShort: team.short, teamColor: team.color,
      player: player?.name ?? '', playerId: player?.meta?.radarId,
      second: second?.name ?? '', secondId: second?.meta?.radarId,
      detail: e.detail, xg: Number(e.xg.toFixed(3)), card: e.card,
      score: [score[0], score[1]],
      shotKind: e.shotKind, result: e.result, oneOnOne: e.oneOnOne,
    };
  });
}

export function saveFinishedFixture(
  db: DatabaseSync, fixture: Pick<DbFixture, 'id' | 'home_id' | 'away_id' | 'matchday' | 'seed'>,
  s: MatchState, home: LeagueTeamForMatch, away: LeagueTeamForMatch, homeTeam: Team, awayTeam: Team,
  frames: unknown[] = [],
): { homeGoals: number; awayGoals: number } {
  const scorers = storedScorers(s, fixture);
  const events = storedEvents(s, fixture, homeTeam, awayTeam);
  const replay = matchSnapshot(s, fixture, home, away, homeTeam, awayTeam, true);
  const stats = {
    home: { goals: s.stats[0].goals, shots: s.stats[0].shots, onTarget: s.stats[0].onTarget, xg: Number(s.stats[0].xg.toFixed(2)) },
    away: { goals: s.stats[1].goals, shots: s.stats[1].shots, onTarget: s.stats[1].onTarget, xg: Number(s.stats[1].xg.toFixed(2)) },
  };
  const ratings = s.players
    .filter((p) => p.st.rating > 0)
    .map((p) => ({
      side: p.side, name: p.name, radarId: p.meta?.radarId ?? '',
      role: p.slotRole, rating: p.st.rating,
      goals: p.st.goals, assists: p.st.assists, shots: p.st.shots, onTarget: p.st.onTarget,
      saves: p.st.saves, tackles: p.st.tackles, interceptions: p.st.interceptions,
      passes: p.st.passes, passesOk: p.st.passesOk, keyPasses: p.st.keyPasses,
      minutes: Math.round(p.st.seconds / 60), yellows: p.st.yellows, reds: p.st.reds,
    }))
    .sort((a, b) => b.rating - a.rating || b.goals - a.goals || b.assists - a.assists);
  const updated = db.prepare(`UPDATE fixtures SET played=1, home_goals=?, away_goals=?, played_at=?,
    scorers_json=?, stats_json=?, replay_json=?, events_json=?, frames_json=?, ratings_json=?, live_state_json='{}' WHERE id=? AND played=0`).run(
    s.stats[0].goals, s.stats[1].goals, new Date().toISOString(),
    JSON.stringify(scorers), JSON.stringify(stats), JSON.stringify(replay), JSON.stringify(events),
    JSON.stringify(frames), JSON.stringify(ratings), fixture.id,
  );
  if (!updated.changes) throw Error('fixture already played ' + fixture.id);
  return { homeGoals: s.stats[0].goals, awayGoals: s.stats[1].goals };
}

export function simulateFixture(
  db: DatabaseSync, fixture: DbFixture,
  home: LeagueTeamForMatch, away: LeagueTeamForMatch,
  homeProfiles: RadarProfile[], awayProfiles: RadarProfile[],
): { homeGoals: number; awayGoals: number } {
  const { s, homeTeam, awayTeam } = prepareFixtureMatch(home, away, homeProfiles, awayProfiles, fixture.seed);
  runToEnd(s);
  return saveFinishedFixture(db, fixture, s, home, away, homeTeam, awayTeam);
}

/** 模拟所有已到 scheduled_at 且未完成的比赛。返回完成场数。 */
export function simulateDueFixtures(
  db: DatabaseSync,
  profilesById: Map<string, RadarProfile>,
  now = new Date(),
  log: (msg: string) => void = console.log,
): number {
  const state = snapshot(db);
  const nowIso = now.toISOString();
  const due = state.fixtures.filter((f) => !f.played && f.scheduled_at && f.scheduled_at <= nowIso && !f.live_started_at);
  let done = 0;
  for (const f of due) {
    const home = state.teams.find((t) => t.id === f.home_id);
    const away = state.teams.find((t) => t.id === f.away_id);
    if (!home || !away) continue;
    if (home.picks.length < 11 || away.picks.length < 11) {
      log(`skip fixture ${f.id}: ${home.name} (${home.picks.length}) vs ${away.name} (${away.picks.length})`);
      continue;
    }
    const homeProfiles = home.picks.map((p) => profilesById.get(p.playerId)).filter((p): p is RadarProfile => !!p);
    const awayProfiles = away.picks.map((p) => profilesById.get(p.playerId)).filter((p): p is RadarProfile => !!p);
    const r = simulateFixture(db, f as DbFixture, home as LeagueTeamForMatch, away as LeagueTeamForMatch, homeProfiles, awayProfiles);
    done++;
    log(`matchday ${f.matchday}: ${home.short} ${r.homeGoals}-${r.awayGoals} ${away.short}`);
  }
  return done;
}
