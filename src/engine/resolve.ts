import { observeTransition } from './transitions';
import { CENTER_Y, GOAL_HALF, PITCH_L, PITCH_W } from './consts';
import { emit, nm } from './events';
import { attackX, clamp, dist, inBox, matchupEdge, nearestOpp, opp, outOfPlay, segDist } from './geom';
import { ballOut, clearBall, contestSweep, intercept, kickBall, makeLoose, setIntent, setRestart, takeBall } from './ball';
import { coordinateLayoff } from './combination';
import { DBG } from './debug';
import { maybeInjure } from './injuries';
import { shotXg } from './xg';
import { pruneOppositionInstructions } from './instructions';
import { activeTeamTalk } from './talks';
import type { Flight, MatchState, Player, ShotInfo, ShotKind, ShotResult } from './types';

/**
 * Players can read a low square ball before it arrives. A pass from behind
 * needs a turn, and two bodies in the shooting lane require another touch.
 * Change only the next decision time. The normal decision still chooses
 * between a shot, pass or carry at the player's actual position.
 */
function prepareFirstTouch(s: MatchState, q: Player, f: Flight): void {
  if (q.role === 'GK' || f.flagged || f.corner || f.miscontrol || f.action !== 'control' ||
      (f.passKind !== 'ground' && f.passKind !== 'cross') || f.apex > 1.2) return;
  const gx = attackX(s, q.side);
  const distance = dist(q.x, q.y, gx, CENTER_Y);
  if (distance > 16 || Math.abs(q.y - CENTER_Y) > 11) return;
  const forward = (q.x - f.x0) * s.dir[q.side];
  const across = Math.abs(q.y - f.y0);
  let screens = 0;
  for (const o of s.players) {
    if (!o.onPitch || o.side === q.side || o.role === 'GK' || s.t < o.stun) continue;
    const lane = segDist(o.x, o.y, q.x, q.y, gx, CENTER_Y);
    if (lane.t > .02 && lane.t < .96 && lane.d < s.p.blockRadius) {
      if (lane.t * distance < 4) return;
      screens++;
    }
  }
  // 小禁区（dGoal<10m）抢点接球：来球来自侧后方倒三角或门前横传且射门线路未被贴身封堵时，
  // 把第一脚处理压到 0.3–0.6s。已被封堵（screens>=1）或贴身紧逼时不走快速分支，
  // 避免对抗密集时机械抢射或破坏 first-touch-check 的弱项下限。
  if (s.p.smallBoxRecycleDist > 0 && distance < s.p.smallBoxRecycleDist && screens === 0 && f.T >= 0.3) {
    let closestDef = 99;
    for (const o of s.players) {
      if (!o.onPitch || o.side === q.side || o.role === 'GK' || s.t < o.stun) continue;
      closestDef = Math.min(closestDef, dist(o.x, o.y, q.x, q.y));
    }
    if (closestDef >= 3.0 && Math.abs(q.y - CENTER_Y) <= 10.5) {
      const skill0 = .45 * q.attr.firstTouch + .35 * q.attr.anticipation + .2 * q.attr.composure;
      const adj0 = Math.min(.25, dist(q.x, q.y, f.x1, f.y1) * .12);
      const fast = clamp(.48 - .022 * (skill0 - 10) + adj0, .3, .6);
      s.decideAt = Math.min(s.decideAt, s.t + fast);
      return;
    }
  }
  if (screens >= 2 || across < 8 || forward > Math.min(5, across * .55) || f.T < .55) return;
  const skill = .45 * q.attr.firstTouch + .35 * q.attr.anticipation + .2 * q.attr.composure;
  const adjustment = Math.min(.35, dist(q.x,q.y,f.x1,f.y1) * .14);
  const time = clamp(.54 - .033 * (skill - 10) + adjustment + .16 * screens, .2, 1.15);
  s.decideAt = Math.min(s.decideAt, s.t + time);
}

function receive(s: MatchState, q: Player, f: Flight): void {
  if (q.id === f.to && f.passKind !== 'throw') {
    const from = s.players[f.from];
    from.st.passesOk++;
    s.stats[q.side].passesOk++;
    s.chainPasses++;
  }
  takeBall(s, q.id);
  if (q.id === f.to) {
    prepareFirstTouch(s, q, f);
    s.lastPassFrom = f.from;
    s.lastPassTo = q.id;
    s.lastPassT = s.t;
    const stats=s.stats[q.side];
    if(f.route==='overlap'){
      stats.overlapReceives++;
      q.overlapUntil=s.t+4;
    }
    if(f.route==='layoff')stats.layoffCompletions++;
    if(f.passKind==='ground'||f.passKind==='lofted') coordinateLayoff(s,q,f.from);
  }
}

