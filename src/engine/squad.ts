import { emit } from './events';
import { FORMATIONS, ROLE_IDX, type Slot } from './formations';
import { syncSnapshotFromPlayer } from './phases';
import { dist, toWorld } from './geom';
import { defaultRoleFields, DUTY_LABEL, effectiveRoleMods, ROLE_GROUP_INFO, ROLE_LABEL } from './roles';
import type { Duty, MatchState, Player, RoleGroupId, Side, TacticRoleId } from './types';
import { zoneCenter } from './zones';

/** 场上球员 */
export const lineupOf = (s: MatchState, side: Side): Player[] => s.players.filter((p) => p.side === side && p.onPitch);
/** 可换上的替补席（没出场、没被罚下、没伤退） */
export const benchOf = (s: MatchState, side: Side): Player[] =>
  s.players.filter((p) => p.side === side && !p.onPitch && !p.played && !p.sentOff && p.injury !== 'out');

/** 已经换下、伤退或罚下的球员，只用于界面展示 */
export const unavailableOf = (s: MatchState, side: Side): Player[] =>
  s.players.filter((p) => p.side === side && !p.onPitch && (p.played || p.sentOff || p.injury !== ''));

export const FORMATION_NAMES = Object.keys(FORMATIONS);

/** 换阵型时：同角色组就尽量保留自定义角色，否则回到该位置默认角色 */
function applyRoleForSlot(p: Player, group: RoleGroupId): void {
  const g = ROLE_GROUP_INFO[group];
  const keep =
    p.roleGroup === group &&
    !!p.tacticRole &&
    !!p.duty &&
    g.roles.includes(p.tacticRole) &&
    g.duties.includes(p.duty);
  if (!keep) {
    const d = defaultRoleFields(group);
    p.roleGroup = d.roleGroup;
    p.tacticRole = d.tacticRole;
    p.duty = d.duty;
  } else {
    p.roleGroup = group;
  }
  p.roleMods = effectiveRoleMods(p.roleGroup, p.tacticRole, p.duty, p.slotRole);
}

/**
 * 比赛中修改一名在场球员的负责区域。
 * 区域中心直接写进 slotU/slotW，formationTarget 和各类前插/防守跑位都会随之改变。
 * 门将的站位由门将逻辑接管，不允许改负责区域。
 */
export function setPlayerZone(s: MatchState, playerId: number, col: number, row: number): boolean {
  const p = s.players[playerId];
  if (!p || !p.onPitch || p.sentOff || p.role === 'GK') return false;
  // 第一次调整前记下阵型初始站位，之后可以随时恢复回去
  if (p.homeU == null || p.homeW == null) {
    p.homeU = p.slotU;
    p.homeW = p.slotW;
  }
  const [u, w] = zoneCenter(col, row);
  p.slotU = u;
  p.slotW = w;
  // 清掉当前跑位意图，让新区域立即接管
  p.intentKind = '';
  p.intentUntil = 0;
  syncSnapshotFromPlayer(s, p);
  reline(s, p.side);
  return true;
}

/**
 * 把一名球员的负责区域恢复成阵型初始站位。
 * 没记录过初始站位（从未调整过）时无需改动，直接返回 true。
 */
export function resetPlayerZone(s: MatchState, playerId: number): boolean {
  const p = s.players[playerId];
  if (!p || !p.onPitch || p.role === 'GK') return false;
  if (p.homeU == null || p.homeW == null) return true;
  p.slotU = p.homeU;
  p.slotW = p.homeW;
  p.intentKind = '';
  p.intentUntil = 0;
  syncSnapshotFromPlayer(s, p);
  reline(s, p.side);
  return true;
}

/** 把一支球队所有在场外场球员的负责区域恢复成阵型初始站位。 */
export function resetAllZones(s: MatchState, side: Side): boolean {
  for (const p of lineupOf(s, side)) {
    if (p.role === 'GK') continue;
    if (p.homeU == null || p.homeW == null) continue;
    p.slotU = p.homeU;
    p.slotW = p.homeW;
    p.intentKind = '';
    p.intentUntil = 0;
    syncSnapshotFromPlayer(s, p);
  }
  reline(s, side);
  return true;
}

