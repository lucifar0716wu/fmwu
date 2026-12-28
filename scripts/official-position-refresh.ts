/** Dry-run or apply official EPL squad-position overlays while preserving source positions. */
import { readFileSync, writeFileSync } from 'node:fs';
import type { RadarProfile, RadarPos } from '../src/data/radar';

const radarPath = process.env.RADAR_PATH ?? 'public/data/radar.json';
const reportPath = process.argv[2] ?? 'docs/validation/official-squad-check-epl-2026-27-strict.json';
const apply = process.argv.includes('--apply');
const reportPathOut = process.argv.find((arg) => arg.startsWith('--report='))?.slice('--report='.length)
  ?? 'docs/validation/official-position-refresh-epl-2026-12-24.json';
const officialReport = JSON.parse(readFileSync(reportPath, 'utf8')) as {
  retrievedAt: string;
  season: string;
  league: string;
  teams: Array<{ nameMatches: Array<{ official: { id: string; name: string; position: RadarPos }; local: { id: string; name: string; pos: RadarPos }; score: number }> }>;
};
const radar = JSON.parse(readFileSync(radarPath, 'utf8')) as {
  source?: string;
  built?: string;
  players: RadarProfile[];
  extras?: Record<string, Record<string, number>>;
};
if (officialReport.season !== '2026/27' || officialReport.league !== 'EPL') throw new Error('名单快照不是预期的 EPL 2026/27 报告');
if (!officialReport.retrievedAt || !Array.isArray(officialReport.teams) || officialReport.teams.length !== 20) throw new Error('名单快照缺少 20 队完整核验数据');

const profiles = new Map(radar.players.map((player) => [player.id, player]));
const changes: Array<{ id: string; name: string; team: string; sourcePosition: RadarPos; selectionPosition: RadarPos; officialName: string; officialPosition: RadarPos; score: number }> = [];
const errors: string[] = [];
for (const team of officialReport.teams) {
  for (const match of team.nameMatches) {
    const player = profiles.get(match.local.id);
    if (!player) {
      errors.push(`找不到本地球员 ${match.local.name} (${match.local.id})`);
      continue;
    }
    if (player.league !== 'EPL') errors.push(`${player.name} (${player.id}) 不属于 EPL`);
    if (match.score < 0.9) errors.push(`${match.official.name} 的匹配置信度不足 ${match.score}`);
    if (player.pos !== match.local.pos) errors.push(`${player.name} 的快照位置与 radar.json 不一致`);
    if (player.pos !== match.official.position) {
      changes.push({ id: player.id, name: player.name, team: player.team, sourcePosition: player.pos, selectionPosition: match.official.position, officialName: match.official.name, officialPosition: match.official.position, score: match.score });
    }
  }
}
if (errors.length) throw new Error(errors.join('\n'));
if (new Set(changes.map((change) => change.id)).size !== changes.length) throw new Error('发现重复的本地球员位置覆盖');

const report = {
  mode: apply ? 'apply' : 'dry-run',
  season: officialReport.season,
  officialSnapshotRetrievedAt: officialReport.retrievedAt,
  radarBuilt: radar.built ?? null,
  source: 'Premier League official current squad position groups',
  profilesReviewed: officialReport.teams.reduce((sum, team) => sum + team.nameMatches.length, 0),
  uniqueProfileIds: new Set(officialReport.teams.flatMap((team) => team.nameMatches.map((match) => match.local.id))).size,
  selectionPositionOverrides: changes.length,
  preservedSourcePositions: true,
  changes,
};

if (apply) {
  for (const player of radar.players) {
    if (player.selectionPosSource === 'PL 2026/27 official squad') {
      delete player.selectionPos;
      delete player.selectionPosSource;
    }
  }
  for (const change of changes) {
    const player = profiles.get(change.id)!;
    player.selectionPos = change.selectionPosition;
    player.selectionPosSource = 'PL 2026/27 official squad';
  }
  writeFileSync(radarPath, JSON.stringify(radar));
}
writeFileSync(reportPathOut, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ...report, changes: changes.slice(0, 16), reportPathOut, radarPath: apply ? radarPath : undefined }, null, 2));