function miscontrol(s: MatchState, q: Player): void {
  q.st.miscontrols++;
  q.noBallUntil = s.t + 0.7;
  const a = s.rng.range(0, Math.PI * 2);
  const v = s.rng.range(3, 6);
  makeLoose(s, Math.cos(a) * v, Math.sin(a) * v);
}

function awardOffsideAt(s: MatchState, side: 0 | 1, playerId: number, x: number, y: number): void {
  const def = opp(side);
  s.stats[side].offsides++;
  emit(s, 'offside', side, playerId, `${nm(s, playerId)} 越位`, x, y);
  s.ball.lastTouchSide = side;
  setRestart(s, 'freekick', def, x, y);
}

function deferOffside(s: MatchState, q: Player): void {
  s.offsidePending = {
    side: q.side,
    playerId: q.id,
    // 用当前球位而非接球人位置：延迟举旗期间球可能已被继续传出，判罚点应锚在球上
    x: s.ball.x,
    y: s.ball.y,
    at: s.t,
    expires: s.t + s.p.offsideDelay,
  };
}

/** 延迟举旗到期 / VAR 判定越位后，再真正判罚 */
/** 射门被扑出/封堵后，让最近的一两名进攻球员扑向二点球 */
function followUp(s: MatchState, side: 0 | 1, x: number, y: number): void {
  const list = s.players
    .filter((q) => q.side === side && q.onPitch && q.role !== 'GK' && s.t >= q.stun)
    .map((q) => ({
      q,
      d: dist(q.x, q.y, x, y) - 0.35 * q.attr.offBall - 0.15 * q.attr.anticipation,
    }))
    .sort((a, b) => a.d - b.d);
  for (const item of list.slice(0, 2)) {
    setIntent(s, item.q, 'run', x, y, 2.6);
  }
}

export function awardPendingOffside(s: MatchState): boolean {
  const pending = s.offsidePending;
  if (!pending) return false;
  s.offsidePending = null;
  awardOffsideAt(s, pending.side, pending.playerId, pending.x, pending.y);
  return true;
}

/** 球飞到预定位置（或落地）时结算 */
export function onArrive(s: MatchState, f: Flight): void {
  const b = s.ball;
  b.flight = null;
  if (f.shot) {
    resolveShot(s, f);
    return;
  }
  if (f.action === 'header') {
    headerDuel(s, f);
    return;
  }
  if (outOfPlay(f.x1, f.y1)) {
    ballOut(s);
    return;
  }
  if (f.action === 'loose') {
    const k = 0.45;
    makeLoose(s, ((f.x1 - f.x0) / f.T) * k, ((f.y1 - f.y0) / f.T) * k);
    return;
  }

  if (f.sweep && contestSweep(s,f)) return;
  const side = s.players[f.from].side;
  const R = s.p.controlRadius + 0.6;
  /** 预定接球人会伸脚去够，范围比旁人宽 */
  const Rs = s.p.controlRadius + s.p.recvStretch;
  let mate: Player | null = null;
  let md = Infinity;
  let bestReach = Infinity;
  let foe: Player | null = null;
  let fd = R;
  for (const q of s.players) {
    if (!q.onPitch || q.id === f.from || s.t < q.stun || s.t < q.noBallUntil) continue;
    if (q.id===f.sweep?.keeper && !f.flagged) continue;
    const d = dist(q.x, q.y, f.x1, f.y1);
    if (q.side === side) {
      const lim = q.id === f.to ? Rs : R;
      // 所有人以脚到落点的剩余距离排序。实际站位距离单独保留给双方争抢。
      const reach = d - lim;
      if (reach < 0 && (reach < bestReach ||
          (reach === bestReach && (q.id === f.to || (mate && mate.id !== f.to && q.id < mate.id))))) {
        bestReach = reach;
        md = d;
        mate = q;
      }
    } else if (d < fd || (d === fd && foe && q.id < foe.id)) {
      fd = d;
      foe = q;
    }
  }
  if (mate && f.flagged && mate.id === f.to) {
    // 延迟举旗：先让这次进攻继续，超时或进球后由裁判/VAR 处理
    DBG.arriveOffside++;
    deferOffside(s, mate);
    takeBall(s, mate.id);
    s.lastPassFrom = f.from;
    s.lastPassTo = mate.id;
    s.lastPassT = s.t;
    return;
  }
  if (mate && foe) {
    // 争抢能力接近时，先到传球落点的一方更容易控住球。
    const distanceEdge = clamp(fd - md, -1.5, 1.5);
    const pMate = clamp(
      s.p.arriveMateBase +
        s.p.arrivalDistanceK * distanceEdge +
        (0.2 * (mate.attr.passing - foe.attr.defending)) / 20 +
        (mate.id === f.to ? 0.1 : 0) +
        0.008 * (mate.attr.firstTouch - foe.attr.anticipation),
      0.25,
      0.95,
    );
    if (s.rng.chance(pMate)) {
      DBG.arriveReceive++;
      receive(s, mate, f);
    } else {
      DBG.arriveIntercept++;
      intercept(s, foe, f, 'receptionDuel');
    }
    return;
  }
  if (mate) {
    if (f.miscontrol) {
      DBG.arriveMiscontrol++;
      miscontrol(s, mate);
      return;
    }
    DBG.arriveReceive++;
    receive(s, mate, f);
    return;
  }
  if (foe) {
    DBG.arriveIntercept++;
    intercept(s, foe, f, 'recovery');
    return;
  }
  DBG.arriveLoose++;
  const k = f.kind === 'ground' ? 0.3 : 0.2;
  makeLoose(s, ((f.x1 - f.x0) / f.T) * k, ((f.y1 - f.y0) / f.T) * k);
}