/** 比赛中修改一名在场球员的角色/职责（不占换人名额） */
export function setTacticRole(
  s: MatchState,
  playerId: number,
  role: TacticRoleId,
  duty: Duty,
): boolean {
  const p = s.players[playerId];
  if (!p || !p.onPitch || !p.roleGroup) return false;
  const g = ROLE_GROUP_INFO[p.roleGroup];
  if (!g.roles.includes(role) || !g.duties.includes(duty)) return false;
  p.tacticRole = role;
  p.duty = duty;
  p.roleMods = effectiveRoleMods(p.roleGroup, role, duty, p.slotRole);
  syncSnapshotFromPlayer(s, p);
  emit(
    s,
    'tactic',
    p.side,
    p.id,
    `${p.name} 角色改为 ${ROLE_LABEL[role]}（${DUTY_LABEL[duty]}）`,
  );
  return true;
}

function reline(s: MatchState, side: Side): void {
  const sums = [0, 0, 0, 0];
  const cnt = [0, 0, 0, 0];
  for (const p of lineupOf(s, side)) {
    const i = ROLE_IDX[p.slotRole];
    sums[i] += p.slotU;
    cnt[i]++;
  }
  s.lineU[side] = sums.map((v, i) => (cnt[i] ? v / cnt[i] : 0));
}

/**
 * 比赛中换阵型：把场上 11 人重新分配到新阵型的 11 个槽位。
 * 门将位只给门将；其余槽位按「位置对口 + 离得近」贪心分配。
 */
