/** 对位能力差对称放大器回归检查：符号、反对称性、饱和性、赛前只读与强弱优势方向。 */
import assert from 'node:assert/strict';
import { matchupEdge } from '../src/engine/geom';
import { DEFAULT_PARAMS, startMatch, runToEnd } from '../src/engine/engine';
import { fixture, realTeams } from './lib/fixtures';
import { playerValue } from '../src/engine/ai';

const base = { xiStrength: [12.0, 9.0] as [number, number], p: { matchupGain: 1 } };
assert.equal(matchupEdge(base, 0), 0, 'matchupGain=1 时必须为零效应');
assert.equal(matchupEdge(base, 1), 0, 'matchupGain=1 时必须为零效应');

const active = { xiStrength: [12.0, 9.0] as [number, number], p: { matchupGain: DEFAULT_PARAMS.matchupGain } };
const e0 = matchupEdge(active, 0, 1);
const e1 = matchupEdge(active, 1, -1);
assert.ok(e0 > 0, '强队对位能力差必须为正增益');
assert.ok(Math.abs(e0 + e1) < 1e-9, '双方能力差必须严格反对称');
assert.ok(Math.abs(matchupEdge({ xiStrength: [30, 0], p: active.p }, 0)) <= 6.001, '增益必须受饱和上限约束');
const sat = { xiStrength: [0, 30] as [number, number], p: active.p };
assert.ok(Math.abs(matchupEdge(sat, 0) + matchupEdge(sat, 1)) < 1e-9, '饱和后仍须反对称');

// 赛前 XI 能力与 strength-check 的能力源一致，且不在比赛中读取比分。
const s = fixture(0, 2026, realTeams(null), DEFAULT_PARAMS);
const power: [number, number] = [0, 1].map(side => {
  const xi = s.players.filter(p => p.side === side && p.onPitch);
  return xi.reduce((sum, p) => sum + playerValue(p, p.slotRole), 0) / Math.max(1, xi.length);
}) as [number, number];
assert.ok(Math.abs(s.xiStrength[0] - power[0] / 4.35) < 0.05, 'xiStrength 必须与赛前 XI 能力一致');
assert.ok(Math.abs(s.xiStrength[1] - power[1] / 4.35) < 0.05, 'xiStrength 必须与赛前 XI 能力一致');
startMatch(s);
const before = [...s.xiStrength] as [number, number];
runToEnd(s);
assert.deepEqual(s.xiStrength, before, 'xiStrength 不得在比赛过程中变化');

console.log('matchup-check: 对称性/饱和性/赛前只读/零效应全部通过', { gain: DEFAULT_PARAMS.matchupGain, e0: +e0.toFixed(4), e1: +e1.toFixed(4) });