function headerDuel(s: MatchState, f: Flight): void {
  const p = s.p;
  const rng = s.rng;
  const side = s.players[f.from].side;
  const b = s.ball;
  if (outOfPlay(f.x1, f.y1)) {
    ballOut(s);
    return;
  }
  // Contact is evaluated at the ball, with a short allowance for the
  // final simulation step and a player's reach. Exclude the crosser and
  // anyone still recovering from a previous challenge.
  let att: Player | null = null;
  let ad = Infinity;
  let def: Player | null = null;
  let dd = Infinity;
  for (const q of s.players) {
    if (!q.onPitch || q.id === f.from || q.role === 'GK' || s.t < q.stun || s.t < q.noBallUntil) continue;
    const d = dist(q.x, q.y, f.x1, f.y1);
    const reach = clamp(1.66 + .022 * (q.attr.aerial - 10) +
      .012 * (q.attr.anticipation - 10) + .04 * Math.min(6, Math.hypot(q.vx, q.vy)), 1.25, 2.2);
    if (d > reach || b.z < 1.2 || b.z > 2.38 + .018 * (q.attr.aerial - 10)) continue;
    if (q.side === side) {
      if (d < ad || (d === ad && q.id === f.to)) { ad = d; att = q; }
    } else if (d < dd) { dd = d; def = q; }
  }
  const crosser = s.players[f.from];
  const crossSkill = crosser
    ? 0.008 * (crosser.attr.crossing - 10) + (f.corner && crosser.traits?.includes('setPiece') ? 0.02 : 0)
    : 0;
  const base = (f.corner ? p.cornerHeader : p.crossHeader) + crossSkill;
  const aerialDiff =
    att && def
      ? 0.01 * (att.attr.aerial - def.attr.aerial) + 0.01 * (att.attr.strength - def.attr.strength)
      : 0;
  const traitBonus =
    (att?.traits?.includes('aerialThreat') ? 0.03 : 0) - (def?.traits?.includes('aerialThreat') ? 0.02 : 0);
  if (att && f.flagged && att.id === f.to) {
    awardOffsideAt(s, side, att.id, att.x, att.y);
    return;
  }
  const keeper = s.players.find(q => q.side !== side && q.role === 'GK' && q.onPitch);
  if (keeper && s.t >= keeper.stun && s.t >= keeper.noBallUntil && b.z <= 2.85 &&
      inBox(b.x, b.y, attackX(s, side))) {
    const gap = dist(keeper.x, keeper.y, b.x, b.y);
    const reach = clamp(2.35 + .036 * (keeper.attr.keeping - 10) + .02 * (keeper.attr.anticipation - 10), 1.9, 3);
    const claim = .72 + .017 * (keeper.attr.keeping - 10) - .22 * Math.max(0, gap - .6)
      - (att && ad < gap ? .14 : 0);
    if (gap <= reach && rng.chance(clamp(claim, .08, .93))) {
      takeBall(s, keeper.id);
      return;
    }
  }
  const edge = att && def ? .072 * clamp(dd - ad, -1.3, 1.3) : 0;
  const stretch = att ? .10 * Math.max(0, ad - .75) : 0;
  // A defender already under the flight can lean on the runner even if
  // they both arrive in time. Avoid counting this twice for an unmarked run.
  const challenge = def ? .055 * clamp((1.55 - dd) / 1.1, 0, 1) : 0;
  const chance = base + aerialDiff + traitBonus + edge - stretch - challenge + (def ? 0 : .21);
  if (att && rng.chance(clamp(chance, .035, .84))) {
    crosser.st.passesOk++;
    s.stats[side].passesOk++;
    s.lastPassFrom = f.from;
    s.lastPassTo = att.id;
    s.lastPassT = s.t;
    if(f.route==='far' && att.id===f.to) s.stats[side].farFinishes++;
    DBG.arriveHeaderShot++;
    b.x = f.x1;
    b.y = f.y1;
    shoot(s, att, 'header');
    return;
  }
  if (def) {
    DBG.arriveHeaderClear++;
    def.st.clearances++;
    s.stats[def.side].clearances++;
    emit(s, 'clearance', def.side, def.id, `${nm(s, def.id)} 解围`);
    b.lastTouchSide = def.side;
    b.lastTouchPlayer = def.id;
    if (rng.chance(p.clearOut)) {
      const gx = attackX(s, side);
      b.x = gx === 0 ? -0.5 : PITCH_L + 0.5;
      b.y = clamp(f.y1 + rng.range(-4, 4), 2, PITCH_W - 2);
      ballOut(s);
    } else {
      clearBall(s, def);
    }
    return;
  }
  // Unmet crosses carry past the crowd and descend from contact height.
  const forward = .48 / Math.max(.15, f.T);
  makeLoose(s, (f.x1-f.x0)*forward, (f.y1-f.y0)*forward, -2.8, b.z);
}

