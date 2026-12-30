import { CENTER_Y, HALF_SEC, PITCH_L, PITCH_W } from './consts';
import { emit, nm } from './events';
import { attackX, clamp, dist, matchupEdge, nearestOpp, opp, segDist, toLocal, toWorld } from './geom';
import { clearBall, kickBall, setIntent } from './ball';
import { isLinkedRunner, isOverlap } from './combination';
import { DBG } from './debug';
import { shoot } from './resolve';
import { tacMods } from './tactics';
import { activeTeamTalk } from './talks';
import { shotXg } from './xg';
import type { MatchState, Player, Side } from './types';

/** 进攻方的越位线（局部 u 坐标）：球、倒数第二名防守人、中线三者取最靠前 */
export function offsideLineU(s: MatchState, side: Side): number {
  const [bu] = toLocal(s, side, s.ball.x, s.ball.y);
  let a = -Infinity;
  let b2 = -Infinity;
  for (const o of s.players) {
    if (o.side === side || !o.onPitch) continue;
    const u = toLocal(s, side, o.x, o.y)[0];
    if (u > a) {
      b2 = a;
      a = u;
    } else if (u > b2) b2 = u;
  }
  // 不足两人时 b2 为 -Infinity，球和中线仍然有效。
  return Math.max(bu, b2, PITCH_L / 2);
}

/** 传球手对成功率的估计（只用于决策；真实结果由场上几何决定） */
export function passProb(s: MatchState, c: Player, m: Player, d: number, nd: number): number {
  const p = s.p;
  let pp = p.passBase - p.passDistSlope * d;
  pp += (p.passSkill * (c.attr.passing - 10)) / 10 + (p.recvSkill * (m.attr.passing - 10)) / 10;
  pp += ((p.skillGain ?? 1) - 1) * (0.014 * (c.attr.passing - 10) + 0.008 * (m.attr.firstTouch - 10));
  pp += matchupEdge(s, c.side, (c.attr.passing + m.attr.firstTouch) / 2 - 10) * 0.02;
  if (nd < 2.5) pp -= p.passPressClose;
  else if (nd < 6) pp -= p.passPressNear;
  let tight = 0;
  let near = 0;
  for (const o of s.players) {
    if (o.side === c.side || !o.onPitch || o.role === 'GK') continue;
    const sd = segDist(o.x, o.y, c.x, c.y, m.x, m.y);
    if (sd.t < 0.05 || sd.t > 0.98) continue;
    if (sd.d < 1.2) tight++;
    else if (sd.d < 3) near++;
  }
  pp -= p.laneTight * tight + p.laneNear * near;
  if (d > 28) pp -= p.loftPenalty;
  pp -= p.fatigueErr * (1 - c.stamina);
  const mo = nearestOpp(s, c.side, m.x, m.y, true);
  if (mo) {
    if (mo.d < 2.5) pp -= p.recvTight;
    else if (mo.d < 6) pp -= p.recvNear;
  }
  return clamp(pp, 0.02, 0.98);
}

export interface PassChoice {
  m: Player;
  score: number;
  prob: number;
  off: boolean;
  lofted: boolean;
  cross: boolean;
}

