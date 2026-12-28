import { emit } from './events';
import { pruneOppositionInstructions } from './instructions';
import type { MatchState } from './types';

/**
 * 换人：onId 顶替 offId 的位置。
 * 换下过的球员（played=true）不能再被换上；伤退的球员也不能再上场。
 * 名额用完、位置不合法或球员状态不合法时返回 false。
 */
export function substitute(s: MatchState, offId: number, onId: number, reason = ''): boolean {
  const off = s.players[offId];
  const on = s.players[onId];
  if (!off || !on || s.done || off.side !== on.side || (!off.onPitch && !off.needsReplacement) || on.onPitch) return false;
  if (off.sentOff || on.sentOff || on.played) return false;
  if (on.injury === 'out') return false;
  // 门将只能换门将
  if ((off.role === 'GK') !== (on.role === 'GK')) return false;
  if (s.subsUsed[off.side] >= s.maxSubs) return false;

  off.onPitch = false;
  off.needsReplacement = false;
  if (off.injury === 'knock') {
    off.injury = '';
    off.knockUntil = 0;
  }
  on.onPitch = true;
  on.played = true;
  on.knockUntil = 0;
  // 角色属于阵型槽位，替补上场继承被换下球员的位置角色
  on.roleGroup = off.roleGroup;
  on.tacticRole = off.tacticRole;
  on.duty = off.duty;
  on.roleMods = off.roleMods;
  on.x = off.x;
  on.y = off.y;
  on.tx = off.x;
  on.ty = off.y;
  on.vx = 0;
  on.vy = 0;
  on.slotRole = off.slotRole;
  on.slotU = off.slotU;
  on.slotW = off.slotW;
  on.homeU = off.homeU;
  on.homeW = off.homeW;
  on.stamina = 1;
  on.intentKind = '';
  on.intentUntil = 0;
  on.stun = 0;
  on.noBallUntil = 0;
  on.tackleReady = 0;
  // 双阵型：把被换下球员的持球/无球快照都转移给替补，保证换人后相位镜像仍正确
  for (const slots of [s.onSlots[off.side], s.offSlots[off.side]]) {
    if (slots[offId]) {
      slots[onId] = { ...slots[offId], roleMods: { ...slots[offId].roleMods } };
      delete slots[offId];
    }
  }
  if (s.ball.owner === offId) s.ball.owner = onId;
  // 死球期换掉主罚人时，把待执行定位球的主罚人也改为替补
  if (s.restart && s.restart.taker === offId) s.restart.taker = onId;
  // 针对性指令属于被换下球员的防守任务：换人后不自动转嫁给替补
  if (s.opposition[off.side][offId]) delete s.opposition[off.side][offId];
  pruneOppositionInstructions(s);
  s.subsUsed[off.side]++;
  emit(s, 'sub', on.side, on.id, `${on.name} 换下 ${off.name}${reason ? `（${reason}）` : ''}`, on.x, on.y, 0, off.id);
  return true;
}
