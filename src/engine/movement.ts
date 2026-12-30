import {assignMarks,wingBackRecovery} from './marking';
import { CENTER_Y, PITCH_L, PITCH_W, TICK } from './consts';
import { DBG } from './debug';
import { ROLE_IDX } from './formations';
import { clamp, dist, inBox, opp, ownX, toLocal, toWorld } from './geom';
import { offsideLineU } from './actions';
import { setIntent } from './ball';
import { tacMods, type TacMods } from './tactics';
import { activeTeamTalk } from './talks';
import type { Flight, MatchState, Player, Side } from './types';

const MIN_U = [3.5, 13, 24, 38];
const MAX_U = [15, 70, 86, 101];

/** 球压到本方半场深处时，防线允许回撤到多深（否则后卫进不了自家禁区） */
function minUFor(ri: number, bu: number): number {
  return bu < 32 ? Math.max(2, MIN_U[ri] - (32 - bu) * 0.6) : MIN_U[ri];
}

/** 无球跑动的个人系数：无球跑动 + 积极性共同决定跑动意愿 */
function offBallK(pl: Player): number {
  return clamp(1 + 0.035 * (pl.attr.offBall - 10) + 0.015 * (pl.attr.workRate - 10), 0.6, 1.4);
}

/** 角色对某类跑动概率的倍率 */
function roleRunK(pl: Player, v: number): number {
  return clamp(1 + v, 0.25, 2.2);
}

/** 到达控球半径的时间估计。朝反方向移动时需要先减速，起步时受加速度限制。 */
export function timeToBall(s: MatchState, q: Player, x: number, y: number, radius: number): number {
  const d = dist(q.x,q.y,x,y);
  const delay = Math.max(0, q.stun-s.t, q.noBallUntil-s.t);
  if (d <= radius) return delay;
  const speed = (s.p.speedBase + s.p.speedPerPace*q.attr.pace) *
    (s.p.fatigueFloor + (1-s.p.fatigueFloor)*q.stamina);
  const v = clamp(((x-q.x)*q.vx+(y-q.y)*q.vy)/d,-speed,speed);
  const accel = Math.max(.1,s.p.accel);
  const acceleratingDistance = (speed*speed-v*v)/(2*accel);
  const travel = d-radius;
  return delay + (travel <= acceleratingDistance
    ? (Math.sqrt(v*v+2*accel*travel)-v)/accel
    : (speed-v)/accel + (travel-acceleratingDistance)/Math.max(.1,speed));
}

/** 传中刚飞起时决定谁先占住落点，随后双方沿各自线路跑动。
 * 预判影响起步，身体对抗仅在两人到达时间接近时改变位置优势。
 * 机会仍由触球时的距离决定，跑晚或倒地后都可能够不到球。 */
function readCross(s: MatchState, f: Flight): NonNullable<Flight['duel']> {
  const side = s.players[f.from].side;
  const runner = s.players[f.to];
  const reaction = (q: Player) => clamp(.24 - .018*(q.attr.anticipation-10), .08, .4);
  const arrival = (q: Player) => reaction(q) + timeToBall(s,q,f.x1,f.y1,.45)
    - .012*(q.attr.strength-10) - .009*(q.attr.aerial-10);
  let marker: Player | undefined;
  let best = Infinity;
  for (const q of s.players) {
    if (!q.onPitch || q.side===side || q.role==='GK' || q.stun>s.t+f.T || q.noBallUntil>s.t+f.T) continue;
    const eta = arrival(q);
    if (eta<best) { best=eta; marker=q; }
  }
  const duel = {
    runner: runner?.onPitch ? runner.id : -1, marker: marker?.id ?? -1,
    runnerStart: f.t0 + (runner ? reaction(runner) : 0),
    markerStart: f.t0 + (marker ? reaction(marker) : 0),
    outside: -1, dx: 0, dy: 0,
  };
  if (!marker || !runner?.onPitch || best>f.T+.15) return duel;
  const eta = arrival(runner);
  if (eta>f.T+.15) return duel;
  // 先到者护住球，另一人从原来的方向靠肩争抢，避免重叠。
  const outside = eta<best ? marker : runner;
  const dx = outside.x-f.x1, dy = outside.y-f.y1;
  const d = Math.hypot(dx,dy);
  const gap = clamp(.69+.31*Math.abs(eta-best),.69,.98);
  duel.outside = outside.id;
  duel.dx = d>.05 ? gap*dx/d : -s.dir[outside.side]*gap;
  duel.dy = d>.05 ? gap*dy/d : 0;
  return duel;
}

/** 门将附近已有本方后卫能先一步处理球时，不再冲出去“跟着”进攻球员。 */
function defenderAlreadyCovering(s: MatchState, keeper: Player, x: number, y: number): boolean {
  const keeperEta = timeToBall(s, keeper, x, y, s.p.controlRadius + .6);
  for (const q of s.players) {
    if (!q.onPitch || q.id === keeper.id || q.side !== keeper.side ||
        q.slotRole !== 'DEF' || q.stun > s.t) continue;
    if (dist(q.x, q.y, x, y) > 5.0) continue;
    if (timeToBall(s, q, x, y, s.p.controlRadius + .6) <= keeperEta + .25) return true;
  }
  return false;
}

function canWinSweep(s: MatchState, keeper: Player, x: number, y: number, available: number): boolean {
  const [target] = toLocal(s,keeper.side,x,y);
  const eta = timeToBall(s,keeper,x,y,s.p.controlRadius+.6);
  const read = clamp((keeper.attr.anticipation-10)*.024,-.18,.22);
  if (eta > available + .34 + read) return false;
  if (defenderAlreadyCovering(s, keeper, x, y)) return false;
  let nearestDefender = Infinity, rival = Infinity;
  for (const q of s.players) {
    if (!q.onPitch || q.id===keeper.id) continue;
    if (q.side===keeper.side) {
      if (q.slotRole==='DEF' && q.stun<=s.t) {
        nearestDefender = Math.min(nearestDefender,toLocal(s,q.side,q.x,q.y)[0]);
        if (timeToBall(s,q,x,y,s.p.controlRadius+.6)+.18 < eta) return false;
      }
    } else {
      const stretch = q.id===s.ball.flight?.to ? s.p.recvStretch : .6;
      rival = Math.min(rival,timeToBall(s,q,x,y,s.p.controlRadius+stretch));
    }
  }
  // 防线有保护时不要越过最后一名后卫。对方已经等在落点时不贸然离门。
  if (nearestDefender < target - 1.5 || rival + .12 + read < eta) return false;
  return true;
}

