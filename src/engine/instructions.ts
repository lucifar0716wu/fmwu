import { emit } from './events';
import type { MatchState, OppositionInstruction, SetPieceKind, SetPieceSettings, Side } from './types';

/**
 * 针对性防守指令与定位球设置：只作用于比赛引擎，不触碰转会、联赛或赛季。
 * 不消耗随机数，所有修改直接落在可序列化的 MatchState 字段上。
 */

export interface InstructionPatch {
  tightMark?: boolean;
  tackleHard?: boolean;
  showOutside?: boolean;
}

/**
 * 设置（或部分更新）一名本方防守球员针对对方某名进攻球员的指令。
 * 一名防守球员同时只针对一个目标；把三个开关全部关掉即清除该球员的针对性指令。
 */
export function setOppositionInstruction(
  s: MatchState,
  side: Side,
  defenderId: number,
  targetId: number,
  patch: InstructionPatch = {},
): boolean {
  const d = s.players[defenderId];
  if (!d || d.side !== side || !d.onPitch || d.sentOff || d.role === 'GK') return false;
  const prev = s.opposition[side][defenderId];
  const nextTarget = targetId >= 0 ? targetId : prev ? prev.targetId : -1;
  if (nextTarget < 0) {
    delete s.opposition[side][defenderId];
    return true;
  }
  const t = s.players[nextTarget];
  if (!t || t.side === side || !t.onPitch || t.sentOff) return false;
  const merged: OppositionInstruction = {
    defenderId,
    targetId: nextTarget,
    tightMark: patch.tightMark ?? prev?.tightMark ?? false,
    tackleHard: patch.tackleHard ?? prev?.tackleHard ?? false,
    showOutside: patch.showOutside ?? prev?.showOutside ?? false,
  };
  if (!merged.tightMark && !merged.tackleHard && !merged.showOutside) {
    delete s.opposition[side][defenderId];
    d.instructionTargetId = -1;
    return true;
  }
  s.opposition[side][defenderId] = merged;
  emit(
    s,
    'tactic',
    side,
    defenderId,
    `${d.name} 针对性盯防 ${t.name}${merged.tightMark ? '·贴身' : ''}${merged.tackleHard ? '·凶狠抢断' : ''}${merged.showOutside ? '·逼向外线' : ''}`,
  );
  return true;
}

/** 清除某名防守球员的指令；defenderId<0 时清空全队指令 */
export function clearOppositionInstructions(s: MatchState, side: Side, defenderId = -1): void {
  if (defenderId < 0) {
    s.opposition[side] = {};
    for (const p of s.players) if (p.side === side) p.instructionTargetId = -1;
  } else {
    delete s.opposition[side][defenderId];
    if (s.players[defenderId]) s.players[defenderId].instructionTargetId = -1;
  }
}

export function instructionForDefender(s: MatchState, side: Side, defenderId: number): OppositionInstruction | undefined {
  return s.opposition[side][defenderId];
}

/** 设置指定主罚人（playerId=-1 恢复按属性自动选人） */
export function setSetPieceTaker(s: MatchState, side: Side, kind: SetPieceKind, playerId: number): boolean {
  if (playerId >= 0) {
    const p = s.players[playerId];
    if (!p || p.side !== side || !p.onPitch || p.sentOff) return false;
  }
  const key = kind === 'penalty' ? 'penaltyTaker' : kind === 'corner' ? 'cornerTaker' : 'freekickTaker';
  s.setPieces[side][key] = playerId;
  if (playerId >= 0) {
    const p = s.players[playerId];
    emit(s, 'tactic', side, playerId, `指定 ${p.name} 主罚${kind === 'penalty' ? '点球' : kind === 'corner' ? '角球' : '任意球'}`);
  }
  return true;
}

export function setSetPieceRoutine(
  s: MatchState,
  side: Side,
  patch: Partial<Pick<SetPieceSettings, 'cornerRoutine'>>,
): void {
  const allowed = ['balanced', 'near', 'far', 'spot', 'short'] as const;
  if (patch.cornerRoutine && allowed.includes(patch.cornerRoutine)) {
    s.setPieces[side].cornerRoutine = patch.cornerRoutine;
  }
}

/** 指定主罚人仍合法可用时返回其 id，否则返回 -1（自动选人兜底） */
export function designatedTaker(s: MatchState, side: Side, kind: SetPieceKind): number {
  const key = kind === 'penalty' ? 'penaltyTaker' : kind === 'corner' ? 'cornerTaker' : 'freekickTaker';
  const id = s.setPieces[side][key];
  if (id < 0) return -1;
  const p = s.players[id];
  if (!p || !p.onPitch || p.sentOff || s.t < p.stun) return -1;
  if (kind !== 'penalty' && p.role === 'GK') return -1;
  return id;
}

/** 换人、红牌或伤退后清理失效的针对性指令，避免悬挂 id */
export function pruneOppositionInstructions(s: MatchState): void {
  for (const side of [0, 1] as const) {
    const map = s.opposition[side];
    for (const k of Object.keys(map)) {
      const inst = map[+k];
      const d = s.players[inst.defenderId];
      const t = s.players[inst.targetId];
      if (!d || !t || !d.onPitch || d.sentOff || !t.onPitch || t.sentOff) delete map[+k];
    }
    for (const p of s.players) {
      if (p.side !== side) continue;
      p.instructionTargetId = map[p.id]?.targetId ?? -1;
    }
  }
}
