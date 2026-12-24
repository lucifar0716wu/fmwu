/**
 * 验证第一档新增战术开关确实影响引擎行为。
 * 方法：同一批球队、同一种子，把某开关设为均衡(0.5)与极端(0/1)，各跑 N 场，
 * 比较关键统计指标是否有差异。
 * 用法：npx tsx scripts/tactics-options-check.ts
 */
import { readFileSync } from 'node:fs';
import { createMatch, runToEnd, startMatch, DEFAULT_PARAMS, DEFAULT_TACTICS } from '../src/engine/engine';
import { tacMods } from '../src/engine/tactics';
import { DBG, resetDbg } from '../src/engine/debug';
import { MemoryRadarSource } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';
import { RNG } from '../src/engine/rng';
import type { MatchState, Tactics, Team } from '../src/engine/types';

let fail = 0;
const ok = (cond: boolean, msg: string, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}${detail ? ' — ' + detail : ''}`);
  if (!cond) fail++;
};

const data = JSON.parse(readFileSync('public/data/radar.json', 'utf8')) as {
  source: string; players: any[]; extras: Record<string, Record<string, number>>;
};
const source = new MemoryRadarSource(data.players, data.source, data.extras);
function mkTeams(): Team[] {
  const names = source.teams().slice(0, 12);
  const colors = ['#d6453d', '#2f6fd6', '#3fb950', '#d29922', '#8b5cf6', '#0ea5e9'];
  return names.map((name, i) => {
    const profiles = source.byTeam(name);
    const extras: Record<string, ExtraAttr> = {};
    for (const p of profiles) { const e = extraFromSource(source, p.id); if (e) extras[p.id] = e; }
    return buildSquad(profiles, { name, short: `T${i}`, color: colors[i % colors.length], color2: '#fff', formation: i % 2 ? '4-3-3' : '4-4-2', extras }).team;
  });
}
const teams = mkTeams();

type Metric = (s: MatchState) => number;
function run(seed: number, tac: Partial<Tactics>, metric: Metric, n = 24): number {
  let sum = 0;
  for (let k = 0; k < n; k++) {
    const a = teams[(k * 2) % teams.length];
    const b = teams[(k * 2 + 1) % teams.length];
    const s = createMatch([a, b], seed + k, { ...DEFAULT_PARAMS });
    s.tactics[0] = { ...DEFAULT_TACTICS, ...tac };
    s.tactics[1] = { ...DEFAULT_TACTICS, ...tac };
    // Prevent coach adaptation from overwriting the exact value being checked.
    s.aiSides = [false, false];
    startMatch(s);
    runToEnd(s);
    sum += metric(s);
  }
  return sum / n;
}

const goals = (s: MatchState) => s.stats[0].goals + s.stats[1].goals;
const shots = (s: MatchState) => s.stats[0].shots + s.stats[1].shots;
const passLength = (s: MatchState) => {
  const passes = s.stats[0].passes + s.stats[1].passes;
  return passes ? (s.stats[0].passMetres + s.stats[1].passMetres) / passes : 0;
};

// 用 debug 计数器需要 resetDbg；这里改用更稳妥的：直接比较进球/射门/传球等常规统计
const cases: { name: string; field: keyof Tactics; low: number; high: number; metric: Metric; minDiff: number }[] = [
  { name: '远射倾向影响射门', field: 'longShots', low: 0, high: 1, metric: shots, minDiff: 0.3 },
  { name: '防守转换影响进球', field: 'defTransition', low: 0, high: 1, metric: goals, minDiff: 0.1 },
];

for (const c of cases) {
  const lo = run(1000, { [c.field]: c.low }, c.metric);
  const hi = run(1000, { [c.field]: c.high }, c.metric);
  const diff = Math.abs(hi - lo);
  ok(diff >= c.minDiff, c.name, `低档=${lo.toFixed(2)} 高档=${hi.toFixed(2)} 差=${diff.toFixed(2)}`);
}

function dribbleDecisionsFor(style: number): number {
  resetDbg();
  for (let k = 0; k < 24; k++) {
    const s = createMatch([teams[(k * 2) % teams.length], teams[(k * 2 + 1) % teams.length]], 1000 + k, { ...DEFAULT_PARAMS });
    s.tactics[0] = { ...DEFAULT_TACTICS, dribbleStyle: style };
    s.tactics[1] = { ...DEFAULT_TACTICS, dribbleStyle: style };
    s.aiSides = [false, false];
    startMatch(s);runToEnd(s);
  }
  return DBG.decideDribbles;
}
const dribblesLow=dribbleDecisionsFor(0),dribblesHigh=dribbleDecisionsFor(1);
ok(dribblesHigh>dribblesLow,'盘带倾向影响盘带决策',`低档=${dribblesLow} 高档=${dribblesHigh}`);

// 进攻转换：读每队自己的窗口计数，避免全局 DBG 混入其他样本。
function counterShotsFor(transition: number): number {
  let starts = 0;
  for (let k = 0; k < 24; k++) {
    const s = createMatch([teams[(k * 2) % teams.length], teams[(k * 2 + 1) % teams.length]], 1000 + k, { ...DEFAULT_PARAMS });
    s.tactics[0] = { ...DEFAULT_TACTICS, attackTransition: transition };
    s.tactics[1] = { ...DEFAULT_TACTICS, attackTransition: transition };
    s.aiSides = [false, false];
    startMatch(s);
    runToEnd(s);
    starts += s.stats[0].counters;
  }
  return starts;
}
const csOff = counterShotsFor(0);
const csFast = counterShotsFor(1);
ok(csOff === 0 && csFast > 0, '进攻转换控制反击窗口开关', `保持阵型=${csOff}（应0） 快速反击=${csFast}（应>0）`);

// 确定性：默认战术同种子跑两次应完全一致
const d1 = run(2000, {}, goals, 8);
const d2 = run(2000, {}, goals, 8);
ok(d1 === d2, '相同种子结果确定一致', `${d1.toFixed(2)} vs ${d2.toFixed(2)}`);

// 中性值精确断言：0.5 均衡时，所有派生倍率必须等于「未启用战术」的基准值
{
  const s = createMatch([teams[0], teams[1]], 1, { ...DEFAULT_PARAMS });
  const tm = tacMods(s, 0);
  const p = (s as any).p;
  ok(Math.abs(tm.counterDurK - 1) < 1e-9, '均衡档 counterDurK = 1', String(tm.counterDurK));
  ok(Math.abs(tm.counterRunK - 1) < 1e-9, '均衡档 counterRunK = 1', String(tm.counterRunK));
  ok(Math.abs(tm.counterProgK - 1) < 1e-9, '均衡档 counterProgK = 1', String(tm.counterProgK));
  ok(Math.abs(tm.counterThinkK - 1) < 1e-9, '均衡档 counterThinkK = 1', String(tm.counterThinkK));
  ok(tm.counterOn === 1, '均衡档反击启用');
  ok(Math.abs(tm.engageK - 1) < 1e-9, '均衡档 engageK = 1', String(tm.engageK));
  ok(Math.abs(tm.lowCrossRate - p.lowCrossRate) < 1e-9, '均衡档 lowCrossRate 用全局基准');
  ok(Math.abs(tm.gkLongRate - p.gkLongRate) < 1e-9, '均衡档 gkLongRate 用全局基准');
  ok(Math.abs(tm.trapSide) < 1e-9, '均衡档 trapSide = 0（无横向诱导）');
  ok(Math.abs(tm.lineCompactK - p.lineCompactK) < 1e-9, '均衡档 lineCompactK 用全局基准');
  // 第二档中性值
  ok(Math.abs(tm.spaceWeight - 1) < 1e-9, '均衡档 spaceWeight = 1', String(tm.spaceWeight));
  ok(Math.abs(tm.channelBias) < 1e-9, '均衡档 channelBias = 0', String(tm.channelBias));
  ok(Math.abs(tm.patienceK - 1) < 1e-9, '均衡档 patienceK = 1', String(tm.patienceK));
  ok(Math.abs(tm.overlapK - 1) < 1e-9, '均衡档 overlapK = 1', String(tm.overlapK));
}

// 第二档开关生效
{
  const cases2: { name: string; field: keyof Tactics; low: number; high: number; metric: Metric; minDiff: number }[] = [
    { name: '接球方式影响平均传球长度', field: 'passStyle', low: 0, high: 1, metric: passLength, minDiff: 0.2 },
    { name: '耐心影响射门', field: 'patience', low: 0, high: 1, metric: shots, minDiff: 0.2 },
    { name: '推进通道影响射门', field: 'progChannel', low: 0, high: 1, metric: shots, minDiff: 0.1 },
  ];
  for (const c of cases2) {
    const lo = run(3000, { [c.field]: c.low }, c.metric, 16);
    const hi = run(3000, { [c.field]: c.high }, c.metric, 16);
    const diff = Math.abs(hi - lo);
    ok(diff >= c.minDiff, c.name, `低档=${lo.toFixed(2)} 高档=${hi.toFixed(2)} 差=${diff.toFixed(2)}`);
  }
}

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
if (fail > 0) process.exit(1);