/** 门将是否该出击：追赶附近无主球，或冲击中路身后传球的落点。 */
function gkShouldSweep(s: MatchState, pl: Player): boolean {
  const b = s.ball;
  if (b.mode === 'loose') {
    if (dist(b.x,b.y,pl.x,pl.y) >= 16) return false;
    if (defenderAlreadyCovering(s, pl, b.x, b.y)) return false;
    if (inBox(b.x,b.y,ownX(s,pl.side))) return canWinSweep(s,pl,b.x,b.y,2.2);
    return pl.roleMods.sweep>0 && Math.abs(b.y-CENTER_Y)<=14 &&
      toLocal(s,pl.side,b.x,b.y)[0] < 19+18*pl.roleMods.sweep && canWinSweep(s,pl,b.x,b.y,2.2);
  }
  if (b.mode === 'flight' && b.flight?.action === 'header') {
    const f = b.flight;
    if (s.players[f.from].side === pl.side || f.flagged || s.t < pl.noBallUntil ||
        !inBox(f.x1,f.y1,ownX(s,pl.side)) || f.z1>2.8) return false;
    const depth = Math.abs(f.x1-ownX(s,pl.side));
    const width = Math.abs(f.y1-CENTER_Y);
    const read = .09*(pl.attr.anticipation-10)+.06*(pl.attr.keeping-10);
    // Track a cross in the six-yard area. A keeper can commit a little
    // further from goal on a central ball if he has time to get there.
    if (depth>7.6+read || width>7.5+read || depth+.48*width>9.3+read) return false;
    const available = f.t0 + f.T - s.t;
    return timeToBall(s,pl,f.x1,f.y1,1.35) <= available + .04*read;
  }
  if (b.mode !== 'flight' || !b.flight || b.flight.shot || b.flight.action !== 'control') return false;
  const f = b.flight;
  const gxo = ownX(s, pl.side);
  const from = s.players[f.from];
  if (!from || from.side === pl.side) return false;
  if (Math.abs(f.y1 - CENTER_Y) > 14) return false;
  const sweep = clamp(pl.roleMods.sweep, 0, 0.6);
  const [targetU] = toLocal(s, pl.side, f.x1, f.y1);
  const inPenaltyBox = inBox(f.x1, f.y1, gxo);
  if (!inPenaltyBox && sweep === 0) return false;
  // The ordinary keeper covers the penalty area and its edge. GKS can step
  // into the central space behind the defensive line when a through ball is
  // still within an anticipation- and pace-based recovery radius.
  const maxDepth = 19 + sweep * 18;
  const reach = (14 + 0.45 * pl.attr.anticipation + 0.2 * pl.attr.pace) * (1 + sweep);
  if (targetU >= maxDepth || targetU < 0 || dist(f.x1,f.y1,gxo,CENTER_Y) >= reach) return false;
  if (inPenaltyBox) {
    // Stay set on a square pass that an attacker will receive well before
    // the keeper. Do not chase every pass across the penalty area.
    if (defenderAlreadyCovering(s, pl, f.x1, f.y1)) return false;
    const remaining = f.t0 + f.T - s.t;
    const eta = timeToBall(s,pl,f.x1,f.y1,1.1);
    const read = clamp((pl.attr.anticipation-10)*.018,-.12,.14);
    const receiver = s.players[f.to];
    if (receiver?.onPitch && receiver.side!==pl.side && !f.miscontrol) {
      const arrival = timeToBall(s,receiver,f.x1,f.y1,.85);
      if (eta > Math.max(remaining,arrival)+.32+read) return false;
    }
    return eta <= remaining + .78 + read;
  }
  const d = dist(pl.x,pl.y,f.x1,f.y1);
  const remaining = Math.max(0,f.t0+f.T-s.t);
  if (f.sweep?.result) return false;
  // 接近落点后保持封堵角度。临近触球时队友补回防线不应触发突然折返。
  if (!(f.sweep?.keeper===pl.id && d<=2.4) && !canWinSweep(s,pl,f.x1,f.y1,remaining)) return false;
  f.sweep ??= {keeper:pl.id,started:s.t};
  if (d<=1.1) f.sweep.arrived ??= s.t;
  return true;
}

/** Choose one free midfielder to protect the return pass. Use the assigned
 * lane for the tie break so two players do not trade jobs every step. */
function screenCutback(s:MatchState,pl:Player,bu:number,bw:number):boolean {
  if (s.phase!=='play' || bu>=41 || Math.abs(bw-CENTER_Y)<=6) return false;
  const flank=Math.sign(bw-CENTER_Y);
  let best=-Infinity,selected=-1;
  for (const p of s.players) {
    if (p.side!==pl.side || !p.onPitch || s.t<p.stun || p.intentKind ||
        p.id===s.presser || p.id===s.cover) continue;
    if (p.roleGroup==='DM') return false;
    if (p.roleGroup!=='CM' || p.duty==='attack' || p.markId>=0 ||
        Math.abs(p.slotW-CENTER_Y)>16 || Math.abs(p.slotU-(p.homeU??p.slotU))>1 ||
        Math.abs(p.slotW-(p.homeW??p.slotW))>1) continue;
    const lane=flank*(p.slotW-CENTER_Y);
    const score=(p.duty==='defend'?4:0)+(Math.abs(lane)<4?5:lane<0?3:0)
      +.06*(p.attr.anticipation+p.attr.defending) + .6*p.stamina;
    if (score>best) {best=score;selected=p.id;}
  }
  return selected===pl.id;
}

/** A midfielder arriving from a half-space needs a teammate left behind
 * the ball. Custom wide/deep assignments and the return option take priority. */
function canLeaveMidfield(s: MatchState, pl: Player, bu: number): boolean {
  if (pl.roleGroup !== 'CM' || pl.duty === 'defend' || Math.abs(pl.slotW-CENTER_Y)>16 ||
      Math.abs(pl.slotU-(pl.homeU??pl.slotU))>9 || pl.stamina<.35 || s.t<pl.stun) return false;
  for (const q of s.players) {
    if (q.side!==pl.side || q.id===pl.id || q.id===s.ball.owner || !q.onPitch || s.t<q.stun ||
        (q.roleGroup!=='CM' && q.roleGroup!=='DM' && q.tacticRole!=='IWB') ||
        q.intentKind==='run' || q.intentKind==='third' || q.intentKind==='far') continue;
    const [u,w]=toLocal(s,pl.side,q.x,q.y);
    if (u<Math.min(78,bu-5) && Math.abs(w-CENTER_Y)<17) return true;
  }
  return false;
}

/** Find an unoccupied lane for a cutback. A forward with the ball may
 * need this option earlier than a winger still approaching the byline. */
function lateMidfieldTarget(s: MatchState, pl: Player, bu:number, bw:number, line:number, u:number, w:number) {
  if (pl.tacticRole!=='B2B' || bu<70 || line<82 || !canLeaveMidfield(s,pl,bu)) return null;
  const sign=Math.sign(pl.slotW-CENTER_Y) || Math.sign(CENTER_Y-bw) || 1;
  // Leave the near-side triangle intact until a forward is ready to play
  // the cutback. The weak-side CM can arrive while the ball travels wide.
  const near=sign*(bw-CENTER_Y)>4;
  const striker=s.ball.mode==='held' && s.players[s.ball.owner]?.roleGroup==='ST';
  const wide=clamp((Math.abs(bw-CENTER_Y)-7)/12,0,1);
  const read=clamp(.97+.009*(pl.attr.offBall-10)+.008*(pl.attr.anticipation-10),.87,1.08);
  const timing=clamp((bu-70)/19,0,1);
  const delivery=striker ? .85 : wide*(near ? .46 : 1);
  const weight=clamp(timing*delivery*read*(pl.duty==='attack'?1.12:1)*(pl.traits?.includes('lateRun')?1.1:1),0,1);
  if(weight<.08)return null;
  let best=-Infinity, targetU=u, targetW=w;
  for (const [depth,lane,cost] of [[92,6,0],[90,10,.35],[85,5,.9]] as const) {
    const destU=Math.min(depth,line-1.15);
    const destW=CENTER_Y+sign*lane;
    const [x,y]=toWorld(s,pl.side,destU,destW);
    let room=5;
    for (const q of s.players) {
      if (!q.onPitch || q.id===pl.id || s.t<q.stun) continue;
      const gap=dist(q.x,q.y,x,y);
      room=Math.min(room,q.side===pl.side?gap-2.7:gap);
    }
    if (room<1.4 || room-cost<=best) continue;
    best=room-cost;targetU=destU;targetW=destW;
  }
  if (!Number.isFinite(best)) return null;
  return toWorld(s,pl.side,Math.min(line-1.1,u+Math.max(0,targetU-u)*weight),w+(targetW-w)*weight);
}

