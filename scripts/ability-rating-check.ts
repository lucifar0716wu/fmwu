/** 验证五星综合评分：基于真实数据，检查各位置评分分布合理、无NaN、范围1-5。 */
import { readFileSync } from 'node:fs';
import { MemoryRadarSource } from '../src/data/radar';
import { toAttributes, posToRole } from '../src/data/sofascore';
import { abilityScore, abilityStars } from '../src/ui/playerRating';

const data = JSON.parse(readFileSync('public/data/radar.json', 'utf8')) as {
  source: string; players: any[]; extras: Record<string, Record<string, number>>;
};
const src = new MemoryRadarSource(data.players, data.source, data.extras);

let fail = 0;
const ok = (c: boolean, m: string, d = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}${d ? ' — ' + d : ''}`); if (!c) fail++; };

const byRole: Record<string, number[]> = { GK: [], DEF: [], MID: [], FWD: [] };
let nanCount = 0;
let outOfRange = 0;
let min = 99, max = 0;

for (const prof of src.all()) {
  const role = posToRole(prof.pos);
  const attr = toAttributes(prof, src.extrasOf(prof.id));
  const stars = abilityStars(attr, role);
  const score = abilityScore(attr, role);
  if (!Number.isFinite(stars) || !Number.isFinite(score)) nanCount++;
  if (stars < 1 || stars > 5) outOfRange++;
  min = Math.min(min, stars); max = Math.max(max, stars);
  byRole[role].push(stars);
}

ok(nanCount === 0, '无 NaN', `NaN=${nanCount}`);
ok(outOfRange === 0, '评分均在 1–5', `min=${min.toFixed(2)} max=${max.toFixed(2)}`);

const avg = (a: number[]) => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
for (const r of ['GK','DEF','MID','FWD']) {
  const a = byRole[r];
  const spread = a.length ? Math.max(...a) - Math.min(...a) : 0;
  ok(a.length > 0 && spread > 0.5, `${r} 评分有区分度`, `${a.length}人 均=${avg(a).toFixed(2)} 跨度=${spread.toFixed(2)}`);
}

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
if (fail > 0) process.exit(1);