/** Resolve the keeper's reachable slice of the goal as seen from the ball.
 * Saves follow a forward ray ending inside that slice. Time in flight allows
 * a set keeper to move, while an exposed net or a stranded keeper does not. */
function saveWindow(s: MatchState, gk: Player | null, goalX: number) {
  const b=s.ball;
  const sign=goalX===0 ? -1 : 1;
  const goalDist=(goalX-b.x)*sign;
  if (!gk || goalDist<=.01) return null;
  const step=(gk.x-b.x)*sign;
  if(step < -1.1 || Math.abs(gk.x-goalX)>16.5) return null;
  const depth=clamp(step,Math.min(.35,goalDist),goalDist);
  const x=b.x+sign*depth;
  const fraction=depth/goalDist;
  const middle=b.y+(CENTER_Y-b.y)*fraction;
  const span=(GOAL_HALF-.22)*fraction;
  const time=Math.max(.25,Math.hypot(depth,middle-b.y)/s.p.shotSpeed);
  if(Math.max(gk.stun,gk.noBallUntil)>s.t+time-.1)return null;
  const reaction=clamp(.17-.008*(gk.attr.anticipation-10),.09,.25);
  const travel=Math.max(0,time-reaction);
  const reach=clamp(1.48+.02*(gk.attr.keeping-10)+Math.min(2.4,travel*4.8),1.15,4.1);
  const dx=Math.abs(x-gk.x);
  if(dx>=reach)return null;
  const sideReach=Math.sqrt(reach*reach-dx*dx);
  const lower=Math.max(middle-span,gk.y-sideReach);
  const upper=Math.min(middle+span,gk.y+sideReach);
  if(lower>=upper)return null;
  // The centre of a shooting cone is a poor measure of an exposed goal
  // on a narrow angle. Count the fraction not already covered by the
  // keeper, relative to the same keeper set square to that shot.
  const expected = Math.min(span,sideReach)*2;
  const gap = 1-clamp((upper-lower)/Math.max(.001,expected),0,1);
  const exposure = gap*gap;
  return {x,lower,upper,exposure};
}

