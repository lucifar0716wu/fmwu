/**
 * 带球/传球倾向诊断：一次跑多组参数，打印决策构成、成功过人和关键 KPI。
 *
 * 用法：
 *   npx tsx scripts/dribble-check.ts [场数=80] [--teams real|demo] [--seed 1] --set "dribbleW=0.9,dribbleProg=0.15" --set "..."
 */
import { existsSync, readFileSync } from 'node:fs';
import { createMatch, DEFAULT_PARAMS, demoTeams, RNG, runToEnd, startMatch } from '../src/engine/engine';
import { DBG, resetDbg } from '../src/engine/debug';
import type { Params, Team } from '../src/engine/types';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};
const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 80);
const teamMode = flag('teams') ?? 'demo';
const seed0 = Number(flag('seed') ?? 1);

const sets: Record<string, number>[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] !== '--set') continue;
  const o: Record<string, number> = {};
  for (const kv of (args[i + 1] ?? '').split(',')) {
    const [k, v] = kv.split('=');
    if (k && v !== undefined && k.trim() !== '') o[k.trim()] = Number(v);
  }
  sets.push(o);
}
if (!sets.length) sets.push({});

function realTeams(): Team[] | null {
  const path = 'public/data/radar.json';
  if (!existsSync(path)) return null;
  const data = JSON.parse(readFileSync(path, 'utf8')) as { source: string; players: RadarProfile[]; extras: Record<string, Record<string, number>> };
  const source = new MemoryRadarSource(data.players, data.source, data.extras);
  return source.teams().map((name, i) => {
    const profiles = source.byTeam(name);
    const extras: Record<string, ExtraAttr> = {};
    for (const p of profiles) {
      const e = extraFromSource(source, p.id);
      if (e) extras[p.id] = e;
    }
    return buildSquad(profiles, {
      name,
      short: `T${i}`,
      color: '#888',
      color2: '#fff',
      formation: i % 2 === 0 ? '4-3-3' : '4-4-2',
      extras,
    }).team;
  });
}

const teams = teamMode === 'demo' ? null : realTeams();

interface Row {
  n: number;
  passes: number;
  passesOk: number;
  shots: number;
  onTarget: number;
  goals: number;
  xg: number;
  dribbles: number;
  hw: number;
  dr: number;
  aw: number;
}

function run(params: Params): Row {
  resetDbg();
  const r: Row = { n: 0, passes: 0, passesOk: 0, shots: 0, onTarget: 0, goals: 0, xg: 0, dribbles: 0, hw: 0, dr: 0, aw: 0 };
  for (let i = 0; i < N; i++) {
    const rng = new RNG(seed0 * 1000003 + i);
    let pair: [Team, Team];
    if (teams && teams.length >= 2) {
      const h = teams[Math.floor(rng.next() * teams.length)];
      let aw = teams[Math.floor(rng.next() * teams.length)];
      if (aw === h) aw = teams[(teams.indexOf(h) + 1) % teams.length];
      pair = [h, aw];
    } else {
      pair = demoTeams(rng);
    }
    const s = createMatch(pair, seed0 * 7919 + i, params, (i % 2) as 0 | 1);
    startMatch(s);
    runToEnd(s);
    if (!s.done) continue;
    const [a, b] = s.stats;
    r.n++;
    r.passes += a.passes + b.passes;
    r.passesOk += a.passesOk + b.passesOk;
    r.shots += a.shots + b.shots;
    r.onTarget += a.onTarget + b.onTarget;
    r.goals += a.goals + b.goals;
    r.xg += a.xg + b.xg;
    if (a.goals > b.goals) r.hw++;
    else if (a.goals < b.goals) r.aw++;
    else r.dr++;
    for (const p of s.players) r.dribbles += p.st.dribbles;
  }
  return r;
}

const cols: [string, (r: Row) => string][] = [
  ['传球/队', (r) => (r.passes / 2 / r.n).toFixed(0)],
  ['成功率%', (r) => ((100 * r.passesOk) / Math.max(1, r.passes)).toFixed(1)],
  ['射门/队', (r) => (r.shots / 2 / r.n).toFixed(1)],
  ['射正/队', (r) => (r.onTarget / 2 / r.n).toFixed(2)],
  ['进球/队', (r) => (r.goals / 2 / r.n).toFixed(2)],
  ['xG/队', (r) => (r.xg / 2 / r.n).toFixed(2)],
  ['主/平/客%', (r) => `${((100 * r.hw) / r.n).toFixed(0)}/${((100 * r.dr) / r.n).toFixed(0)}/${((100 * r.aw) / r.n).toFixed(0)}`],
  ['过人/队', (r) => (r.dribbles / 2 / r.n).toFixed(2)],
  ['决策传/场', () => (DBG.decidePasses / N).toFixed(1)],
  ['决策带/场', () => (DBG.decideDribbles / N).toFixed(1)],
  ['决策射/场', () => (DBG.decideShots / N).toFixed(1)],
  ['决策解/场', () => (DBG.decideClears / N).toFixed(1)],
  ['带球占比%', () => ((100 * DBG.decideDribbles) / Math.max(1, DBG.decidePasses + DBG.decideDribbles + DBG.decideShots + DBG.decideClears)).toFixed(1)],
  ['抢断成/队', () => (DBG.tackleWins / 2 / N).toFixed(2)],
];

console.log(`每组 ${N} 场，${teamMode}，seed ${seed0}`);
console.log(`${'组'.padEnd(4)} ${cols.map(([n]) => n.padStart(9)).join(' ')}`);
const failures: string[] = [];
sets.forEach((o, i) => {
  const params: Params = { ...DEFAULT_PARAMS, ...o };
  const r = run(params);
  const label = Object.keys(o).length
    ? Object.entries(o)
        .map(([k, v]) => `${k}=${v}`)
        .join(' ')
        .slice(0, 64)
    : '默认';
  console.log(`${String(i + 1).padEnd(4)} ${cols.map(([, f]) => f(r).padStart(9)).join(' ')}   ${label}`);
  // 第 1 组视为基线做回归护栏；--set 追加的参数组只做诊断对照，不强行用基线阈值约束。
  if (i === 0) {
    const goalsPerTeam = r.goals / (2 * Math.max(1, r.n));
    const shotsPerTeam = r.shots / (2 * Math.max(1, r.n));
    const passPct = (100 * r.passesOk) / Math.max(1, r.passes);
    if (r.n !== N || !Number.isFinite(r.xg + r.dribbles)) failures.push(`完成比赛数或统计异常 ${r.n}/${N}`);
    // 小样本（<16 场）进球和射门方差大，只对 ≥16 场样本启用分布护栏，避免抽样误报。
    if (N >= 16) {
      if (goalsPerTeam < 0.8 || goalsPerTeam > 2.2) failures.push(`基线场均进球（每队）越界 ${goalsPerTeam.toFixed(2)}（要求 0.8–2.2）`);
      if (shotsPerTeam < 7 || shotsPerTeam > 20) failures.push(`基线场均射门（每队）越界 ${shotsPerTeam.toFixed(2)}（要求 7–20）`);
      if (passPct < 65 || passPct > 93) failures.push(`基线传球成功率越界 ${passPct.toFixed(1)}%（要求 65–93%）`);
    }
  }
});
if (failures.length) {
  console.error('带球/传球基线检查失败：\n' + failures.join('\n'));
  process.exitCode = 1;
}