export function bestPass(s: MatchState, c: Player, nd: number, maxD = 48, minD = 5, exempt = false): PassChoice | null {
  const p = s.p;
  const rng = s.rng;
  const side = c.side;
  const tm = tacMods(s, side);
  const rm = c.roleMods;
  // 反击窗口里更愿意向前传
  const progW =
    p.progW *
    (s.t < s.counterUntil[side] ? p.counterProgK * tm.counterProgK : 1) *
    tm.progK *
    tm.patienceK *
    clamp(1 + rm.progBias, 0.5, 2);
  const [cu, cw] = toLocal(s, side, c.x, c.y);
  const gx = attackX(s, side);
  const line = offsideLineU(s, side);
  const visionK = clamp(1 + 0.018 * (c.attr.vision - 10), 0.7, 1.3);
  let best: PassChoice | null = null;
  const dGoalCarrier = dist(c.x, c.y, gx, CENTER_Y);
  const effMinD = dGoalCarrier < 12 ? Math.min(minD, p.closePassMinDist) : minD;
  // 持球人自身有清晰射门窗口时，实验开关可惩罚横向/回传（默认关闭）
  const carrierClearShot =
    p.openShotLateralPenalty > 0 && c.role !== 'GK' &&
    dGoalCarrier < 16 && crowdInSight(s, c, gx) === 0 &&
    shotXg(s, side, c.x, c.y, 0.15) >= 0.14;
  for (const m of s.players) {
    if (m.side !== side || !m.onPitch || m.id === c.id) continue;
    const d = dist(c.x, c.y, m.x, m.y);
    if (d < effMinD || d > maxD) continue;
    if (m.role === 'GK' && (cu > 48 || d > 35 || nd > 10)) continue;
    const [mu, mw] = toLocal(s, side, m.x, m.y);
    const off = !exempt && mu > line + 0.12;
    const read = p.offsideAvoid + 0.014 * (c.attr.vision - 10) + Math.max(0, mu - line - 1) * 0.042;
    if (off && rng.chance(clamp(read, 0.12, 0.99))) continue;
    const prob = passProb(s, c, m, d, nd);
    if (prob < 0.25) continue;
    const mo = nearestOpp(s, side, m.x, m.y, false);
    const open = clamp((mo ? mo.d : 20) / 10, 0, 1);
    const prog = (mu - cu) / 30;
    const dGm = dist(m.x, m.y, gx, CENTER_Y);
    let xgM = 0;
    let cross = false;
    if (dGm < p.shootRange) {
      // Pass completion and the next shot are different questions. A defender
      // on the goal side can screen the shot without obstructing the delivery.
      const pressure = mo ? clamp(1 - mo.d / p.pressureDist, 0, 1) : 0;
      xgM = shotXg(s, side, m.x, m.y, pressure);
      if (dGm < 19) {
        const screens = crowdInSight(s, m, gx);
        // A runner can still carry or turn during the flight. Discount only
        // part of the current screen, especially on longer passes.
        if (screens) xgM *= 1 - Math.min(p.blockMax, p.blockBase + p.blockPer * screens)
          * clamp(1 - d / 55, .35, .9);
      }
      cross = (cw < 16 || cw > 52) && cu > 75 && dGm < 18 && Math.abs(mw - CENTER_Y) < 12;
    }
    // 推进通道：channelBias>0 走边路时，边路接球人加权；<0 走中路时中路接球人加权
    const centralness = 1 - clamp(Math.abs(mw - CENTER_Y) / (PITCH_W / 2), 0, 1);
    const channelK = 1 - tm.channelBias * (centralness - 0.5) * 0.45 * p.channelBiasStrength;
    const cutback = cu > 88 && Math.abs(cw - CENTER_Y) > 8 && mu < cu && mu > 82 && Math.abs(mw - CENTER_Y) < 10;
      const inSmallBox = dist(c.x, c.y, gx, CENTER_Y) < p.smallBoxRecycleDist;
    const recycle = inSmallBox
      ? (mu < cu - 1 && d < 16 ? -0.06 : 0)
      : clamp(1 - nd / 6, 0, 1) * (mu < cu + 4 && d < 21 ? 0.115 : 0);
    const changeSide = Math.abs(cw - mw) > 28 && open > 0.55 ? 0.14 * visionK : 0;
    const forwardRun = m.intentKind === 'third' || m.intentKind === 'far' || m.intentKind === 'run' || m.intentKind === 'overlap';
    const safety = d > 20 ? (d - 20) * (0.004 - tm.direct * 0.005) : 0;
    const runner = forwardRun && mu > cu ? 0.09 * visionK : m.intentKind === 'drop' ? 0.1 : 0;
    // 接球方式：传空间(open 权重高) vs 传脚下(open 权重低、更看重接球成功率)
    let val =
      0.44 + recycle + changeSide + runner - safety + (cutback ? p.cutbackBoost : 0) +
      tm.channelBias * (0.5 - centralness) * 0.56 * p.channelBiasStrength +
      tm.direct * clamp((d - 16) / 24, -0.6, 1) * 0.32 +
      progW * clamp(prog, -0.33, 0.75) * visionK * channelK +
      p.xgW * xgM * visionK +
      0.25 * open * tm.spaceWeight +
      (tm.spaceWeight < 1 ? prob * (1 - tm.spaceWeight) * 0.3 : 0) +
      (cross ? p.crossBoost + rm.crossBias : 0) +
      (d > 24 ? tm.direct * 0.12 : 0);
    // 边路进攻闭环：当球已在对方半场边路（u>62 且 |cw-34|>14）时，
    // 提升向前推到 75m+ 边路/套上传球与下底倒三角的权重，抑制横向平推回己方半场（u<62）。
    if (p.wideLoopK > 1 && cu > 62 && Math.abs(cw - CENTER_Y) > 14) {
      const wideAdvance = mu > 74 ? clamp((mu - cu + 4) / 18, 0, 0.6) * 0.32 : mu < cu - 4 ? -0.18 * clamp((cu - mu) / 14, 0, 1) : 0;
      const boxRunner = mu > 84 && Math.abs(mw - CENTER_Y) < 14 ? 0.16 : 0;
      val += (wideAdvance + boxRunner) * (p.wideLoopK - 1) / 0.5;
      if (cutback) val += 0.14 * (p.wideLoopK - 1);
    }
    if (m.roleGroup === 'ST' && m.slotU > 53 && mu > 70 && Math.abs(mw - CENTER_Y) < 17) val += 0.05;
    if (!off && isLinkedRunner(s,c,m) && d<22 && prob>.45) {
      // 有接应、路线安全才做球，保留转身、射门和转移的选择。
      val += (.32 + .24*open) * visionK;
    }
    if (m.tacticRole==='TM' && m.intentKind==='drop' && mu>=cu+3 && d<27 && !off)
      val += .14*visionK*clamp(m.attr.firstTouch/12,.6,1.3);
    if (isOverlap(s,m) && !off && d<24 && mu>=cu-4 && prob>.45 &&
        (mw-CENTER_Y)*(cw-CENTER_Y)>0) {
      val += (.1+.14*open)*tm.overlapK*visionK;
    }
    if (m.intentKind==='far' && cross && !off) val+=.08*visionK;
    if (off) val *= 0.96;
    if (carrierClearShot && mu <= cu + 2) val -= p.openShotLateralPenalty;
    if (m.role === 'GK') val -= 0.18;
    if (m.id === s.lastPassFrom && s.t - s.lastPassT < 4) val -= 0.09;
    const score = prob * val + rng.range(-0.055, 0.055);
    if (!best || score > best.score) {
      best = { m, score, prob, off, lofted: d > 28, cross };
    }
  }
  return best;
}

