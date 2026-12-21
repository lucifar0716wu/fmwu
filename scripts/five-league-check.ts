/**
 * 验证 2026/27 五大联赛数据：96 支球队都能在 catalog 里找到，且每队按默认阵型都能凑出首发+替补。
 * 用法：npx tsx scripts/five-league-check.ts
 */
import { readFileSync } from 'node:fs';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { buildTeams, teamInfos } from '../src/ui/squads';
import { REAL_TEAMS, LEAGUE_ORDER, DEMO_KEY } from '../src/ui/teamCatalog';

const data = JSON.parse(readFileSync('public/data/radar.json', 'utf8')) as {
  source: string;
  season?: string;
  players: RadarProfile[];
  extras: Record<string, Record<string, number>>;
};
const source = new MemoryRadarSource(data.players, data.source, data.extras);
const infos = teamInfos(source);
const present = new Set(source.teams());
const catalog = new Set(REAL_TEAMS.map((t) => t.key));
const missing = [...present].filter((t) => !catalog.has(t));
const extra = [...catalog].filter((t) => !present.has(t));
const leagueCounts: Record<string, number> = {};
for (const t of infos) leagueCounts[t.league] = (leagueCounts[t.league] ?? 0) + 1;
const leagueMismatch = infos
  .filter((t) => {
    const leagues = new Set(data.players.filter((p) => p.team === t.key).map((p) => p.league));
    return leagues.size !== 1 || !leagues.has(t.league);
  })
  .map((t) => t.key);

const warnings: string[] = [];
const pads: string[] = [];
for (const info of infos) {
  const bt = buildTeams(source, info.key, DEMO_KEY, 1);
  const team = bt.teams[0];
  warnings.push(...bt.warnings);
  for (const p of [...team.players, ...team.subs]) {
    if (!p.meta?.radarId) pads.push(`${info.name}: ${p.name}`);
  }
}

const noGk = infos.filter((t) => !data.players.some((p) => p.team === t.key && p.pos === 'G')).map((t) => t.key);
const minPlayers = Math.min(...infos.map((t) => data.players.filter((p) => p.team === t.key).length));

console.log(JSON.stringify({
  source: data.source,
  season: data.season,
  players: data.players.length,
  presentTeams: present.size,
  availableInfos: infos.length,
  seasonTeams: Object.fromEntries(LEAGUE_ORDER.map((l) => [l, leagueCounts[l] ?? 0])),
  missingCatalog: missing,
  catalogNotInData: extra,
  leagueMismatch,
  warnings,
  pads,
  noGk,
  minPlayers,
}, null, 2));
