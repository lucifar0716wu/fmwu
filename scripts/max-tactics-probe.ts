/** 诊断：所有战术旋钮拉到最右时，实际比赛统计与事件数。 */
import { createMatch, startMatch, runToEnd, DEFAULT_TACTICS } from '../src/engine/engine';
import { buildTeams } from '../src/ui/squads';
import { sourceFromBundle } from '../src/data/radar';
import { readFileSync } from 'node:fs';

const live = sourceFromBundle(JSON.parse(readFileSync('public/data/radar.json', 'utf8')));
const built = buildTeams(live, 'Arsenal', 'Chelsea', 2026);
const s = createMatch(built.teams, 2026);
for (const side of [0, 1] as const) {
  const max = Object.fromEntries(Object.keys(DEFAULT_TACTICS).map((k) => [k, k === 'mentality' ? 2 : 1]));
  Object.assign(s.tactics[side], max);
}
startMatch(s);
runToEnd(s);
console.log('done', s.done, 't', s.t, 'events', s.events.length);
console.log('stats', s.stats.map((x) => ({ goals: x.goals, shots: x.shots, onTarget: x.onTarget, xg: x.xg, passes: x.passes, passesOk: x.passesOk, corners: x.corners, fouls: x.fouls })));
const byType: Record<string, number> = {};
for (const e of s.events) byType[e.type] = (byType[e.type] ?? 0) + 1;
console.log('events by type', byType);
