/**
 * 持球/无球双阵型：相位切换引擎。
 *
 * 设计：球员实例上的 slotU/slotW/slotRole/roleGroup/tacticRole/duty/roleMods
 * 始终是「当前生效相位」的镜像（引擎其它模块照旧读取，无需改动）。
 * 配置双阵型时，把持球配置与无球配置各存一份快照；比赛进行中球权变化时，
 * 把对应快照镜像回球员实例。未配置无球阵型时本模块完全不介入，行为零变化。
 */
import { emit } from './events';
import { FORMATIONS, ROLE_IDX, type Slot } from './formations';
import { dist, toWorld } from './geom';
import { defaultRoleFields, effectiveRoleMods } from './roles';
import type { MatchState, Player, Side, SlotSnapshot } from './types';

export function snapshotPlayer(p: Player): SlotSnapshot {
  return {
    slotU: p.slotU,
    slotW: p.slotW,
    homeU: p.homeU,
    homeW: p.homeW,
    slotRole: p.slotRole,
    roleGroup: p.roleGroup,
    tacticRole: p.tacticRole,
    duty: p.duty,
    roleMods: { ...p.roleMods },
  };
}

function applySnapshot(p: Player, snap: SlotSnapshot): void {
  p.slotU = snap.slotU;
  p.slotW = snap.slotW;
  p.homeU = snap.homeU;
  p.homeW = snap.homeW;
  p.slotRole = snap.slotRole ?? p.slotRole;
  p.roleGroup = snap.roleGroup;
  p.tacticRole = snap.tacticRole;
  p.duty = snap.duty;
  p.roleMods = { ...snap.roleMods };
  // 清掉旧相位的跑位意图，让新站位立即接管
  p.intentKind = '';
  p.intentUntil = 0;
}

/** 当前在某相位下是否配置了双阵型 */
export function hasDualFormation(s: MatchState, side: Side): boolean {
  return !!s.formationOff[side] && Object.keys(s.offSlots[side]).length > 0;
}

/**
 * 把一名球员当前的镜像字段同步回「当前相位」的快照。
 * 所有会改球员 slotU/slotW/roleGroup/tacticRole/duty 的操作在改完后都要调用，
 * 否则下一次相位切换会用旧快照覆盖，玩家的修改丢失。
 * 未配置双阵型时是空操作。
 */
export function syncSnapshotFromPlayer(s: MatchState, p: Player): void {
  const side = p.side;
  if (!hasDualFormation(s, side)) return;
  const slots = s.slotPhase[side] === 1 ? s.offSlots[side] : s.onSlots[side];
  slots[p.id] = snapshotPlayer(p);
}

/** 目标相位：持球方用 0(on)，无球方用 1(off) */
function desiredPhase(s: MatchState, side: Side): number {
  return hasDualFormation(s, side) && s.possSide !== side ? 1 : 0;
}

/**
 * 按指定阵型给场上 11 人重新贪心分配槽位，返回 player id → 快照。
 * 不改动球员实例当前字段（与 setFormation 的分配口径一致）。
 */
function buildSnapshots(s: MatchState, side: Side, name: string): Record<number, SlotSnapshot> | null {
  const slots = FORMATIONS[name];
  if (!slots) return null;
  const lineup = s.players.filter((p) => p.side === side && p.onPitch);
  const gk = lineup.find((p) => p.role === 'GK');
  if (!gk) return null;
  const rest = lineup.filter((p) => p !== gk);
  const outSlots = slots.filter((sl) => sl.role !== 'GK');
  if (rest.length !== outSlots.length) return null;

  const result: Record<number, SlotSnapshot> = {};
  const used = new Set<number>();
  const order = [...outSlots].sort((a, b) => ROLE_IDX[a.role] - ROLE_IDX[b.role] || a.u - b.u);
  const assigned = new Map<number, Slot>();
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
      if (v > bv) { bv = v; best = p.id; }
    }
    if (best < 0) return null;
    used.add(best);
    assigned.set(best, sl);
  }
  for (const p of rest) {
    const sl = assigned.get(p.id)!;
    result[p.id] = slotSnapshotFor(p, sl);
  }
  const gkSlot = slots.find((sl) => sl.role === 'GK')!;
  result[gk.id] = slotSnapshotFor(gk, gkSlot);
  return result;
}

