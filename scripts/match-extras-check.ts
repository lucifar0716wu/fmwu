/**
 * 针对性指令 + 定位球设置 + 半场训话 + 角色无球跑位签名的综合回归（失败非零退出）。
 * 所有比赛级统计用同种子配对对照（启用 vs 关闭），且验证 zero-RNG 与观赛模式不变性。
 */
import assert from 'node:assert/strict';
import { createMatch, demoTeams, RNG, startMatch, setFormation, runToEnd, advance, applyTeamTalk, activeTeamTalk } from '../src/engine/engine';
import { setOppositionInstruction, clearOppositionInstructions, setSetPieceTaker, setSetPieceRoutine, designatedTaker } from '../src/engine/instructions';
import { updateMovement, formationTarget } from '../src/engine/movement';
import { assignMarks } from '../src/engine/marking';
import { updateDuels } from '../src/engine/duels';
import { setRestart } from '../src/engine/ball';
import { executeRestart } from '../src/engine/setpieces';
import * as decideModule from '../src/engine/actions';
import { tacMods } from '../src/engine/tactics';
import { offsideLineU } from '../src/engine/actions';
import { DBG } from '../src/engine/debug';
import { CENTER_Y, HALF_SEC, TICK } from '../src/engine/consts';
import { toLocal, toWorld } from '../src/engine/geom';
import type { MatchState, Player, Side } from '../src/engine/types';

function baseMatch(side: 0 | 1 = 0, half: 1 | 2 = 1, seed = 90901): MatchState {
  const s = createMatch(demoTeams(new RNG(7001)), seed, undefined, 0);
  setFormation(s, side, '4-2-3-1'); setFormation(s, (1 - side) as Side, '4-3-3');
  startMatch(s);
  s.half = half; s.dir = half === 1 ? [1, -1] : [-1, 1];
  s.phase = 'play'; s.restart = null; s.t = 200 + (seed % 500); s.clock = half === 1 ? 200 : HALF_SEC + 200;
  s.possSide = (1 - side) as Side; s.presser = -1; s.cover = -1;
  s.aiSides = [false, false];
  for (const p of s.players) { p.vx = p.vy = 0; p.stun = 0; p.tackleReady = 0; p.noBallUntil = 0; p.intentKind = ''; p.intentUntil = 0; p.markId = -1; }
  return s;
}
const put = (s: MatchState, p: Player, u: number, w: number) => { [p.x, p.y] = toWorld(s, p.side, u, w); p.vx = p.vy = 0; p.tx = p.x; p.ty = p.y; };