/** 起脚。射门结果在起脚时就摇出来，球飞过去只是演出。 */
export function shoot(s: MatchState, sh: Player, kind: ShotKind): void {
  const p = s.p;
  const rng = s.rng;
  const side = sh.side;
  if (s.t < s.counterUntil[side]) DBG.counterShots++;
  if(kind!=='penalty'&&kind!=='freekick')observeTransition(s,sh,true);
  const gx = attackX(s, side);
  const dirx = s.dir[side];
  const d = dist(sh.x, sh.y, gx, CENTER_Y);
  const near = nearestOpp(s, side, sh.x, sh.y, true);
  const pressure = near && near.d < p.pressureDist ? (p.pressureDist - near.d) / p.pressureDist : 0;

  let xg: number;
  if (kind === 'penalty') xg = p.xgPenalty;
  else if (kind === 'freekick') xg = p.xgFkBase * Math.exp(-p.xgFkSlope * Math.max(0, d - 18));
  else {
    xg = shotXg(s, side, sh.x, sh.y, pressure);
    if (kind === 'header') xg *= p.xgHeader;
    // A defender in touching distance can force a rushed finish even when
    // the shot gets past him. A side-on shoulder is not a second block.
    if (near && kind==='open' && near.d<2.4) {
      const goalSide = (near.p.x-sh.x)*dirx;
      const contact = clamp((2.4-near.d)/1.8,0,1) * clamp((goalSide+1.6)/1.6,0,1);
      xg *= 1-.13*contact;
    }
  }
  let gk: Player | null = null;
  for (const q of s.players) if (q.side !== side && q.onPitch && q.role === 'GK') gk = q;
  // 机会质量与射手能力分开。先估算被封堵的概率，再以条件概率结算射正和门将对抗。
  let blocker = -1;
  let nearest = Infinity;
  let screens = 0;
  let clearRun = kind === 'open' && d < 21 && Math.abs(sh.y - CENTER_Y) < 13;
  if (kind !== 'penalty') {
    for (const o of s.players) {
      if (o.side === side || !o.onPitch || o.role === 'GK') continue;
      const sd = segDist(o.x, o.y, sh.x, sh.y, gx, CENTER_Y);
      if (sd.t <= 0.02 || sd.t >= 0.96) continue;
      if (sd.d < 4.2) clearRun = false;
      if (sd.d >= p.blockRadius) continue;
      screens++;
      if (sd.d < nearest) { nearest = sd.d; blocker = o.id; }
    }
  }
  const block = screens ? Math.min(p.blockMax,p.blockBase + p.blockPer * screens) *
    (kind === 'header' ? 0.45 : kind === 'freekick' ? 0.7 : 1) : 0;
  if (clearRun) xg *= 1.14;
  const window = saveWindow(s,gk,gx);
  const exposed = window ? window.exposure : 1;
  // A rushed or oblique finish can still miss an unattended goal.
  // Retain the opening angle, distance and pressure of this attempt.
  const trajectory = kind==='penalty' ? .95 : clamp((d<11 ? p.otClose : d<20 ? p.otMid : p.otFar)
    - pressure*.06 - (kind==='header' ? .05 : 0),.12,.9);
  const precision = clamp(.46 + 2.45*xg, .48, 1);
  const neutralOn = trajectory*(1-(1-precision)*exposed);
  const positionXg = clamp(xg, .005, .96) * (1-block);
  if (kind!=='penalty') xg += (neutralOn-xg)*exposed;
  const openXg = clamp(xg, 0.005, 0.96);
  xg = openXg * (1 - block);
  const sg = p.skillGain ?? 1;
  const quality = (sh.attr.finishing - 10) * p.xgFinishing * sg / 10 +
    (sh.attr.composure - 10) * (0.004 + 0.005 * pressure) * sg +
    (kind === 'freekick' && sh.traits?.includes('setPiece') ? 0.08 : 0);
  const matchQuality = matchupEdge(s, side, (sh.attr.finishing + sh.attr.composure) / 2 - 10) * 0.012;
  const ability = 1 + quality + matchQuality - (gk ? (gk.attr.keeping - 10) * 0.009 * sg : 0);
  const pOn = kind === 'penalty' ? .95 : clamp(neutralOn + quality*.18, .12, .9);
  const conversion = kind === 'penalty' ? 1 : p.conversionK * (side === 0 ? 1 + p.homeAdv : 1);
  const beatKeeper = window ? clamp(openXg * ability * conversion / pOn, 0.01, 0.97) : 1;
  let result: ShotResult;
  if (block && rng.chance(block)) result = 'blocked';
  else if (rng.chance(pOn)) result = !window || rng.chance(beatKeeper) ? 'goal' : 'saved';
  else result = rng.chance(0.059) ? 'post' : 'off';

  const invalid = s.offsidePending?.side === side;
  if (!invalid) {
    sh.st.shots++;
    sh.st.xg += xg;
    const ts = s.stats[side];
    ts.shots++;
    ts.xg += xg;
    if (result === 'goal' || result === 'saved') {
      sh.st.onTarget++;
      ts.onTarget++;
    }
    if (s.lastPassTo === sh.id && s.t - s.lastPassT < 8 && s.lastPassFrom >= 0) {
      s.players[s.lastPassFrom].st.keyPasses++;
    }

    if (gk && (result === 'goal' || result === 'saved')) gk.st.shotsFacedXg += openXg / pOn;
    const event = emit(s, 'shot', side, sh.id, `${nm(s, sh.id)} ${clearRun ? '单刀' : kind === 'header' ? '头球' : ''}射门`, sh.x, sh.y, xg);
    event.shotGroup = sh.roleGroup;
    event.shotChain = s.chains[side];
    event.attackDir = dirx;
    event.attackW = dirx > 0 ? sh.y : PITCH_W - sh.y;
    event.shotKind = kind;
    event.oneOnOne = clearRun;
    event.goalProbability = (1 - block) * pOn * beatKeeper;
    event.positionXg = positionXg;
    event.keeperExposure = exposed;
    event.keeperGap = gk ? segDist(gk.x,gk.y,s.ball.x,s.ball.y,gx,CENTER_Y).d : undefined;
    event.keeperDepth = gk ? Math.abs(gk.x-gx) : undefined;
    event.shotFrame = {
      players: s.players.filter(q=>q.onPitch).map(q=>({
        id:q.id, u:dirx>0 ? q.x : PITCH_L-q.x, w:dirx>0 ? q.y : PITCH_W-q.y,
        attacking:q.side===side, keeper:q.role==='GK',
      })),
      screens, blocker:result==='blocked' ? blocker : -1,
      provider:s.lastPassTo===sh.id && s.t-s.lastPassT<8 ? s.lastPassFrom : -1,
      nearest:near?.p.id??-1, ballHeight:s.ball.z,
    };
    event.keeperBeaten = !!gk && (gk.x-s.ball.x)*dirx < -1.1;
    event.keeperRecovering = !!gk && Math.max(gk.noBallUntil,gk.stun)>s.t;
    event.result = result;
  }
  const aimY = CENTER_Y + rng.range(-GOAL_HALF + 0.4, GOAL_HALF - 0.4);
  let tx: number;
  let ty: number;
  let tz: number;
  switch (result) {
    case 'goal':
      tx = gx + dirx * 0.8;
      ty = aimY;
      tz = rng.range(0.2, 2.1);
      break;
    case 'saved':
      tx = window!.x;
      ty = window!.lower+(window!.upper-window!.lower)*
        (.5+(aimY-CENTER_Y)/(2*(GOAL_HALF-.4)));
      tz = rng.range(0.3, 1.8);
      break;
    case 'post':
      tx = gx;
      ty = CENTER_Y + (rng.chance(0.5) ? -GOAL_HALF : GOAL_HALF);
      tz = rng.range(0.2, 2.2);
      break;
    case 'blocked': {
      const bl = s.players[blocker];
      tx = bl.x;
      ty = bl.y;
      tz = 1;
      break;
    }
    default:
      tx = gx + dirx * 0.8;
      ty = CENTER_Y + (rng.chance(0.5) ? 1 : -1) * rng.range(GOAL_HALF + 0.8, GOAL_HALF + 6);
      tz = rng.chance(0.25) ? rng.range(2.8, 4) : rng.range(0, 2);
  }
  if (gk && result !== 'blocked') {
    const off = result === 'goal' ? 0.9 : 0;
    setIntent(s, gk, 'dive', result==='saved' ? tx : gx, result==='saved' ? ty : aimY + off, Math.max(0.3, dist(sh.x, sh.y, tx, ty) / p.shotSpeed) + 0.6);
  }

  s.ball.lastTouchSide = side;
  s.ball.lastTouchPlayer = sh.id;
  const T = Math.max(0.25, dist(sh.x, sh.y, tx, ty) / p.shotSpeed);
  const info: ShotInfo = { shooter: sh.id, result, xg, kind, gk: gk ? gk.id : -1, blocker };
  kickBall(s, tx, ty, tz, T, {
    kind: 'air',
    action: 'shot',
    apex: Math.min(1.6,1.226*T*T),
    actor: sh.id,
    passKind: '',
    from: sh.id,
    to: -1,
    shot: info,
  });
}

