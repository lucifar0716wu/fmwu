/**
 * 验证持球/无球双阵型：
 * 1. 未配置双阵型时，所有球员 slotPhase 恒为 0，站位不受球权影响。
 * 2. 配置双阵型后，持球方用持球阵型站位、无球方用无球阵型站位，球权切换时镜像切换。
 * 3. 相位切换稳定：同一相位内连续 tick，站位不跳变。
 */
import { readFileSync } from 'node:fs';
import { createMatch, startMatch, runToEnd, DEFAULT_PARAMS, DEFAULT_TACTICS, setDualFormation, syncPhase } from '../src/engine/engine';
import { MemoryRadarSource } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';
import type { MatchState, Team } from '../src/engine/types';

let fail = 0;
const ok = (cond: boolean, msg: string, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}${detail ? ' — ' + detail : ''}`);
  if (!cond) fail++;
};

const data = JSON.parse(readFileSync('public/data/radar.json', 'utf8')) as {
  source: string; players: any[]; extras: Record<string, Record<string, number>>;
};
const source = new MemoryRadarSource(data.players, data.source, data.extras);
function mkTeam(name: string, i: number, formation: string): Team {
  const profiles = source.byTeam(name);
  const extras: Record<string, ExtraAttr> = {};
  for (const p of profiles) { const e = extraFromSource(source, p.id); if (e) extras[p.id] = e; }
  return buildSquad(profiles, { name, short: `T${i}`, color: '#fff', color2: '#000', formation, extras }).team;
}
const names = source.teams().slice(0, 2);
const teamA = mkTeam(names[0], 0, '4-3-3');
const teamB = mkTeam(names[1], 1, '4-4-2');

function mkMatch(): MatchState {
  const s = createMatch([teamA, teamB], 42, { ...DEFAULT_PARAMS });
  s.tactics[0] = { ...DEFAULT_TACTICS };
  s.tactics[1] = { ...DEFAULT_TACTICS };
  return s;
}

// 1. 默认无双阵型
{
  const s = mkMatch();
  startMatch(s);
  ok(s.slotPhase[0] === 0 && s.slotPhase[1] === 0, '默认 slotPhase 均为 0（持球）');
  ok(!(s as any).formationOff[0] && !(s as any).formationOff[1], '默认无无球阵型');
}

// 2. 配置双阵型：A 持球 4-3-3 / 无球 4-2-3-1
{
  const s = mkMatch();
  startMatch(s);
  const okSet = setDualFormation(s, 0, '4-2-3-1');
  ok(okSet, '配置 A 队双阵型成功');
  ok(s.formationOff[0] === '4-2-3-1', '无球阵型名已记录');

  ok(Object.keys(s.onSlots[0]).length === 11 && Object.keys(s.offSlots[0]).length === 11, '持球/无球快照各 11 人');

  // 找一名站位确实不同的球员（4-3-3 → 4-2-3-1 必有人位置变化）
  const changed = s.players.find((p) => {
    const on = s.onSlots[0][p.id], off = s.offSlots[0][p.id];
    return on && off && (Math.abs(on.slotU - off.slotU) > 0.1 || Math.abs(on.slotW - off.slotW) > 0.1);
  });
  ok(!!changed, '至少一名球员持球/无球站位不同');
  const pid = changed!.id;
  const onSlot = s.onSlots[0][pid];
  const offSlot = s.offSlots[0][pid];

  // 强制 A 队无球（possSide=1），同步相位
  s.possSide = 1;
  syncPhase(s);
  ok(s.slotPhase[0] === 1, 'A 队无球时相位切到 1');
  const p = s.players[pid];
  ok(Math.abs(p.slotU - offSlot.slotU) < 0.01 && Math.abs(p.slotW - offSlot.slotW) < 0.01, '球员站位已镜像为无球快照');

  // 再切回持球
  s.possSide = 0;
  syncPhase(s);
  ok(s.slotPhase[0] === 0, 'A 队持球时相位回到 0');
  ok(Math.abs(p.slotU - onSlot.slotU) < 0.01 && Math.abs(p.slotW - onSlot.slotW) < 0.01, '球员站位已镜像回持球快照');

  // 幂等：同一相位再同步一次，站位不变
  const before = { u: p.slotU, w: p.slotW };
  syncPhase(s);
  ok(p.slotU === before.u && p.slotW === before.w, '同相位重复同步站位不跳变');

  // 取消双阵型
  setDualFormation(s, 0, '');
  ok(s.formationOff[0] === '' && Object.keys(s.offSlots[0]).length === 0, '取消双阵型后快照清空');
}

// 3. 平衡性：配置双阵型后跑完整场不崩溃
{
  const s = mkMatch();
  startMatch(s);
  setDualFormation(s, 0, '4-2-3-1');
  setDualFormation(s, 1, '4-4-2');
  runToEnd(s);
  ok(s.done, '双阵型配置下比赛正常结束');
  ok(s.stats[0].shots + s.stats[1].shots > 0, '双阵型配置下仍有正常射门', `${s.stats[0].shots + s.stats[1].shots} 次`);
}

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
if (fail > 0) process.exit(1);
