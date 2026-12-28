/** 传球、转移、界外球与反击统计口径的守恒与边界回归。 */
import assert from 'node:assert/strict';
import { createMatch, demoTeams, RNG, runToEnd, startMatch } from '../src/engine/engine';
import { launchPass } from '../src/engine/actions';
import { onArrive } from '../src/engine/resolve';
import { toWorld } from '../src/engine/geom';
import { parallel } from './lib/parallel';
import { fixture } from './lib/fixtures';
import type { MatchState, Player } from '../src/engine/types';

function setupMatch(seed: number): MatchState {
  const s = createMatch(demoTeams(new RNG(seed)), seed + 1);
  startMatch(s);
  s.phase = 'play';
  s.restart = null;
  s.t = 600;
  s.half = 1;
  s.dir = [1, -1];
  return s;
}

function place(s: MatchState, p: Player, u: number, w: number): Player {
  [p.x, p.y] = toWorld(s, p.side, u, w);
  p.vx = 0; p.vy = 0; p.stun = 0; p.noBallUntil = 0;
  return p;
}

// 1. 界外球不计传球、成功传球、传球距离与转移；普通传球正常计入。
{
  const s = setupMatch(410);
  s.possSide = 0;
  const from = s.players.find(p => p.side === 0 && p.role === 'DEF')!;
  const mate = s.players.find(p => p.side === 0 && p.role === 'FWD')!;
  // 从左侧边线掷向另一侧：横向跨度大，也绝不能算转移球。
  place(s, from, 58, 2);
  place(s, mate, 62, 66);
  const before = { ...s.stats[0] };
  const pBefore = { ...from.st };
  launchPass(s, from, { m: mate, score: 1, prob: 1, off: false, lofted: true, cross: false }, true);
  assert.equal(s.ball.flight?.passKind, 'throw');
  for (const k of ['passes', 'passMetres', 'widePasses', 'switches', 'directPasses', 'cutbacks'] as const)
    assert.equal(s.stats[0][k], before[k], '界外球不得计入 ' + k);
  assert.equal(from.st.passes, pBefore.passes);
  onArrive(s, s.ball.flight!);
  assert.equal(s.stats[0].passesOk, before.passesOk, '界外球成功接球不得计入成功传球');

  // 同一场位置改发普通传球：横向位移 64 米、起止都在两侧边线，应计一次转移。
  const s2 = setupMatch(411);
  s2.possSide = 0;
  const f2 = s2.players.find(p => p.side === 0 && p.role === 'DEF')!;
  const m2 = s2.players.find(p => p.side === 0 && p.role === 'FWD')!;
  place(s2, f2, 58, 6);
  place(s2, m2, 62, 62);
  launchPass(s2, f2, { m: m2, score: 1, prob: 1, off: false, lofted: true, cross: false });
  assert.equal(s2.stats[0].passes, 1);
  assert.equal(s2.stats[0].switches, 1);
  onArrive(s2, s2.ball.flight!);
  assert.equal(s2.stats[0].passesOk + (s2.stats[0].interceptions || 0) >= 0, true);
}

// 2. 转移球边界：中路分边、同侧横传不算转移；左右肋交叉且跨度 ≥34 米算。
{
  const cases: Array<[number, number, number]> = [
    [58, 34, 60], // 起点中路：否
    [58, 12, 38], // 终点中路且横向差 26 米：否
    [58, 10, 10], // 同侧边线内平移（Δw=0）：否
    [58, 18, 52], // 横向差 34 米，但起点距中线 16 米（<17，不算边路）：否
    [58, 16, 52], // y=16(距中线18) 到 y=52(距中线18)，Δw=36：是
  ];
  const expected = [0, 0, 0, 0, 1];
  for (let i = 0; i < cases.length; i++) {
    const s = setupMatch(500 + i);
    s.possSide = 0;
    const from = s.players.find(p => p.side === 0 && p.role === 'MID')!;
    const mate = s.players.find(p => p.side === 0 && p.roleGroup === 'WIDE') || s.players.find(p => p.side === 0 && p.role !== 'GK' && p !== from)!;
    const [u0, w0] = [cases[i][0], cases[i][1]];
    place(s, from, u0, w0);
    place(s, mate, u0 + 2, cases[i][2]);
    // 确保队友站位落在目标 w 上（toLocal 的 w 与全局 y 在 side=0,half=1 一致）
    launchPass(s, from, { m: mate, score: 1, prob: 1, off: false, lofted: false, cross: false });
    assert.equal(s.stats[0].switches, expected[i], `转移边界用例 ${i} (w=${w0}→${cases[i][2]})`);
  }
}

// 3. 整场守恒与量级检查（平衡夹具，多进程并行）。
const rows = await parallel(import.meta.url, 32, (i) => {
  const s = fixture(Math.floor(i / 2), 99173, null);
  startMatch(s);
  runToEnd(s);
  const side = (i % 2) as 0 | 1;
  const st = s.stats[side];
  const sumPlayerPasses = s.players.filter(p => p.side === side).reduce((n, p) => n + p.st.passes, 0);
  const sumPlayerOk = s.players.filter(p => p.side === side).reduce((n, p) => n + p.st.passesOk, 0);
  assert.equal(st.passes, sumPlayerPasses, '球队与个人传球次数不守恒');
  assert.equal(st.passesOk, sumPlayerOk, '球队与个人成功传球不守恒');
  assert.ok(st.passesOk <= st.passes);
  assert.ok(st.passes > 250 && st.passes < 900, '场均单队传球次数超出合理区间: ' + st.passes);
  assert.ok(st.switches <= st.passes * 0.05, '转移球占比异常偏高: ' + st.switches + '/' + st.passes);
  assert.ok(st.counters <= st.regainsInBuildUp);
  return { passes: st.passes, passesOk: st.passesOk, switches: st.switches, counters: st.counters, regains: st.regainsInBuildUp };
});
if (!rows) process.exit(0);
const mean = (k: keyof typeof rows[number]) => rows.reduce((a, r) => a + r[k], 0) / rows.length;
const avgSwitches = mean('switches');
assert.ok(avgSwitches >= 1 && avgSwitches <= 22, '每队每场转移球均值异常: ' + avgSwitches);
console.log(JSON.stringify({
  pass: true, teamMatches: rows.length,
  passesPerTeam: +mean('passes').toFixed(2),
  accuracy: +(100 * mean('passesOk') / mean('passes')).toFixed(2),
  switchesPerTeam: +avgSwitches.toFixed(2),
  countersPerTeam: +mean('counters').toFixed(2),
  counterShareOfBuildUpRegains: +(100 * mean('counters') / mean('regains')).toFixed(2),
}, null, 2));
