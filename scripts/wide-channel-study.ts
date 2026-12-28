/**
 * 边路推进价值研究：使用平衡夹具（同阵容正反、先开球权平衡），单变量 progChannel。
 * 用法：npx tsx scripts/wide-channel-study.ts <pairs>=96 <mode>=real|demo <seedA>=2026 <seedB>=8675309 [out.json]
 */
import { writeFileSync } from 'node:fs';
import { setTactics, startMatch, runToEnd } from '../src/engine/engine';
import { fixture, realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';
import { mean, pairedEstimate } from './lib/stats';
import type { TeamStats } from '../src/engine/types';

const [rawN = '96', mode = 'real', rawSeedA = '2026', rawSeedB = '8675309', out] = process.argv.slice(2);
const pairsPerSeed = Number(rawN), seedA = Number(rawSeedA), seedB = Number(rawSeedB);
if (!Number.isInteger(pairsPerSeed) || pairsPerSeed < 32 || pairsPerSeed % 2 !== 0)
  throw Error('每种种子的配对数必须是 ≥32 的偶数');
if (mode !== 'real' && mode !== 'demo') throw Error('mode 必须为 real 或 demo');
if (!Number.isSafeInteger(seedA) || !Number.isSafeInteger(seedB) || seedA === seedB)
  throw Error('两个种子必须是互不相同的整数');
const teams = mode === 'real' ? realTeams(null) : null;
if (mode === 'real' && (!teams || teams.length < 2)) throw Error('真实阵容不可用');

type Metrics = {
  passes: number; widePasses: number; wideShare: number; crosses: number; cutbacks: number;
  overlapRuns: number; overlapTargets: number; overlapReceives: number; overlapDeliveries: number;
  shots: number; boxShots: number; xg: number; goals: number; corners: number;
  oppXg: number; oppShots: number; netXg: number; switches: number; directPasses: number;
};

function play(i: number, seed: number, channel: number): Metrics {
  const s = fixture(i, seed, teams);
  s.aiSides = [false, false];
  setTactics(s, 0, { progChannel: channel }, '边路通道价值研究');
  setTactics(s, 1, { progChannel: 0.5 }, '对手默认通道');
  startMatch(s);
  runToEnd(s);
  if (!s.done) throw Error('未完场 ' + i);
  const a: TeamStats = s.stats[0], b: TeamStats = s.stats[1];
  const boxShots = s.events.filter(e => {
    if (e.type !== 'shot' || e.side !== 0) return false;
    const dir = e.attackDir ?? (e.half === s.half ? s.dir[0] : -s.dir[0]);
    const gx = dir === 1 ? 105 : 0;
    return Math.abs(e.x - gx) <= 16.5 && Math.abs(e.y - 34) <= 20.16;
  }).length;
  return {
    passes: a.passes, widePasses: a.widePasses, wideShare: a.widePasses / Math.max(1, a.passes),
    crosses: a.crosses, cutbacks: a.cutbacks,
    overlapRuns: a.overlapRuns, overlapTargets: a.overlapTargets,
    overlapReceives: a.overlapReceives, overlapDeliveries: a.overlapDeliveries,
    shots: a.shots, boxShots, xg: a.xg, goals: a.goals, corners: a.corners,
    oppXg: b.xg, oppShots: b.shots, netXg: a.xg - b.xg,
    switches: a.switches, directPasses: a.directPasses,
  };
}

type Pair = { seed: number; index: number; central: Metrics; wide: Metrics; neutral: Metrics };
// 单次 parallel：子进程按 argv 重启并从头执行，顺序调用两次 parallel 会让第二轮拿到第一轮种子的结果。
const flatRows = await parallel(import.meta.url, pairsPerSeed * 2, (idx): Pair => {
  const seed = idx < pairsPerSeed ? seedA : seedB;
  const i = idx % pairsPerSeed;
  return {
    seed, index: i,
    central: play(i, seed, 0.2),
    neutral: play(i, seed, 0.5),
    wide: play(i, seed, 0.85),
  };
});
if (!flatRows) process.exit(0);
const allPairs = flatRows;
for (const seed of [seedA, seedB]) {
  const seedPairs = allPairs.filter(r => r.seed === seed);
  if (seedPairs.length !== pairsPerSeed) throw Error('种子样本不完整 ' + seed);
  const summary = (key: 'central' | 'neutral' | 'wide') => {
    const sub = seedPairs.map(r => r[key]);
    return Object.fromEntries((Object.keys(sub[0]) as (keyof Metrics)[]).map(k => [k, +mean(sub.map(r => r[k])).toFixed(3)]));
  };
  console.log(JSON.stringify({ seed, pairs: seedPairs.length, central: summary('central'), neutral: summary('neutral'), wide: summary('wide') }));
}
// 种子间独立复现检查：两个种子的配对差不应完全相等
for (const k of ['widePasses', 'xg', 'shots'] as const) {
  const d0 = mean(allPairs.filter(r => r.seed === seedA).map(r => r.wide[k] - r.central[k]));
  const d1 = mean(allPairs.filter(r => r.seed === seedB).map(r => r.wide[k] - r.central[k]));
  if (d0 === d1) throw Error('两个独立种子的配对差完全相同，疑似分片串种子: ' + k);
}

const comparisons: Record<string, unknown> = {};
for (const [label, field] of [['wideVsCentral', 'central'], ['wideVsNeutral', 'neutral'], ['centralVsNeutral', 'neutral']] as const) {
  const other = label === 'centralVsNeutral' ? 'central' : 'wide';
  comparisons[label] = Object.fromEntries((Object.keys(allPairs[0][field]) as (keyof Metrics)[]).map(k => {
    const p = pairedEstimate(allPairs.map(r => r[field][k]), allPairs.map(r => r[other][k]), 4);
    return [k, { base: +p.meanA.toFixed(3), target: +p.meanB.toFixed(3), delta: +p.delta.toFixed(3), ci95: p.ci95, signal: p.signal }];
  }));
}
const report = {
  mode, pairsPerSeed, seeds: [seedA, seedB], totalPairs: allPairs.length,
  balancedFixtures: true, ai: false, teams: teams ? [teams[0].name, teams[1].name] : 'demo',
  design: { central: 0.2, neutral: 0.5, wide: 0.85 },
  comparisons,
};
const json = JSON.stringify(report, null, 2) + '\n';
if (out) writeFileSync(out, json);
console.log('=== PAIRED COMPARISONS ===');
for (const [label, metrics] of Object.entries(comparisons)) {
  console.log(label);
  for (const k of ['wideShare', 'widePasses', 'crosses', 'cutbacks', 'shots', 'boxShots', 'xg', 'netXg', 'corners', 'switches'] as const) {
    const m = (metrics as Record<string, { delta: number; ci95: number[] }>)[k];
    console.log('  ', k, m.delta, m.ci95);
  }
}
