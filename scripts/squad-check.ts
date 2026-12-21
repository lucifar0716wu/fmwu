/**
 * 验证五维图接口层：读 public/data/radar.json，给每支球队拼出首发+替补，
 * 打印凑人时的告警，再挑两队真踢一场，看引擎能不能正常吃下真实球员。
 *
 * 用法：npx tsx scripts/squad-check.ts [主队] [客队]
 */
import { readFileSync } from 'node:fs';
import { createMatch, demoTeams, runToEnd, startMatch, possession, RNG, DEFAULT_PARAMS } from '../src/engine/engine';
import type { Team } from '../src/engine/types';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { buildSquad, extraFromSource, toAttributes, type ExtraAttr } from '../src/data/sofascore';

const data = JSON.parse(readFileSync('public/data/radar.json', 'utf8')) as {
  source: string;
  players: RadarProfile[];
  extras: Record<string, Record<string, number>>;
};
const source = new MemoryRadarSource(data.players, data.source, data.extras);

const COLORS = ['#d6453d', '#2f6fd6', '#3fb950', '#d29922', '#8b5cf6', '#f85149', '#0ea5e9', '#f97316', '#14b8a6', '#e11d48'];
const teams = source.teams();
const built = new Map<string, Team>();
const allWarnings: string[] = [];

teams.forEach((name, i) => {
  const profiles = source.byTeam(name);
  const extras: Record<string, ExtraAttr> = {};
  for (const p of profiles) {
    const e = extraFromSource(source, p.id);
    if (e) extras[p.id] = e;
  }
  const res = buildSquad(profiles, {
    name,
    short: name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || `T${i}`,
    color: COLORS[i % COLORS.length],
    color2: '#ffffff',
    formation: i % 2 === 0 ? '4-3-3' : '4-4-2',
    extras,
  });
  built.set(name, res.team);
  allWarnings.push(...res.warnings);
});

console.log(`球队 ${teams.length} 支，球员 ${data.players.length} 人，告警 ${allWarnings.length} 条`);
for (const w of allWarnings) console.log('  ! ' + w);

const avgAttr = (t: Team): number => {
  const keys = ['pace', 'passing', 'finishing', 'dribbling', 'defending', 'stamina', 'strength'] as const;
  let s = 0;
  let n = 0;
  for (const p of t.players) for (const k of keys) { s += p.attr[k]; n++; }
  return s / n;
};
const rows = [...built.values()]
  .map((t) => ({ name: t.name, n: t.players.length + t.subs.length, avg: avgAttr(t), strength: t.strength }))
  .sort((a, b) => b.avg - a.avg);
console.log('\n球队实力（首发七项属性均值，1..20）');
for (const r of rows) console.log(`  ${r.name.padEnd(26)} 人数 ${r.n}  均值 ${r.avg.toFixed(2)}  strength ${r.strength.toFixed(2)}`);

const [home = teams[0], away = teams[1] ?? teams[0]] = process.argv.slice(2);
const ht = built.get(home);
const at = built.get(away);
if (!ht || !at) {
  console.error(`找不到球队：${home} / ${away}。可选：${teams.join(', ')}`);
  process.exit(1);
}
const show = (t: Team, label: string): void => {
  console.log(`\n${label} ${t.name}（${t.formation}）`);
  for (const p of t.players) {
    const a = p.attr;
    console.log(
      `  ${String(p.number).padStart(2)} ${p.role.padEnd(3)} ${p.name.padEnd(24)} 速${String(a.pace).padStart(2)} 传${String(a.passing).padStart(2)} 射${String(a.finishing).padStart(2)} 盘${String(a.dribbling).padStart(2)} 防${String(a.defending).padStart(2)} 体${String(a.stamina).padStart(2)} 壮${String(a.strength).padStart(2)}  ${p.meta?.radarId ?? '-'}`,
    );
  }
};
show(ht, '主队');
show(at, '客队');

const s = createMatch([ht, at], 42, DEFAULT_PARAMS, 0);
startMatch(s);
runToEnd(s);
const [a, b] = s.stats;
console.log(`\n${ht.name} ${a.goals}:${b.goals} ${at.name}（xG ${a.xg.toFixed(2)} : ${b.xg.toFixed(2)}）`);
console.log(`射门 ${a.shots}:${b.shots}  控球 ${(possession(s, 0) * 100).toFixed(0)}%  传球 ${a.passes}:${b.passes}`);

// 虚构球员的对照组，确认换算后的属性量级和原来的随机生成差不多
const rng = new RNG(1);
const [d1, d2] = demoTeams(rng);
console.log(`\n虚构球队对照：${d1.name} 均值 ${avgAttr(d1).toFixed(2)}，${d2.name} 均值 ${avgAttr(d2).toFixed(2)}`);
const sample = data.players.find((p) => p.name === 'Bukayo Saka');
if (sample) console.log('换算示例 Saka:', JSON.stringify(toAttributes(sample, extraFromSource(source, sample.id))));
