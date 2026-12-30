/** 门前机会诊断：统计射门距离分布、xG 与进球转化，区分「机会少」与「终结差」。 */
import { startMatch, runToEnd } from '../src/engine/engine';
import { PITCH_L, CENTER_Y } from '../src/engine/consts';
import { roundTo } from './lib/stats';
import { fixture } from './lib/fixtures';

const n = Number(process.argv[2] ?? 200);
const seed = Number(process.argv[3] ?? 2026);
const bins = ['0-6', '6-9', '9-11', '11-16', '16-22', '22+'] as const;
const rec = Object.fromEntries(bins.map((k) => [k, { shots: 0, goals: 0, xg: 0, blocked: 0, onTarget: 0, exp: 0 }]));
let totalShots = 0, totalGoals = 0, totalXg = 0;

for (let i = 0; i < n; i++) {
  const s = fixture(i, seed, null);
  startMatch(s);
  runToEnd(s);
  for (const e of s.events) {
    if (e.type !== 'shot') continue;
    const d = Math.hypot((e.attackDir === 1 ? PITCH_L : 0) - e.x, CENTER_Y - e.y);
    const key = d < 6 ? '0-6' : d < 9 ? '6-9' : d < 11 ? '9-11' : d < 16 ? '11-16' : d < 22 ? '16-22' : '22+';
    const b = rec[key];
    b.shots++; b.xg += e.xg; b.goals += Number(e.result === 'goal');
    b.blocked += Number(e.result === 'blocked');
    b.onTarget += Number(e.result === 'goal' || e.result === 'saved');
    b.exp += e.goalProbability ?? e.xg;
    totalShots++; totalXg += e.xg; totalGoals += Number(e.result === 'goal');
  }
}
const out = Object.fromEntries(bins.map((k) => {
  const b = rec[k];
  return [k, {
    perMatch: roundTo(b.shots / n, 2),
    xgPerMatch: roundTo(b.xg / n, 3),
    goalsPerMatch: roundTo(b.goals / n, 3),
    xgPerShot: roundTo(b.xg / Math.max(1, b.shots), 3),
    conversion: roundTo(b.goals / Math.max(1, b.shots), 3),
    blockedPct: roundTo(b.blocked / Math.max(1, b.shots), 3),
    onTargetPct: roundTo(b.onTarget / Math.max(1, b.shots), 3),
    goalsMinusExpected: roundTo((b.goals - b.exp) / n, 3),
  }];
}));
console.log(JSON.stringify({ matches: n, seed, totalShotsPerMatch: roundTo(totalShots / n, 2), totalXgPerMatch: roundTo(totalXg / n, 3), totalGoalsPerMatch: roundTo(totalGoals / n, 3), bins: out }, null, 2));