export function launchPass(s: MatchState, c: Player, ch: PassChoice, asThrow = false): void {
  const p = s.p;
  const rng = s.rng;
  const m = ch.m;
  const d = dist(c.x, c.y, m.x, m.y);
  const [u, w] = toLocal(s,c.side,c.x,c.y);
  const [v, wide] = toLocal(s,c.side,m.x,m.y);
  const cutback = !asThrow && u > 88 && Math.abs(w - CENTER_Y) > 8 && v < u && v > 82 && Math.abs(wide - CENTER_Y) < 10;
  // 界外球在标准传球统计中单独归类：不计传球次数、传球距离与线路构成，接球成功也不计入成功传球。
  const st = s.stats[c.side];
  const route = asThrow ? undefined : isLinkedRunner(s,c,m) ? 'layoff' :
    isOverlap(s,m) ? 'overlap' : m.intentKind==='drop' ? 'drop' :
    m.intentKind==='far' ? 'far' : m.intentKind==='third' ? 'third' : undefined;
  if (ch.cross && !asThrow) {
    DBG.crosses++;
    st.crosses++;
  }
  if (!asThrow) {
    if (route==='overlap') st.overlapTargets++;
    if (route==='far') st.farTargets++;
    if (route==='layoff') st.layoffAttempts++;
    if ((c.overlapUntil??0)>s.t && (ch.cross||cutback)) st.overlapDeliveries++;
    st.passMetres += d;
    c.st.passMetres += d;
    if (d < 16) st.shortPasses++;
    if (v - u >= 20) {
      st.directPasses++;
      c.st.progressivePasses++;
    }
    if (Math.abs(wide - CENTER_Y) >= 17) st.widePasses++;
    if (v < u - 3) st.backPasses++;
    // 转移球：从一侧边路（距中线 ≥17 米）传到另一侧边路（横向位移 ≥34 米），区别于普通的中路分边。
    if ((w - CENTER_Y) * (wide - CENTER_Y) < 0 && Math.abs(w - CENTER_Y) >= 17 &&
        Math.abs(wide - CENTER_Y) >= 17 && Math.abs(wide - w) >= 34) st.switches++;
    st.cutbacks += cutback ? 1 : 0;
  }
  c.overlapUntil=undefined;
  c.link=undefined;
  const air = ch.lofted || ch.cross || asThrow;
  const tm = tacMods(s, c.side);
  let lowCross = false;
  if (ch.cross && !asThrow) {
    const [cu] = toLocal(s, c.side, c.x, c.y);
    const lowP = clamp(tm.lowCrossRate * (d < 22 ? 1.15 : 0.55) * (cu > 85 ? 1.2 : 1), 0, 0.9);
    lowCross = cutback || s.rng.chance(lowP);
  }
  const highCross = ch.cross && !lowCross;
  // High deliveries travel faster than floated passes into space.
  const speed = p.passSpeed * tm.passSpeedK * (highCross ? 1.17 : air ? 0.78 : 1);
  const T = Math.max(highCross ? .85 : .4, d / speed);
  // 传空间：落点朝进攻方向前移，让接球人跑向空当而不是原地等球
  const lead = (tm.spaceWeight - 1) * 2.2 * s.dir[c.side];
  let tx = m.x + m.vx * T * 0.5 + lead;
  let ty = m.y + m.vy * T * 0.5;
  const near = nearestOpp(s, c.side, c.x, c.y, false);
  const press = near ? clamp((p.pressureDist - near.d) / p.pressureDist, 0, 1) : 0;
  const crossK = ch.cross ? clamp(1 - 0.03 * (p.skillGain ?? 1) * (c.attr.crossing - 10), 0.5, 1.5) : 1;
  const sg = p.skillGain ?? 1;
  const talkPass = activeTeamTalk(s, c.side)?.passMod ?? 0;
  const skill = clamp(1 - 0.035 * sg * (c.attr.passing - 10) - talkPass, 0.5, 1.45);
  const sig = p.passTemp * skill * d * (1 + 1.2 * press) * (1 + p.fatigueErr * 4 * (1 - c.stamina)) * crossK;
  tx += rng.gauss() * sig;
  ty += rng.gauss() * sig;
  // 往边路给的球，力量稍大就出界——界外球主要来自这里
  const edge = clamp((9 - Math.min(ty, PITCH_W - ty)) / 9, 0, 1);
  if (edge > 0 && rng.chance(p.wideErr * edge * (0.4 + 1.2 * press))) {
    ty = ty < CENTER_Y ? -rng.range(1.5, 4) : PITCH_W + rng.range(1.5, 4);
  }
  const mo = nearestOpp(s, c.side, m.x, m.y, true);
  let mis = false;
  if (mo) {
    const k = mo.d < 2.5 ? 2 : mo.d < 6 ? 1 : 0.3;
    const touchK = clamp(1 - 0.035 * sg * (m.attr.firstTouch - 10), 0.5, 1.5);
    mis = rng.chance(p.miscontrolRate * k * touchK);
  }
  if (m.intentKind === 'drop') DBG.passToDrop++;
  else if (m.intentKind === 'third') DBG.passToThird++;
  else if (m.intentKind === 'far') DBG.passToFar++;
  if (!asThrow) {
    c.st.passes++;
    s.stats[c.side].passes++;
  }
  s.ball.lastTouchSide = c.side;
  s.ball.lastTouchPlayer = c.id;
  const contactHeight = asThrow ? (d < 16 ? 1.1 : 1.6) : lowCross ? .25 : highCross ? 1.95 : 0;
  const flight = kickBall(s, tx, ty, contactHeight, T, {
    kind: air ? 'air' : 'ground',
    action: highCross ? 'header' : 'control',
    actor: highCross ? m.id : -1,
    passKind: ch.cross ? 'cross' : asThrow ? 'throw' : ch.lofted ? 'lofted' : 'ground',
    from: c.id,
    to: m.id,
    flagged: ch.off,
    miscontrol: mis,
    apex: asThrow && d < 16 ? 0.25 : lowCross ? 0.28 : undefined,
  });
  flight.route = route;
  setIntent(s, m, 'receive', tx, ty, T + 1.2);
  c.noBallUntil = s.t + 0.5;
  if (p.logPasses) emit(s, 'pass', c.side, c.id, `${nm(s, c.id)} → ${nm(s, m.id)}`, c.x, c.y, 0, m.id);
}

