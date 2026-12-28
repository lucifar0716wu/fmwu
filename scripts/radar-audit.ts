import { currentAbility } from '../src/engine/roleFit';
import { posToRole } from '../src/data/sofascore';
/** Audit roster freshness and player-rating data quality without modifying the source file. */
import { readFileSync, writeFileSync } from 'node:fs';
import type { RadarProfile } from '../src/data/radar';
import { toAttributes, type ExtraAttr } from '../src/data/sofascore';
import type { Attributes } from '../src/engine/types';

const [path = 'public/data/radar.json', output] = process.argv.slice(2);
const data = JSON.parse(readFileSync(path, 'utf8')) as {
  source?: string;
  built?: string | null;
  players?: RadarProfile[];
  extras?: Record<string, Record<string, number>>;
};
if (!Array.isArray(data.players)) throw new Error('radar.json 缺少 players 数组');

const players = data.players;
const ids = new Map<string, number>();
const positions: Record<string, number> = {};
const selectionPositions: Record<string, number> = {};
const sources: Record<string, number> = {};
const teams = new Map<string, RadarProfile[]>();
const axes = new Map<string, number[]>();
const mappedAttributes = new Map<string, number[]>();
const mappedOverall = new Map<string, number[]>();
const errors: string[] = [];
const warnings: string[] = [];
const requiredAxes: Record<RadarProfile['pos'], string[]> = {
  G: ['saves', 'aerial', 'anticipation', 'ball_distribution', 'tactical'],
  D: ['attacking', 'creativity', 'defending', 'tactical', 'technical'],
  M: ['attacking', 'creativity', 'defending', 'tactical', 'technical'],
  F: ['attacking', 'creativity', 'defending', 'tactical', 'technical'],
};
const validPositions = new Set(['G', 'D', 'M', 'F']);
if (!players.length) errors.push('球员列表为空');
if (!data.source) warnings.push('缺少数据来源标识');
if (!data.built) warnings.push('缺少名单构建时间，无法审计数据新鲜度');
let missingApps = 0;
let zeroApps = 0;
let positiveApps = 0;
let missingRatings = 0;

for (const [index, player] of players.entries()) {
  if (!player || !player.id || !player.name || !player.team || !player.pos) {
    errors.push(`球员记录 ${index} 缺少 id/name/team/pos`);
    continue;
  }
  if (!validPositions.has(player.pos)) {
    errors.push(`${player.name} (${player.id}) 的位置代码无效 ${player.pos}`);
    continue;
  }
  if (player.selectionPos && !validPositions.has(player.selectionPos)) {
    errors.push(`${player.name} (${player.id}) 的 selectionPos 无效 ${player.selectionPos}`);
  }
  ids.set(player.id, (ids.get(player.id) ?? 0) + 1);
  positions[player.pos] = (positions[player.pos] ?? 0) + 1;
  const selectedPosition = player.selectionPos ?? player.pos;
  selectionPositions[selectedPosition] = (selectionPositions[selectedPosition] ?? 0) + 1;
  sources[player.source || 'missing'] = (sources[player.source || 'missing'] ?? 0) + 1;
  const roster = teams.get(player.team) ?? [];
  roster.push(player);
  teams.set(player.team, roster);

  const mapped = toAttributes(player, data.extras?.[player.id] as ExtraAttr | undefined);
  for (const [key, value] of Object.entries(mapped)) {
    const group = `${player.pos}.${key}`;
    const values = mappedAttributes.get(group) ?? [];
    values.push(value);
    mappedAttributes.set(group, values);
  }
  const overall = currentAbility({attr:mapped,role:posToRole(selectedPosition)});
  const overallGroup = `${player.pos}.${player.source || 'missing'}`;
  const overallValues = mappedOverall.get(overallGroup) ?? [];
  overallValues.push(overall);
  mappedOverall.set(overallGroup, overallValues);

  if (!Array.isArray(player.axes) || player.axes.length !== 5) {
    errors.push(`${player.name} (${player.id}) 的能力维度不是 5 项`);
  } else {
    const presentAxes = new Set(player.axes.map((axis) => axis.key));
    if (presentAxes.size !== player.axes.length) errors.push(`${player.name} (${player.id}) 有重复能力维度`);
    const missing = requiredAxes[player.pos].filter((key) => !presentAxes.has(key));
    if (missing.length) errors.push(`${player.name} (${player.id}) 缺少位置所需维度 ${missing.join(', ')}`);
    for (const axis of player.axes) {
      if (!axis.key || !Number.isFinite(axis.value) || axis.value < 0 || axis.value > 100) {
        errors.push(`${player.name} (${player.id}) 的 ${axis.key || '未命名维度'} 越界或无效`);
        continue;
      }
      const values = axes.get(axis.key) ?? [];
      values.push(axis.value);
      axes.set(axis.key, values);
    }
  }

  if (player.apps === undefined || player.apps === null) missingApps++;
  else if (!Number.isFinite(player.apps) || player.apps < 0) errors.push(`${player.name} (${player.id}) 的 apps 无效`);
  else if (player.apps === 0) zeroApps++;
  else positiveApps++;

  if (player.rating === undefined || player.rating === null) missingRatings++;
  else if (!Number.isFinite(player.rating) || player.rating < 0 || player.rating > 10) {
    errors.push(`${player.name} (${player.id}) 的 rating 越界或无效`);
  }
}

