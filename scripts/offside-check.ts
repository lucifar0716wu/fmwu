import assert from 'node:assert/strict';
import { createMatch, demoTeams, RNG } from '../src/engine/engine';
import { offsideLineU } from '../src/engine/actions';

const cases: [number[], number, number][] = [
  [[103, 81, 58, 18, 30], 42, 81],
  [[30, 81, 103, 18, 58], 85, 85],
  [[85, 97, 97, 77], 12, 97],
  [[82, 90], 52.5, 82],
  [[10, 23, 38], 44, 52.5],
  [[98], 42, 52.5],
  [[100], 72, 72],
  [[], 47, 52.5],
  [[], 78, 78],
];
let count = 0;
const errors: string[] = [];
for (const half of [1, 2] as const) for (const side of [0, 1] as const) {
  const s = createMatch(demoTeams(new RNG(19)), 17);
  s.half = half;
  s.dir = half === 1 ? [1,-1] : [-1,1];
  const x = (u: number) => s.dir[side] === 1 ? u : 105 - u;
  for (const [defenders, ball, expected] of cases) {
    s.ball.x = x(ball);
    s.players.filter(p => p.side !== side).forEach((p, i) => {
      p.onPitch = i < defenders.length;
      p.x = x(defenders[i] ?? 105);
    });
    const result = offsideLineU(s, side);
    if (result !== expected) errors.push(JSON.stringify({ half, side, defenders, ball, result, expected }));
    count++;
  }
}
assert.equal(errors.length, 0, errors.join('\n'));
console.log('offside OK', count);
