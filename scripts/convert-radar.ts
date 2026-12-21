/**
 * 把 `球员能力图.html` 同目录的 players.js 转成前端能直接 fetch 的 radar.json。
 *
 * 用法：
 *   npx tsx scripts/convert-radar.ts <players.js 路径> [tier1 json 路径] [输出路径]
 * 默认输出到 public/data/radar.json。
 *
 * players.js 是「var PLAYERS = [...]」这种脚本，不是 JSON，所以这里用 Function 求值后再取。
 * 路径都走命令行参数，仓库里不写死任何本机绝对路径。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_RADAR_LABEL, toRadarProfile, type ExtraAttr, type SofaRadarLabel, type SofaRawPlayer } from '../src/data/sofascore';

const [, , srcPath, tier1Path, outPath = 'public/data/radar.json'] = process.argv;
if (!srcPath) {
  console.error('用法: npx tsx scripts/convert-radar.ts <players.js> [tier1.json] [out.json]');
  process.exit(1);
}

const src = readFileSync(srcPath, 'utf8');
// players.js 形如 `var PLAYERS = [...]; var RADAR_LABEL = {...};`，不是 JSON。
// 在函数体里求值（var 声明变成局部变量），再把需要的三个全局取出来。
const globals = new Function(
  `var PLAYERS, RADAR_LABEL, PLAYERS_META;\n${src}\n;\nreturn { PLAYERS: typeof PLAYERS !== 'undefined' ? PLAYERS : [], RADAR_LABEL: typeof RADAR_LABEL !== 'undefined' ? RADAR_LABEL : {}, PLAYERS_META: typeof PLAYERS_META !== 'undefined' ? PLAYERS_META : {} };`,
)() as { PLAYERS: SofaRawPlayer[]; RADAR_LABEL: SofaRadarLabel; PLAYERS_META: Record<string, unknown> };

const labels: SofaRadarLabel = { ...DEFAULT_RADAR_LABEL, ...globals.RADAR_LABEL };
const players = globals.PLAYERS.map((p) => toRadarProfile(p, labels));

/** 可选：从 tier1 的赛季统计里补身体数据（五维里没有速度/对抗） */
const extras: Record<string, ExtraAttr> = {};
if (tier1Path) {
  const t1 = JSON.parse(readFileSync(tier1Path, 'utf8')) as Array<{
    key?: string;
    data?: { players?: Array<{ player?: { id?: number }; id?: number; statistics?: Record<string, number> }> };
  }>;
  for (const rec of t1) {
    for (const pl of rec.data?.players ?? []) {
      const id = pl.player?.id ?? pl.id;
      const s = pl.statistics ?? {};
      if (id == null) continue;
      const e: ExtraAttr = {};
      if (typeof s.top_speed === 'number' && s.top_speed > 0) e.topSpeed = s.top_speed;
      if (typeof s.number_of_sprints_per90 === 'number') e.sprintsPer90 = s.number_of_sprints_per90;
      if (typeof s.total_duels_won_percentage === 'number' && s.total_duels_won_percentage > 0) e.duelWonPct = s.total_duels_won_percentage;
      if (typeof s.accurate_passes_percentage === 'number' && s.accurate_passes_percentage > 0) e.passPct = s.accurate_passes_percentage;
      if (Object.keys(e).length) extras[String(id)] = e;
    }
  }
}

const teams: Record<string, number> = {};
for (const p of players) teams[p.team] = (teams[p.team] ?? 0) + 1;

const out = {
  source: 'sofascore',
  built: globals.PLAYERS_META?.built ?? null,
  label: labels,
  teams,
  players,
  extras,
};
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(out));
console.log(`写入 ${outPath}`);
console.log(`球员 ${players.length} 人，球队 ${Object.keys(teams).length} 支，带身体数据 ${Object.keys(extras).length} 人`);
console.log(`来源分布`, JSON.stringify(players.reduce((m: Record<string, number>, p) => ((m[p.source] = (m[p.source] ?? 0) + 1), m), {})));