/** 身前有多大空当（0..1） */
function spaceAhead(s: MatchState, c: Player): number {
  const dirx = s.dir[c.side];
  let best = 99;
  for (const o of s.players) {
    if (o.side === c.side || !o.onPitch) continue;
    const rel = (o.x - c.x) * dirx;
    if (rel < 0.5 || Math.abs(o.y - c.y) > 9) continue;
    const d = dist(o.x, o.y, c.x, c.y);
    if (d < best) best = d;
  }
  return clamp((best - 4) / 10, 0, 1);
}

/** 射门线路上挡着几个防守人（门将不算） */
function crowdInSight(s: MatchState, c: Player, gx: number): number {
  const p = s.p;
  let n = 0;
  for (const o of s.players) {
    if (o.side === c.side || !o.onPitch || o.role === 'GK') continue;
    if (dist(o.x, o.y, c.x, c.y) > p.sightDist) continue;
    const sd = segDist(o.x, o.y, c.x, c.y, gx, CENTER_Y);
    if (sd.t > 0.04 && sd.t < 0.9 && sd.d < p.sightLane) n++;
  }
  return n;
}

export function setDribbleTarget(s: MatchState, c: Player, near: { p: Player; d: number } | null): void {
  const side = c.side;
  const p = s.p;
  const gx = attackX(s, side);
  let dx = gx - c.x;
  let dy = CENTER_Y - c.y;
  const dl = Math.hypot(dx, dy) || 1;
  dx /= dl;
  dy /= dl;
  // 被贴身时不再往门前拱：推进分量按压力打折，变成横向摆脱
  const pressure = near ? clamp((p.pressureDist - near.d) / p.pressureDist, 0, 1) : 0;
  const fwd = 1 - 0.85 * pressure;
  dx *= fwd;
  dy *= fwd;
  const wide = (c.y - CENTER_Y) / CENTER_Y;
  const [cu] = toLocal(s, side, c.x, c.y);
  if (Math.abs(wide) > 0.45 && cu < 88) {
    const cut = (c.tacticRole === 'IF' || !!c.traits?.includes('cutInside')) && cu > 70 && s.rng.chance(p.cutInsideRate);
    dy += Math.sign(wide) * (cut ? -0.35 : c.tacticRole === 'W' ? 0.62 : 0.45);
  }
  // 边路推进到进攻三区后少往球门正中盲目内带，更多冲底线制造倒三角/传中。
  const localW = toLocal(s, side, c.x, c.y)[1];
  const localSideSign = localW < CENTER_Y ? -1 : 1;
  if (cu >= 80 && cu < 96 && Math.abs(localW - CENTER_Y) > 17) {
    const bylineLocal: [number, number] = [Math.min(102.5, cu + 8), CENTER_Y + localSideSign * (c.tacticRole === 'IF' ? 10.5 : 16.5)];
    const [wx, wy] = toWorld(s, side, bylineLocal[0], bylineLocal[1]);
    const ddx = wx - c.x, ddy = wy - c.y, l = Math.hypot(ddx, ddy) || 1;
    dx = dx * 0.35 + (ddx / l) * 0.65;
    dy = dy * 0.35 + (ddy / l) * 0.65;
  }
  // V5 实验开关：门线前被围堵时不再直冲球门，带球目标转向侧前方 6–9m 清晰射门区
  if (p.goalLineDribbleStop > 0 && Math.hypot(gx - c.x, CENTER_Y - c.y) < 6.5 && crowdInSight(s, c, gx) > 0) {
    const sideSign = c.y < CENTER_Y ? -1 : 1;
    const [wx, wy] = toWorld(s, side, clamp(cu + 1.5, 0, PITCH_L - 1), clamp(CENTER_Y + sideSign * 7, 6, PITCH_W - 6));
    const ox = wx - c.x, oy = wy - c.y, ol = Math.hypot(ox, oy) || 1;
    dx = dx * (1 - p.goalLineDribbleStop) + (ox / ol) * p.goalLineDribbleStop;
    dy = dy * (1 - p.goalLineDribbleStop) + (oy / ol) * p.goalLineDribbleStop;
  }
  if (near && near.d < 7) {
    const ax = c.x - near.p.x;
    const ay = c.y - near.p.y;
    const al = Math.hypot(ax, ay) || 1;
    const k = (7 - near.d) / 7;
    dx += (ax / al) * k * 0.9;
    dy += (ay / al) * k * 0.9;
  }
  const l2 = Math.hypot(dx, dy) || 1;
  dx /= l2;
  dy /= l2;
  c.tx = clamp(c.x + dx * 9, 1, PITCH_L - 1);
  c.ty = clamp(c.y + dy * 9, 1, PITCH_W - 1);
}