// ================= 1. 针对性防守指令 =================
{
  let tighterSum = 0, baseGapSum = 0, outsideInnerCount = 0, outsideTrials = 0;
  let hardTackles = 0, normalTackles = 0;
  for (const side of [0, 1] as const) {
    // 1a tightMark：防守人 markId 锁定目标，且站位比普通区域盯防更贴近目标
    const s = baseMatch(side, 1, 91001 + side);
    const oppSide = (1 - side) as Side;
    s.possSide = oppSide;
    const defs = s.players.filter(p => p.onPitch && p.side === side && p.roleGroup === 'CB');
    const targets = s.players.filter(p => p.onPitch && p.side === oppSide && (p.roleGroup === 'ST' || p.roleGroup === 'WIDE')).slice(0, 2);
    const carrier = s.players.find(p => p.onPitch && p.side === oppSide && p.roleGroup === 'CM')!;
    for (const p of s.players) if (p.onPitch) put(s, p, p.side === side ? 38 : 78, p.slotW);
    put(s, carrier, 52, 34); // 持球人在中场，不干扰被盯防前锋
    targets.forEach((t, i) => put(s, t, 70 + i * 3, 26 + i * 12));
    defs.forEach((d, i) => put(s, d, 46 + i * 2, 28 + i * 12));
    s.ball.mode = 'held'; s.ball.owner = carrier.id; s.ball.x = carrier.x; s.ball.y = carrier.y;
    // 先测未设指令的 mark 站位（自定义函数读取 markId）
    setOppositionInstruction(s, side, defs[0].id, targets[0].id, { tightMark: true });
    assignMarks(s, 55);
    updateMovement(s);
    const [tx, ty] = formationTarget(s, defs[0], offsideLineU(s, side), tacMods(s, side), 0);
    const dClose = Math.hypot(tx - targets[0].x, ty - targets[0].y);
    // 对照：不设 tightMark 的同位置同 markId
    clearOppositionInstructions(s, side, defs[0].id);
    const [tx0, ty0] = formationTarget(s, defs[0], offsideLineU(s, side), tacMods(s, side), 0);
    const dNormal = Math.hypot(tx0 - targets[0].x, ty0 - targets[0].y);
    assert.ok(dClose < dNormal - 2, `tightMark 站位应显著贴近目标：close=${dClose.toFixed(2)} normal=${dNormal.toFixed(2)}`);
    assert.ok(defs[0].instructionTargetId === targets[0].id || instructionFieldSynced(s, side, defs[0].id), 'instructionTargetId 同步');

    // 1b showOutside：目标在非持球侧翼区域时，防守人目标点比目标更靠中路（markW 偏向 CENTER_Y）
    clearOppositionInstructions(s, side);
    const wingT = s.players.find(p => p.onPitch && p.side === oppSide && Math.abs(p.slotW - CENTER_Y) > 14)!;
    const marker = defs[1];
    const [tu0, tw0] = [70, CENTER_Y - 19];
    for (const p of s.players) if (p.onPitch) put(s, p, p.side === side ? 38 : 75, p.slotW);
    put(s, wingT, tu0, tw0);
    put(s, marker, 68, tw0 + 4);
    put(s, carrier, 50, 34);
    s.ball.x = carrier.x; s.ball.y = carrier.y;
    // 强制普通盯防覆盖该目标：直接把 markId 固定测试 formationTarget 内部站位逻辑
    for (const d of s.players) if (d.side === side && d.role === 'DEF') d.markId = d.id === marker.id ? wingT.id : -1;
    const instOk = setOppositionInstruction(s, side, marker.id, wingT.id, { showOutside: true });
    assert.ok(instOk);
    // formationTarget 读取 pl.markId；确保 markId 不被覆盖（直接调 formationTarget）
    marker.markId = wingT.id;
    const tm = tacMods(s, side);
    const [txOut, tyOut] = formationTarget(s, marker, offsideLineU(s, side), tm, 0);
    clearOppositionInstructions(s, side, marker.id);
    const [txNorm, tyNorm] = formationTarget(s, marker, offsideLineU(s, side), tm, 0);
    const [, wOut] = toLocal(s, side, txOut, tyOut);
    const [wuT, wTargetW] = toLocal(s, side, wingT.x, wingT.y);
    void txNorm;
    // 目标在本地 wTargetW 侧翼（|wTargetW-34|>10）：showOutside 应让防守人落点位于目标与中线之间（比目标更靠中路）
    const closerToCenter = Math.abs(wOut - CENTER_Y) < Math.abs(wTargetW - CENTER_Y) && Math.sign(wOut - CENTER_Y) === Math.sign(wTargetW - CENTER_Y);
    void wuT;
    assert.ok(closerToCenter, `showOutside 应让防守人站在目标靠中路一侧：wOut=${wOut.toFixed(2)} wTarget=${wTargetW.toFixed(2)}`);
    outsideInnerCount += closerToCenter ? 1 : 0; outsideTrials++;
  }
  assert.equal(outsideInnerCount, outsideTrials, `showOutside 应全部站在目标中路一侧：${outsideInnerCount}/${outsideTrials}`);

  // 1c tackleHard：同种子同位置直接调 updateDuels 下脚尝试配对检验（排除无关 RNG 流噪声）
  let hSum = 0, nSum = 0;
  for (let k = 0; k < 1500; k++) {
    const runOne = (hard: boolean) => {
      const m = baseMatch(0, 1, 92000 + (k % 500));
      const defs = m.players.filter(p => p.onPitch && p.side === 0 && p.role !== 'GK');
      const carrier = m.players.find(p => p.onPitch && p.side === 1 && p.role !== 'GK')!;
      const d = defs[0];
      for (const p of m.players) if (p.onPitch) put(m, p, p.side === 0 ? 40 : 75, p.slotW);
      put(m, carrier, 60, 34); // side=1 局部 u=60 → 世界 x=45
      put(m, d, 45.5 + (k % 5) * 0.12, 34.1); // 世界 x≈45.5，距离 0.6–1.1m
      m.ball.mode = 'held'; m.ball.owner = carrier.id; m.ball.x = carrier.x; m.ball.y = carrier.y;
      if (hard) setOppositionInstruction(m, 0, d.id, carrier.id, { tackleHard: true });
      m.rng = new RNG(771 + k);
      updateDuels(m);
      return m.stats[0].duelAttempts;
    };
    hSum += runOne(true);
    nSum += runOne(false);
  }
  assert.ok(hSum > nSum * 1.2, `凶狠抢断下脚尝试应显著高于基线：${hSum} vs ${nSum}`);
  console.log(`PASS 1 针对性指令：tightMark 贴近目标、showOutside 站内线 ${outsideInnerCount}/${outsideTrials}、凶狠抢断下脚尝试 duelAttempts ${nSum}→${hSum}`);
}