const duplicates = [...ids.entries()].filter(([, count]) => count > 1).map(([id]) => id);
if (duplicates.length) errors.push(`发现重复球员 ID ${duplicates.slice(0, 12).join(', ')}`);
const positionGaps = [...teams.entries()]
  .filter(([, roster]) => !roster.some((p) => (p.selectionPos ?? p.pos) === 'G') || !roster.some((p) => (p.selectionPos ?? p.pos) === 'F'))
  .map(([team, roster]) => ({ team, goalkeeper: roster.some((p) => (p.selectionPos ?? p.pos) === 'G'), forward: roster.some((p) => (p.selectionPos ?? p.pos) === 'F') }));
if (positionGaps.length) errors.push(`${positionGaps.length} 支球队缺少门将位或前锋位球员`);
if (missingApps) warnings.push(`${missingApps} 人缺少 apps 样本字段`);
if (missingRatings) warnings.push(`${missingRatings} 人缺少外部评分字段`);
if (sources.estimated) warnings.push(`${sources.estimated} 人的能力来源标记为 estimated`);

function summarize(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return {
    count: values.length,
    min: sorted[0],
    p10: sorted[Math.floor((sorted.length - 1) * 0.1)],
    median: sorted[Math.floor(sorted.length / 2)],
    mean: +mean.toFixed(2),
    p90: sorted[Math.floor((sorted.length - 1) * 0.9)],
    max: sorted[sorted.length - 1],
  };
}
const axisSummary = Object.fromEntries([...axes.entries()].map(([key, values]) => [key, summarize(values)]));
const mappedAttributesByPosition = Object.fromEntries([...mappedAttributes.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([key, values]) => [key, summarize(values)]));
const mappedOverallByPositionAndSource = Object.fromEntries([...mappedOverall.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([key, values]) => [key, summarize(values)]));

const report = {
  valid: errors.length === 0,
  path,
  source: data.source ?? 'unknown',
  built: data.built ?? null,
  players: players.length,
  teams: teams.size,
  uniqueIds: ids.size,
  positions,
  selectionPositions,
  selectionPositionOverrides: players.filter((player) => player.selectionPos && player.selectionPos !== player.pos).length,
  sources,
  apps: { positive: positiveApps, zero: zeroApps, missing: missingApps },
  ratings: { present: players.length - missingRatings, missing: missingRatings },
  extras: Object.keys(data.extras ?? {}).length,
  teamPositionGaps: positionGaps,
  warnings,
  axisSummary,
  mappedAttributesByPosition,
  mappedOverallByPositionAndSource,
  errors,
};
if (output) {
  writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({
    valid: report.valid,
    source: report.source,
    built: report.built,
    players: report.players,
    teams: report.teams,
    positions: report.positions,
    selectionPositions: report.selectionPositions,
    selectionPositionOverrides: report.selectionPositionOverrides,
    sources: report.sources,
    apps: report.apps,
    ratings: report.ratings,
    teamPositionGaps: report.teamPositionGaps.length,
    warnings: report.warnings,
    errors: report.errors,
    output,
  }, null, 2));
} else {
  console.log(JSON.stringify(report, null, 2));
}
if (errors.length) process.exitCode = 1;
