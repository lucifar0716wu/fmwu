/**
 * 功能检查：伤病/强制换人、延迟举旗/VAR、合理冲撞等新分支。
 * 不参与 KPI 校准；只用演示球队快速跑一遍，确认分支被覆盖且阵容状态合法。
 * 用法：npx tsx scripts/feature-check.ts [场数=60]
 */
import { createMatch, DEFAULT_PARAMS, demoTeams, RNG, runToEnd, startMatch } from '../src/engine/engine';
import type { Params } from '../src/engine/types';

const N = Number(process.argv[2] ?? 60);
const TRACKED = ['injury', 'sub', 'var', 'offside', 'advantage', 'goal', 'card'] as const;

function run(params: Params): { counts: Record<string, number>; bad: number } {
  const counts: Record<string, number> = Object.fromEntries(TRACKED.map((k) => [k, 0]));
  let bad = 0;
  for (let i = 0; i < N; i++) {
    const teams = demoTeams(new RNG(9000 + i));
    const s = createMatch(teams, 7000 + i, params, i % 2 === 0 ? 0 : 1);
    startMatch(s);
    runToEnd(s);
    for (const e of s.events) if (e.type in counts) counts[e.type]++;
    for (const p of s.players) {
      if (p.onPitch && !p.played) bad++;
      if (p.sentOff && p.onPitch) bad++;
    }
    for (const side of [0, 1] as const) {
      if (s.subsUsed[side] > s.maxSubs) bad++;
      if (s.players.filter((p) => p.side === side && p.onPitch).length > 11) bad++;
    }
  }
  return { counts, bad };
}

const normal = run(DEFAULT_PARAMS);
// 高压测试：把伤病率和越位延迟拉满，保证自动换人和 VAR 分支真的会走到
const stress = run({
  ...DEFAULT_PARAMS,
  injuryRate: 0.08,
  injurySevereRate: 0.5,
  offsideDelay: 40,
});

console.log(JSON.stringify({ matches: N, normal, stress }, null, 2));
if (normal.bad > 0 || stress.bad > 0) process.exitCode = 1;
