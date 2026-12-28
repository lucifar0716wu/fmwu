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

const failures: string[] = [];
if (missing.length || extra.length || leagueMismatch.length) failures.push('联赛目录与名单不一致');
if (warnings.length) failures.push(`buildTeams 警告 ${warnings.length} 条：${warnings.slice(0, 3).join(' | ')}`);
if (pads.length) failures.push(`非真实名单填充球员 ${pads.length} 人：${pads.slice(0, 3).join(' | ')}`);
if (noGk.length) failures.push(`缺门将球队：${noGk.join(', ')}`);
if (present.size !== infos.length || minPlayers < 18) failures.push(`球队覆盖不完整（present=${present.size}, infos=${infos.length}, 最少人数=${minPlayers}）`);
for (const l of LEAGUE_ORDER) {
  const expected = l === 'BUNDESLIGA' || l === 'LIGUE1' ? 18 : 20;
  if (leagueCounts[l] !== expected) failures.push(`${l} 球队数 ${leagueCounts[l] ?? 0}/${expected}`);
}
if (failures.length) {
  console.error('五大联赛名单检查失败：\n' + failures.join('\n'));
  process.exitCode = 1;
}