/** 庆祝时队友跑向角旗附近的站位偏移（换成本地「向场内」坐标） */
const CELEBRATION_SLOTS: readonly [number, number][] = [
  [0, 0],
  [2.2, 2.2],
  [3.8, 4.8],
  [1.4, 6.0],
  [5.0, 2.0],
  [4.6, 6.4],
  [6.6, 3.6],
  [0.8, 8.4],
  [7.4, 5.8],
  [2.8, 9.0],
  [1.4, 3.8],
  [8.2, 1.2],
];

/**
 * 进球庆祝：进球者带头跑向最近的角旗区，其余外场队友冲过去围成一团。
 * 只改意图、不碰随机数；球重新开球时 setupKickoff 会清空意图并摆回站位。
 */
function celebrateGoal(s: MatchState, side: 0 | 1, scorer: Player): void {
  const gx = attackX(s, side);
  const leftEnd = gx === 0;
  const endX = leftEnd ? 11 : PITCH_L - 11;
  const inwardX = leftEnd ? 1 : -1;
  const top = scorer.y < CENTER_Y || (scorer.y === CENTER_Y && (scorer.id + side) % 2 === 0);
  const cornerY = top ? 9 : PITCH_W - 9;
  const inwardY = top ? 1 : -1;
  let j = 1;
  for (const q of s.players) {
    if (q.side !== side || !q.onPitch) continue;
    if (q.id !== scorer.id && q.role === 'GK') continue;
    const [dx, dy] = q.id === scorer.id ? CELEBRATION_SLOTS[0] : CELEBRATION_SLOTS[j % CELEBRATION_SLOTS.length];
    if (q.id !== scorer.id) j++;
    const tx = clamp(endX + inwardX * dx, 5, PITCH_L - 5);
    const ty = clamp(cornerY + inwardY * dy, 5, PITCH_W - 5);
    setIntent(s, q, 'celebrate', tx, ty, s.p.goalPause);
  }
}

