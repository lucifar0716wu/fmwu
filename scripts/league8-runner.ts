/**
 * 8 队联赛：服务端模拟已到开赛时间的轮次，保存赛果、进球者、统计与可重放的比赛快照。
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
import type { Duty, MatchState, Side, TacticRoleId, Tactics, Team } from '../src/engine/types';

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

function simulateFixture(
  db: DatabaseSync,
  fixture: DbFixture,
  home: LeagueTeamForMatch,
  away: LeagueTeamForMatch,
  homeProfiles: RadarProfile[],
  awayProfiles: RadarProfile[],
): { homeGoals: number; awayGoals: number } {
  const homeTeam: Team | null = buildLeagueMatchTeam(home, homeProfiles);
  const awayTeam: Team | null = buildLeagueMatchTeam(away, awayProfiles);
  if (!homeTeam || !awayTeam) throw Error(`incomplete lineup for fixture ${fixture.id}`);
  const s = createMatch([homeTeam, awayTeam], fixture.seed, DEFAULT_PARAMS, 0);
  s.aiSides = [true, true];
  s.tactics[0] = { ...s.tactics[0], ...(home.tactics as Partial<Tactics>) };
  s.tactics[1] = { ...s.tactics[1], ...(away.tactics as Partial<Tactics>) };
  startMatch(s);
  for (const side of [0, 1] as Side[]) {
    if (s.formationOff[side]) setDualFormation(s, side, s.formationOff[side]);
  }
  applyOffSetup(s, 0, leagueOffSetupOf(home));
  applyOffSetup(s, 1, leagueOffSetupOf(away));
  runToEnd(s);

  const scorers = s.events
    .filter((e) => e.type === 'goal')
    .map((e) => ({
      side: e.side,
      minute: fmtMatchMinute(e.clock, e.half),
      player: s.players[e.player]?.name ?? '',
      assist: e.second >= 0 ? (s.players[e.second]?.name ?? '') : '',
      xg: Number(e.xg.toFixed(2)),
    }));
  const stats = {
    home: { goals: s.stats[0].goals, shots: s.stats[0].shots, onTarget: s.stats[0].onTarget, xg: Number(s.stats[0].xg.toFixed(2)) },
    away: { goals: s.stats[1].goals, shots: s.stats[1].shots, onTarget: s.stats[1].onTarget, xg: Number(s.stats[1].xg.toFixed(2)) },
  };
  const replay = {
    version: 1,
    matchday: fixture.matchday,
    seed: fixture.seed,
    kickoffSide: 0,
    home: homeTeam,
    away: awayTeam,
    homeTactics: home.tactics,
    awayTactics: away.tactics,
    homeOff: leagueOffSetupOf(home),
    awayOff: leagueOffSetupOf(away),
    result: { homeGoals: s.stats[0].goals, awayGoals: s.stats[1].goals },
  };
  const now = new Date().toISOString();
  const updated = db.prepare(`UPDATE fixtures SET played=1, home_goals=?, away_goals=?, played_at=?,
    scorers_json=?, stats_json=?, replay_json=? WHERE id=? AND played=0`).run(
    s.stats[0].goals, s.stats[1].goals, now,
    JSON.stringify(scorers), JSON.stringify(stats), JSON.stringify(replay), fixture.id,
  );
  if (!updated.changes) throw Error('fixture already played ' + fixture.id);
  return { homeGoals: s.stats[0].goals, awayGoals: s.stats[1].goals };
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
  const due = state.fixtures.filter((f) => !f.played && f.scheduled_at && f.scheduled_at <= nowIso);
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