export function formationTarget(s: MatchState, pl: Player, line: number, tm: TacMods, support = 0): [number, number] {
  const p = s.p;
  const side = pl.side;
  const b = s.ball;
  const attacking = s.possSide === side;
  const [bu, bw] = toLocal(s, side, b.x, b.y);
  const ri = ROLE_IDX[pl.slotRole];
  if (ri === 0) {
    const u = clamp(4 + bu * 0.1 + pl.roleMods.push, MIN_U[0], MAX_U[0]);
    const w = clamp(CENTER_Y + (bw - CENTER_Y) * 0.12, CENTER_Y - 3, CENTER_Y + 3);
    if (!attacking && bu<32 && !b.flight?.shot) {
      // Hold the ray to the ball and recover toward the line on a cutback.
      // On an isolated break the keeper may narrow the angle a little more.
      const danger=Math.abs(bw-CENTER_Y);
      const lane = b.mode==='held' && danger<11 && bu<21 &&
        !s.players.some(q=>q.side===side && q.onPitch && q.role!=='GK' &&
          Math.hypot(q.x-b.x,q.y-b.y)<5.0);
      const depth=clamp(1.05+bu*(lane ? .29 : .12)+pl.roleMods.push*.15,1,6);
      const angle=clamp((bw-CENTER_Y)*depth/Math.max(2.5,bu),-2.95,2.95);
      const weight=clamp((32-bu)/10,0,1);
      return toWorld(s,side,u+(depth-u)*weight,w+(CENTER_Y+angle-w)*weight);
    }
    return toWorld(s, side, u, w);
  }
  const rm = pl.roleMods;
  const gain = ri === 1 ? p.kDef : ri === 2 ? p.kMid : p.kFwd;
  // 5×5 仍作为可编辑的负责区域。阵线间距通过实战站位压缩，自定义偏移独立保留。
  const offset = pl.slotU - (pl.homeU ?? pl.slotU);
  const anchor = pl.homeU ?? pl.slotU;
  const baseU = 47 + (anchor - 52.5) * (anchor > 80 ? 0.63 : 0.82) + offset
    + (pl.roleGroup === 'DM' ? -5 : pl.roleGroup === 'AM' ? -3 : 0);
  // 负责区域可以自定义到 5×5 的任意格子，因此以当前槽位为界放宽位置上下限，
  // 否则后卫被放进前场格子、前锋被放回后场格子时，formationTarget 会把目标夹回原角色范围。
  const recovery = !attacking && s.phase==='play' && pl.roleGroup==='WB' ? wingBackRecovery(pl,bu) : 0;
  const minU = Math.min(minUFor(ri, bu) - recovery * (MIN_U[2] - MIN_U[1]), baseU);
  const maxU = Math.max(MAX_U[ri], baseU);
  let u = baseU + (bu - PITCH_L / 2) * gain + (attacking ? tm.push + rm.push : -(tm.drop + rm.drop));
  u = clamp(u, minU, maxU);
  if (attacking) u = Math.min(u, line - 0.6);
  const widthMul =
    (attacking ? 1 : p.compact) * tm.widthK * clamp(1 + rm.width, 0.75, 1.25);
  const central = pl.roleGroup === 'CB' || pl.roleGroup === 'CM' || pl.roleGroup === 'DM' || pl.roleGroup === 'ST';
  const lane = central ? 0.7 : 1;
  let w = clamp(
    CENTER_Y + (pl.slotW - CENTER_Y) * widthMul * lane + (bw - CENTER_Y) * p.ballSideShift * (central ? 0.62 : 1),
    3,
    PITCH_W - 3,
  );
  if (attacking) {
    if (support && (pl.slotRole !== 'FWD' || bu < 45)) {
      const depth = Math.abs(support) === 1 ? -8 : 5;
      u = Math.min(line - 1, clamp(0.32 * u + 0.68 * (bu + depth), minU, maxU));
      w = clamp(0.28 * w + 0.72 * (bw + Math.sign(support) * 10), 4, PITCH_W - 4);
    }
    if (pl.roleGroup === 'ST' && bu > 35) {
      // Slow a high starting striker before the offside line while the
      // passer still has the ball. A live run is handled by its own intent.
      const isTM = pl.tacticRole === 'TM';
      const cushion = b.mode === 'held' && anchor > 80 && bu < line-4
        ? (isTM ? clamp(2.5 + .05*(pl.attr.anticipation-10), 1.8, 4) : clamp(1.85 + .05*(pl.attr.anticipation-10) + .12*Math.max(0,pl.vx*s.dir[side]),1.25,3.25)) : (isTM ? 1.1 : .45);
      u = Math.min(line - cushion, u + (isTM ? 1.5 : 3.6) + 0.2 * (pl.attr.offBall - 10));
      if (isTM && Math.abs(bw - CENTER_Y) > 14) w += (CENTER_Y - w) * 0.16;
      // 双前锋一人牵制、一人侧接，给弧顶和肋部留下传球线。
      if (Math.abs(pl.slotW - CENTER_Y) > 5 && (pl.slotW - CENTER_Y) * (bw - CENTER_Y) > 0) u -= 3;
      w += (CENTER_Y - w) * 0.34;
    }
    if ((pl.roleGroup === 'WIDE' || pl.roleGroup === 'WB') && pl.tacticRole !== 'IWB' &&
        Math.abs(pl.slotW - CENTER_Y) > 14 && bu > 38) {
      const sign = Math.sign(pl.slotW - CENTER_Y);
      const far = sign * (bw - CENTER_Y) < -6;
      const cut = pl.tacticRole === 'IF' || pl.traits?.includes('cutInside');
      const advance = clamp((bu - 38) / 30, 0, 1);
      let cover = false, overlap = false;
      for (const q of s.players) {
        if (!q.onPitch || q.side !== side || q.id === pl.id || q.slotRole !== 'DEF') continue;
        if (sign * (q.slotW - CENTER_Y) < 4 || s.t < q.stun) continue;
        const [qu, qw] = toLocal(s, side, q.x, q.y);
        if (qu < bu - 6 && (qw - CENTER_Y) * sign > 2) cover = true;
        if (q.intentKind === 'overlap' && qu > bu - 12 && (qw - CENTER_Y) * sign > 17) overlap = true;
      }
      // A wide midfielder can advance once the ball and a covering defender
      // are in place. Preserve both axes of a manually moved starting slot.
      const depth = pl.duty === 'attack' ? 18 : 11;
      const room = clamp((73.5 - anchor) / 21, 0, 1);
      const lift = depth * advance * room * (cover ? 1 : .58) *
        clamp(.83 + .17 * offBallK(pl), .9, 1.1) * (far && bu < 65 ? .7 : 1);
      u = Math.min(line - .65, maxU, u + lift);
      const infield = clamp((bu - 55) / 30, 0, 1) * (cut ? .62 : far ? .5 : .18);
      w += (CENTER_Y - w) * infield;
      // A wide midfielder arriving from the opposite wing can go beyond
      // the normal midfield depth. Keep the near outlet and the return pass.
      if (far && cover && pl.roleGroup === 'WIDE' && pl.slotRole === 'MID' &&
          pl.duty === 'attack' && Math.abs(offset) < 10 && bu > 68) {
        const readiness = clamp((bu-68)/19,0,1) * clamp((Math.abs(bw-CENTER_Y)-7)/10,0,1);
        const arrival = clamp(94 + .16*(pl.attr.offBall-10) + .09*(pl.attr.anticipation-10),92,96);
        const farW = CENTER_Y + sign*(cut ? 6.5 : 8.5);
        let occupied = false;
        for (const mate of s.players) {
          if (mate.side !== side || !mate.onPitch || mate.id === pl.id || mate.id === b.owner) continue;
          const [mu,mw] = toLocal(s,side,mate.x,mate.y);
          if (Math.hypot(mu-arrival,mw-farW) < 4.5) { occupied = true; break; }
        }
        // If a forward is already there, wait in the half-space for a cutback.
        const destU = occupied ? 87 : arrival;
        const destW = occupied ? CENTER_Y + sign*13 : farW;
        u = Math.min(line-.9, u + Math.max(0,destU-u)*readiness);
        w += (destW-w)*readiness;
      }
      if (overlap && !far) {
        const halfSpace = CENTER_Y + sign * (cut ? 10 : 14);
        w += (halfSpace - w) * .8;
      }
    }
    if (pl.roleGroup==='CM' && Math.abs(support)!==1 && b.owner!==pl.id && s.phase==='play') {
      const late=lateMidfieldTarget(s,pl,bu,bw,line,u,w);
      if(late)return late;
    }
    // A runner behind the centre-forward is useful for a square pass. Read
    // the actual striker position, so the same move works down either side.
    if (pl.roleGroup === 'AM' && pl.tacticRole === 'AM' && pl.duty === 'attack' &&
        bu > 68 && Math.abs(pl.slotW - CENTER_Y) < 10 && Math.abs(offset) < 10) {
      const striker = s.players.find(q => q.side === side && q.onPitch && q.roleGroup === 'ST');
      if (striker) {
        const [su,sw] = toLocal(s,side,striker.x,striker.y);
        const wide = clamp((Math.abs(bw-CENTER_Y)-6)/10,0,1);
        const arrivalPass = b.mode === 'flight' && b.flight?.action === 'control' &&
          b.flight.to === striker.id && s.players[b.flight.from]?.side === side;
        // Read the intended striker reception instead of waiting for him to
        // complete a touch. An early runner can arrive beside him for the layoff.
        const reception = arrivalPass ? toLocal(s,side,b.flight!.x1,b.flight!.y1) : null;
        const forward = Math.max(bu, reception?.[0] ?? bu);
        const timing = clamp((forward-67)/18,0,1) * clamp((su-68)/14,0,1);
        // When the striker pins a centre-back or controls the ball, look
        // for a free lane beside him. An AM can also receive a square pass.
        const atFeet = b.mode === 'held' && b.owner === striker.id;
        const read = clamp(.87 + .016*(pl.attr.anticipation-10) + .012*(pl.attr.offBall-10),.74,1);
        const run = timing * (atFeet ? 1 : arrivalPass ? read : .6 + .4*wide);
        const lane = Math.abs(sw-CENTER_Y)>1.5 ? Math.sign(CENTER_Y-sw)
          : Math.sign(CENTER_Y-bw) || Math.sign((pl.y-CENTER_Y)*s.dir[side]) || 1;
        const arrival = Math.min(line-1.1, clamp(93.6 + .17*(pl.attr.offBall-10) +
          .1*(pl.attr.anticipation-10),90,94.5));
        let destU = arrival, destW = CENTER_Y + lane*5.4;
        if (run > .45) {
          let best = -Infinity;
          for (let index=0;index<4;index++) {
            const spotU = index===2 ? arrival-3.8 : arrival;
            const spotW = CENTER_Y + lane * [5.4,8.8,4.5,2.2][index];
            const [x,y]=toWorld(s,side,spotU,spotW);
            let room=5;
            for (const q of s.players) {
              if (!q.onPitch || q.id===pl.id || s.t<q.stun) continue;
              const d=dist(q.x,q.y,x,y);
              room=Math.min(room,q.side===side ? d-2.4 : d);
            }
            const score=room-.32*index;
            if (score>best) {best=score;destU=spotU;destW=spotW;}
          }
        }
        u = Math.min(line-1.1,u + Math.max(0,destU-u)*run);
        w += (destW - w)*run;
      }
    }
    // Keep the advanced playmaker in a receiving pocket behind the front line.
    // Apply this after the offside cap so a capped AM can still drop to organize.
    if (pl.roleGroup === 'AM' && pl.tacticRole === 'AP') {
      u = Math.max(minU, u - 1.5);
    }
    // 内切边锋（IF）：无球时比传统边锋（W）更靠内，球推进到进攻三区时内收到肋部/禁区弧内；
    // 球在同侧边路时占内肋通道而非与边后卫重叠在边线。
    if (pl.tacticRole === 'IF' && (pl.roleGroup === 'WIDE' || pl.roleGroup === 'WB')) {
      const sideSign = Math.sign(pl.slotW - CENTER_Y) || 1;
      if (bu > 42) {
        const inward = clamp((bu - 42) / 40, 0, 1) * clamp((18 - Math.abs(pl.slotW - CENTER_Y) + 18) / 24, 0.45, 1);
        const pocketW = CENTER_Y + sideSign * (Math.abs(bw - CENTER_Y) > 18 && Math.sign(bw - CENTER_Y) === sideSign ? 12.5 : 8.5);
        w += (pocketW - w) * 0.68 * inward;
        if (bu > 70 && pl.duty === 'attack') u = Math.min(line - 0.8, u + 2.6);
      }
    }
    // 前腰（AM 角色）与肋部中场（AP）的肋部横向占位：球在边路时占肋部通道，不改动原有 u 深度逻辑，
    // 中路 AM 取球的对侧肋部（与后插上反侧包抄一致），宽位 AM/AP 取自身同侧肋部。
    if (pl.roleGroup === 'AM' || (pl.roleGroup === 'CM' && pl.tacticRole === 'AP')) {
      const ballSide = Math.sign(bw - CENTER_Y) || 1;
      const slotOff = pl.slotW - CENTER_Y;
      const sideSign = Math.abs(slotOff) >= 8 ? Math.sign(slotOff) : -ballSide;
      if (bu > 58 && Math.abs(bw - CENTER_Y) > 13) {
        const targetW = CENTER_Y + sideSign * 12.5;
        const wK = clamp((bu - 58) / 28, 0, 1) * (Math.abs(slotOff) >= 8 ? 0.42 : 0.32);
        w += (targetW - w) * wK;
      }
    }
    // 内收边后卫只在本方持球时进入肋部，纵向落点靠近后腰线，横向保留半空间。
    // 无球时继续走常规防线和回追逻辑，避免防守阵型也挤进中路。
    if (pl.tacticRole === 'IWB' && (pl.roleGroup === 'FB' || pl.roleGroup === 'WB')) {
      const sideSign = Math.sign(pl.slotW - CENTER_Y) || 1;
      const midfieldDepth = pl.duty === 'defend' ? 5 : pl.duty === 'attack' ? 15 : 10;
      u = Math.min(line - 0.6, Math.max(u, baseU + midfieldDepth));
      w = CENTER_Y + sideSign * 10.5;
    }
    // 宽中卫持球时负责打开边路出球角度。三中卫的外侧中卫拉得更宽，
    // 四后卫则只轻微外移，避免中卫与边后卫之间出现过大的通道。
    if (pl.tacticRole === 'WCB' && pl.roleGroup === 'CB' && Math.abs(pl.slotW - CENTER_Y) > 4) {
      const sideSign = Math.sign(pl.slotW - CENTER_Y);
      const cbCount = s.players.filter((m) => m.side === side && m.onPitch && m.roleGroup === 'CB').length;
      const channel = cbCount >= 3 ? 17 : 13.5;
      u = Math.min(line - 0.6, u + 1.4);
      w = CENTER_Y + sideSign * channel;
    }
    return toWorld(s, side, u, w);
  }
  const lost = s.t - s.lostAt[side];
  if (lost >= 4 && lost < 10) u -= 3 * (10 - lost) / 6;
  if (ri === 1) {
    const lineSpan = (s.tactics[side].line - 0.5) * 2;
    const depth = clamp(32 + (bu - 52.5) * 0.44 - tm.drop + (s.tactics[side].defLineBehavior - 0.5) * 5, 5, 53);
    u += (depth + offset - u) * clamp(tm.lineCompactK, 0, 1);
    // 防线滑块纵深主项：直接作用于防线本体（旧实现只经 tm.drop 间接拉动约 1.8m*lineShift，0.15 vs 0.85 不足 3m）。
    u += lineSpan * 10.5 * (s.p.lineSliderGain ?? 1);
  }
  if (pl.roleGroup === 'DM' && bu < 46) {
    u = Math.min(u, 17 + bu * 0.27 + offset);
    w += (CENTER_Y + 0.24 * (bw - CENTER_Y) - w) * 0.48;
  }

  if (pl.roleGroup==='CM' && screenCutback(s,pl,bu,bw)) {
    const danger=clamp((41-bu)/16,0,1)*clamp((Math.abs(bw-CENTER_Y)-6)/9,0,1);
    const depth=17+.25*bu;
    u-=Math.max(0,u-depth)*danger;
    w+=(CENTER_Y+clamp((bw-CENTER_Y)*.14,-4,4)-w)*danger*.78;
  }

  if (recovery>0) {
    // Recover outside the nearest centre-back. On the weak side protect
    // the far-post channel, leaving the final tuck to the shared routine.
    const flank = Math.sign(pl.slotW - CENTER_Y);
    const near = clamp(.5 + flank * (bw-CENTER_Y)/24,0,1);
    const depth = 30 + (bu-52.5)*.5 - tm.drop + (s.tactics[side].defLineBehavior-.5)*5;
    u += (Math.max(minU,depth+near*2)-u)*recovery;
    const spread = clamp(15.5+near*5+(tm.widthK-1)*10,13,24);
    w += (CENTER_Y+flank*spread-w)*recovery;
  }

  let mu = u;
  let mw = w;
  const mark = pl.markId>=0 ? s.players[pl.markId] : undefined;
  if(mark?.onPitch && mark.side!==side && mark.id!==b.owner){
    const [ou,ow]=toLocal(s,side,mark.x,mark.y);
    const gap=Math.hypot(ou-u,ow-w);
    const read=clamp((pl.attr.anticipation+pl.attr.defending-20)/20,-.65,.8);
    const danger=clamp((37-ou)/17,0,1)*clamp((23-Math.abs(ow-CENTER_Y))/13,0,1);
    const follow=clamp(p.markPull*(1+.16*read+.32*danger)*clamp((p.markDist+4-gap)/5,0,1),0,.86);
    const lead=clamp(.18+.12*read,.07,.3)*s.dir[side];
    const inst = s.opposition[side][pl.id];
    const tight = inst?.tightMark && inst.targetId === mark.id;
    const outside = inst?.showOutside && inst.targetId === mark.id;
    const pull = tight ? Math.min(1, follow * 1.65 + 0.18) : outside ? Math.max(0.62, follow) : follow;
    // 贴身盯防目标即使持球或被 assignMarks 跳过，也在移动目标上贴住（普通持球人由逼抢负责，故仅限制非持球目标持球外的场景）
    const step=tight ? ou - 0.75 - u : ou+lead*mark.vx-1.2-u;
    const dropLimit=tight ? 30 : b.mode==='held' && bu>20 ? 4.8-2.3*s.tactics[side].defLineBehavior : 8;
    mu=clamp(u+(tight?step:ri===1?clamp(step,-dropLimit,5):step)*pull, tight ? Math.max(2, ou - 6) : minU, tight ? Math.min(maxU, ou + 2.5) : maxU);
    // 逼向外线（showOutside）：防守人站在目标内侧（靠中路一侧），封堵内切线路、把目标往边线方向赶。
    const markW = outside ? ow - Math.sign(ow - CENTER_Y || 1) * 2.6 : ow + lead * mark.vy;
    mw=clamp(w+(markW-w)*pull,3,PITCH_W-3);
  }
  // 贴身盯防目标持球或未被普通 zone 标记覆盖时，依然保持贴身跟随（普通 mark 分支在目标持球时跳过）。
  if ((!mark?.onPitch || mark.id === b.owner) && pl.role !== 'GK') {
    const inst = s.opposition[side][pl.id];
    if (inst?.tightMark && s.phase === 'play') {
      const target = s.players[inst.targetId];
      if (target?.onPitch && !target.sentOff) {
        const [tu, tw] = toLocal(s, side, target.x, target.y);
        const gapT = Math.hypot(tu - u, tw - w);
        const followT = clamp(0.78 - gapT * 0.012, 0.3, 0.85);
        mu = clamp(u + (tu - 0.7 - u) * followT, 2, PITCH_L - 2);
        mw = clamp(w + (tw - w) * followT, 3, PITCH_W - 3);
      }
    }
  }

  if(pl.roleGroup==='CB' && !mark && bu<45){
    // The spare centre-back protects the near-post lane, remaining goal side.
    const help=clamp((45-bu)/24,0,1);
    const guard=CENTER_Y+clamp(.28*(bw-CENTER_Y),-6,6);
    mw+=(guard-mw)*.38*help;
    if(b.mode==='flight')mu-=Math.min(1.3,Math.max(0,mu-bu+3))*help;
  }

  // —— 更精确的站位：弱侧内收 / 防线联动 / 中卫互补位 ——
  // 弱侧内收：球在一侧时，弱侧边路球员（边后卫、边前卫、边锋）向中路收，保护肋部空当。
  const wingOffset = pl.slotW - CENTER_Y;
  const ballOffset = bw - CENTER_Y;
  if (p.weakSideTuck > 0 && Math.abs(wingOffset) > 10 && wingOffset * ballOffset < 0) {
    // 球越靠边，弱侧球员越往中路保护。球过中轴时连续变化，不越过中轴追球。
    const tuck = p.weakSideTuck * Math.min(1, Math.abs(ballOffset) / 20) * (mark?.onPitch ? .46 : 1);
    if ((mw - CENTER_Y) * wingOffset > 0) mw -= Math.sign(wingOffset) * Math.min(tuck, Math.abs(mw - CENTER_Y));
  }
  // 防线联动：后卫向队内最靠后的后卫看齐，保持防线平整，避免参差送出越位或身后空当。
  // 只取一半差值，防止某个后卫被逼抢带偏时整条线被拉垮。
  if (tm.lineCompactK > 0 && ri === 1) {
    let backMost = mu;
    for (const m of s.players) {
      if (m.side !== side || !m.onPitch || m.role === 'GK' || m.slotRole !== 'DEF') continue;
      const [mU] = toLocal(s, side, m.x, m.y);
      if (mU < backMost) backMost = mU;
    }
    mu += (backMost - mu) * tm.lineCompactK * 0.32;
  }
  // 中卫互补位：搭档离位上抢/前插时，本中卫向中路收并稍回撤，补上身后空当。
  if (p.cbCoverK > 0 && pl.roleGroup === 'CB') {
    let partnerOff = 0;
    for (const m of s.players) {
      if (m.side !== side || !m.onPitch || m.id === pl.id || m.roleGroup !== 'CB') continue;
      const [mU, mW] = toLocal(s, side, m.x, m.y);
      partnerOff = Math.max(
        partnerOff,
        clamp((mU - baseU) / 8, 0, 1),
        clamp((Math.abs(mW - CENTER_Y) - 8) / 8, 0, 1),
      );
    }
    if(mark?.onPitch)partnerOff*=.48;
    if (partnerOff > 0) {
      mw += (CENTER_Y - mw) * p.cbCoverK * partnerOff;
      mu -= p.cbCoverK * partnerOff * 2;
    }
  }
  return toWorld(s, side, clamp(mu, minU, maxU), clamp(mw, 3, PITCH_W - 3));
}

