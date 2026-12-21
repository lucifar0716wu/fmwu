/**
 * 主客场/先后手偏差检查：两支完全同强度的队，只换 side 0 / side 1 和先开球方，
 * 看 side 0 是否系统性占便宜（引擎里按数组顺序处理球员很容易带出这种偏差）。
 *
 * 用法：npx tsx scripts/side.ts [场数=200] [--seed 1]
 */
import { createMatch, makeTeam, runToEnd, startMatch, RNG, DEFAULT_PARAMS } from '../src/engine/engine';

const args = process.argv.slice(2);
const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 200);
const fi = args.indexOf('--seed');
const seed0 = fi >= 0 ? Number(args[fi + 1]) : 1;
const ai = args.indexOf('--sa');
const bi = args.indexOf('--sb');
const SA = ai >= 0 ? Number(args[ai + 1]) : 0.58;
const SB = bi >= 0 ? Number(args[bi + 1]) : 0.58;
const fa = args.indexOf('--fa');
const fb = args.indexOf('--fb');
const FA = fa >= 0 ? args[fa + 1] : '4-3-3';
const FB = fb >= 0 ? args[fb + 1] : '4-3-3';

const acc = {
  g: [0, 0],
  sh: [0, 0],
  on: [0, 0],
  xg: [0, 0],
  poss: [0, 0],
  corners: [0, 0],
  fouls: [0, 0],
  passes: [0, 0],
  w: [0, 0],
  d: 0,
  // 按先开球方分组
  gKick: [0, 0],
  gNoKick: [0, 0],
};

for (let i = 0; i < N; i++) {
  const rng = new RNG(seed0 * 9973 + i);
  const a = makeTeam({ name: 'A', short: 'A', color: '#c33', color2: '#fff', formation: FA, strength: SA }, rng);
  const b = makeTeam({ name: 'B', short: 'B', color: '#36c', color2: '#fff', formation: FB, strength: SB }, rng);
  const kick = (i % 2) as 0 | 1;
  const s = createMatch([a, b], seed0 * 7919 + i, DEFAULT_PARAMS, kick);
  startMatch(s);
  runToEnd(s);
  if (!s.done) continue;
  for (const sd of [0, 1] as const) {
    const st = s.stats[sd];
    acc.g[sd] += st.goals;
    acc.sh[sd] += st.shots;
    acc.on[sd] += st.onTarget;
    acc.xg[sd] += st.xg;
    acc.poss[sd] += s.possTicks[sd];
    acc.corners[sd] += st.corners;
    acc.fouls[sd] += st.fouls;
    acc.passes[sd] += st.passes;
    if (sd === kick) acc.gKick[sd] += st.goals;
    else acc.gNoKick[sd] += st.goals;
  }
  if (s.stats[0].goals > s.stats[1].goals) acc.w[0]++;
  else if (s.stats[0].goals < s.stats[1].goals) acc.w[1]++;
  else acc.d++;
}

const f = (x: number): string => (x / N).toFixed(3);
console.log(`${N} 场，${FA}(${SA}) 对 ${FB}(${SB})，先开球方交替`);
console.log(`            side0    side1`);
console.log(`进球/场     ${f(acc.g[0])}   ${f(acc.g[1])}`);
console.log(`射门/场     ${f(acc.sh[0])}   ${f(acc.sh[1])}`);
console.log(`射正/场     ${f(acc.on[0])}   ${f(acc.on[1])}`);
console.log(`xG/场       ${f(acc.xg[0])}   ${f(acc.xg[1])}`);
console.log(`控球tick    ${f(acc.poss[0])}   ${f(acc.poss[1])}`);
console.log(`角球/场     ${f(acc.corners[0])}   ${f(acc.corners[1])}`);
console.log(`犯规/场     ${f(acc.fouls[0])}   ${f(acc.fouls[1])}`);
console.log(`传球/场     ${f(acc.passes[0])}   ${f(acc.passes[1])}`);
console.log(`胜/平/负    ${acc.w[0]} / ${acc.d} / ${acc.w[1]}  (${((100 * acc.w[0]) / N).toFixed(1)}% / ${((100 * acc.d) / N).toFixed(1)}% / ${((100 * acc.w[1]) / N).toFixed(1)}%)`);
console.log(`先开球方进球 ${f(acc.gKick[0] + acc.gKick[1])}   后开球方进球 ${f(acc.gNoKick[0] + acc.gNoKick[1])}`);