function goal(s: MatchState, sh: Player, info: ShotInfo): void {
  const side = sh.side;
  s.offsidePending = null;
  s.stats[side].goals++;
  sh.st.goals++;
  for (const q of s.players) {
    if (!q.onPitch) continue;
    if (q.side === side) q.st.goalsFor++;
    else q.st.conceded++;
  }
  let assist = -1;
  if (s.lastPassTo === sh.id && s.t - s.lastPassT < 8 && s.lastPassFrom >= 0) {
    assist = s.lastPassFrom;
    s.players[assist].st.assists++;
  }
  const b = s.ball;
  b.mode = 'dead';
  b.owner = -1;
  b.lastTouchSide = side;
  s.phase = 'goal';
  s.phaseUntil = s.t + s.p.goalPause;
  s.nextKickoff = opp(side);
  const a = assist >= 0 ? `（${nm(s, assist)} 助攻）` : '';
  emit(s, 'goal', side, sh.id, `${nm(s, sh.id)} 破门${a}`, b.x, b.y, info.xg, assist);
  celebrateGoal(s, side, sh);
}

function resolveShot(s: MatchState, f: Flight): void {
  const p = s.p;
  const rng = s.rng;
  const info = f.shot!;
  const sh = s.players[info.shooter];
  const side = sh.side;
  const gx = attackX(s, side);
  const b = s.ball;
  const gk = info.gk >= 0 ? s.players[info.gk] : null;
  if (s.offsidePending?.side === side && info.result !== 'goal') {
    awardPendingOffside(s);
    return;
  }
  // 一次射门耗尽前一传的助攻资格，补射需重新建立联系。
  if (info.result !== 'goal') s.lastPassFrom = s.lastPassTo = -1;
  switch (info.result) {
    case 'post':
      emit(s, 'post', side, sh.id, `${nm(s, sh.id)} 击中门柱`, b.x, b.y, info.xg);
      makeLoose(s, -s.dir[side] * rng.range(4, 10), rng.range(-6, 6), 1.5, 0.5);
      sh.noBallUntil = s.t + 0.65;
      return;
    case 'goal':
      if (s.offsidePending && s.offsidePending.side === side) {
        emit(s, 'var', side, sh.id, `VAR 复核：${nm(s, sh.id)} 的进球因越位在先被判无效`, b.x, b.y, info.xg);
        awardPendingOffside(s);
        return;
      }
      goal(s, sh, info);
      return;
    case 'saved':
      if (gk) {
        gk.st.saves++;
        s.stats[gk.side].saves++;
        emit(s, 'save', gk.side, gk.id, `${nm(s, gk.id)} 扑出 ${nm(s, sh.id)} 的射门`, b.x, b.y, info.xg, sh.id);
      }
      if (rng.chance(p.parryRate * clamp(1.03 + info.xg - 0.024 * ((gk?.attr.keeping ?? 10) - 10), 0.65, 1.5))) {
        b.lastTouchSide = gk ? gk.side : opp(side);
        b.lastTouchPlayer = gk?.id ?? -1;
        if (rng.chance(0.45)) {
          b.x = gx === 0 ? -0.5 : PITCH_L + 0.5;
          b.y = clamp(f.y1, 4, PITCH_W - 4);
          ballOut(s);
        } else {
          const a = rng.range(0.65, 1.48) * (rng.chance(0.5) ? 1 : -1);
          const v = rng.range(6, 11);
          if (gk) gk.noBallUntil = s.t + 0.45;
          const dx = gx === 0 ? 1 : -1;
          makeLoose(s, dx * Math.cos(a) * v, Math.sin(a) * v, 2, 0.6);
          followUp(s, side, b.x, b.y);
        }
      } else if (gk) {
        takeBall(s, gk.id);
      } else {
        makeLoose(s, 0, 0);
      }
      return;
    case 'blocked':
      s.stats[side].blocked++;
      b.lastTouchSide = opp(side);
      b.lastTouchPlayer = info.blocker ?? -1;
      sh.noBallUntil = s.t + 0.55;
      emit(s, 'block', side, sh.id, `${nm(s, sh.id)} 的射门被封堵`, b.x, b.y, info.xg);
      if (rng.chance(p.blockOut)) {
        b.lastTouchSide = opp(side);
        b.x = gx === 0 ? -0.5 : PITCH_L + 0.5;
        b.y = clamp(f.y1, 4, PITCH_W - 4);
        ballOut(s);
      } else {
        const a = rng.range(0, Math.PI * 2);
        const v = rng.range(3, 8);
        makeLoose(s, Math.cos(a) * v, Math.sin(a) * v, 1.5, 0.5);
        followUp(s, side, b.x, b.y);
      }
      return;
    default:
      emit(s, 'miss', side, sh.id, `${nm(s, sh.id)} 射门偏出`, b.x, b.y, info.xg);
      if (rng.chance(p.deflectOut)) {
        b.lastTouchSide = opp(side);
        b.x = gx === 0 ? -0.5 : PITCH_L + 0.5;
        b.y = clamp(f.y1, 4, PITCH_W - 4);
        ballOut(s);
      } else {
        setRestart(s, 'goalkick', opp(side), f.x1, f.y1, s.p.goalkickPause);
      }
  }
}