export function setFormation(s: MatchState, side: Side, name: string, reduced = false): boolean {
  const slots = FORMATIONS[name];
  if (!slots) return false;
  if (s.formation[side] === name && !reduced) return true;
  const active = lineupOf(s, side);
  if (!active.some(p => p.role === 'GK') || (!reduced && active.length !== 11)) return false;
  // 双阵型：若当前处于无球相位，先还原持球镜像，换阵操作始终针对持球阵型
  if (s.slotPhase[side] === 1 && Object.keys(s.onSlots[side]).length) {
    for (const p of s.players) {
      if (p.side !== side || !p.onPitch) continue;
      const snap = s.onSlots[side][p.id];
      if (snap) {
        p.slotU = snap.slotU; p.slotW = snap.slotW; p.homeU = snap.homeU; p.homeW = snap.homeW;
        p.slotRole = snap.slotRole ?? p.slotRole; p.roleGroup = snap.roleGroup;
        p.tacticRole = snap.tacticRole; p.duty = snap.duty; p.roleMods = { ...snap.roleMods };
      }
    }
    s.slotPhase[side] = 0;
  }
  const lineup = lineupOf(s, side);
  const gk = lineup.find((p) => p.role === 'GK');
  if (!gk) return false; // 门将已被罚下，不让把外场球员塞进门将位
  const rest = lineup.filter((p) => p !== gk);
  const outSlots = slots.filter((sl) => sl.role !== 'GK');
  if (reduced) {
    // 少人时优先保留四后卫和中场屏障，第一位缺员由前锋线承担。
    while (outSlots.length > rest.length) {
      const priority = ['ST','AM','WIDE','CM','WB','FB','DM','CB'];
      const group = priority.find(g => outSlots.some(sl => sl.group === g && (g !== 'ST' || outSlots.filter(x => x.group === g).length > 1)));
      const index = outSlots.findIndex(sl => sl.group === group);
      outSlots.splice(index < 0 ? outSlots.length - 1 : index,1);
    }
    if (outSlots.filter(sl => sl.group === 'ST').length === 1) {
      const st = outSlots.findIndex(sl => sl.group === 'ST');
      outSlots[st] = { ...outSlots[st], w: 34 };
    }
  }
  if (rest.length !== outSlots.length) return false; // 有球员被罚下，槽位数对不上

  const used = new Set<number>();
  const assign = new Map<number, Slot>();
  const order = [...outSlots].sort((a, b) => ROLE_IDX[a.role] - ROLE_IDX[b.role] || a.u - b.u);
  for (const sl of order) {
    const [wx, wy] = toWorld(s, side, sl.u, sl.w);
    let best = -1;
    let bv = -1e9;
    for (const p of rest) {
      if (used.has(p.id)) continue;
      const v =
        -3 * Math.abs(ROLE_IDX[p.role] - ROLE_IDX[sl.role]) -
        0.04 * dist(p.x, p.y, wx, wy) +
        (p.slotRole === sl.role ? 0.5 : 0);
      if (v > bv) {
        bv = v;
        best = p.id;
      }
    }
    if (best < 0) return false;
    used.add(best);
    assign.set(best, sl);
  }
  for (const p of rest) {
    const sl = assign.get(p.id)!;
    p.slotRole = sl.role;
    p.slotU = sl.u;
    p.slotW = sl.w;
    p.homeU = sl.u;
    p.homeW = sl.w;
    applyRoleForSlot(p, sl.group);
  }
  const gkSlot = slots.find((sl) => sl.role === 'GK')!;
  gk.slotRole = 'GK';
  gk.slotU = gkSlot.u;
  gk.slotW = gkSlot.w;
  gk.homeU = gkSlot.u;
  gk.homeW = gkSlot.w;
  applyRoleForSlot(gk, gkSlot.group);
  const shape = reduced ? ['DEF','MID','FWD'].map(role => outSlots.filter(x=>x.role===role).length).join('-') : name;
  s.formation[side] = shape;
  reline(s, side);
  // 双阵型：换持球阵型后刷新持球快照（此时球员已摆成新持球阵型）
  if (s.formationOff[side] && Object.keys(s.onSlots[side]).length) {
    for (const p of s.players) {
      if (p.side === side && p.onPitch) {
        s.onSlots[side][p.id] = {
          slotU: p.slotU, slotW: p.slotW, homeU: p.homeU, homeW: p.homeW,
          slotRole: p.slotRole, roleGroup: p.roleGroup, tacticRole: p.tacticRole,
          duty: p.duty, roleMods: { ...p.roleMods },
        };
      }
    }
  }
  emit(s, 'tactic', side, -1, `${s.teams[side].name} 变阵 ${shape}`);
  return true;
}

/** 两名场上球员互换位置 */
export function swapPositions(s: MatchState, aId: number, bId: number): boolean {
  const a = s.players[aId];
  const b = s.players[bId];
  if (!a || !b || a.side !== b.side || !a.onPitch || !b.onPitch) return false;
  if (a.role === 'GK' || b.role === 'GK') return false;
  const t = {
    r: a.slotRole,
    u: a.slotU,
    w: a.slotW,
    hu: a.homeU,
    hw: a.homeW,
    g: a.roleGroup,
    tr: a.tacticRole,
    d: a.duty,
    rm: a.roleMods,
  };
  a.slotRole = b.slotRole;
  a.slotU = b.slotU;
  a.slotW = b.slotW;
  a.homeU = b.homeU;
  a.homeW = b.homeW;
  a.roleGroup = b.roleGroup;
  a.tacticRole = b.tacticRole;
  a.duty = b.duty;
  a.roleMods = b.roleMods;
  b.slotRole = t.r;
  b.slotU = t.u;
  b.slotW = t.w;
  b.homeU = t.hu;
  b.homeW = t.hw;
  b.roleGroup = t.g;
  b.tacticRole = t.tr;
  b.duty = t.d;
  b.roleMods = t.rm;
  syncSnapshotFromPlayer(s, a);
  syncSnapshotFromPlayer(s, b);
  reline(s, a.side);
  emit(s, 'tactic', a.side, -1, `${a.name} 与 ${b.name} 换位`);
  return true;
}
