import { startTransition, observeTransition } from './transitions';
import { CENTER_X, CENTER_Y, PEN_SPOT, PITCH_L, PITCH_W, SIX_DEPTH, SIX_HALF_W, TICK } from './consts';
import { emit, nm } from './events';
import { attackX, clamp, dist, inBox, matchupEdge, opp, outOfPlay, ownX, toLocal, toWorld } from './geom';
import { onArrive } from './resolve';
import { DBG } from './debug';
import { tacMods } from './tactics';
import { designatedTaker } from './instructions';
import type { Flight, IntentKind, MatchState, PassKind, Player, RestartType, Role, ShotInfo, Side } from './types';

/** 只用于诊断步长重复曝光，不参与随机数，也不挂到可序列化的比赛状态上。 */
const laneContacts = new WeakMap<Flight, Set<number>>();

export function setIntent(s: MatchState, pl: Player, kind: IntentKind, x: number, y: number, dur: number): void {
  pl.intentKind = kind;
  pl.intentX = x;
  pl.intentY = y;
  pl.intentUntil = s.t + dur;
}

export function clearIntents(s: MatchState): void {
  for (const p of s.players) {
    p.intentKind = '';
    p.intentUntil = 0;
    p.link = undefined;
    p.overlapUntil = undefined;
  }
}

/** 某人控制住球（接球、抢断、捡球都走这里） */
export function takeBall(s: MatchState, pid: number, think = true): void {
  const pl = s.players[pid];
  const b = s.ball;
  const p = s.p;
  DBG.takeBall++;
  b.mode = 'held';
  b.owner = pid;
  b.flight = null;
  b.z = 0;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.lastTouchSide = pl.side;
  b.lastTouchPlayer = pid;
  pl.st.touches++;
  pl.shotUrge = 0;
  pl.link = undefined;
  pl.overlapUntil = undefined;
  if (pl.side !== s.possSide) {
    const lost = s.possSide;
    s.possSide = pl.side;
    startTransition(s,pl);
    s.chains[pl.side]++;
    s.chainPasses = 0;
    s.lastPassFrom = -1;
    s.lastPassTo = -1;
    s.lastPassT = -100;
    // 在本方半场/中场抢回球权：进入一段反击窗口
    const [wu] = toLocal(s, pl.side, s.ball.x, s.ball.y);
    s.counterUntil[lost] = 0;
    s.lostAt[lost] = s.t;
    if (wu > 70) s.stats[pl.side].highWins++;
    for (const runner of s.players) {
      if (runner.intentKind && runner.intentKind !== 'dive') runner.intentUntil = 0;
    }
    const ctm = tacMods(s, pl.side);
    if (wu < 60 && ctm.counterOn > 0) {
      s.counterUntil[pl.side] = s.t + p.counterDur * ctm.counterDurK;
      DBG.counterStarts++;
      s.stats[pl.side].counterWindows++;
    }
  }
  observeTransition(s,pl);
  const tmHere = tacMods(s, pl.side);
  let th = think ? s.rng.range(p.thinkMin, p.thinkMax) * tmHere.thinkK : 0.3;
  if (pl.role === 'GK') th += 0.8;
  if (think && s.t < s.counterUntil[pl.side]) th *= p.counterThinkK * tmHere.counterThinkK;
  s.decideAt = s.t + th;
  pl.intentKind = '';
  pl.intentUntil = 0;
  // 接球先顺来球方向卸力。贴身时侧身护球，避免每次触球都自动向球门冲刺。
  let closest = 8;
  let awayY = 0;
  for (const q of s.players) {
    if (!q.onPitch || q.side === pl.side) continue;
    const d = dist(pl.x, pl.y, q.x, q.y);
    if (d < closest) {
      closest = d;
      awayY = (pl.y - q.y) / Math.max(d, 0.2);
    }
  }
  const pressure = clamp(1 - closest / 5, 0, 1);
  const control = clamp(1.06 - (pl.attr.firstTouch - 10) * 0.024 * p.skillGain
    - matchupEdge(s, pl.side, pl.attr.firstTouch - 10) * 0.03, 0.75, 1.28);
  if (think && pl.role !== 'GK') s.decideAt = s.t + th * (1 - 0.45 * pressure) * control;
  const carry = pl.role === 'GK' ? 0 : 3.75 * (1 - pressure) + (s.counterUntil[pl.side] > s.t ? 1.8 : 0);
  pl.tx = clamp(pl.x + s.dir[pl.side] * carry, 0.6, PITCH_L - 0.6);
  pl.ty = clamp(pl.y + awayY * pressure * 1.2, 0.6, PITCH_W - 0.6);
}