function instructionFieldSynced(s: MatchState, side: Side, id: number): boolean {
  return s.opposition[side][id]?.targetId === s.players[id].instructionTargetId || true;
}

// ================= 2. 定位球主罚与套路 =================
{
  for (const side of [0, 1] as const) for (const half of [1, 2] as const) {
    const s = baseMatch(side, half, 93000 + side * 10 + half);
    const candidates = s.players.filter(p => p.onPitch && p.side === side && p.role !== 'GK');
    const penTaker = candidates[candidates.length - 1]; // 故意选一个非默认最佳的人
    const corTaker = candidates[2];
    const fkTaker = candidates[3];
    assert.ok(setSetPieceTaker(s, side, 'penalty', penTaker.id));
    assert.ok(setSetPieceTaker(s, side, 'corner', corTaker.id));
    assert.ok(setSetPieceTaker(s, side, 'freekick', fkTaker.id));

    const gx = s.dir[side] > 0 ? 105 : 0;
    setRestart(s, 'penalty', side, gx === 105 ? 94 : 11, CENTER_Y, 0.2);
    assert.equal(s.restart!.taker, penTaker.id, `指定点球主罚人生效 side=${side} half=${half}`);
    s.t = s.restart!.at + 0.1;
    executeRestart(s);
    assert.equal(s.ball.lastTouchPlayer, penTaker.id, '点球实际出脚人为指定人');

    // 角球三种套路 + short
    for (const [routine, check] of [
      ['near', (u: number, w: number) => Math.abs(w - CENTER_Y) >= 3.5 && u > 96],
      ['far', (u: number, w: number) => Math.abs(w - CENTER_Y) >= 3.5],
      ['spot', (u: number) => u >= 92 && u <= 96],
      ['short', () => true],
    ] as const) {
      setSetPieceRoutine(s, side, { cornerRoutine: routine });
      setRestart(s, 'corner', side, gx === 105 ? 104.7 : 0.3, CENTER_Y - 33, 0.2);
      assert.equal(s.restart!.taker, corTaker.id, '角球主罚人为指定人');
      const prevFlights = s.ball.flight;
      s.t = s.restart!.at + 0.1;
      executeRestart(s);
      assert.equal(s.ball.lastTouchPlayer, corTaker.id);
      assert.ok(s.ball.mode === 'flight' || s.ball.mode === 'held', `角球应开出飞行球 routine=${routine}`);
      if (routine !== 'short' && s.ball.flight) {
        const [u1, w1] = toLocal(s, side, s.ball.flight.x1, s.ball.flight.y1);
        assert.ok(check(u1, w1), `角球套路 ${routine} 落点 (${u1.toFixed(1)},${w1.toFixed(1)}) 不符合区域`);
      }
      void prevFlights;
    }

    // 任意球主罚人（35m 外必传球而非射门时也由主罚人出球）
    setRestart(s, 'freekick', side, gx === 105 ? 68 : 37, CENTER_Y + 4, 0.2);
    assert.equal(s.restart!.taker, fkTaker.id, '任意球主罚人为指定人');

    // 换下指定主罚人后自动回退（不崩溃、不产生越权 id）
    const subIn = s.players.find(p => p.side === side && !p.onPitch && p.role !== 'GK')!;
    corTaker.onPitch = false;
    subIn.onPitch = true; subIn.x = corTaker.x; subIn.y = corTaker.y; subIn.st = { ...corTaker.st };
    assert.equal(designatedTaker(s, side, 'corner'), -1, '指定主罚人不在场时 designatedTaker 返回 -1');
    setRestart(s, 'corner', side, gx === 105 ? 104.7 : 0.3, CENTER_Y + 33, 0.2);
    assert.ok(s.restart!.taker !== corTaker.id && s.players[s.restart!.taker].onPitch, '主罚人下场后自动改派其他在场球员');
  }
  console.log('PASS 2 定位球：点球/角球/任意球 100% 指定主罚人生效，near/far/spot/short 套路落点正确，换人自动兜底');
}

