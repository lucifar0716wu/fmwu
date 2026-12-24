import { CENTER_Y, PITCH_L, PITCH_W, TICK } from './consts';
import { DBG } from './debug';
import { ROLE_IDX } from './formations';
import { clamp, dist, inBox, opp, ownX, toLocal, toWorld } from './geom';
import { offsideLineU } from './actions';
import { setIntent } from './ball';
import { tacMods, type TacMods } from './tactics';
import type { MatchState, Player, Side } from './types';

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

/** 门将是否该出击：无主球靠近球门，或对方传入禁区的球在可及范围内 */
function gkShouldSweep(s: MatchState, pl: Player): boolean {
  const b = s.ball;
  if (b.mode === 'loose') return dist(b.x, b.y, pl.x, pl.y) < 16;
  if (b.mode !== 'flight' || !b.flight || b.flight.shot || b.flight.action !== 'control') return false;
  const f = b.flight;
  const gxo = ownX(s, pl.side);
  const from = s.players[f.from];
  if (!from || from.side === pl.side) return false;
  if (Math.abs(f.y1 - CENTER_Y) > 14 || !inBox(f.x1, f.y1, gxo)) return false;
  const reach = (14 + 0.45 * pl.attr.anticipation + 0.2 * pl.attr.pace) * (1 + clamp(pl.roleMods.sweep, 0, 0.6));
  return dist(f.x1, f.y1, gxo, CENTER_Y) < reach;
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
  const minU = Math.min(minUFor(ri, bu), baseU);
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
      const depth = support < 0 ? -8 : 5;
      u = Math.min(line - 1, clamp(0.32 * u + 0.68 * (bu + depth), minU, maxU));
      w = clamp(0.28 * w + 0.72 * (bw + Math.sign(support) * 10), 4, PITCH_W - 4);
    }
    if (pl.roleGroup === 'ST' && bu > 35) {
      u = Math.min(line - 0.45, u + 3 + 0.2 * (pl.attr.offBall - 10));
      // 双前锋一人牵制、一人侧接，给弧顶和肋部留下传球线。
      if (Math.abs(pl.slotW - CENTER_Y) > 5 && (pl.slotW - CENTER_Y) * (bw - CENTER_Y) > 0) u -= 3;
      w += (CENTER_Y - w) * 0.34;
    }
    if (pl.roleGroup === 'WIDE' && bu > 55) {
      const cut = pl.tacticRole === 'IF' || pl.traits?.includes('cutInside');
      const far = (bw - CENTER_Y) * (pl.slotW - CENTER_Y) < 0;
      w += (CENTER_Y - w) * clamp((bu - 55) / 30, 0, 1) * (cut ? 0.62 : far ? 0.46 : 0.24);
    }
    return toWorld(s, side, u, w);
  }
  const lost = s.t - s.lostAt[side];
  if (lost >= 4 && lost < 10) u -= 3 * (10 - lost) / 6;
  if (ri === 1) {
    const depth = clamp(32 + (bu - 52.5) * 0.44 - tm.drop + (s.tactics[side].defLineBehavior - 0.5) * 5, 5, 53);
    u += (depth + offset - u) * clamp(tm.lineCompactK, 0, 1);
  }
  if (pl.roleGroup === 'DM' && bu < 46) {
    u = Math.min(u, 17 + bu * 0.27 + offset);
    w += (CENTER_Y + 0.24 * (bw - CENTER_Y) - w) * 0.48;
  }

  // —— 无球防守：盯住进入我方半场的最近对手，站到他和球门之间 ——
  let mu = u;
  let mw = w;
  let best = p.markDist;
  for (const o of s.players) {
    if (o.side === side || !o.onPitch || o.role === 'GK') continue;
    const [ou, ow] = toLocal(s, side, o.x, o.y);
    if (ou > 55 || b.owner === o.id) continue;
    const d = Math.hypot(ou - u, ow - w);
    if (d < best) {
      best = d;
      mu = ou - 1.2;
      mw = ow;
    }
  }
  if (best < p.markDist) {
    mu = clamp(u + (mu - u) * p.markPull, minU, MAX_U[ri]);
    mw = clamp(w + (mw - w) * p.markPull, 3, PITCH_W - 3);
  }

  // —— 更精确的站位：弱侧内收 / 防线联动 / 中卫互补位 ——
  // 弱侧内收：球在一侧时，弱侧边路球员（边后卫、边前卫、边锋）向中路收，保护肋部空当。
  if (p.weakSideTuck > 0 && Math.abs(pl.slotW - CENTER_Y) > 10) {
    const ballLeft = bw < CENTER_Y;
    const onWeakSide = ballLeft ? pl.slotW > CENTER_Y : pl.slotW < CENTER_Y;
    if (onWeakSide) mw += ballLeft ? -p.weakSideTuck : p.weakSideTuck;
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
    if (partnerOff > 0) {
      mw += (CENTER_Y - mw) * p.cbCoverK * partnerOff;
      mu -= p.cbCoverK * partnerOff * 2;
    }
  }
  if (!attacking && p.weakSideTuck > 0 && Math.abs(pl.slotW-CENTER_Y)>10) {
    const left=bw<CENTER_Y, weak=left?pl.slotW>CENTER_Y:pl.slotW<CENTER_Y;
    if (weak) mw += (left?-1:1)*p.weakSideTuck*0.55;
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
  const want = Math.min(max, d * p.arriveGain);
  const wx = d > 1e-6 ? (dx / d) * want : 0;
  const wy = d > 1e-6 ? (dy / d) * want : 0;
  let ax = wx - pl.vx;
  let ay = wy - pl.vy;
  const al = Math.hypot(ax, ay);
  const maxDv = p.accel * TICK;
  if (al > maxDv) {
    ax *= maxDv / al;
    ay *= maxDv / al;
  }
  pl.vx += ax;
  pl.vy += ay;
  pl.x = clamp(pl.x + pl.vx * TICK, -1.5, PITCH_L + 1.5);
  pl.y = clamp(pl.y + pl.vy * TICK, -1.5, PITCH_W + 1.5);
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
  let left = -1;
  let right = -1;
  if (live && b.mode === 'held') {
    let l = Infinity, r = Infinity;
    const side = s.possSide;
    const [bu,bw] = toLocal(s,side,b.x,b.y);
    for (const q of s.players) {
      if (!q.onPitch || q.side !== side || q.id === b.owner || q.intentKind || q.role === 'GK' || q.roleGroup === 'CB') continue;
      const [u,w] = toLocal(s,side,q.x,q.y);
      const merit = dist(u,w,bu + (w < bw ? -8 : 5),bw + (w < bw ? -10 : 10)) - q.attr.offBall * 0.18;
      if (merit > 22) continue;
      if (w < bw && merit < l) { l = merit; left = q.id; }
      if (w >= bw && merit < r) { r = merit; right = q.id; }
    }
  }
  if (live && b.mode !== 'dead') {
    const def = opp(s.possSide);
    const ownerIsGK = b.mode === 'held' && s.players[b.owner].role === 'GK';
    if (!ownerIsGK) {
      const tx = b.mode === 'flight' && b.flight ? b.flight.x1 : b.x;
      const local = toLocal(s, def, tx, b.y)[0];
      const counterPress = s.t - s.lostAt[def] < 4;
      const press = mods[def].pressing;
      const engage = p.engageDist * (0.45 + 1.1 * press) * (counterPress ? mods[def].engageK : 1);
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

  const lines: [number, number] = [offsideLineU(s, 0), offsideLineU(s, 1)];

  // —— 进攻方无球前插 / 套上 / 后插上 / 反击 ——
  if (live && b.mode === 'held') {
    const att = s.possSide;
    const [bu, bw] = toLocal(s, att, b.x, b.y);
    const line = lines[att];
    const counter = s.t < s.counterUntil[att];
    let activeRuns = 0;
    for (const pl of s.players) {
      if (pl.id === b.owner || pl.side !== att || !pl.onPitch) continue;
      if (pl.intentKind === 'run' || pl.intentKind === 'third' || pl.intentKind === 'far') activeRuns++;
    }
    const MAX_RUNS = 4;

    // 前锋/中场：插防线身后；反击时从更深的位置启动、概率更高
    if (bu > 45 || counter) {
      for (const pl of s.players) {
        if (pl.id === b.owner || pl.side !== att || !pl.onPitch || pl.slotRole === 'GK' || pl.slotRole === 'DEF') continue;
        if (pl.intentKind !== '') continue;
        if (!rng.chance(p.runRate * (counter ? p.counterRunK * mods[att].counterRunK : 1) * offBallK(pl) * roleRunK(pl, pl.roleMods.runForward))) continue;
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

    // 边后卫：同侧进攻时套边上压
    if (bu > 45 || counter) {
      for (const pl of s.players) {
        if (pl.id === b.owner || pl.side !== att || !pl.onPitch || pl.slotRole !== 'DEF') continue;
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
        setIntent(s, pl, 'run', wx, wy, counter ? 3 : 2.4);
        DBG.runWide++;
      }
    }

    // 中场：球到前场边路时后插上抢点
    if ((bu > 70 && (bw < 24 || bw > 44)) || counter) {
      for (const pl of s.players) {
        if (pl.id === b.owner || pl.side !== att || !pl.onPitch || pl.slotRole !== 'MID') continue;
        const central = Math.abs(pl.slotW - CENTER_Y) < 13;
        if (!central || pl.intentKind !== '') continue;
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

    // 中锋回撤接应：球在后场/中场、且身前没有可接球的空当时，回撤到球前方
    for (const pl of s.players) {
      if (pl.id === b.owner || pl.side !== att || !pl.onPitch || pl.slotRole !== 'FWD') continue;
      if (bu > 62 || counter) continue;
      if (pl.intentKind !== '') continue;
      if (!rng.chance(p.dropRate * offBallK(pl) * roleRunK(pl, pl.roleMods.dropRun) * (pl.traits?.includes('targetMan') ? 2.2 : 1))) continue;
      const [pu, pw] = toLocal(s, att, pl.x, pl.y);
      if (pu < bu) continue;
      const dropU = clamp(Math.max(bu + rng.range(7, 12), Math.min(pu, bu + 14)), 28, PITCH_L - 20);
      const [wx, wy] = toWorld(s, att, dropU, clamp(pw + rng.range(-4, 4), 8, PITCH_W - 8));
      setIntent(s, pl, 'drop', wx, wy, 2.2);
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
        if (!rng.chance(p.runFarRate * offBallK(pl) * roleRunK(pl, pl.roleMods.runFar))) continue;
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
      [tx, ty] = formationTarget(s, pl, lines[pl.side], mods[pl.side], pl.id === left ? -1 : pl.id === right ? 1 : 0);
      if (pl.isPresser) {
        const gxo = ownX(s, pl.side);
        if (b.mode === 'flight' && b.flight) {
          tx = b.flight.x1;
          ty = b.flight.y1;
        } else {
          const ux = gxo - b.x;
          const uy = CENTER_Y - b.y;
          const ul = Math.hypot(ux, uy) || 1;
          tx = b.x + (ux / ul) * 0.6;
          ty = b.y + (uy / ul) * 0.6;
          // 压迫陷阱：赶边(trapSide<0)时逼抢者偏向中路一侧封堵内切线路，把持球人往边线赶；
          // 赶中(trapSide>0)时偏向边线一侧，把持球人往中路赶。偏移沿"球→中路"方向。
          const trap = mods[pl.side].trapSide;
          if (trap !== 0) {
            const toCenter = CENTER_Y - b.y;
            const sideSign = Math.sign(toCenter) || 1;
            ty += -sideSign * trap * 2.2;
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