function clear(s: MatchState, c: Player): void {
  c.st.clearances++;
  s.stats[c.side].clearances++;
  emit(s, 'clearance', c.side, c.id, `${nm(s, c.id)} 解围`);
  clearBall(s, c);
}

/** Read a better square ball before committing to a shot. Keep this scan
 * deterministic: comparing options does not consume the pass selection RNG. */
function finishChoice(s: MatchState, c: Player, gx: number, nd: number, xg: number, crowd: number): number {
  const p=s.p;
  const line=offsideLineU(s,c.side);
  const own=xg*(crowd ? 1-Math.min(p.blockMax,p.blockBase+p.blockPer*crowd) : 1);
  let best=0;
  for (const m of s.players) {
    if (!m.onPitch||m.side!==c.side||m.id===c.id||m.role==='GK'||s.t<m.stun) continue;
    if (Math.abs(m.y-CENTER_Y)>12 || Math.abs(gx-m.x)>15 || (m.x-c.x)*s.dir[c.side]<-6) continue;
    const d=dist(c.x,c.y,m.x,m.y);
    const minSquare = dist(c.x,c.y,gx,CENTER_Y) < 12 ? Math.min(5, p.closePassMinDist) : 5;
    if (d<minSquare || d>19 || toLocal(s,c.side,m.x,m.y)[0]>line+.12) continue;
    const gap=nearestOpp(s,c.side,m.x,m.y,true)?.d??30;
    if (gap<1.5) continue;
    const row=shotXg(s,c.side,m.x,m.y,clamp(1-gap/p.pressureDist,0,1));
    if (row<=best) continue;
    const delivery=passProb(s,c,m,d,nd);
    if (delivery<.48) continue;
    const screens=crowdInSight(s,m,gx);
    const after=row*delivery*(screens ? 1-Math.min(p.blockMax,p.blockBase+p.blockPer*screens) : 1);
    best=Math.max(after,best);
  }
  // A blocked, marginal chance is a reason to square the ball. When isolated,
  // a clear view of goal should be taken before recovering defenders arrive.
  const read=clamp(.75+.034*(c.attr.vision-10)+.018*(c.attr.composure-10),.45,1);
  const closeSquare = dist(c.x,c.y,gx,CENTER_Y) < 11 ? p.closeSquareK : 1;
  const layoff=clamp((best-own+.025)/.115,0,1)*read*closeSquare;
  const window=clamp((own-.095)/.085,0,1)*clamp((own-best)/.1,0,1);
  return 1+.075*window-.18*layoff;
}

