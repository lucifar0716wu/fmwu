/**
 * 对比两份 radar.json 换算成引擎属性后的分布，用来检查数据源尺度变化。
 * 用法：npx tsx scripts/attr-compare.ts <旧 radar.json> <新 radar.json>
 */
import { readFileSync } from 'node:fs';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { extraFromSource, toAttributes } from '../src/data/sofascore';

const [, , oldPath, newPath] = process.argv;
if (!oldPath || !newPath) {
  console.error('用法: npx tsx scripts/attr-compare.ts <旧 radar.json> <新 radar.json>');
  process.exit(1);
}
interface Data {
  players: RadarProfile[];
  extras: Record<string, Record<string, number>>;
}
function load(path: string): MemoryRadarSource {
  const d = JSON.parse(readFileSync(path, 'utf8')) as Data;
  return new MemoryRadarSource(d.players, 'compare', d.extras ?? {});
}
const A = ['G', 'D', 'M', 'F'] as const;
const keys = ['pace', 'passing', 'finishing', 'dribbling', 'defending', 'keeping', 'stamina', 'strength', 'offBall', 'firstTouch', 'crossing', 'aerial', 'composure', 'vision', 'workRate', 'anticipation'] as const;
function summarize(src: MemoryRadarSource): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const pos of A) {
    const rows = src.all().filter((p) => p.pos === pos).map((p) => toAttributes(p, extraFromSource(src, p.id)));
    out[pos] = keys.map((k) => rows.reduce((s, r) => s + (r as unknown as Record<string, number>)[k], 0) / Math.max(1, rows.length));
  }
  return out;
}
const oldS = summarize(load(oldPath));
const newS = summarize(load(newPath));
for (const pos of A) {
  console.log(`\n${pos}`);
  console.log(keys.map((k, i) => `${k}: ${oldS[pos][i].toFixed(2)} -> ${newS[pos][i].toFixed(2)} (${(newS[pos][i] - oldS[pos][i]).toFixed(2)})`).join('\n'));
}