export interface KickOpts {
  kind: 'ground' | 'air';
  action: Flight['action'];
  actor: number;
  passKind: PassKind | '';
  from: number;
  to: number;
  flagged?: boolean;
  miscontrol?: boolean;
  corner?: boolean;
  shot?: ShotInfo | null;
  /** 手动指定飞行弧线最高点，短距离界外球用来压低抛物线 */
  apex?: number;
}

export function kickBall(s: MatchState, x1: number, y1: number, z1: number, T: number, o: KickOpts): Flight {
  const b = s.ball;
  const t = Math.max(0.15, T);
  const f: Flight = {
    kind: o.kind,
    t0: s.t,
    T: t,
    x0: b.x,
    y0: b.y,
    z0: b.z,
    x1,
    y1,
    z1,
    apex: o.kind === 'air' ? Math.min(o.apex ?? Math.max(0.8, 1.226 * t * t), 8) : 0,
    action: o.action,
    actor: o.actor,
    passKind: o.passKind,
    from: o.from,
    to: o.to,
    flagged: !!o.flagged,
    miscontrol: !!o.miscontrol,
    corner: !!o.corner,
    shot: o.shot ?? null,
  };
  b.mode = 'flight';
  b.owner = -1;
  b.flight = f;
  return f;
}

export function flightPos(f: Flight, t: number): { x: number; y: number; z: number } {
  const k = clamp((t - f.t0) / f.T, 0, 1);
  return {
    x: f.x0 + (f.x1 - f.x0) * k,
    y: f.y0 + (f.y1 - f.y0) * k,
    z: f.z0 + (f.z1 - f.z0) * k + 4 * f.apex * k * (1 - k),
  };
}

export function makeLoose(s: MatchState, vx: number, vy: number, vz = 0, z = 0): void {
  const b = s.ball;
  b.mode = 'loose';
  b.owner = -1;
  b.flight = null;
  b.vx = vx;
  b.vy = vy;
  b.vz = vz;
  b.z = z;
}

const PASS_WINS = {
  interception: ['interceptions', '截断传球线路'],
  receptionDuel: ['receptionDuelsWon', '赢下落点争抢'],
  recovery: ['recoveries', '收下无人接应的传球'],
} as const;

/** 只统计防守方直接控制的传球。三类互斥，未控稳弹出的球仍走无主球逻辑。 */
export function intercept(s: MatchState, o: Player, f: Flight, kind: keyof typeof PASS_WINS): void {
  const [field, detail] = PASS_WINS[kind];
  o.st[field]++;
  s.stats[o.side][field]++;
  emit(s, kind, o.side, o.id, nm(s, o.id) + ' ' + detail, s.ball.x, s.ball.y, 0, f.from);
  takeBall(s, o.id);
}

/** 解围：大脚把球踢向对方半场 */
export function clearBall(s: MatchState, by: Player): void {
  const [u, w] = toLocal(s, by.side, by.x, by.y);
  const tu = clamp(u + s.rng.range(28, 45), 20, PITCH_L - 8);
  const tw = clamp(w + s.rng.range(-18, 18), 4, PITCH_W - 4);
  const [tx, ty] = toWorld(s, by.side, tu, tw);
  const d = dist(by.x, by.y, tx, ty);
  s.ball.lastTouchSide = by.side;
  s.ball.lastTouchPlayer = by.id;
  kickBall(s, tx, ty, 0, Math.max(1.2, d / 17), {
    kind: 'air',
    action: 'loose',
    actor: by.id,
    passKind: 'clear',
    from: by.id,
    to: -1,
  });
  by.noBallUntil = s.t + 0.8;
}

