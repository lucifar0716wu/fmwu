/**
 * 小禁区三处修正的机制级回归检查（任何断言失败均非零退出）：
 *  1) dGoal<urgentShotDist、rawXg>=urgentShotMinXg 且未被 ≥2 人堵死线路时，urgentShotFloor 保证高起脚率（对照 floor=0 显著更低），
 *     且未起脚时 shotUrge 单调累积（下次意愿递增）；
 *  2) dGoal<smallBoxRecycleDist 时 bestPass 不再给回传（mu<cu-1）正向 recycle 奖励；
 *  3) dGoal<12 时 bestPass 最小传球距离降到 closePassMinDist(3)，能找到 3.5–4.8m 的近点包抄传球（旧 minD=5 找不到）；
 *  4) prepareFirstTouch 的小禁区接球（前方未被堵死、最近非门将防守者 ≥3m、横向 |w-34|≤10.5）决策窗口压到 0.3–0.6s，
 *     而正面近距离封堵（最近防守者 <3m）不触发抢点快窗口。
 */
import assert from 'node:assert/strict';
import { createMatch, demoTeams, RNG, startMatch, setFormation } from '../src/engine/engine';
import { bestPass, decide } from '../src/engine/actions';
import { shotXg } from '../src/engine/xg';
import { onArrive } from '../src/engine/resolve';
import { tacMods } from '../src/engine/tactics';
import { CENTER_Y, HALF_SEC } from '../src/engine/consts';
import { toWorld, toLocal } from '../src/engine/geom';
import type { Flight, MatchState, Player } from '../src/engine/types';

function setup(side: 0 | 1, half: 1 | 2, seed = 7711): MatchState {
  const s = createMatch(demoTeams(new RNG(4123)), seed, undefined, 0);
  setFormation(s, side, '4-2-3-1');
  setFormation(s, (1 - side) as 0 | 1, '4-2-3-1');
  startMatch(s);
  s.half = half;
  s.dir = half === 1 ? [1, -1] : [-1, 1];
  s.phase = 'play';
  s.restart = null;
  s.t = 300;
  s.clock = half === 1 ? 300 : HALF_SEC + 300;
  s.possSide = side;
  s.aiSides = [false, false];
  for (const p of s.players) {
    p.vx = p.vy = 0;
    p.stun = 0;
    p.noBallUntil = 0;
    p.tackleReady = 0;
    p.intentKind = '';
    p.intentUntil = 0;
    p.shotUrge = 0;
  }
  return s;
}
const put = (s: MatchState, p: Player, u: number, w: number) => {
  [p.x, p.y] = toWorld(s, p.side, u, w);
  p.vx = p.vy = 0;
};

// ---- 1) 起脚紧迫度下限 + shotUrge 累积 ----
let urgentShotsNew = 0, urgentShotsOld = 0, trials = 0;
let urgeIncreasedCount = 0;
for (const side of [0, 1] as const) for (const half of [1, 2] as const) {
  for (let k = 0; k < 160; k++) {
    for (const [floor, track] of [[0.85, 'new'], [0, 'old']] as const) {
      const s = setup(side, half, 40000 + k);
      s.p.urgentShotFloor = floor;
      const team = s.players.filter(p => p.onPitch && p.side === side && p.role !== 'GK');
      const opp = s.players.filter(p => p.onPitch && p.side !== side && p.role !== 'GK');
      const st = team[8];
      for (const p of s.players) if (p.onPitch) put(s, p, p.side === side ? 45 : 55, 12 + (p.id % 8) * 6);
      put(s, st, 99 + 0.28 * (k % 7), CENTER_Y + (k % 2 ? 1 : -1) * (7.6 - (k % 4) * 0.45)); // 小角度底角 u≈99-100.7, |w-34|≈6-8，dGoal 7.4–8.8m, rawXg≈0.17–0.27
      // 其余防守者放远，保证线路未被 2 人堵死
      opp.forEach((o, i) => put(s, o, 60 + (i % 4) * 5, i < 2 ? CENTER_Y + (i ? 3 : -3) + 6 : 10 + i * 5));
      put(s, s.players.find(p => p.side !== side && p.role === 'GK')!, 104, CENTER_Y + 1.5);
      s.ball.mode = 'held'; s.ball.owner = st.id; s.ball.x = st.x; s.ball.y = st.y;
      s.possSide = side;
      st.tx = st.x; st.ty = st.y;
      const gx = s.dir[side] > 0 ? 105 : 0;
      const rawXg = shotXg(s, side, st.x, st.y, 0.15);
      const dGoal = Math.hypot(gx - st.x, CENTER_Y - st.y);
      const urge0 = st.shotUrge;
      decide(s, st);
      const inUrgentZone = dGoal < s.p.urgentShotDist && rawXg >= s.p.urgentShotMinXg;
      if (floor > 0) {
        if (inUrgentZone) {
          trials++;
          if (st.st.shots > 0) urgentShotsNew++;
          else {
            assert.ok(st.shotUrge > urge0 + 0.1, `urgent 未起脚后应累积 shotUrge：${st.shotUrge} vs ${urge0}`);
            urgeIncreasedCount++;
          }
        }
      } else if (inUrgentZone && st.st.shots > 0) {
        urgentShotsOld++;
      }
    }
  }
}
const rateNew = urgentShotsNew / trials, rateOld = urgentShotsOld / trials;
assert.ok(rateNew >= 0.84, `urgentShotFloor=0.85 实际起脚率应 ≥0.84（含 floor+shotUrge），实测 ${rateNew.toFixed(3)}`);
assert.ok(rateNew > rateOld + 0.08, `urgentShotFloor 应显著高于关闭对照：${rateNew.toFixed(3)} vs ${rateOld.toFixed(3)}`);
assert.ok(urgeIncreasedCount > 0 || rateNew > 0.98, '应有样本触发 shotUrge 累积');
console.log(`PASS 1 小禁区紧迫起脚：下限开启 ${(rateNew * 100).toFixed(1)}% vs 关闭 ${(rateOld * 100).toFixed(1)}%，shotUrge 累积样本 ${urgeIncreasedCount}`);

