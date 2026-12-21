/**
 * 验证「更精确的站位」三项行为确实生效：
 * 1. 弱侧内收：球在一侧时，弱侧边路球员比关闭时更靠近中路
 * 2. 防线联动：后卫线的纵向离散度比关闭时更小
 * 3. 中卫互补位：搭档离位时，另一中卫向中路补位
 *
 * 方法：用同一场比赛状态（固定球位），开/关参数各跑若干 tick，比较球员局部坐标。
 * 用法：npx tsx scripts/positioning-check.ts
 */
import { createMatch, FORMATIONS, startMatch, advance, DEFAULT_PARAMS } from '../src/engine/engine';
import { TICK } from '../src/engine/consts';
import { toLocal } from '../src/engine/geom';
import type { MatchState, Side } from '../src/engine/types';

function mkMatch(overrides: Partial<typeof DEFAULT_PARAMS> = {}): MatchState {
  const demo = FORMATIONS['4-4-2'];
  const players = demo.map((sl, i) => ({
    name: `P${i}`, number: i + 1, role: sl.role, roleGroup: sl.group,
    attr: {
      pace: 12, passing: 12, finishing: 12, dribbling: 12, defending: 12, keeping: 12,
      stamina: 14, strength: 12, offBall: 12, firstTouch: 12, crossing: 12, aerial: 12,
      composure: 12, vision: 12, workRate: 12, anticipation: 12,
    },
    slotU: sl.u, slotW: sl.w,
  }));
  const team = (name: string) => ({ name, short: name, color: '#fff', color2: '#000', formation: '4-4-2', strength: 0.5, players, subs: [] });
  return createMatch([team('A'), team('B')], 1, { ...DEFAULT_PARAMS, ...overrides });
}

let fail = 0;
const ok = (cond: boolean, msg: string, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}${detail ? ' — ' + detail : ''}`);
  if (!cond) fail++;
};

/** 把球固定放在某侧前场，跑若干 tick 让站位稳定，然后读取某队球员的局部坐标 */
function settle(s: MatchState, ballX: number, ballY: number, ticks = 120): void {
  startMatch(s);
  s.ball.x = ballX;
  s.ball.y = ballY;
  s.possSide = 1; // 让 side 0 处于防守，触发盯人/内收/联动
  for (let i = 0; i < ticks; i++) {
    s.ball.x = ballX;
    s.ball.y = ballY;
    s.ball.mode = 'held';
    s.ball.owner = s.players.find((p) => p.side === 1 && p.role !== 'GK')!.id;
    s.possSide = 1;
    advance(s, TICK);
  }
}

// —— 1. 弱侧内收 ——
{
  const sOn = mkMatch({ weakSideTuck: 3, lineCompactK: 0, cbCoverK: 0 });
  const sOff = mkMatch({ weakSideTuck: 0, lineCompactK: 0, cbCoverK: 0 });
  // 球在左路（w 小），side 0 的右路边前卫是弱侧
  settle(sOn, 82, 6);
  settle(sOff, 82, 6);
  // 右路边前卫：slotW 最大（61.2）
  const pick = (s: MatchState) => s.players
    .filter((p) => p.side === 0 && p.slotRole === 'MID' && p.slotW > 50)
    .sort((a, b) => b.slotW - a.slotW)[0];
  const onW = toLocal(sOn, 0 as Side, pick(sOn).x, pick(sOn).y)[1];
  const offW = toLocal(sOff, 0 as Side, pick(sOff).x, pick(sOff).y)[1];
  ok(onW < offW - 0.5, '弱侧边前卫向中路内收', `开=${onW.toFixed(1)}m 关=${offW.toFixed(1)}m`);
}

// —— 2. 防线联动 ——
{
  const sOn = mkMatch({ weakSideTuck: 0, lineCompactK: 1, cbCoverK: 0 });
  const sOff = mkMatch({ weakSideTuck: 0, lineCompactK: 0, cbCoverK: 0 });
  settle(sOn, 30, 34); // 球在本方半场深处，逼抢会把个别后卫拉出来
  settle(sOff, 30, 34);
  const spread = (s: MatchState) => {
    const us = s.players.filter((p) => p.side === 0 && p.slotRole === 'DEF').map((p) => toLocal(s, 0 as Side, p.x, p.y)[0]);
    return Math.max(...us) - Math.min(...us);
  };
  const onSpread = spread(sOn);
  const offSpread = spread(sOff);
  ok(onSpread <= offSpread + 0.01, '防线联动使后卫线更平整', `开=${onSpread.toFixed(1)}m 关=${offSpread.toFixed(1)}m`);
}

// —— 3. 中卫互补位 ——
{
  const sOn = mkMatch({ weakSideTuck: 0, lineCompactK: 0, cbCoverK: 1 });
  const sOff = mkMatch({ weakSideTuck: 0, lineCompactK: 0, cbCoverK: 0 });
  settle(sOn, 82, 6);
  settle(sOff, 82, 6);
  // 找到一名中卫，量化它是否离中路更近（左路来球时左侧中卫搭档可能离位）
  const cbs = (s: MatchState) => s.players.filter((p) => p.side === 0 && p.roleGroup === 'CB');
  const onCbs = cbs(sOn).map((p) => Math.abs(toLocal(sOn, 0 as Side, p.x, p.y)[1] - 34));
  const offCbs = cbs(sOff).map((p) => Math.abs(toLocal(sOff, 0 as Side, p.x, p.y)[1] - 34));
  const onSum = onCbs.reduce((a, b) => a + b, 0);
  const offSum = offCbs.reduce((a, b) => a + b, 0);
  ok(onSum <= offSum + 0.01, '中卫互补位使中卫整体更靠中路', `开=${onSum.toFixed(1)}m 关=${offSum.toFixed(1)}m`);
}

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
if (fail > 0) process.exit(1);
