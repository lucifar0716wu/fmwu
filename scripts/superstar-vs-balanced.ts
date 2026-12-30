/**
 * 单巨星 vs 均衡阵容：当前引擎实测。
 * A 队 = Lamine Yamal + 10 名低能力球员；B 队 = 11 名能力均衡、无超级巨星球员。
 * 同种子正反主客各一场，配对估计 95% CI。
 */
import { createMatch, startMatch, runToEnd } from '../src/engine/engine';
import { sourceFromBundle, MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { toAttributes } from '../src/data/sofascore';
import { ATTR_KEYS } from '../src/ui/labels';
import { pairedEstimate, roundTo } from './lib/stats';

const live = sourceFromBundle(JSON.parse((await import('node:fs')).readFileSync('public/data/radar.json', 'utf8')));
const ability = (p: RadarProfile) => ATTR_KEYS.reduce((s, k) => s + toAttributes(p)[k], 0);
const pool = live.all().filter((p) => p.apps && p.apps >= 6);
const yamal = pool.find((p) => p.name === 'Lamine Yamal');
if (!yamal) throw Error('no Yamal');

// 低能力：按能力值升序的前 200 人中按位置取 10 人（1 GK + 4 D + 3 M + 2 F）
const low = pool.slice().sort((a, b) => ability(a) - ability(b)).slice(0, 220);
const pickByPos = (arr: RadarProfile[], pos: string, n: number, exclude = new Set<string>()) =>
  arr.filter((p) => p.pos === pos && !exclude.has(p.id)).slice(0, n);
const lowTeam: RadarProfile[] = [yamal];
const used = new Set<string>([yamal.id]);
for (const [pos, n] of [['G', 1], ['D', 4], ['M', 3], ['F', 2]] as const) {
  const ps = pickByPos(low, pos, n, used);
  lowTeam.push(...ps); ps.forEach((p) => used.add(p.id));
}
// 均衡：能力值位于第 45–60 百分位、且不超过 150 的 11 人（1 GK + 4 D + 4 M + 2 F）
const sorted = pool.slice().sort((a, b) => ability(a) - ability(b));
const mid = sorted.slice(Math.floor(sorted.length * 0.45), Math.floor(sorted.length * 0.60))
  .filter((p) => ability(p) <= 150 && !used.has(p.id));
const balTeam: RadarProfile[] = [];
for (const [pos, n] of [['G', 1], ['D', 4], ['M', 4], ['F', 2]] as const) {
  balTeam.push(...pickByPos(mid, pos, n, used));
}
if (lowTeam.length !== 11 || balTeam.length !== 11) throw Error(`bad squads ${lowTeam.length}/${balTeam.length}`);

const withTeam = (ps: RadarProfile[], name: string, short: string, color: string): RadarProfile[] =>
  ps.map((p) => ({ ...p, team: name, league: short, id: `${short}-${p.id}` }));
const src = new MemoryRadarSource([...withTeam(lowTeam, 'Superstar+', 'SUP', '#d6453d'), ...withTeam(balTeam, 'Balanced', 'BAL', '#2f6fed')]);
const { buildTeams } = await import('../src/ui/squads');
const n = Number(process.argv[2] ?? 200);
const seed = Number(process.argv[3] ?? 2026);
const pairs: Array<{ aGoals: number; bGoals: number; aWin: number; aXg: number; bXg: number }> = [];
for (let i = 0; i < n; i++) {
  const flip = i % 2 === 1;
  const built = buildTeams(src, flip ? 'Balanced' : 'Superstar+', flip ? 'Superstar+' : 'Balanced', seed + i);
  const s = createMatch(built.teams, seed + i);
  startMatch(s); runToEnd(s);
  const a = built.teams[0].short === 'SUP' ? 0 : 1;
  const b = 1 - a;
  pairs.push({ aGoals: s.stats[a].goals, bGoals: s.stats[b].goals,
    aWin: s.stats[a].goals > s.stats[b].goals ? 1 : 0,
    aXg: s.stats[a].xg, bXg: s.stats[b].xg });
}
const est = (xs: number[]) => pairedEstimate(new Array(xs.length).fill(0), xs);
console.log(JSON.stringify({
  superstarAbility: [ability(yamal), roundTo(lowTeam.reduce((s, p) => s + ability(p), 0) / 11, 1), ability(yamal) - lowTeam.reduce((s, p) => s + ability(p), 0) / 11],
  balancedAbility: roundTo(balTeam.reduce((s, p) => s + ability(p), 0) / 11, 1),
  balancedMax: Math.max(...balTeam.map(ability)),
  pairs: n, seed,
  superstarWinRate: roundTo(pairs.reduce((s, p) => s + p.aWin, 0) / n, 3),
  goalsDiff: est(pairs.map((p) => p.aGoals - p.bGoals)),
  xgDiff: est(pairs.map((p) => p.aXg - p.bXg)),
  superstarGoals: roundTo(pairs.reduce((s, p) => s + p.aGoals, 0) / n, 2),
  balancedGoals: roundTo(pairs.reduce((s, p) => s + p.bGoals, 0) / n, 2),
}, null, 2));