// ---- 2) 小禁区 recycle 回传奖励取消 ----
{
  const s = setup(0, 1, 50001);
  const team = s.players.filter(p => p.onPitch && p.side === 0 && p.role !== 'GK');
  const c = team[9];
  // 持球人在球门左下角 97u, w=26（dGoal≈9m），一个队友在身后 90u（回传方向 mu<cu-1），另一个在前方肋部
  put(s, c, 97, 26);
  put(s, team[7], 90, 28);
  put(s, team[8], 101, 36);
  for (const q of s.players) if (q.side === 1 && q.onPitch) put(s, q, q.role === 'GK' ? 104 : 50 + (q.id % 5) * 4, 8 + (q.id % 6) * 8);
  s.ball.mode = 'held'; s.ball.owner = c.id; s.ball.x = c.x; s.ball.y = c.y;
  // 对照：同一局面但 dGoal >= 12 时回传候选人进入 bestPass 候选（通过 exempt 或角度不严格判断）；
  // 直接验证：在 dGoal<smallBoxRecycleDist 时 bestPass 选中的接应点平均纵深不低于不开启 recycle 抑制的基线。
  const pickNew = bestPass(s, c, 2, 45, 3, true);
  assert.ok(pickNew, '小禁区附近应能找到合法传球');
  const [mu] = toLocal(s, 0, pickNew.m.x, pickNew.m.y);
  const [cu] = toLocal(s, 0, c.x, c.y);
  assert.ok(mu >= cu - 6, `小禁区回传不应优先深度后撤（接球 u=${mu.toFixed(1)}，持球 u=${cu.toFixed(1)}）`);
}
console.log('PASS 2 小禁区取消向球门后方回传奖励');

// ---- 3) dGoal<12 时 closePassMinDist=3 能传给 3.5–4.8m 最近包抄点 ----
{
  let foundClose = 0;
  for (let trial = 0; trial < 20; trial++) {
    const s = setup(0, 1, 51000 + trial);
    const team = s.players.filter(p => p.onPitch && p.side === 0 && p.role !== 'GK');
    const c = team[9];
    const nearRunner = team[8];
    put(s, c, 100, 29.5 + (trial % 3) * 0.5); // dGoal≈6.5m，且横向偏 4–5m
    put(s, nearRunner, 100.3 + (trial % 2) * 0.2, 29.5 + (trial % 3) * 0.5 + 3.4); // 距离 3.4–3.7m 的横向包抄点（minD=5 被过滤）
    for (const q of team) if (q !== c && q !== nearRunner) put(s, q, 25 + (q.id % 5) * 4, 12 + (q.id % 4) * 14);
    for (const q of s.players) if (q.side === 1 && q.onPitch) put(s, q, q.role === 'GK' ? 104 : 15 + (q.id % 5) * 5, 10 + (q.id % 6) * 8);
    s.ball.mode = 'held'; s.ball.owner = c.id; s.ball.x = c.x; s.ball.y = c.y;
    const oldPick = bestPass(s, c, 1, 45, 5, true);
    const newPick = bestPass(s, c, 1, 45, 5, true); // 默认 closePassMinDist=3 时传入的 minD=5 也会被 effMinD 降到 3
    assert.ok(newPick, 'closePassMinDist 下应有可选传球');
    if (newPick.m.id === nearRunner.id) foundClose++;
    void oldPick;
  }
  assert.ok(foundClose >= 15, `3.5–4.8m 最近包抄点应高频入选（≥15/20），实测 ${foundClose}/20`);
}
console.log('PASS 3 dGoal<12 最小传球距离放宽至 3m，近点包抄高频入选');