function steer(s: MatchState, pl: Player, tx: number, ty: number, speedK: number): void {
  const p = s.p;
  const max =
    (p.speedBase + p.speedPerPace * pl.attr.pace) *
    (p.fatigueFloor + (1 - p.fatigueFloor) * pl.stamina) *
    speedK;
  const dx = tx - pl.x;
  const dy = ty - pl.y;
  const d = Math.hypot(dx, dy);
  const diving=pl.role==='GK' && pl.intentKind==='dive' && s.ball.flight?.shot?.result==='saved';
  const want = diving ? Math.min(8,d*7) : Math.min(max, d * p.arriveGain);
  const wx = d > 1e-6 ? (dx / d) * want : 0;
  const wy = d > 1e-6 ? (dy / d) * want : 0;
  let ax = wx - pl.vx;
  let ay = wy - pl.vy;
  const al = Math.hypot(ax, ay);
  const maxDv = (diving ? 31 : p.accel) * TICK;
  if (al > maxDv) {
    ax *= maxDv / al;
    ay *= maxDv / al;
  }
  pl.vx += ax;
  pl.vy += ay;
  pl.x = clamp(pl.x + pl.vx * TICK, -1.5, PITCH_L + 1.5);
  pl.y = clamp(pl.y + pl.vy * TICK, -1.5, PITCH_W + 1.5);
}