/** 持球人的决策：射门 / 传球 / 带球 / 解围 */
export function decide(s: MatchState, c: Player): void {
  const p = s.p;
  const rng = s.rng;
  const side = c.side;
  const [cu] = toLocal(s, side, c.x, c.y);
  const gx = attackX(s, side);
  const dGoal = dist(c.x, c.y, gx, CENTER_Y);
  const near = nearestOpp(s, side, c.x, c.y, false);
  const nd = near ? near.d : 99;
  const pressure = clamp((p.pressureDist - nd) / p.pressureDist, 0, 1);
  const isGK = c.role === 'GK';
  const tm = tacMods(s, side);
  // 玩家自行决定是否保平，AI 压上追求胜利时也不抑制起脚。
  const tiedLate =
    s.aiSides[side] && s.tactics[side].mentality <= 0 && s.half === 2 &&
    s.stats[0].goals === s.stats[1].goals && s.clock >= 2 * HALF_SEC - p.drawHoldMin * 60;

  if (!isGK && dGoal < p.shootRange) {
    // A keeper closing down space is not an outfield marker in the shot lane.
    const marked = near?.p.role === 'GK'
      ? clamp(1-(nearestOpp(s,side,c.x,c.y,true)?.d??99)/p.pressureDist,0,1) : pressure;
    const shotPressure = Math.max(marked,pressure*.36);
    const xg = shotXg(s, side, c.x, c.y, shotPressure);
    const crowd = crowdInSight(s, c, gx);
    const talk = activeTeamTalk(s, side);
    const thresh =
      p.shootThresh *
      tm.shootK *
      (talk ? 1 / Math.max(0.5, talk.shootMod) : 1) *
      (1 + p.shootCrowd * crowd) *
      (1 + p.shootPressBonus * shotPressure) *
      (side === 0 ? 1 - p.homeShotK : 1) *
      (tiedLate ? p.drawHoldK : 1) *
      clamp(1 + c.roleMods.shootThresh, 0.5, 1.5);
    const long =
      dGoal > 17 && dGoal < p.longShotRange &&
      crowd <= 1 &&
      rng.chance(p.longShotRate * tm.longShotK * (c.traits?.includes('longShot') ? 2.2 : 1));
    // 连续选择曲线。空当、镇静和射术影响起脚，角度狭小或防线密集时寻求传球。
    // A clear short window calls for a quick finish, especially if the
    // marker is closing from behind rather than screening the shot.
    const openLane = crowd===0 && dGoal<16
      ? clamp((16-dGoal)/6,0,1)*clamp((c.attr.anticipation+c.attr.composure-13)/13,0,1) : 0;
    const confidence = 1 + 0.014 * (c.attr.finishing - 10) + 0.009 * (c.attr.composure - 10) * pressure
      + .075*openLane;
    const choice = dGoal<17 ? finishChoice(s,c,gx,nd,xg,crowd) : 1;
    const ratio = xg * confidence * choice / Math.max(0.001, thresh);
    let take = 0.83 * ratio ** 4 / (1 + ratio ** 4);
    // V6 实验开关：门线前多人封堵时降低硬挤射门概率，优先回做给清晰位置的队友
    if (p.crowdedGoalLinePenalty > 0 && dGoal < 6 && crowd >= 2) {
      take *= Math.max(0, 1 - p.crowdedGoalLinePenalty);
    }
    // 机会紧迫度：小禁区（dGoal<9）且原始射门 xG>=0.16、线路未被 2 人以上堵死时，
    // 起脚概率下限不低于 urgentShotFloor，并把上一轮没射的累积意愿 shotUrge 加入本轮。
    const rawXg = shotXg(s, side, c.x, c.y, 0.15 * shotPressure);
    const urgent = dGoal < p.urgentShotDist && rawXg >= p.urgentShotMinXg && crowd < 2 && !isGK;
    if (urgent && p.urgentShotFloor > 0) {
      take = Math.max(take, p.urgentShotFloor) + c.shotUrge;
      c.shotUrge = Math.min(0.75, c.shotUrge + 0.18);
      // 紧迫机会不走低 xG 的随机远射旁路
      if (rng.chance(Math.min(0.98, take))) {
        c.shotUrge = 0;
        DBG.decideShots++;
        shoot(s, c, 'open');
        return;
      }
    } else {
      c.shotUrge = 0;
      if (long || rng.chance(take)) {
        DBG.decideShots++;
        shoot(s, c, 'open');
        return;
      }
    }
  }

  const ch = bestPass(s, c, nd);
  let drib = 0;
  if (!isGK) {
    // 被人贴身时带球基本没戏：只剩护球，等队友接应
    const pKeep = 1 - 0.7 * pressure;
    // 盘带好的球员更愿意带，前锋比中场、中场比后卫更愿意带
    const skillF = clamp(1 + p.dribbleSkillK * (c.attr.dribbling / 10 - 1), 0.3, 2.5);
    const roleF = c.slotRole === 'FWD' ? 1 + p.dribbleRoleK : c.slotRole === 'DEF' ? 1 - p.dribbleRoleK : 1;
    // 到了射程内就少带一点：避免带进禁区后射门/点球暴涨
    const zoneF = dGoal >= 38 ? 1 : dGoal <= 18 ? p.dribbleZoneK : p.dribbleZoneK + (1 - p.dribbleZoneK) * ((dGoal - 18) / 20);
    drib =
      pKeep *
      skillF *
      roleF *
      zoneF *
      (p.dribbleW * (0.35 + 0.5 * spaceAhead(s, c)) + p.dribbleProg * clamp((cu - 20) / 60, 0, 1)) *
      tm.dribbleK *
      (c.traits?.includes('dribbler') ? 1.15 : 1) *
      clamp(1 + c.roleMods.dribbleBias, 0.3, 2);
  }
  if (ch && ch.score >= drib) {
    DBG.decidePasses++;
    launchPass(s, c, ch);
    return;
  }
  if (pressure > 0.45 && cu < 42 && rng.chance(p.clearProb)) {
    DBG.decideClears++;
    clear(s, c);
    return;
  }
  if (isGK) {
    DBG.decideClears++;
    clear(s, c);
    return;
  }
  // 围抢下又没人可传：在本方/中场把球踢出去；禁区前沿不这样做，
  // 否则 clearBall 的目标会被压在底线附近，变成一脚莫名其妙的高球回传。
  if (pressure > 0.7 && cu < 60 && rng.chance(p.clearProb * 0.5)) {
    DBG.decideClears++;
    clear(s, c);
    return;
  }
  DBG.decideDribbles++;
  setDribbleTarget(s, c, near);
  const counterK = s.t < s.counterUntil[side] ? p.counterThinkK * tm.counterThinkK : 1;
  s.decideAt = s.t + rng.range(p.thinkMin, p.thinkMax) * tm.thinkK * (1 - 0.5 * pressure) * counterK;
}

export function updateCarrier(s: MatchState): void {
  const b = s.ball;
  if (b.mode !== 'held') return;
  if (s.t < s.decideAt) return;
  decide(s, s.players[b.owner]);
}