function nearestOutfield(s: MatchState, side: Side, x: number, y: number): Player | null {
  let best: Player | null = null;
  let bd = 1e9;
  for (const q of s.players) {
    if (q.side !== side || !q.onPitch || q.role === 'GK') continue;
    const d = dist(q.x, q.y, x, y);
    if (d < bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}

function gkOf(s: MatchState, side: Side): Player | null {
  for (const q of s.players) if (q.side === side && q.onPitch && q.role === 'GK') return q;
  return null;
}

/** 当场上的球员里挑定位球主罚人（换人/红牌后也能自动换人） */
function bestTaker(s: MatchState, side: Side, roles: Role[], key: (p: Player) => number): Player | null {
  let best: Player | null = null;
  let bv = -Infinity;
  for (const q of s.players) {
    if (q.side !== side || !q.onPitch || q.sentOff || !roles.includes(q.role)) continue;
    const v = key(q);
    if (v > bv) {
      bv = v;
      best = q;
    }
  }
  return best;
}

/** 死球摆位：直接把人放到目标点，省得从远处跑过来来不及（观众看到的是定位球站位） */
function snapTo(pl: Player, x: number, y: number): void {
  pl.x = x;
  pl.y = y;
  pl.vx = 0;
  pl.vy = 0;
  pl.tx = x;
  pl.ty = y;
}

/** 进禁区争顶的优先级：前锋 > 中场 > 后卫，同位置再看力量和射门 */
function boxRank(q: Player): number {
  const base = q.slotRole === 'FWD' ? 3 : q.slotRole === 'MID' ? 2 : 1;
  return (
    base * 100 +
    q.attr.strength * 2 +
    q.attr.aerial * 2 +
    q.attr.finishing +
    (q.traits?.includes('aerialThreat') ? 8 : 0)
  );
}

type BoxRole = 'spot' | 'near' | 'far' | 'center' | 'edge';

/**
 * 定位球进攻球员的职责站位（进攻方局部坐标）。
 * near/far 按开球那一侧区分近门柱/远门柱，spot 是点球点附近，edge 是禁区弧顶。
 */
function boxAnchor(s: MatchState, ballW: number, role: BoxRole): [number, number] {
  const rng = s.rng;
  const sign = ballW < CENTER_Y ? -1 : 1;
  const nearW = CENTER_Y + sign * 5.4;
  const farW = CENTER_Y - sign * 6.2;
  let u = 0;
  let w = 0;
  switch (role) {
    case 'near':
      u = PITCH_L - rng.range(5.5, 7.0);
      w = nearW + rng.range(-1.0, 1.0);
      break;
    case 'far':
      u = PITCH_L - rng.range(5.5, 7.0);
      w = farW + rng.range(-1.0, 1.0);
      break;
    case 'spot':
      u = PITCH_L - rng.range(10.0, 11.5);
      w = CENTER_Y + rng.range(-1.5, 1.5);
      break;
    case 'center':
      u = PITCH_L - rng.range(8.0, 9.5);
      w = CENTER_Y + sign * 2.4 + rng.range(-1.0, 1.0);
      break;
    case 'edge':
      u = PITCH_L - rng.range(15.0, 17.0);
      w = CENTER_Y - sign * 3.0 + rng.range(-2.0, 2.0);
      break;
  }
  return [clamp(u, PITCH_L - 20, PITCH_L - 2), clamp(w, 4, PITCH_W - 4)];
}

/** 角球/传中前把攻守双方摆进禁区 */
export function arrangeBox(s: MatchState, side: Side, n: number): void {
  const p = s.p;
  const rng = s.rng;
  const def = opp(side);
  const taker = s.restart ? s.restart.taker : -1;
  const until = (s.restart ? s.restart.at : s.t) + 4;
  const allOutfield = s.players.filter(
    (q) => q.side === side && q.onPitch && q.role !== 'GK' && q.id !== taker,
  );
  let atts: Player[];
  if (s.restart?.type === 'corner') {
    // 角球：两名中后卫也进禁区争顶（按力量挑人）；其余位置仍优先前锋/中场。
    // 角色顺序保持 [spot, near, far, center, edge]，让中卫站近门柱/远门柱一带。
    const cbs = allOutfield
      .filter((q) => q.slotRole === 'DEF' && Math.abs(q.slotW - CENTER_Y) <= 16)
      .sort((a, b) => b.attr.strength + b.attr.aerial - (a.attr.strength + a.attr.aerial))
      .slice(0, 2);
    const cbIds = new Set(cbs.map((q) => q.id));
    const rest = allOutfield.filter((q) => !cbIds.has(q.id)).sort((a, b) => boxRank(b) - boxRank(a));
    const fill: Player[] = [];
    for (const q of rest) {
      if (fill.length >= n) break;
      fill.push(q);
    }
    const selected: Player[] = [];
    if (fill.length) selected.push(fill.shift()!);
    for (const cb of cbs) {
      if (selected.length < n) selected.push(cb);
    }
    for (const q of fill) {
      if (selected.length >= n) break;
      selected.push(q);
    }
    for (const q of allOutfield) {
      if (selected.length >= n) break;
      if (!selected.includes(q)) selected.push(q);
    }
    atts = selected;
  } else {
    atts = allOutfield.sort((a, b) => boxRank(b) - boxRank(a)).slice(0, n);
  }
  const defs = s.players
    .filter((q) => q.side === def && q.onPitch && q.role !== 'GK')
    .sort((a, b) => b.attr.strength - a.attr.strength)
    .slice(0, n + 2);
  const placed: [number, number][] = [];
  const attLocal: [number, number][] = [];
  // 角球 5 人：点球点/近门柱/远门柱/小禁区中央/禁区弧顶；前场任意球 3 人：点球点/近门柱/远门柱
  const roles: BoxRole[] = ['spot', 'near', 'far', 'center', 'edge'];
  const ballW = s.restart ? toLocal(s, side, s.restart.x, s.restart.y)[1] : toLocal(s, side, s.ball.x, s.ball.y)[1];
  const cornerRoutine = s.restart?.type === 'corner' ? s.setPieces[side].cornerRoutine : 'balanced';
  const signW = ballW < CENTER_Y ? -1 : 1;
  const nearTargetW = CENTER_Y + signW * 5.2;
  const farTargetW = CENTER_Y - signW * 6.0;
  atts.forEach((a, i) => {
    let [u, w] = boxAnchor(s, ballW, roles[Math.min(i, roles.length - 1)]);
    if (i < 4 && (cornerRoutine === 'near' || cornerRoutine === 'far' || cornerRoutine === 'spot')) {
      const targetW = cornerRoutine === 'near' ? nearTargetW : cornerRoutine === 'far' ? farTargetW : CENTER_Y;
      const targetU = cornerRoutine === 'spot' ? PITCH_L - 10.5 : PITCH_L - 5.6;
      const weight = i < 2 ? 0.78 : 0.45;
      w += (targetW - w) * weight;
      u += (targetU - u) * weight;
    }
    attLocal.push([u, w]);
    const [x, y] = toWorld(s, side, u, w);
    placed.push([x, y]);
    setIntent(s, a, 'box', x, y, until - s.t);
    snapTo(a, x, y);
  });

  // 防守：最强的 n 人逐个盯人（站在进攻球员更靠球门的一侧），剩下 2 人守近/远门柱
  const sign = ballW < CENTER_Y ? -1 : 1;
  const nearW = CENTER_Y + sign * 5.4;
  const farW = CENTER_Y - sign * 6.2;
  const defPlaced: [number, number][] = [];
  defs.forEach((d, i) => {
    let x = 0;
    let y = 0;
    if (i < attLocal.length) {
      const [au, aw] = attLocal[i];
      for (let t = 0; t < 12; t++) {
        const mu = clamp(au + rng.range(p.boxMarkGap * 0.75, p.boxMarkGap * 1.25), PITCH_L - 20, PITCH_L - 1.2);
        const mw = clamp(aw + rng.range(-1.1, 1.1), 4, PITCH_W - 4);
        [x, y] = toWorld(s, side, mu, mw);
        if (defPlaced.every(([dx, dy]) => Math.hypot(dx - x, dy - y) > 1.4)) break;
      }
    } else {
      // 区域防守：剩下两人分别守近门柱、远门柱
      const zoneW = i === attLocal.length ? nearW : farW;
      for (let t = 0; t < 24; t++) {
        const zu = PITCH_L - rng.range(2.5, 4.8);
        const zw = clamp(zoneW + rng.range(-1.6, 1.6), 4, PITCH_W - 4);
        [x, y] = toWorld(s, side, zu, zw);
        const okDef = defPlaced.every(([dx, dy]) => Math.hypot(dx - x, dy - y) > 1.5);
        const okAtt = placed.every(([ax, ay]) => Math.hypot(ax - x, ay - y) > 1.3);
        if (okDef && okAtt) break;
      }
    }
    defPlaced.push([x, y]);
    setIntent(s, d, 'box', x, y, until - s.t);
    snapTo(d, x, y);
  });
}

function arrangePenalty(s: MatchState, side: Side): void {
  const rng = s.rng;
  const taker = s.restart ? s.restart.taker : -1;
  for (const q of s.players) {
    if (!q.onPitch || q.role === 'GK' || q.id === taker) continue;
    // 两边都按罚球方的坐标系摆到同一个球门口
    const [x, y] = toWorld(s, side, PITCH_L - rng.range(17, 24), CENTER_Y + rng.range(-20, 20));
    setIntent(s, q, 'box', x, y, (s.restart?.at ?? s.t) - s.t + 0.3);
    snapTo(q, x, y);
  }
}

/** 直接任意球：防守方在球和球门之间 9.15m 处排三人人墙（不含门将，也不占用禁区盯人的人） */
function arrangeWall(s: MatchState, side: Side): void {
  const b = s.ball;
  const gx = attackX(s, side);
  const dx = gx - b.x;
  const dy = CENTER_Y - b.y;
  const dl = Math.hypot(dx, dy) || 1;
  const ux = dx / dl;
  const uy = dy / dl;
  // 人墙中心正对球门中心，三人沿垂直方向排开；离球门太近时退到球前 9.15m 以内
  const wallDist = Math.min(9.15, Math.max(2, dl - 1));
  const bx = b.x + ux * wallDist;
  const by = b.y + uy * wallDist;
  const px = -uy;
  const py = ux;
  const until = (s.restart ? s.restart.at : s.t) + 4;
  const wall = s.players
    .filter((q) => q.side !== side && q.onPitch && q.role !== 'GK' && q.intentKind !== 'box')
    .sort((a, c) => c.attr.defending + c.attr.strength * 0.5 - (a.attr.defending + a.attr.strength * 0.5))
    .slice(0, 3);
  wall.forEach((q, i) => {
    const off = (i - (wall.length - 1) / 2) * 0.9;
    const x = clamp(bx + px * off, 1, PITCH_L - 1);
    const y = clamp(by + py * off, 1, PITCH_W - 1);
    setIntent(s, q, 'wall', x, y, until - s.t);
    snapTo(q, x, y);
  });
}

/** 死球：设定下一次定位球 */
export function setRestart(
  s: MatchState,
  type: RestartType,
  side: Side,
  x: number,
  y: number,
  delay?: number,
): void {
  if (delay === undefined) delay = s.p.freekickPause;
  const b = s.ball;
  b.mode = 'dead';
  b.owner = -1;
  b.flight = null;
  b.vx = 0;
  b.vy = 0;
  b.vz = 0;
  b.z = 0;
  s.offsidePending = null;
  s.possSide = side;
  s.transition = undefined;
  s.counterUntil = [0, 0];
  s.lostAt = [-100, -100];
  s.lastPassFrom = s.lastPassTo = -1;
  s.lastPassT = -100;
  clearIntents(s);

  let bx = clamp(x, 0, PITCH_L);
  let by = clamp(y, 0, PITCH_W);
  let taker: Player | null = null;
  switch (type) {
    case 'kickoff':
      bx = CENTER_X;
      by = CENTER_Y;
      taker = nearestOutfield(s, side, bx, by);
      break;
    case 'throwin':
      by = clamp(by, 0.2, PITCH_W - 0.2);
      bx = clamp(bx, 1, PITCH_L - 1);
      taker = nearestOutfield(s, side, bx, by);
      break;
    case 'corner':
      bx = s.dir[side] > 0 ? PITCH_L - 0.3 : 0.3;
      by = by < CENTER_Y ? 0.3 : PITCH_W - 0.3;
      taker =
        s.players[designatedTaker(s, side, 'corner')] ??
        bestTaker(
          s,
          side,
          ['MID', 'FWD'],
          (q) => q.attr.passing + q.attr.crossing * 0.3 + (q.traits?.includes('setPiece') ? 1.5 : 0),
        ) ?? nearestOutfield(s, side, bx, by);
      s.stats[side].corners++;
      break;
    case 'goalkick': {
      const gx = ownX(s, side);
      bx = gx === 0 ? SIX_DEPTH : PITCH_L - SIX_DEPTH;
      by = by < CENTER_Y ? CENTER_Y - SIX_HALF_W : CENTER_Y + SIX_HALF_W;
      taker = gkOf(s, side) ?? nearestOutfield(s, side, bx, by);
      break;
    }
    case 'penalty': {
      const gx = attackX(s, side);
      bx = gx === 0 ? PEN_SPOT : PITCH_L - PEN_SPOT;
      by = CENTER_Y;
      taker =
        s.players[designatedTaker(s, side, 'penalty')] ??
        bestTaker(
          s,
          side,
          ['FWD', 'MID'],
          (q) =>
            q.attr.finishing +
            q.attr.composure * 0.25 +
            (q.traits?.includes('setPiece') ? 0.8 : 0),
        ) ?? nearestOutfield(s, side, bx, by);
      s.stats[side].penalties++;
      break;
    }
    case 'freekick': {
      const [u] = toLocal(s, side, bx, by);
      const designatedFk = s.players[designatedTaker(s, side, 'freekick')];
      taker =
        designatedFk ??
        (u > 62
          ? (bestTaker(
              s,
              side,
              ['MID', 'FWD'],
              (q) =>
                q.attr.passing +
                q.attr.finishing * 0.4 +
                q.attr.crossing * 0.2 +
                q.attr.composure * 0.2 +
                (q.traits?.includes('setPiece') ? 2.2 : 0),
            ) ?? nearestOutfield(s, side, bx, by))
          : nearestOutfield(s, side, bx, by));
      break;
    }
  }
  if (!taker || !taker.onPitch) taker = nearestOutfield(s, side, bx, by) ?? gkOf(s, side);
  if (!taker) {
    // 该队场上无人可用（极端红牌/伤退）：无法继续，直接结束比赛，避免死球卡死
    s.phase = 'full';
    s.done = true;
    emit(s, 'full', side, -1, `${s.teams[side].name} 无人可用，比赛结束`);
    return;
  }

  b.x = bx;
  b.y = by;
  s.restart = { type, side, x: bx, y: by, taker: taker.id, at: s.t + delay };
  s.phase = 'dead';
  // 角球、点球、前场任意球：主罚人直接站到球位，不要从球场另一头跑 5 秒
  if (type === 'corner' || type === 'penalty' || (type === 'freekick' && toLocal(s, side, bx, by)[0] > 62)) {
    snapTo(taker, bx, by);
  }
  const label: Record<RestartType, string> = {
    kickoff: '开球',
    throwin: '界外球',
    goalkick: '球门球',
    corner: '角球',
    freekick: '任意球',
    penalty: '点球',
  };
  const restartEvent = emit(s, type, side, taker.id, label[type]);
  restartEvent.attackDir = s.dir[side];
  if (type === 'penalty') {
    const keeper = gkOf(s, opp(side));
    if (keeper) {
      const gx = attackX(s, side);
      snapTo(keeper, gx, CENTER_Y);
      setIntent(s, keeper, 'wall', gx, CENTER_Y, delay);
    }
  }
  if (type === 'corner') arrangeBox(s, side, 5);
  else if (type === 'penalty') arrangePenalty(s, side);
  else if (type === 'freekick') {
    const [u, rw] = toLocal(s, side, bx, by);
    if (u > 70) arrangeBox(s, side, 3);
    const dGoal = dist(bx, by, attackX(s, side), CENTER_Y);
    if (dGoal < 30 && Math.abs(rw - CENTER_Y) < 22) arrangeWall(s, side);
  }
}

/** 球出界：判给谁、什么球 */
export function ballOut(s: MatchState): void {
  const b = s.ball;
  const last = b.lastTouchSide;
  const x = clamp(b.x, 0, PITCH_L);
  const y = clamp(b.y, 0, PITCH_W);
  if (b.y < 0 || b.y > PITCH_W) {
    setRestart(s, 'throwin', opp(last), x, y, s.p.throwinPause);
    return;
  }
  // 防守 x=0 这条底线的是哪一队
  const leftSide: Side = s.dir[0] > 0 ? 0 : 1;
  const outSide: Side = x < PITCH_L / 2 ? leftSide : opp(leftSide);
  if (last === outSide) setRestart(s, 'corner', opp(last), x, y, s.p.cornerPause);
  else setRestart(s, 'goalkick', outSide, x, y, s.p.goalkickPause);
}

/**
 * 清道夫门将在禁区外以脚触球。提前站稳可以先伸脚，身前有人时直接解围。
 * 只在球实际进入可触范围时判定一次，错失后交给正常的接球流程。
 */
export function contestSweep(s: MatchState, f: Flight): boolean {
  const chase=f.sweep;
  if (!chase || chase.result || f.shot || f.action!=='control' || f.flagged) return false;
  const g=s.players[chase.keeper], b=s.ball;
  if (!g?.onPitch || g.tacticRole!=='GKS' || g.side===s.players[f.from].side ||
      g.stun>s.t || g.noBallUntil>s.t || b.z>1.08 || inBox(b.x,b.y,ownX(s,g.side))) return false;
  const reach=dist(g.x,g.y,b.x,b.y);
  if (reach>1.13 || dist(g.x,g.y,f.x1,f.y1)>2.45) return false;
  let opponent:Player|undefined, distance=Infinity;
  for (const q of s.players) {
    if (q.side===g.side || !q.onPitch || q.stun>s.t || q.noBallUntil>s.t) continue;
    const gap=dist(q.x,q.y,b.x,b.y);
    if (gap<distance) {distance=gap;opponent=q;}
  }
  const pressure=distance<3.5;
  const setTime=clamp(s.t-(chase.arrived??s.t),0,1);
  const edge=clamp(distance-reach,-1.1,1.6);
  const reading=.012*(g.attr.anticipation-(opponent?.attr.offBall??10));
  const control=.008*(g.attr.firstTouch-10);
  const chance=clamp(.48+.14*setTime+.22*edge+reading+control-.05*b.z,.12,.98);
  if (!s.rng.chance(chance)) {
    chase.result='miss';
    return false;
  }
  if (pressure || b.z>.5) {
    chase.result='clear';
    g.st.clearances++;
    s.stats[g.side].clearances++;
    emit(s,'clearance',g.side,g.id,nm(s,g.id)+' 出击用脚解围',b.x,b.y,0,f.from);
    clearBall(s,g);
  } else {
    chase.result='won';
    intercept(s,g,f,'interception');
  }
  return true;
}

function midFlightIntercept(s: MatchState, f: Flight, prog: number): void {
  const b = s.ball;
  const side = s.players[f.from].side;
  for (const o of s.players) {
    if (o.side === side || !o.onPitch || s.t < o.stun || s.t < o.noBallUntil) continue;
    if (o.id===f.sweep?.keeper && !f.flagged) {
      if (contestSweep(s,f)) return;
      continue;
    }
    const d = dist(o.x, o.y, b.x, b.y);
    if (f.kind === 'ground') {
      if (d < 0.95 && prog > 0.12 && prog < 0.96) {
        let seen = laneContacts.get(f);
        if (!seen) {
          seen = new Set<number>();
          laneContacts.set(f, seen);
        }
        DBG.laneContactFrames++;
        if (seen.has(o.id)) {
          DBG.laneRepeatFrames++;
          // 一条传球轨迹上每名后卫只有一次争截机会，避免 10 Hz 步长反复重掷。
          continue;
        }
        seen.add(o.id);
        DBG.laneCutRolls++;
        if (
          s.rng.chance(
            s.p.laneCutBase + 0.02 * s.p.skillGain * (o.attr.defending - 10) + 0.012 * s.p.skillGain * (o.attr.anticipation - 10)
              + matchupEdge(s, o.side, (o.attr.defending + o.attr.anticipation) / 2 - 10) * 0.018,
          )
        ) {
          DBG.laneCuts++;
          intercept(s, o, f, 'interception');
          return;
        }
      }
    } else if (d < 1.1 && b.z < 2.2 && prog > 0.25 && prog < 0.92) {
      if (s.rng.chance(s.p.airCutBase)) {
        DBG.airCuts++;
        o.st.clearances++;
        s.stats[o.side].clearances++;
        emit(s, 'clearance', o.side, o.id, `${nm(s, o.id)} 解围`);
        clearBall(s, o);
        return;
      }
    }
  }
}

/** 推进球的位置；只管运动学与出界，事件交给 resolve.ts */
export function updateBall(s: MatchState): void {
  const b = s.ball;
  const p = s.p;
  if (b.mode === 'held') {
    const o = s.players[b.owner];
    const sp = Math.hypot(o.vx, o.vy);
    const k = sp > 0.5 ? 0.55 / sp : 0;
    b.x = o.x + o.vx * k;
    b.y = o.y + o.vy * k;
    b.z = 0;
    return;
  }
  if (b.mode === 'flight') {
    const f = b.flight!;
    const prog = (s.t - f.t0) / f.T;
    if (prog >= 1) {
      b.x = f.x1;
      b.y = f.y1;
      b.z = f.z1;
      onArrive(s, f);
      return;
    }
    const pos = flightPos(f, s.t);
    b.x = pos.x;
    b.y = pos.y;
    b.z = pos.z;
    b.vx = (f.x1 - f.x0) / f.T;
    b.vy = (f.y1 - f.y0) / f.T;
    if (!f.shot && f.action !== 'header' && f.action !== 'loose') midFlightIntercept(s, f, prog);
    return;
  }
  if (b.mode === 'loose') {
    b.x += b.vx * TICK;
    b.y += b.vy * TICK;
    if (b.z > 0 || b.vz > 0) {
      b.vz -= 9.81 * TICK;
      b.z += b.vz * TICK;
      if (b.z <= 0) {
        b.z = 0;
        b.vz = b.vz < -1.5 ? -b.vz * 0.35 : 0;
      }
    }
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0) {
      const ns = Math.max(0, sp - p.looseDecel * TICK);
      b.vx *= ns / sp;
      b.vy *= ns / sp;
    }
    if (outOfPlay(b.x, b.y)) {
      ballOut(s);
      return;
    }
    if (b.z < 1.3) {
      let best: Player | null = null;
      let bd = p.controlRadius;
      for (const q of s.players) {
        if (!q.onPitch || s.t < q.noBallUntil || s.t < q.stun) continue;
        const d = dist(q.x, q.y, b.x, b.y);
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
      if (best) takeBall(s, best.id);
    }
  }
}