/** Pick a diagonal pair from the actual positions, allowing either flank
 * to be the return option. A lone option keeps its natural depth. */
export function chooseSupport(s: MatchState) {
  const side = s.possSide;
  const [bu, bw] = toLocal(s, side, s.ball.x, s.ball.y);
  const ids = [-1, -1, -1, -1];
  const cost = [22,22,22,22];
  for (const q of s.players) {
    if (!q.onPitch || q.side !== side || q.id === s.ball.owner || q.intentKind ||
        s.t < q.stun || q.role === 'GK' || q.roleGroup === 'CB' || (q.slotRole === 'FWD' && bu >= 45)) continue;
    const [u,w] = toLocal(s,side,q.x,q.y);
    const flank = w < bw ? 0 : 1;
    const dy = w - bw + (flank === 0 ? 10 : -10);
    const read = q.attr.offBall * .18 + (q.attr.anticipation - 10) * .08;
    const safe = Math.hypot(u - bu + 8,dy) - read + (q.duty==='attack' ? 2 : 0);
    const next = Math.hypot(u - bu - 5,dy) - read + (q.duty==='defend' ? 4 : 0);
    if (safe < cost[flank]) {cost[flank]=safe;ids[flank]=q.id;}
    if (next < cost[2+flank]) {cost[2+flank]=next;ids[2+flank]=q.id;}
  }
  const a = cost[0]+cost[3], b = cost[1]+cost[2];
  const back = a===b ? (ids[0]<ids[1]?0:1) : a<b ? 0 : 1;
  return {safe:ids[back],forward:ids[3-back],safeSide:back===0?-1:1};
}

