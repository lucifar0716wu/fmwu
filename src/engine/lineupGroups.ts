import type { Role, RoleGroupId } from './types';

/**
 * 把球员拖到 5×5 格子后，按格子所在区域推断位置组。
 * 未拖动时保持阵型槽位原本的角色组。
 */
export function roleGroupForZone(
  slotRole: Role,
  defaultGroup: RoleGroupId,
  zone: { col: number; row: number } | null | undefined,
): RoleGroupId {
  if (!zone) return defaultGroup;
  if (slotRole === 'GK') return 'GK';
  const { col, row } = zone;
  if (col <= 1) return row === 0 || row === 4 ? 'FB' : 'CB';
  if (col === 2) return row === 0 || row === 4 ? 'WIDE' : 'CM';
  if (col === 3) return row === 2 ? 'AM' : (row === 0 || row === 4 ? 'WIDE' : 'AM');
  // 最前线中间三格都算前锋：中路是单箭头，左右两格可以组成双前锋；最外侧两格仍是边锋。
  return row === 0 || row === 4 ? 'WIDE' : 'ST';
}