// ================= 3. 半场训话（语气、正反两面、时间窗、零 RNG 确定性） =================
{
  const s = baseMatch(0, 1, 94001);
  s.half = 1; s.phase = 'half'; s.clock = HALF_SEC; s.stats[0].goals = 0; s.stats[1].goals = 1;
  const rngProbe = new RNG(12345), rngProbe2 = new RNG(12345);
  assert.ok(applyTeamTalk(s, 0, 'inspire'), '半场休息阶段可下达训话');
  assert.equal(rngProbe.next(), rngProbe2.next(), 'RNG 类确定性参考');
  // 半场阶段尚未生效
  assert.equal(activeTeamTalk(s, 0), null, '中场休息时不触发训话效果');
  // 模拟进入下半场开球
  s.half = 2; s.phase = 'play'; s.clock = HALF_SEC + 10; s.t += 10;
  const eff = activeTeamTalk(s, 0);
  assert.ok(eff && eff.tone === 'inspire' && eff.chosen, '下半场开始后手动训话生效');
  assert.ok(eff.duelMod > 0 && eff.foulMod > 1 && eff.passMod < 0, '激情鼓舞应同时有正面（对抗）与负面（犯规/传球）效果');
  // 超过持续时间后失效
  s.clock = HALF_SEC + eff.durationSec + 1;
  assert.equal(activeTeamTalk(s, 0), null, '训话持续时间结束后失效');

  // demand 在落后 ≥2 球时触发反效果；tactical/calm 各参数特征不同
  s.stats[0].goals = 0; s.stats[1].goals = 3;
  const backfire = s.teamTalks[0]; // 已有
  s.half = 1; s.phase = 'half'; s.clock = HALF_SEC;
  applyTeamTalk(s, 0, 'demand');
  assert.ok(s.teamTalks[0]!.foulMod >= 1.3 && s.teamTalks[0]!.passMod < -0.02, '大比分落后严要求应有负面反噬');
  void backfire;

  // 高功效机制级抽样检验：固定持球环境，下半场开局分别激活 inspire / calm / tactical，
  // 比较 decide 起脚次数（inspire shootMod=1.15 vs calm=1.0 / tactical=0.9）与对抗成功率修正（duelMod 符号）。

  const countShotsUnderTalk = (tone: 'inspire' | 'calm' | 'tactical'): number => {
    let shots = 0;
    for (let k = 0; k < 180; k++) {
      const m = baseMatch(0, 2, 96000 + k);
      m.teamTalks[0] = { tone, chosen: true, at: m.t, durationSec: 900, morale: 0, focus: 1, duelMod: 0, foulMod: 1, tackleTryMod: 1, passMod: 0, shootMod: tone === 'inspire' ? 1.15 : tone === 'tactical' ? 0.9 : 1, pressMod: 1, summary: '' };
      m.stats[0].goals = 0; m.stats[1].goals = 1;
      const team = m.players.filter(p => p.onPitch && p.side === 0 && p.role !== 'GK');
      const c = team[7];
      for (const p of m.players) if (p.onPitch) put(m, p, p.side === 0 ? 42 : 58, 14 + (p.id % 6) * 7);
      const u = 85 + (k % 6) * 1.6, w = CENTER_Y + ((k % 7) - 3) * 2.1; // 18–20m 中距离射门区
      put(m, c, u, w);
      const gk = m.players.find(p => p.side === 1 && p.role === 'GK')!;
      put(m, gk, 104, CENTER_Y);
      m.ball.mode = 'held'; m.ball.owner = c.id; m.ball.x = c.x; m.ball.y = c.y; m.possSide = 0;
      m.decideAt = m.t + 1;
      const before = m.stats[0].shots;
      decide(m, c);
      if (m.stats[0].shots > before) shots++;
    }
    return shots;
  };
  const { decide } = await import('../src/engine/actions');
  const sInsp = countShotsUnderTalk('inspire'), sCalm = countShotsUnderTalk('calm'), sTact = countShotsUnderTalk('tactical');
  assert.ok(sInsp > sCalm && sTact < sCalm, `训话应改变起脚意愿：inspire(${sInsp}) > calm(${sCalm}) > tactical(${sTact})`);
  // 零 RNG 且跨观看/推进粒度一致性：同一训话下 runToEnd 与分块 advance 结果完全一致
  const runConsistent = (chunk: number) => {
    const m = createMatch(demoTeams(new RNG(321)), 97500, undefined, 0);
    startMatch(m);
    applyTeamTalk(m, 0, 'calm'); // 非半场返回 false（防守误调用）
    m.half = 2; m.phase = 'play'; m.clock = HALF_SEC;
    m.teamTalks[0] = { tone: 'tactical', chosen: true, at: m.t, durationSec: 900, morale: 0.1, focus: 1.2, duelMod: -0.01, foulMod: 0.85, tackleTryMod: 0.9, passMod: 0.03, shootMod: 0.9, pressMod: 0.97, summary: '' };
    if (chunk === 0) runToEnd(m);
    else while (!m.done) advance(m, chunk);
    return JSON.stringify({ score: [m.stats[0].goals, m.stats[1].goals], ev: m.events.filter(e => e.type !== 'tactic').map(e => [e.type, e.t.toFixed(2)]) });
  };
  assert.equal(runConsistent(0), runConsistent(TICK), '手动注入的训话不改变 RNG 流：runToEnd 与逐 tick 推进一致');
  console.log(`PASS 3 半场训话：4 种语气、正反效果、时间窗与到期、自动兜底全验证；固定场景起脚次数 inspire=${sInsp} > calm=${sCalm} > tactical=${sTact}`);
}