/** 22 个人全部走一步：逼抢、跑位、阵型保持 */
export function updateMovement(s: MatchState): void {
  const p = s.p;
  const rng = s.rng;
  const b = s.ball;
  const live = s.phase === 'play';

  const mods: [TacMods, TacMods] = [tacMods(s, 0), tacMods(s, 1)];

  // —— 选出逼抢人和保护人 ——
  s.presser = -1;
  s.cover = -1;
  // 过期意图必须真正释放。否则四次前插以后便没有空名额。
  for (const q of s.players) {
    if (q.intentKind && q.intentUntil <= s.t) q.intentKind = '';
    if (q.onPitch && s.phase !== 'half' && s.phase !== 'full') q.st.seconds += TICK;
  }
  const triangle = live && b.mode === 'held' ? chooseSupport(s) : null;
  if (live && b.mode !== 'dead') {
    const def = opp(s.possSide);
    const ownerIsGK = b.mode === 'held' && s.players[b.owner].role === 'GK';
    if (!ownerIsGK) {
      const tx = b.mode === 'flight' && b.flight ? b.flight.x1 : b.x;
      const local = toLocal(s, def, tx, b.y)[0];
      const counterPress = s.t - s.lostAt[def] < 4;
      const press = mods[def].pressing;
      const talkPress = activeTeamTalk(s, def)?.pressMod ?? 1;
      const engage = p.engageDist * (0.45 + 1.1 * press) * (counterPress ? mods[def].engageK : 1) * talkPress;
      const line = 49 + 39 * press + (counterPress ? (mods[def].engageK - 1) * 32 : 0);
      const ty = b.mode === 'flight' && b.flight ? b.flight.y1 : b.y;
      let a = -1;
      let ad = 1e9;
      let c2 = -1;
      let cd = 1e9;
      for (const o of s.players) {
        if (o.side !== def || !o.onPitch || o.role === 'GK') continue;
        if (s.t < o.stun || (o.intentKind && o.intentKind !== 'box' && o.intentKind !== 'wall')) continue;
        const d = dist(o.x, o.y, tx, ty) - 0.09 * (o.attr.workRate - 10) - o.roleMods.press * 3;
        if (d < ad) {
          c2 = a;
          cd = ad;
          a = o.id;
          ad = d;
        } else if (d < cd) {
          c2 = o.id;
          cd = d;
        }
      }
      if (b.mode === 'loose' || local < 34 || (ad < engage && local < line) || ad < 4) {
        s.presser = a;
        if (cd < engage + 5 && local < line + 6) s.cover = c2;
        if (a >= 0) {
          s.stats[def].pressTicks++;
          if (local >= 63) s.stats[def].highPressTicks++;
        }
      }
    }
  }

  const high = live && b.mode==='flight' && b.flight?.action==='header' ? b.flight : null;
  if (high) {
    const duel = high.duel ??= readCross(s,high);
    if (duel.marker>=0 && s.players[duel.marker].onPitch && duel.marker!==s.presser) {
      if (duel.marker===s.cover) s.cover=s.presser;
      s.presser=duel.marker;
    }
  }
  const lines: [number, number] = [offsideLineU(s, 0), offsideLineU(s, 1)];
  assignMarks(s,lines[s.possSide]);

  // —— 进攻方无球前插 / 套上 / 后插上 / 反击 ——
  if (live && b.mode === 'held') {
    const att = s.possSide;
    const [bu, bw] = toLocal(s, att, b.x, b.y);
    const line = lines[att];
    const counter = s.t < s.counterUntil[att];
    let activeRuns = 0;
    for (const pl of s.players) {
      if (pl.id === b.owner || pl.side !== att || !pl.onPitch) continue;
      if (pl.intentKind === 'run' || pl.intentKind === 'overlap' || pl.intentKind === 'third' || pl.intentKind === 'far' || pl.intentKind === 'drop') activeRuns++;
    }
    const MAX_RUNS = 4;

    // 前锋/中场：插防线身后；反击时从更深的位置启动、概率更高
    if (bu > 45 || counter) {
      for (const pl of s.players) {
        if (pl.id === b.owner || pl.side !== att || !pl.onPitch || pl.slotRole === 'GK' || pl.slotRole === 'DEF') continue;
        if (pl.intentKind !== '') continue;
        const runRoleK = pl.roleGroup === 'ST' && pl.tacticRole !== 'TM' ? 1.5 : pl.tacticRole === 'TM' ? 0.45 : 1;
        if (!rng.chance(p.runRate * (counter ? p.counterRunK * mods[att].counterRunK : 1) * offBallK(pl) * roleRunK(pl, pl.roleMods.runForward) * runRoleK)) continue;
        const [pu, pw] = toLocal(s, att, pl.x, pl.y);
        if (!counter && pu < line - 19) continue;
        if (activeRuns >= MAX_RUNS) continue;
        activeRuns++;
        const [wx, wy] = toWorld(
          s,
          att,
          Math.min(PITCH_L - 6, line + rng.range(-0.8, 4.5)),
          clamp(pw + rng.range(-10, 10), 6, PITCH_W - 6),
        );
        setIntent(s, pl, 'run', wx, wy, counter ? 3 : 2.2);
        DBG.runForward++;
      }
    }

    // 同侧边后卫与三中卫阵型中的翼卫都能套上。内收或内切角色保留内线。
    if (bu > 45 || counter) {
      for (const pl of s.players) {
        if (pl.id === b.owner || pl.side !== att || !pl.onPitch || (pl.roleGroup !== 'FB' && pl.roleGroup !== 'WB') || pl.tacticRole === 'IWB' || pl.tacticRole === 'IF') continue;
        const wide = pl.slotW < 16 || pl.slotW > PITCH_W - 16;
        if (!wide || pl.intentKind !== '') continue;
        if (Math.abs(bw - pl.slotW) > 22) continue;
        if (!rng.chance(p.runWideRate * (counter ? p.counterRunK * mods[att].counterRunK : 1) * offBallK(pl) * roleRunK(pl, pl.roleMods.runWide) * mods[att].overlapK)) continue;
        if (activeRuns >= MAX_RUNS) continue;
        activeRuns++;
        // 套上(overlap>0.5)更贴近边线；内套(<0.5)向中路收
        const ov = mods[att].overlapK;
        const wideShift = (ov - 1) * 5 * (pl.slotW < CENTER_Y ? -1 : 1);
        const [wx, wy] = toWorld(
          s,
          att,
          Math.min(PITCH_L - 6, line + rng.range(-3, 0.2)),
          clamp(pl.slotW + rng.range(-3, 3) + wideShift, 4, PITCH_W - 4),
        );
        setIntent(s, pl, 'overlap', wx, wy, counter ? 3 : 2.4);
        DBG.runWide++;
        s.stats[att].overlapRuns++;
      }
    }

    // 肋部无球斜插：AM / AP 与内切边锋 IF 从肋部斜插禁区肋角（u≈86–95，|w-34|≈8–16），
    // 与边锋贴线下底、ST 中路抢点形成肉眼可区分的三条通道。
    if (bu > 56 && (Math.abs(bw - CENTER_Y) > 11 || counter)) {
      for (const pl of s.players) {
        if (pl.id === b.owner || pl.side !== att || !pl.onPitch) continue;
        const isHalfSpaceRunner =
          (pl.roleGroup === 'AM' || (pl.roleGroup === 'CM' && pl.tacticRole === 'AP') || pl.tacticRole === 'IF');
        if (!isHalfSpaceRunner || pl.intentKind !== '' || pl.id === s.presser) continue;
        const [pu] = toLocal(s, att, pl.x, pl.y);
        if (!counter && pu < line - 22) continue;
        const rate = p.runHalfSpaceRate * offBallK(pl) * (pl.tacticRole === 'IF' ? 1.25 : 1) * (pl.duty === 'attack' ? 1.2 : 0.9);
        if (!rng.chance(rate)) continue;
        if (activeRuns >= MAX_RUNS) continue;
        activeRuns++;
        const slotSign = Math.sign(pl.slotW - CENTER_Y) || (bw < CENTER_Y ? -1 : 1);
        const sideSign = pl.tacticRole === 'IF' || Math.abs(pl.slotW - CENTER_Y) > 6 ? slotSign : Math.sign(bw - CENTER_Y);
        const [wx, wy] = toWorld(
          s,
          att,
          clamp(line + rng.range(-1.5, 1.5), PITCH_L - 19, PITCH_L - 8),
          clamp(CENTER_Y + sideSign * rng.range(8.5, 15.5), 8, PITCH_W - 8),
        );
        setIntent(s, pl, 'third', wx, wy, counter ? 2.6 : 2.3);
        DBG.runThird++;
      }
    }

    // 中场：球到前场边路时后插上抢点
    if ((bu > 70 && (bw < 24 || bw > 44)) || counter) {
      for (const pl of s.players) {
        if (pl.id === b.owner || pl.side !== att || !pl.onPitch || pl.slotRole !== 'MID') continue;
        if (pl.intentKind !== '') continue;
        // A midfield half-space is 13.6m from the axis. Test the actual
        // assignment instead of rejecting both CM slots at a 13m threshold.
        const central = pl.roleGroup==='CM'
          ? bu>65 && pl.id!==triangle?.safe && (pl.tacticRole==='B2B' || pl.duty==='attack') && canLeaveMidfield(s,pl,bu)
          : Math.abs(pl.slotW - CENTER_Y)<13;
        if (!central) continue;
        if (
          !rng.chance(
            p.runBoxRate *
              (counter ? p.counterRunK * mods[att].counterRunK : 1) *
              offBallK(pl) *
              roleRunK(pl, pl.roleMods.runBox) *
              (pl.traits?.includes('lateRun') ? 1.7 : 1),
          )
        )
          continue;
        if (activeRuns >= MAX_RUNS) continue;
        activeRuns++;
        const [wx, wy] = toWorld(
          s,
          att,
          Math.min(PITCH_L - 8, line - 1, PITCH_L - rng.range(10, 16)),
          clamp(CENTER_Y + rng.range(-5, 5), 6, PITCH_W - 6),
        );
        setIntent(s, pl, 'run', wx, wy, counter ? 3 : 2.6);
        DBG.runBox++;
      }
    }

    // 中锋门前抢点跑位（非 TM）：球到边路或禁区前沿时冲向点球点/近门柱小禁区线，
    // 使用独立的短周期 'far'/'third' 意图，与 TM 回撤做球在 2D 上形成鲜明对比。
    if (bu > 68 && (bw < 24 || bw > 44)) {
      for (const pl of s.players) {
        if (pl.id === b.owner || pl.side !== att || !pl.onPitch || pl.roleGroup !== 'ST' || pl.tacticRole === 'TM') continue;
        if (pl.intentKind !== '' || activeRuns >= MAX_RUNS) continue;
        if (!rng.chance(p.runBoxRate * 1.35 * offBallK(pl) * roleRunK(pl, pl.roleMods.runBox))) continue;
        activeRuns++;
        const [wx, wy] = toWorld(
          s,
          att,
          Math.min(PITCH_L - 6.5, line - 0.6, PITCH_L - rng.range(6.5, 11)),
          clamp(CENTER_Y + rng.range(-4.5, 4.5), 10, PITCH_W - 10),
        );
        setIntent(s, pl, 'third', wx, wy, 2.2);
        DBG.runBox++;
      }
    }

    // 中锋和组织核心回撤接应：球在后场/中场时回到持球点前方的接应层。
    for (const pl of s.players) {
      const canDrop = pl.slotRole === 'FWD' || (pl.roleGroup === 'AM' && pl.tacticRole === 'AP');
      if (pl.id === b.owner || pl.side !== att || !pl.onPitch || !canDrop) continue;
      if (bu > (pl.tacticRole==='TM'?73:62) || counter) continue;
      if (pl.intentKind !== '') continue;
      if (activeRuns >= MAX_RUNS) continue;
      if (!rng.chance(p.dropRate * offBallK(pl) * roleRunK(pl, pl.roleMods.dropRun) * (pl.traits?.includes('targetMan') ? 2.2 : 1) * (pl.tacticRole==='TM'?1.6:1))) continue;
      const [pu, pw] = toLocal(s, att, pl.x, pl.y);
      if (pu < bu) continue;
      const dropU = clamp(Math.max(bu + rng.range(7, 12), Math.min(pu, bu + 14)), 28, PITCH_L - 20);
      if (pl.tacticRole==='TM' && (pu-dropU<1.5 || Math.abs(pw-bw)>30)) continue;
      const [wx, wy] = toWorld(s, att, dropU, clamp(pw + rng.range(-4, 4), 8, PITCH_W - 8));
      setIntent(s, pl, 'drop', wx, wy, 2.2);
      activeRuns++;
      DBG.runDrop++;
    }

    // 第三人前插：中锋回撤或球在中场时，中场从身后插防线空当
    if (counter || bu > 36) {
      for (const pl of s.players) {
        if (pl.id === b.owner || pl.side !== att || !pl.onPitch || pl.slotRole !== 'MID') continue;
        if (pl.intentKind !== '') continue;
        const [pu] = toLocal(s, att, pl.x, pl.y);
        if (!counter && pu > bu + 14) continue;
        if (
          !rng.chance(
            p.runThirdRate *
              (counter ? p.counterRunK * mods[att].counterRunK : 1) *
              offBallK(pl) *
              roleRunK(pl, pl.roleMods.runThird) *
              (pl.traits?.includes('lateRun') ? 1.7 : 1),
          )
        )
          continue;
        if (activeRuns >= MAX_RUNS) continue;
        activeRuns++;
        const [wx, wy] = toWorld(
          s,
          att,
          clamp(line + rng.range(-1, 2), 42, PITCH_L - 5),
          clamp(pl.slotW + rng.range(-7, 7), 8, PITCH_W - 8),
        );
        setIntent(s, pl, 'third', wx, wy, counter ? 3 : 2.2);
        DBG.runThird++;
      }
    }

    // 远端后点插上：球到前场边路时，远端的攻击手斜插后点
    if (bu > 58) {
      for (const pl of s.players) {
        if (pl.id === b.owner || pl.side !== att || !pl.onPitch || pl.slotRole === 'GK' || pl.slotRole === 'DEF') continue;
        if (pl.intentKind !== '') continue;
        if (Math.abs(bw - pl.slotW) < 18) continue; // 只让远端的人跑
        const [pu] = toLocal(s, att, pl.x, pl.y);
        if (pu < 46) continue;
        if (!rng.chance(p.runFarRate * offBallK(pl) * roleRunK(pl, pl.roleMods.runFar) * (pl.tacticRole === 'IF' ? 1.5 : 1))) continue;
        if (activeRuns >= MAX_RUNS) continue;
        activeRuns++;
        const [wx, wy] = toWorld(
          s,
          att,
          Math.min(line + 1, PITCH_L - rng.range(6, 10)),
          clamp(CENTER_Y + (bw < CENTER_Y ? 4.5 : -4.5) + rng.range(-2, 2), 8, PITCH_W - 8),
        );
        setIntent(s, pl, 'far', wx, wy, 2.4);
        DBG.runFar++;
      }
    }
  }

  for (const pl of s.players) {
    pl.isPresser = pl.id === s.presser;
    pl.isCover = pl.id === s.cover;
    if (!pl.onPitch) continue;
    if (pl.injury === 'knock' && s.t >= pl.knockUntil) pl.injury = '';

    if (live && s.possSide !== pl.side && pl.slotRole === 'DEF') {
      s.stats[pl.side].lineSum += toLocal(s, pl.side, pl.x, pl.y)[0];
      s.stats[pl.side].lineSamples++;
    }
    const sp = Math.hypot(pl.vx, pl.vy);
    if (s.phase === 'play') {
      pl.stamina = Math.max(
        0,
        pl.stamina -
          p.staminaDrain *
            mods[pl.side].drainK *
            (0.3 + sp / 7) *
            (1.4 - pl.attr.stamina / 20) *
            (0.85 + 0.3 * (pl.attr.workRate / 20)),
      );
    } else {
      pl.stamina = Math.min(1, pl.stamina + p.staminaRecover);
    }

    if (s.t < pl.stun) {
      pl.vx *= 0.8;
      pl.vy *= 0.8;
      pl.x = clamp(pl.x + pl.vx * TICK, -1.5, PITCH_L + 1.5);
      pl.y = clamp(pl.y + pl.vy * TICK, -1.5, PITCH_W + 1.5);
      continue;
    }

    let tx: number;
    let ty: number;
    let speedK = 1;
    if (s.restart?.type === 'kickoff' && pl.id !== s.restart.taker) {
      tx = pl.x;
      ty = pl.y;
    } else if (b.mode === 'held' && b.owner === pl.id) {
      tx = pl.tx;
      ty = pl.ty;
      speedK = p.ballSpeedFactor;
    } else if (s.restart && pl.id === s.restart.taker) {
      tx = s.restart.x;
      ty = s.restart.y;
    } else if (high?.duel && (pl.id===high.duel.runner || pl.id===high.duel.marker)) {
      const duel = high.duel;
      const start = pl.id===duel.runner ? duel.runnerStart : duel.markerStart;
      if (s.t<start) {
        tx = pl.x + pl.vx / p.arriveGain;
        ty = pl.y + pl.vy / p.arriveGain;
      } else {
        tx = high.x1 + (duel.outside===pl.id ? duel.dx : 0);
        ty = high.y1 + (duel.outside===pl.id ? duel.dy : 0);
      }
    } else if (s.t < pl.intentUntil && pl.intentKind !== '') {
      tx = pl.intentX;
      ty = pl.intentY;
    } else if (pl.role === 'GK' && live && gkShouldSweep(s, pl)) {
      // 门将出击：禁区内拿无主球，或预判对方送入禁区的直塞/身后球
      if (b.mode === 'flight' && b.flight) {
        tx = b.flight.x1;
        ty = b.flight.y1;
      } else {
        tx = b.x;
        ty = b.y;
      }
    } else {
      [tx, ty] = formationTarget(s, pl, lines[pl.side], mods[pl.side], pl.id === triangle?.safe ? triangle.safeSide : pl.id === triangle?.forward ? -2 * triangle.safeSide : 0);
      if (pl.isPresser) {
        const gxo = ownX(s, pl.side);
        if (b.mode === 'flight' && b.flight) {
          tx = b.flight.x1;
          ty = b.flight.y1;
        } else if (b.mode === 'loose') {
          // 无主球没有带球方向，也无需封堵持球人，直接向球追赶。
          tx = b.x;
          ty = b.y;
        } else {
          const ux = gxo - b.x;
          const uy = CENTER_Y - b.y;
          const ul = Math.hypot(ux, uy) || 1;
          tx = b.x + (ux / ul) * 0.6;
          ty = b.y + (uy / ul) * 0.6;
          // 远处弧线封堵，贴身后转为盯持球人。横移不能把静止目标留在抢断半径外。
          const trap = mods[pl.side].trapSide;
          if (trap !== 0 && b.mode === 'held') {
            const carrier = s.players[b.owner];
            const gap = dist(pl.x, pl.y, carrier.x, carrier.y);
            const approach = clamp((gap - p.tackleRange) / 4, 0, 1);
            const sign = clamp((CENTER_Y - b.y) / 2, -1, 1);
            const offset = 2.2 * approach + 0.65 * (1 - approach);
            ty -= sign * trap * offset;
            // 球会在带球者身前滚动，抢断距离按两名球员的中心计算。
            const dx = tx - carrier.x, dy = ty - carrier.y;
            const radius = p.tackleRange * 0.74 + 2.2 * approach;
            const length = Math.hypot(dx,dy);
            if (length > radius) {
              tx = carrier.x + dx * radius / length;
              ty = carrier.y + dy * radius / length;
            }
          }
        }
      } else if (pl.isCover) {
        const gxo = ownX(s, pl.side);
        const ux = gxo - b.x;
        const uy = CENTER_Y - b.y;
        const ul = Math.hypot(ux, uy) || 1;
        const cd = Math.min(ul * 0.65, mods[pl.side].coverDist);
        tx = b.x + (ux / ul) * cd;
        ty = b.y + (uy / ul) * cd;
      } else if (live && pl.role !== 'GK') {
        // 让接应者在彼此的传球线路外留出接球空间。
        for (const m of s.players) {
          if (m.side !== pl.side || !m.onPitch || m.id === pl.id) continue;
          const dx = tx - m.x, dy = ty - m.y;
          if (Math.abs(dx) > 5 || Math.abs(dy) > 5) continue;
          const d = Math.hypot(dx,dy);
          if (d >= 5) continue;
          const k = (5 - d) * 0.6 / Math.max(0.2, d);
          tx += dx * k;
          ty += dy * k;
        }
        tx = clamp(tx, 1, PITCH_L - 1);
        ty = clamp(ty, 1, PITCH_W - 1);
      }
    }
    if (pl.isPresser || pl.isCover) {
      speedK *= clamp(1 + 0.015 * (pl.attr.workRate - 10), 0.9, 1.15);
      speedK *= clamp(1 + pl.roleMods.press, 0.75, 1.3);
      if (pl.traits?.includes('presser')) speedK *= 1.06;
    }
    if (pl.injury === 'knock' && s.t < pl.knockUntil) speedK *= 0.93;
    pl.tx = tx;
    pl.ty = ty;
    steer(s, pl, tx, ty, speedK);
  }
}
