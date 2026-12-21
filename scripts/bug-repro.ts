/** 复现静态审查发现的可疑问题，确认真假。只读不改引擎。 */
import { readFileSync } from 'node:fs';
import {
  createMatch, startMatch, advance, DEFAULT_PARAMS, DEFAULT_TACTICS,
  setDualFormation, setPlayerZone, setTacticRole, swapPositions, setTactics,
  setFormation, substitute, syncPhase,
} from '../src/engine/engine';
import { MemoryRadarSource } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';
import { offsideLineU } from '../src/engine/actions';
import type { MatchState, Team, Player } from '../src/engine/types';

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
const tA = mkTeam(names[0], 0, '4-3-3');
const tB = mkTeam(names[1], 1, '4-4-2');
function mkMatch(): MatchState {
  const s = createMatch([tA, tB], 7, { ...DEFAULT_PARAMS });
  s.tactics[0] = { ...DEFAULT_TACTICS };
  s.tactics[1] = { ...DEFAULT_TACTICS };
  return s;
}
function report(id: string, cond: boolean, detail: string) {
  console.log(`${cond ? 'BUG ' : 'OK  '} ${id}: ${detail}`);
}
const isNaNpos = (p: Player) => !Number.isFinite(p.slotU) || !Number.isFinite(p.slotW) || !Number.isFinite(p.x) || !Number.isFinite(p.y);

// —— BUG-1 取消双阵型在无球相位时是否固化 off 站位 ——
{
  const s = mkMatch(); startMatch(s);
  setDualFormation(s, 0, '4-2-3-1');
  const pid = s.players.find(p => p.side === 0 && p.onPitch && p.role !== 'GK' && s.onSlots[0][p.id] && s.offSlots[0][p.id] && (Math.abs(s.onSlots[0][p.id].slotU - s.offSlots[0][p.id].slotU) > 0.1))!.id;
  const onU = s.onSlots[0][pid].slotU;
  s.possSide = 1; syncPhase(s); // 切到无球相位
  const offU = s.players[pid].slotU;
  setDualFormation(s, 0, ''); // 取消
  const afterCancelU = s.players[pid].slotU;
  report('BUG-1 取消双阵型固化off', Math.abs(afterCancelU - onU) > 0.1 && Math.abs(offU - onU) > 0.1,
    `on=${onU.toFixed(1)} off=${offU.toFixed(1)} 取消后=${afterCancelU.toFixed(1)}（应回到 ${onU.toFixed(1)}）`);
}

// —— BUG-2 双阵型下区域调整后相位切换是否丢失 ——
{
  const s = mkMatch(); startMatch(s);
  setDualFormation(s, 0, '4-2-3-1');
  const pid = s.players.find(p => p.side === 0 && p.onPitch && p.role !== 'GK')!.id;
  const before = s.players[pid].slotU;
  setPlayerZone(s, pid, 4, 4); // 改到某格
  const afterZone = s.players[pid].slotU;
  s.possSide = 1; syncPhase(s); // 切走
  s.possSide = 0; syncPhase(s); // 切回
  const afterCycle = s.players[pid].slotU;
  report('BUG-2 区域调整相位切换丢失', Math.abs(afterZone - before) > 0.1 && Math.abs(afterCycle - afterZone) > 0.1,
    `原=${before.toFixed(1)} 调整后=${afterZone.toFixed(1)} 相位来回后=${afterCycle.toFixed(1)}（应保持 ${afterZone.toFixed(1)}）`);
}

// —— BUG-3 双阵型下改角色后相位切换是否丢失 ——
{
  const s = mkMatch(); startMatch(s);
  setDualFormation(s, 0, '4-2-3-1');
  const pid = s.players.find(p => p.side === 0 && p.onPitch && p.role !== 'GK' && p.roleGroup === 'CB')!.id;
  const grp = s.players[pid].roleGroup!;
  const orig = s.players[pid].tacticRole!;
  // 找一个不同的合法角色
  const alt = s.players[pid].tacticRole === 'CB' ? 'CB_BALL' : 'CB';
  setTacticRole(s, pid, alt as any, 'defend');
  const afterSet = s.players[pid].tacticRole;
  s.possSide = 1; syncPhase(s); s.possSide = 0; syncPhase(s);
  const afterCycle = s.players[pid].tacticRole;
  report('BUG-3 角色修改相位切换丢失', afterSet !== orig && afterCycle !== afterSet,
    `原=${orig} 改后=${afterSet} 相位来回后=${afterCycle}（应保持 ${afterSet}）`);
}

// —— BUG-4 越位线防守方仅剩1人 ——
{
  const s = mkMatch(); startMatch(s);
  const def = s.players.filter(p => p.side === 1 && p.role !== 'GK');
  for (let i = 1; i < def.length; i++) def[i].onPitch = false;
  const line = offsideLineU(s, 0);
  report('BUG-4 越位线1e9', line > 1000, `防守方仅1外场时越位线=${line}`);
}

// —— BUG-5 counterOn=0 时残留窗口 ——
{
  const s = mkMatch(); startMatch(s);
  s.counterUntil[0] = s.t + 5;
  setTactics(s, 0, { attackTransition: 0 });
  report('BUG-5 关反击残留窗口', s.counterUntil[0] > s.t, `设置后 counterUntil[0]-t=${(s.counterUntil[0]-s.t).toFixed(1)}（应为0）`);
}

// —— BUG-6 setTactics NaN 防护 ——
{
  const s = mkMatch(); startMatch(s);
  setTactics(s, 0, { tempo: NaN });
  report('BUG-6 NaN战术', !Number.isFinite(s.tactics[0].tempo), `tempo=${s.tactics[0].tempo}`);
}

// —— BUG-7 全随机战术组合长跑是否产生 NaN/异常 ——
{
  const s = mkMatch(); startMatch(s);
  setDualFormation(s, 0, '4-2-3-1');
  setDualFormation(s, 1, '3-5-2');
  let bad = 0;
  for (let i = 0; i < 6000; i++) {
    advance(s, 0.1);
    if (s.done) break;
    if (i % 500 === 0) {
      for (const p of s.players) if (p.onPitch && isNaNpos(p)) bad++;
    }
  }
  report('BUG-7 长跑NaN', bad > 0, `6000 tick 后 NaN球员数=${bad}, done=${s.done}, 比分=${s.stats[0].goals}:${s.stats[1].goals}`);
}

// —— BUG-8 死球期换人主罚人主罚 ——
{
  const s = mkMatch(); startMatch(s);
  // 找一个场上外场球员当假主罚
  const taker = s.players.find(p => p.side === 0 && p.onPitch && p.role !== 'GK')!;
  s.restart = { type: 'freekick', side: 0, taker: taker.id, x: 70, y: 34, at: s.t + 2 } as any;
  s.phase = 'dead';
  // 换掉主罚人
  const sub = s.players.find(p => p.side === 0 && !p.onPitch && !p.played && p.role === taker.role);
  if (sub) substitute(s, taker.id, sub.id);
  advance(s, 3);
  const ghost = s.players[taker.id];
  report('BUG-8 死球换主罚人', ghost.onPitch && Math.abs(ghost.x - 70) < 1,
    `被换下主罚人 onPitch=${ghost.onPitch} x=${ghost.x.toFixed(1)}（应不在场上/不在球位）`);
}

console.log('\n(report 完毕)');
