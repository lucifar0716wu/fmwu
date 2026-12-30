/**
 * 门前选择单变量配对实验（预注册方案 docs/validation/finishing-20261230/PLAN.md）。
 *
 * 用法：npx tsx scripts/finishing-experiment.ts <variant> <count> <mode> <seed> <out.json>
 * variant: closeSquare045 | cutback025 | runBox0055 | penalty018 | goalLineStop1 | crowdedPenalty035 | both
 * 每组使用同种子、平衡夹具；基线 s.p 保持默认，试验只覆盖选定单变量。
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { startMatch, runToEnd } from '../src/engine/engine';
import { fixture, realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';
import { pairedEstimate, roundTo } from './lib/stats';

const [variant, countRaw = '200', mode = 'real', seedRaw = '2026', out = '-'] = process.argv.slice(2);
const n = Number(countRaw), seed = Number(seedRaw);
if (!['closeSquare045', 'cutback025', 'runBox0055', 'penalty018', 'goalLineStop1', 'crowdedPenalty035', 'both'].includes(variant) || n < 20 || n % 4 !== 0 ||
    !Number.isInteger(seed) || !['real', 'demo'].includes(mode)) throw Error('无效实验参数');
const teams = mode === 'real' && process.env.FM_SHARD !== undefined ? realTeams(null) : null;
if (mode === 'real' && process.env.FM_SHARD !== undefined && !teams?.length) throw Error('无真实球队');

const keys = ['goals', 'shots', 'onTarget', 'xg', 'corners', 'fouls', 'offsides', 'cutbacks', 'closeShots', 'closeXg', 'closeGoals'] as const;
type Row = Record<(typeof keys)[number], number>;

// 同种子配对：偶数索引为基线，奇数索引为试验组。
const rows = await parallel(import.meta.url, n, (i): Row => {
  const s = fixture(i, seed, teams);
  const trial = i % 2 === 1;
  if (trial && (variant === 'closeSquare045' || variant === 'both')) s.p.closeSquareK = 0.45;
  if (trial && (variant === 'cutback025' || variant === 'both')) s.p.cutbackBoost = 0.25;
  if (trial && variant === 'runBox0055') s.p.runBoxRate = 0.0055;
  if (trial && variant === 'penalty018') s.p.openShotLateralPenalty = 0.18;
  if (trial && variant === 'goalLineStop1') s.p.goalLineDribbleStop = 1;
  if (trial && variant === 'crowdedPenalty035') s.p.crowdedGoalLinePenalty = 0.35;
  startMatch(s);
  runToEnd(s);
  assert.equal(s.done, true);
  let closeShots = 0, closeXg = 0, closeGoals = 0;
  for (const e of s.events) {
    if (e.type !== 'shot') continue;
    const d = Math.hypot((e.attackDir === 1 ? 105 : 0) - e.x, 34 - e.y);
    if (d < 11 && e.shotKind === 'open') { closeShots++; closeXg += e.xg; closeGoals += Number(e.result === 'goal'); }
  }
  return {
    goals: s.stats[0].goals + s.stats[1].goals,
    shots: s.stats[0].shots + s.stats[1].shots,
    onTarget: s.stats[0].onTarget + s.stats[1].onTarget,
    xg: s.stats[0].xg + s.stats[1].xg,
    corners: s.stats[0].corners + s.stats[1].corners,
    fouls: s.stats[0].fouls + s.stats[1].fouls,
    offsides: s.stats[0].offsides + s.stats[1].offsides,
    cutbacks: s.stats[0].cutbacks + s.stats[1].cutbacks,
    closeShots, closeXg, closeGoals,
  };
});
if (rows) {
  const half = rows.length / 2;
  const diffs = Object.fromEntries(keys.map((k) => {
    const est = pairedEstimate(rows.filter((_, i) => i % 2 === 0).map((r) => r[k]), rows.filter((_, i) => i % 2 === 1).map((r) => r[k]));
    return [k, { delta: roundTo(est.delta), ci: est.ci95, signal: est.signal }];
  }));
  const report = { variant, mode, seed, pairs: half, diffs };
  if (out !== '-') writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
  console.log(variant, mode, seed, JSON.stringify(diffs));
}
