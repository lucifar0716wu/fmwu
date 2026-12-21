import type { Role, RoleGroupId } from './types';
import { zoneCenter } from './zones';

export interface Slot {
  role: Role;
  /** 该位置的角色组：决定可选角色和默认职责 */
  group: RoleGroupId;
  /** 进攻方向坐标：u 自家球门→对方球门，w 0..68；默认对齐到 5×5 负责区域中心 */
  u: number;
  w: number;
}

export const ROLE_IDX: Record<Role, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

/**
 * 5×5 负责区域中心（行=纵列 col 由后到前，路=横行 row 由上到下）。
 * 所有阵型默认站位都落在这些格心，使球员一开始就在格子里、调整后能精确回到原位。
 */
const U = [0, 1, 2, 3, 4].map((col) => zoneCenter(col, 0)[0]); // [10.5, 31.5, 52.5, 73.5, 94.5]
const W = [0, 1, 2, 3, 4].map((row) => zoneCenter(0, row)[1]); // [6.8, 20.4, 34, 47.6, 61.2]

function sl(role: Role, group: RoleGroupId, col: number, row: number): Slot {
  return { role, group, u: U[col], w: W[row] };
}

export const FORMATIONS: Record<string, Slot[]> = {
  '4-4-2': [
    sl('GK', 'GK', 0, 2),
    sl('DEF', 'FB', 1, 0),
    sl('DEF', 'CB', 1, 1),
    sl('DEF', 'CB', 1, 3),
    sl('DEF', 'FB', 1, 4),
    sl('MID', 'WIDE', 2, 0),
    sl('MID', 'CM', 2, 1),
    sl('MID', 'CM', 2, 3),
    sl('MID', 'WIDE', 2, 4),
    sl('FWD', 'ST', 3, 1),
    sl('FWD', 'ST', 3, 3),
  ],
  '4-3-3': [
    sl('GK', 'GK', 0, 2),
    sl('DEF', 'FB', 1, 0),
    sl('DEF', 'CB', 1, 1),
    sl('DEF', 'CB', 1, 3),
    sl('DEF', 'FB', 1, 4),
    sl('MID', 'DM', 2, 2),
    sl('MID', 'CM', 2, 1),
    sl('MID', 'CM', 2, 3),
    sl('FWD', 'WIDE', 3, 0),
    sl('FWD', 'ST', 3, 2),
    sl('FWD', 'WIDE', 3, 4),
  ],
  '4-2-3-1': [
    sl('GK', 'GK', 0, 2),
    sl('DEF', 'FB', 1, 0),
    sl('DEF', 'CB', 1, 1),
    sl('DEF', 'CB', 1, 3),
    sl('DEF', 'FB', 1, 4),
    sl('MID', 'DM', 2, 1),
    sl('MID', 'DM', 2, 3),
    sl('MID', 'WIDE', 3, 0),
    sl('MID', 'AM', 3, 2),
    sl('MID', 'WIDE', 3, 4),
    sl('FWD', 'ST', 4, 2),
  ],
  '3-5-2': [
    sl('GK', 'GK', 0, 2),
    sl('DEF', 'CB', 1, 1),
    sl('DEF', 'CB', 1, 2),
    sl('DEF', 'CB', 1, 3),
    sl('MID', 'WB', 2, 0),
    sl('MID', 'CM', 2, 1),
    sl('MID', 'CM', 2, 2),
    sl('MID', 'CM', 2, 3),
    sl('MID', 'WB', 2, 4),
    sl('FWD', 'ST', 3, 1),
    sl('FWD', 'ST', 3, 3),
  ],
};