/** 用槽位配置生成一名球员的快照（保留其角色/职责，若与槽位角色组不符则回退默认） */
function slotSnapshotFor(p: Player, sl: Slot): SlotSnapshot {
  const g = sl.group;
  const sameGroup = p.roleGroup === g && !!p.tacticRole && !!p.duty;
  const roleGroup = sameGroup ? p.roleGroup! : g;
  const tacticRole = sameGroup ? p.tacticRole! : defaultRoleFields(g).tacticRole;
  const duty = sameGroup ? p.duty! : defaultRoleFields(g).duty;
  return {
    slotU: sl.u,
    slotW: sl.w,
    homeU: sl.u,
    homeW: sl.w,
    slotRole: sl.role,
    roleGroup,
    tacticRole,
    duty,
    roleMods: effectiveRoleMods(roleGroup, tacticRole, duty, sl.role),
  };
}

/**
 * 配置双阵型：持球阵型沿用当前，无球阵型按 offName 生成。
 * offName 为空表示取消双阵型（清除快照，回到单阵型行为）。
 */
/** 把某队所有在场球员镜像到指定相位的快照；返回实际镜像的人数 */
function applyPhase(s: MatchState, side: Side, phase: number): number {
  const src = phase === 0 ? s.onSlots[side] : s.offSlots[side];
  let n = 0;
  for (const p of s.players) {
    if (p.side !== side || !p.onPitch) continue;
    const snap = src[p.id];
    if (snap) { applySnapshot(p, snap); n++; }
  }
  return n;
}

/** 快照是否覆盖了当前所有在场球员 */
function snapshotsComplete(s: MatchState, side: Side): boolean {
  let onPitch = 0;
  for (const p of s.players) if (p.side === side && p.onPitch) onPitch++;
  return Object.keys(s.onSlots[side]).length >= onPitch && Object.keys(s.offSlots[side]).length >= onPitch;
}

export function setDualFormation(s: MatchState, side: Side, offName: string): boolean {
  if (!offName) {
    // 取消前必须先把持球镜像还原到球员，否则球员永久停留在无球阵型
    if (s.slotPhase[side] === 1 && Object.keys(s.onSlots[side]).length) applyPhase(s, side, 0);
    s.formationOff[side] = '';
    s.onSlots[side] = {};
    s.offSlots[side] = {};
    s.slotPhase[side] = 0;
    s.cut = true;
    emit(s, 'tactic', side, -1, `${s.teams[side].name} 取消双阵型`);
    return true;
  }
  const off = buildSnapshots(s, side, offName);
  if (!off) return false;
  // 持球快照 = 当前场上配置；若当前正处于无球相位，先把持球镜像还原再取快照
  if (s.slotPhase[side] === 1 && Object.keys(s.onSlots[side]).length) applyPhase(s, side, 0);
  const on: Record<number, SlotSnapshot> = {};
  for (const p of s.players) {
    if (p.side === side && p.onPitch) on[p.id] = snapshotPlayer(p);
  }
  s.formationOff[side] = offName;
  s.onSlots[side] = on;
  s.offSlots[side] = off;
  // 立即应用到当前球权对应的相位，避免"刚设完下一 tick 又跳变"
  const want = desiredPhase(s, side);
  if (want === 1) applyPhase(s, side, 1);
  s.slotPhase[side] = want;
  s.cut = true;
  emit(s, 'tactic', side, -1, `${s.teams[side].name} 无球阵型 ${offName}`);
  return true;
}

/**
 * 每 tick 同步相位：仅在目标相位与当前相位不同时镜像切换。
 * 未配置双阵型或快照不完整时跳过，避免状态机与实际镜像不一致。
 */
export function syncPhase(s: MatchState): void {
  for (const side of [0, 1] as Side[]) {
    if (!hasDualFormation(s, side) || !snapshotsComplete(s, side)) continue;
    const want = desiredPhase(s, side);
    if (want === s.slotPhase[side]) continue;
    const n = applyPhase(s, side, want);
    // 只有全部在场球员都镜像成功才提交相位，否则维持旧相位
    let onPitch = 0;
    for (const p of s.players) if (p.side === side && p.onPitch) onPitch++;
    if (n === onPitch) {
      s.slotPhase[side] = want;
      s.cut = true; // 让渲染层瞬移，避免球员从旧站位滑向新站位
    }
  }
}