/** 犯规：出牌 + 判任意球或点球 */
export function foul(s: MatchState, by: Player, on: Player, behind: boolean): void {
  const p = s.p;
  const rng = s.rng;
  s.stats[by.side].fouls++;
  by.st.fouls++;
  on.st.fouled++;
  emit(s, 'foul', by.side, by.id, `${nm(s, by.id)} 犯规`, on.x, on.y, 0, on.id);
  let card: '' | 'yellow' | 'red' = '';
  if (rng.chance(p.redRate * (behind ? 2.5 : 1))) card = 'red';
  else {
    // 已经有一张黄牌在身的人，裁判不会每次犯规都再掏牌
    const k = by.st.yellows >= 1 ? p.secondYellowK : 1;
    if (rng.chance(p.yellowRate * k * (behind ? 1.8 : 1))) card = 'yellow';
  }
  if (card === 'yellow' && by.st.yellows >= 1) card = 'red';
  if (card === 'yellow') {
    by.st.yellows++;
    s.stats[by.side].yellows++;
    emit(s, 'card', by.side, by.id, `${nm(s, by.id)} 黄牌`, by.x, by.y, 0, -1, 'yellow');
  } else if (card === 'red') {
    by.st.reds++;
    s.stats[by.side].reds++;
    emit(s, 'card', by.side, by.id, `${nm(s, by.id)} 红牌`, by.x, by.y, 0, -1, 'red');
    by.sentOff = true;
    by.onPitch = false;
    pruneOppositionInstructions(s);
  }
  const severeInjury = maybeInjure(s, on, by, behind);
  const boxFoul = inBox(on.x, on.y, attackX(s, on.side));
  // 有利原则：没有出牌、非重伤、非禁区犯规，球还在被犯规方脚下时让比赛继续
  if (
    !card &&
    !severeInjury &&
    !boxFoul &&
    s.ball.mode === 'held' &&
    s.ball.owner === on.id &&
    rng.chance(p.advantageRate)
  ) {
    emit(s, 'advantage', on.side, on.id, `裁判掌握有利，${nm(s, on.id)} 继续进攻`, on.x, on.y);
    return;
  }
  if (boxFoul) {
    setRestart(s, 'penalty', on.side, on.x, on.y, s.p.penaltyPause);
  } else {
    setRestart(s, 'freekick', on.side, on.x, on.y, s.p.freekickPause);
  }
}