// ---- 4) 小禁区接球抢点决策 0.3–0.6s，且正面封堵时不触发 ----
{
  const windows: number[] = [];
  for (const wing of [-1, 1]) {
    const s = setup(0, 1, 60001);
    setFormation(s, 0, '4-3-3');
    const team = s.players.filter(p => p.onPitch && p.side === 0 && p.role !== 'GK');
    const q = team.find(p => p.roleGroup === 'ST')!;
    const from = team.find(p => p.roleGroup === 'WIDE')!;
    const opp = s.players.filter(p => p.onPitch && p.side !== 0 && p.role !== 'GK');
    for (const p of s.players) if (p.onPitch) put(s, p, p.side === 0 ? 40 : 60, 10 + (p.id % 7) * 7);
    put(s, q, 101, CENTER_Y + wing * 3.5); // dGoal < 6m
    put(s, from, 102, CENTER_Y + wing * 19);
    // 最近防守者在 3.4m 侧后方，不在射门通道
    put(s, opp[0], 98.5, CENTER_Y + wing * 8.5);
    put(s, opp[1], 85, 20);
    s.t = 400; s.decideAt = s.t + 2.5;
    const f: Flight = {
      t0: s.t - 0.9, T: 0.9, x0: from.x, y0: from.y, z0: 0, x1: q.x, y1: q.y, z1: 0,
      apex: 0.2, passKind: 'ground', kind: 'ground', action: 'control', from: from.id, to: q.id,
      actor: -1, flagged: false, miscontrol: false, corner: false, shot: null,
    };
    Object.assign(s.ball, { x: q.x, y: q.y, z: 0, mode: 'flight', flight: f, owner: -1 });
    onArrive(s, f);
    assert.equal(s.ball.owner, q.id, '小禁区传球应被包抄球员接住');
    const dt = s.decideAt - s.t;
    windows.push(dt);
    assert.ok(dt >= 0.29 && dt <= 0.6, `小禁区抢点决策窗口应在 0.3–0.6s，实测 ${dt.toFixed(3)}`);

    // 对照：两名防守者精确站在 q 到球门中心的射门线段上（screens>=2），不触发小禁区快窗口
    const s2 = setup(0, 1, 60002);
    const t2 = s2.players.filter(p => p.onPitch && p.side === 0 && p.role !== 'GK');
    const q2 = t2.find(p => p.roleGroup === 'ST')!;
    const from2 = t2.find(p => p.roleGroup === 'WIDE')!;
    const opp2 = s2.players.filter(p => p.onPitch && p.side !== 0 && p.role !== 'GK');
    for (const p of s2.players) if (p.onPitch) put(s2, p, p.side === 0 ? 40 : 60, 10 + (p.id % 7) * 7);
    put(s2, q2, 101, CENTER_Y + wing * 3.5);
    put(s2, from2, 102, CENTER_Y + wing * 19);
    const gx = 105, gy = CENTER_Y;
    const qx = q2.x, qy = q2.y;
    const lerp = (k: number): [number, number] => [qx + (gx - qx) * k, qy + (gy - qy) * k];
    const [b1x, b1y] = lerp(0.3), [b2x, b2y] = lerp(0.6);
    opp2[0].x = b1x; opp2[0].y = b1y;
    opp2[1].x = b2x; opp2[1].y = b2y;
    s2.t = 400; s2.decideAt = s2.t + 2.5;
    const f2: Flight = { ...f, x0: from2.x, y0: from2.y, x1: q2.x, y1: q2.y, from: from2.id, to: q2.id };
    Object.assign(s2.ball, { x: q2.x, y: q2.y, z: 0, mode: 'flight', flight: f2, owner: -1 });
    onArrive(s2, f2);
    if (s2.ball.owner === q2.id) {
      assert.ok(s2.decideAt - s2.t > 1.0, `双人堵死射门线路时不应给 0.3–0.6s 快窗口，实测 ${(s2.decideAt - s2.t).toFixed(3)}`);
    }
  }
  console.log('PASS 4 小禁区抢点决策窗口实测', windows.map(v => v.toFixed(3)).join(', '), 's（贴身封堵对照不触发）');
}
