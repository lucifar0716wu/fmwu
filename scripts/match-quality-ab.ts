/**
 * 预注册配对 A/B 实验（PLAN.md 2026-12-28）：
 * 1A 小禁区三处修正、1B-1 边路推进、1B-2 防线纵深、1B-3 强弱胜率、4 远射占比复核。
 * 全部使用 fixtures.ts 平衡夹具，单变量同种子配对，pairedEstimate 95% CI，real/demo 分开，两个独立种子。
 * 用法：npx tsx scripts/match-quality-ab.ts sixyard|wide|line|strength|longshot <pairsPerSeed>
 */
import { writeFileSync } from 'node:fs';
import { createMatch, demoTeams, RNG, startMatch, runToEnd, DEFAULT_PARAMS } from '../src/engine/engine';
import { setTactics } from '../src/engine/tactics';
import { playerValue } from '../src/engine/ai';
import { fixture, realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';
import { pairedEstimate, type PairedEstimate } from './lib/stats';
import type { MatchState, Params, Team } from '../src/engine/types';

const [group, rawPairs = '128', rawOut] = process.argv.slice(2);
const pairs = Number(rawPairs);
if (!['sixyard', 'wide', 'line', 'strength', 'longshot'].includes(group)) throw Error('unknown group ' + group);
if (!Number.isInteger(pairs) || pairs < 16) throw Error('pairs must be integer >= 16');
const seeds = [2026, 8675309];
const demo = demoTeams(new RNG(4123));
const real = realTeams(null);
if (!real?.length) throw Error('real teams unavailable');

interface Row {
  shots: number; onTarget: number; goals: number; xg: number; conceded: number; concededXg: number;
  passes: number; passesOk: number; widePasses: number; crosses: number; cutbacks: number;
  smallBoxShots: number; smallBoxXg: number; longGoals22: number; longGoals25: number; longShots22: number;
  duelAttempts: number; fouls: number; offsides: number; corners: number;
}
function row(s: MatchState): Row {
  const [a, b] = s.stats;
  let smallBoxShots = 0, smallBoxXg = 0, longGoals22 = 0, longGoals25 = 0, longShots22 = 0;
  let lastShot: { side: number; x: number; y: number; t: number } | null = null;
  for (const e of s.events) {
    if (e.type !== 'shot') continue;
    // 必须用 attackDir 还原射门方球门，e.side 在部分事件里表示事件关联方而非射门方向
    const gx = (e.attackDir ?? 1) > 0 ? 105 : 0;
    const d = Math.hypot(e.x - gx, 34 - e.y);
    if (d < 9) { smallBoxShots++; smallBoxXg += e.xg || 0; }
    if (d > 22) longShots22++;
    if (e.result === 'goal') {
      if (d > 22) longGoals22++;
      if (d > 25) longGoals25++;
    }
    lastShot = { side: e.side, x: e.x, y: e.y, t: e.t };
  }
  void lastShot;
  return {
    shots: a.shots + b.shots, onTarget: a.onTarget + b.onTarget, goals: a.goals + b.goals,
    xg: a.xg + b.xg, conceded: a.goals + b.goals, concededXg: a.xg + b.xg,
    passes: a.passes + b.passes, passesOk: a.passesOk + b.passesOk,
    widePasses: a.widePasses + b.widePasses, crosses: a.crosses + b.crosses,
    cutbacks: a.cutbacks + b.cutbacks, smallBoxShots, smallBoxXg,
    longGoals22, longGoals25, longShots22,
    duelAttempts: a.duelAttempts + b.duelAttempts, fouls: a.fouls + b.fouls,
    offsides: a.offsides + b.offsides, corners: a.corners + b.corners,
  };
}
function play(i: number, seed: number, mode: 'demo' | 'real', params: Params, tweak?: (s: MatchState) => void): Row {
  const s = fixture(i, seed, mode === 'real' ? real : null, params);
  startMatch(s);
  if (tweak) tweak(s);
  runToEnd(s);
  if (!s.done) throw Error(`match not done ${i}`);
  return row(s);
}
const keys: (keyof Row)[] = ['shots', 'onTarget', 'goals', 'xg', 'passes', 'passesOk', 'widePasses', 'crosses', 'cutbacks',
  'smallBoxShots', 'smallBoxXg', 'longShots22', 'longGoals22', 'longGoals25', 'fouls', 'offsides', 'corners', 'duelAttempts'];
function summarize(base: Row[], trial: Row[]): Record<string, PairedEstimate> {
  const out: Record<string, PairedEstimate> = {};
  for (const k of keys) out[k] = pairedEstimate(base.map(r => r[k]), trial.map(r => r[k]), 4);
  return out;
}

const n = seeds.length * pairs; // each worker = 1 paired comparison (2 matches) or 1 single match
const results = await parallel(import.meta.url, n, (idx: number) => {
  const seed = seeds[Math.floor(idx / pairs)];
  const k = idx % pairs;
  const i = 2 * k;
  const mode: 'demo' | 'real' = (k % 2 === 0) ? 'demo' : 'real';
  // Balance mode across seeds by swapping on odd seed index
  const actualMode: 'demo' | 'real' = (Math.floor(idx / pairs) % 2 === 0) ? mode : (mode === 'demo' ? 'real' : 'demo');
  if (group === 'sixyard') {
    const allOff: Params = { ...DEFAULT_PARAMS, urgentShotFloor: 0, smallBoxRecycleDist: 0, closePassMinDist: 5 };
    return { seed, mode: actualMode, a: play(i, seed, actualMode, allOff), b: play(i, seed, actualMode, DEFAULT_PARAMS) };
  }
  if (group === 'wide') {
    const a = play(i, seed, actualMode, DEFAULT_PARAMS, s => setTactics(s, 0, { progChannel: 0.35 }, 'AB'));
    const b = play(i, seed, actualMode, DEFAULT_PARAMS, s => setTactics(s, 0, { progChannel: 0.65 }, 'AB'));
    return { seed, mode: actualMode, a, b };
  }
  if (group === 'line') {
    const a = play(i, seed, actualMode, DEFAULT_PARAMS, s => setTactics(s, 0, { line: 0.15 }, 'AB'));
    const b = play(i, seed, actualMode, DEFAULT_PARAMS, s => setTactics(s, 0, { line: 0.85 }, 'AB'));
    return { seed, mode: actualMode, a, b };
  }
  if (group === 'strength') {
    return { seed, mode: actualMode, a: play(i, seed, actualMode, DEFAULT_PARAMS), b: play(i, seed, actualMode, DEFAULT_PARAMS) };
  }
  // longshot: single match per index, no pairing
  return { seed, mode: actualMode, single: play(idx, seed, actualMode, DEFAULT_PARAMS) };
}) as any[];
if (!results) process.exit(0);

const modes: ('demo' | 'real')[] = ['demo', 'real'];
const report: any = { group, pairsPerSeed: pairs, seeds, byMode: {} };
for (const mode of modes) {
  const rs = results.filter(r => r.mode === mode);
  if (group === 'longshot') {
    const goals = rs.reduce((a, r) => a + r.single.goals, 0);
    const lg22 = rs.reduce((a, r) => a + r.single.longGoals22, 0);
    const lg25 = rs.reduce((a, r) => a + r.single.longGoals25, 0);
    const ls22 = rs.reduce((a, r) => a + r.single.longShots22, 0);
    const shots = rs.reduce((a, r) => a + r.single.shots, 0);
    report.byMode[mode] = { matches: rs.length, goals, longShots22: ls22, longShotShare: +(ls22 / shots).toFixed(4),
      longGoals22: lg22, longGoalShare22: +(lg22 / goals).toFixed(4), longGoals25: lg25, longGoalShare25: +(lg25 / goals).toFixed(4) };
  } else if (group === 'strength') {
    // recompute stronger side by pre-match XI strength for each paired fixture
    const w: { gap: number; gd: number; win: boolean; draw: boolean; loss: boolean }[] = [];
    for (let k = 0; k < rs.length; k++) {
      const seed = rs[k].seed;
      const i = 2 * k;
      const s = fixture(i, seed, mode === 'real' ? real : null, DEFAULT_PARAMS);
      const str = ([0, 1] as const).map(side => s.players.filter(p => p.side === side && p.onPitch)
        .reduce((sum, p) => sum + playerValue(p, p.slotRole), 0) / 11);
      const stronger = str[0] >= str[1] ? 0 : 1;
      const gd = s.stats[stronger].goals - s.stats[1 - stronger].goals;
      w.push({ gap: Math.abs(str[0] - str[1]), gd, win: gd > 0, draw: gd === 0, loss: gd < 0 });
    }
    const mg = w.reduce((a, r) => a + r.gap, 0) / w.length;
    const md = w.reduce((a, r) => a + r.gd, 0) / w.length;
    const cov = w.reduce((a, r) => a + (r.gap - mg) * (r.gd - md), 0) / w.length;
    const sg = Math.sqrt(w.reduce((a, r) => a + (r.gap - mg) ** 2, 0) / w.length);
    const sd = Math.sqrt(w.reduce((a, r) => a + (r.gd - md) ** 2, 0) / w.length);
    const sorted = w.slice().sort((a, b) => a.gap - b.gap).slice(Math.floor(w.length * 0.75));
    report.byMode[mode] = { matches: w.length, strongerWin: +(w.filter(r => r.win).length / w.length).toFixed(4),
      draw: +(w.filter(r => r.draw).length / w.length).toFixed(4), strongerLoss: +(w.filter(r => r.loss).length / w.length).toFixed(4),
      corr: +(cov / (sg * sd)).toFixed(4), q4Win: +(sorted.filter(r => r.win).length / sorted.length).toFixed(4), meanGap: +mg.toFixed(3) };
  } else {
    report.byMode[mode] = { pairs: rs.length, estimates: summarize(rs.map(r => r.a), rs.map(r => r.b)) };
  }
}
const json = JSON.stringify(report, null, 2) + '\n';
console.log(json);
if (rawOut) writeFileSync(rawOut, json);
