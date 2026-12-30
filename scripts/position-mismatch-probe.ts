/**
 * 快速实测：11 名前锋被强行摆在 GK/DEF/MID/FWD 槽位 vs 正常均衡队。
 * 用 20 场配对（同种子正反主客）给出方向性结果；比 200 场快 10 倍。
 */
import { createMatch, startMatch, runToEnd } from '../src/engine/engine';
import { sourceFromBundle, MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { toAttributes, posToRole } from '../src/data/sofascore';
import { ATTR_KEYS } from '../src/ui/labels';
import { abilityStars } from '../src/ui/playerRating';
import { pairedEstimate, roundTo } from './lib/stats';

const live = sourceFromBundle(JSON.parse((await import('node:fs')).readFileSync('public/data/radar.json', 'utf8')));
const pool = live.all().filter((p) => p.apps && p.apps >= 6);
const ability = (p: RadarProfile) => ATTR_KEYS.reduce((s, k) => s + toAttributes(p)[k], 0);
const fwds = pool.filter((p) => p.pos === 'F').sort((a, b) => ability(b) - ability(a));
const normal = pool.filter((p) => (p.apps ?? 0) >= 10).sort((a, b) => ability(b) - ability(a)).slice(0, 120);
const src = new MemoryRadarSource([
  ...fwds.slice(0, 11).map((p) => ({ ...p, team: 'AllForwards', league: 'AEF', id: 'AEF-' + p.id })),
  ...normal.slice(0, 11).map((p) => ({ ...p, team: 'Normal', league: 'NRM', id: 'NRM-' + p.id })),
]);
const { buildTeams } = await import('../src/ui/squads');
const n = Number(process.argv[2] ?? 20);
const seed = Number(process.argv[3] ?? 2026);
let wins = 0, aGoals = 0, bGoals = 0, aXg = 0, bXg = 0;
const diffs: number[] = [];
for (let i = 0; i < n; i++) {
  const flip = i % 2 === 1;
  const built = buildTeams(src, flip ? 'Normal' : 'AllForwards', flip ? 'AllForwards' : 'Normal', seed + i);
  const s = createMatch(built.teams, seed + i);
  startMatch(s); runToEnd(s);
  const a = built.teams[0].short === 'AEF' ? 0 : 1;
  const b = 1 - a;
  aGoals += s.stats[a].goals; bGoals += s.stats[b].goals;
  aXg += s.stats[a].xg; bXg += s.stats[b].xg;
  diffs.push(s.stats[a].goals - s.stats[b].goals);
  wins += Number(s.stats[a].goals > s.stats[b].goals);
}
console.log(JSON.stringify({
  pairs: n, seed,
  sampleForwardStar: abilityStars(toAttributes(fwds[0]), posToRole(fwds[0].pos)),
  allForwardWinRate: roundTo(wins / n, 3),
  goals: [roundTo(aGoals / n, 2), roundTo(bGoals / n, 2)],
  xg: [roundTo(aXg / n, 2), roundTo(bXg / n, 2)],
  goalDiff: pairedEstimate(new Array(n).fill(0), diffs),
}, null, 2));
