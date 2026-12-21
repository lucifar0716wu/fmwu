/**
 * 验证「负责区域调整后能恢复阵型初始站位」：
 * 1. 赛前 preZone 改区域 -> preResetZone 恢复回初始槽位坐标
 * 2. 赛中 setPlayerZone 改区域 -> resetPlayerZone 恢复
 * 3. 换位/换阵后初始站位跟着槽位走，恢复不会错位
 */
import { createMatch, FORMATIONS, setPlayerZone, resetPlayerZone, resetAllZones, setFormation, swapPositions } from '../src/engine/engine';
import { zoneOf } from '../src/engine/zones';
import type { MatchState } from '../src/engine/types';

function mkMatch(): MatchState {
  // 用演示球队构造一场比赛
  const demo = FORMATIONS['4-3-3'];
  const players = demo.map((sl, i) => ({
    name: `P${i}`, number: i + 1, role: sl.role, attr: {
      pace: 12, passing: 12, finishing: 12, dribbling: 12, defending: 12, keeping: 12,
      stamina: 12, strength: 12, offBall: 12, firstTouch: 12, crossing: 12, aerial: 12,
      composure: 12, vision: 12, workRate: 12, anticipation: 12,
    },
    slotU: sl.u, slotW: sl.w,
  }));
  const team = (name: string) => ({ name, short: name, color: '#fff', color2: '#000', formation: '4-3-3', strength: 0.5, players, subs: [] });
  return createMatch([team('A'), team('B')], 1);
}

let fail = 0;
const ok = (cond: boolean, msg: string) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}`); if (!cond) fail++; };

// 1. 赛中：改区域再恢复
{
  const s = mkMatch();
  const p = s.players.find((x) => x.side === 0 && x.role !== 'GK')!;
  const u0 = p.slotU, w0 = p.slotW, r0 = zoneOf(u0, w0);
  setPlayerZone(s, p.id, 4, 4); // 换到前场右路
  const moved = zoneOf(p.slotU, p.slotW);
  ok(moved.col === 4 && moved.row === 4, `赛中改区域：现在在 4-4 格（实际 ${moved.col + 1}-${moved.row + 1}）`);
  resetPlayerZone(s, p.id);
  ok(p.slotU === u0 && p.slotW === w0, `赛中恢复初始站位：回到 (${u0},${w0})（原区域 ${r0.col + 1}-${r0.row + 1}）`);
}

// 2. 赛中全队恢复
{
  const s = mkMatch();
  const out = s.players.filter((x) => x.side === 0 && x.role !== 'GK');
  const before = out.map((p) => [p.slotU, p.slotW]);
  out.forEach((p) => setPlayerZone(s, p.id, 4, 4));
  resetAllZones(s, 0);
  const back = out.every((p, i) => p.slotU === before[i][0] && p.slotW === before[i][1]);
  ok(back, '赛中全队恢复初始站位');
}

// 3. 赛中换位后恢复仍正确（初始站位随槽位交换）
{
  const s = mkMatch();
  const defs = s.players.filter((x) => x.side === 0 && x.slotRole === 'DEF');
  const a = defs[0], b = defs[1];
  const bU = b.slotU, bW = b.slotW;
  swapPositions(s, a.id, b.id);
  ok(a.slotU === bU && a.slotW === bW, '换位后 a 站到 b 的位置');
  setPlayerZone(s, a.id, 4, 4);
  resetPlayerZone(s, a.id);
  ok(a.slotU === bU && a.slotW === bW, `换位后恢复：回到交换后的初始站位（${a.slotU},${a.slotW}）`);
}

// 4. 换阵后初始站位更新为新阵型槽位
{
  const s = mkMatch();
  const p = s.players.find((x) => x.side === 0 && x.slotRole === 'MID')!;
  setPlayerZone(s, p.id, 4, 4);
  setFormation(s, 0, '4-4-2');
  // 换阵后该球员的 home 应等于 4-4-2 中某个 MID 槽位，且恢复后能回到该 home
  const midSlots = FORMATIONS['4-4-2'].filter((sl) => sl.role === 'MID');
  const inSlot = midSlots.some((sl) => sl.u === p.homeU && sl.w === p.homeW);
  ok(inSlot, `换阵后初始站位更新为新阵型 MID 槽位（${p.homeU},${p.homeW}）`);
  const homeU = p.homeU, homeW = p.homeW;
  resetPlayerZone(s, p.id);
  ok(p.slotU === homeU && p.slotW === homeW, '换阵后恢复回到新阵型槽位');
}

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
if (fail > 0) process.exit(1);
