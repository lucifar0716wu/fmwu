import { HALF_SEC } from '../src/engine/consts';
import { fmtMatchMinute, fmtPeriodClock } from '../src/ui/format';
import assert from 'node:assert/strict';
assert.equal(fmtPeriodClock(2734.7,1),'45:00 +00:34');
assert.equal(fmtPeriodClock(2734.7,2),'45:34');
assert.equal(fmtPeriodClock(5612,2),'90:00 +03:32');
assert.equal(fmtMatchMinute(5399.99999998,2),'90+1′');

const cases: Array<{ label: string; clock: number; half: 1 | 2; expected: string }> = [
  { label: '上半场开球显示 1 分钟', clock: 0, half: 1, expected: '1′' },
  { label: '上半场常规时间末分钟', clock: 44 * 60, half: 1, expected: '45′' },
  { label: '上半场补时起点', clock: 45 * 60, half: 1, expected: '45+1′' },
  { label: '上半场补时后段', clock: 47 * 60, half: 1, expected: '45+3′' },
  { label: '下半场开球显示 46 分钟', clock: HALF_SEC, half: 2, expected: '46′' },
  { label: '下半场常规时间末分钟', clock: HALF_SEC + 44 * 60, half: 2, expected: '90′' },
  { label: '下半场补时起点', clock: HALF_SEC + 45 * 60, half: 2, expected: '90+1′' },
];

let failed = false;
for (const test of cases) {
  const actual = fmtMatchMinute(test.clock, test.half);
  const pass = actual === test.expected;
  console.log(`${pass ? 'PASS' : 'FAIL'} ${test.label}: ${actual}`);
  failed ||= !pass;
}
if (failed) process.exit(1);