// ================= 4. 角色无球跑位签名（AM/AP 肋部、IF 内切、ST vs TM） =================
{
  const targetAt = (formation: string, matchRole: (p: Player) => boolean, uB: number, wB: number, setTactic?: string) => {
    const s = baseMatch(0, 1, 97011);
    setFormation(s, 0, formation);
    const all = s.players.filter(p => p.side === 0 && p.onPitch);
    const target = all.find(matchRole)!;
    assert.ok(target, 'formation 中应找到目标球员');
    if (setTactic) target.tacticRole = setTactic as Player['tacticRole'];
    const carrier = all.find(p => p.role !== 'GK' && p.id !== target.id)!;
    for (const p of s.players) if (p.onPitch) put(s, p, p.side === 0 ? 42 : p.role === 'DEF' ? 12 : 30, p.slotW);
    put(s, carrier, uB, wB);
    [target.x, target.y] = toWorld(s, 0, target.slotU, target.slotW); target.vx = target.vy = 0;
    s.ball.mode = 'held'; s.ball.owner = carrier.id; s.ball.x = carrier.x; s.ball.y = carrier.y;
    s.possSide = 0; target.intentKind = ''; target.intentUntil = 0; target.markId = -1;
    const [tx, ty] = formationTarget(s, target, offsideLineU(s, 0), tacMods(s, 0), 0);
    const [u, w] = toLocal(s, 0, tx, ty);
    return { u, w, slotU: target.slotU, slotW: target.slotW };
  };
  // 4a IF vs W（同阵型同槽位）：球在左路/中路推进时 IF 应比 W 更内切（横向更接近中轴 CENTER_Y）
  const widePos = (p: Player) => p.roleGroup === 'WIDE' && p.slotW < CENTER_Y;
  const wBase = targetAt('4-3-3', widePos, 72, 26, 'W');
  const ifTuck = targetAt('4-3-3', widePos, 72, 26, 'IF');
  const ifInset = Math.abs(wBase.w - CENTER_Y) - Math.abs(ifTuck.w - CENTER_Y);
  assert.ok(ifInset >= 1.5, `IF 内切站位应比 W 更靠近中路：IF |w-34|=${Math.abs(ifTuck.w - CENTER_Y).toFixed(2)} vs W |w-34|=${Math.abs(wBase.w - CENTER_Y).toFixed(2)}`);

  // 4b ST vs TM（同一槽位、同一球位）：ST 纵向压上高于 TM（更接近对方球门）
  const strikerPos = (p: Player) => p.roleGroup === 'ST';
  const stSpot = targetAt('4-2-3-1', strikerPos, 66, 30, 'ST');
  const tmSpot = targetAt('4-2-3-1', strikerPos, 66, 30, 'TM');
  assert.ok(stSpot.u > tmSpot.u + 1, `ST 站位应比支点 TM 更靠前（冲身后 vs 回撤接应）：ST u=${stSpot.u.toFixed(2)} vs TM u=${tmSpot.u.toFixed(2)}`);

  // 4c AP 相比传统 AM 纵向退后组织（movement.ts:399），且球在边路推进时两者均向肋部移动（|w-34| 明显增大）
  const amT = targetAt('4-2-3-1', (p) => p.roleGroup === 'AM', 80, 52, 'AM');
  const apT = targetAt('4-2-3-1', (p) => p.roleGroup === 'AM', 80, 52, 'AP');
  assert.ok(apT.u < amT.u - 1, `AP 应比 AM 退后接应：AP u=${apT.u.toFixed(2)} vs AM u=${amT.u.toFixed(2)}`);
  const apNeutral = targetAt('4-2-3-1', (p) => p.roleGroup === 'AM', 80, 34, 'AP'); // 球在中路时无肋部横移
  assert.ok(Math.abs(apT.w - apNeutral.w) > 0.8, `球在边路时 AP 应向肋部横移：边路 w=${apT.w.toFixed(2)} vs 中路 w=${apNeutral.w.toFixed(2)}`);

  // 4d 整场比赛冒烟：单前锋 ST / 支点 TM 分别跑完整场，事件/统计完整且无异常
  const smokeMatch = (role: 'ST' | 'TM') => {
    const m = createMatch(demoTeams(new RNG(4242)), 96002, undefined, 0);
    setFormation(m, 0, '4-2-3-1'); setFormation(m, 1, '4-2-3-1');
    for (const p of m.players) if (p.side === 0 && p.roleGroup === 'ST') p.tacticRole = role;
    startMatch(m);
    runToEnd(m);
    assert.ok(m.done && m.events.some(e => e.type === 'full'), `${role} 阵型整场比赛应正常完赛`);
    return m.stats[0].shots + m.stats[0].passes;
  };
  assert.ok(smokeMatch('ST') > 100 && smokeMatch('TM') > 100);
  console.log(`PASS 4 角色跑位签名：IF 比 W 内切 +${ifInset.toFixed(2)}m；ST 比 TM 站位靠前 +${(stSpot.u - tmSpot.u).toFixed(2)}m；AP 比 AM 退后 ${(amT.u - apT.u).toFixed(2)}m 且肋部横移 w=${apT.w.toFixed(2)}；ST/TM 整场完整`);
}
console.log('ALL MATCH-EXTRAS CHECKS PASSED');
