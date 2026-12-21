import type { Role, RoleGroupId } from './types';

export interface Slot {
  role: Role;
  /** 该位置的角色组：决定可选角色和默认职责 */
  group: RoleGroupId;
  /** 进攻方向坐标：u 自家球门→对方球门，w 0..68 */
  u: number;
  w: number;
}

export const ROLE_IDX: Record<Role, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

export const FORMATIONS: Record<string, Slot[]> = {
  '4-4-2': [
    { role: 'GK', group: 'GK', u: 5, w: 34 },
    { role: 'DEF', group: 'FB', u: 22, w: 10 },
    { role: 'DEF', group: 'CB', u: 20, w: 26 },
    { role: 'DEF', group: 'CB', u: 20, w: 42 },
    { role: 'DEF', group: 'FB', u: 22, w: 58 },
    { role: 'MID', group: 'WIDE', u: 42, w: 8 },
    { role: 'MID', group: 'CM', u: 40, w: 25 },
    { role: 'MID', group: 'CM', u: 40, w: 43 },
    { role: 'MID', group: 'WIDE', u: 42, w: 60 },
    { role: 'FWD', group: 'ST', u: 62, w: 26 },
    { role: 'FWD', group: 'ST', u: 62, w: 42 },
  ],
  '4-3-3': [
    { role: 'GK', group: 'GK', u: 5, w: 34 },
    { role: 'DEF', group: 'FB', u: 22, w: 10 },
    { role: 'DEF', group: 'CB', u: 20, w: 26 },
    { role: 'DEF', group: 'CB', u: 20, w: 42 },
    { role: 'DEF', group: 'FB', u: 22, w: 58 },
    { role: 'MID', group: 'DM', u: 36, w: 34 },
    { role: 'MID', group: 'CM', u: 44, w: 20 },
    { role: 'MID', group: 'CM', u: 44, w: 48 },
    { role: 'FWD', group: 'WIDE', u: 62, w: 12 },
    { role: 'FWD', group: 'ST', u: 64, w: 34 },
    { role: 'FWD', group: 'WIDE', u: 62, w: 56 },
  ],
  '4-2-3-1': [
    { role: 'GK', group: 'GK', u: 5, w: 34 },
    { role: 'DEF', group: 'FB', u: 22, w: 10 },
    { role: 'DEF', group: 'CB', u: 20, w: 26 },
    { role: 'DEF', group: 'CB', u: 20, w: 42 },
    { role: 'DEF', group: 'FB', u: 22, w: 58 },
    { role: 'MID', group: 'DM', u: 36, w: 26 },
    { role: 'MID', group: 'DM', u: 36, w: 42 },
    { role: 'MID', group: 'WIDE', u: 52, w: 10 },
    { role: 'MID', group: 'AM', u: 50, w: 34 },
    { role: 'MID', group: 'WIDE', u: 52, w: 58 },
    { role: 'FWD', group: 'ST', u: 64, w: 34 },
  ],
  '3-5-2': [
    { role: 'GK', group: 'GK', u: 5, w: 34 },
    { role: 'DEF', group: 'CB', u: 20, w: 20 },
    { role: 'DEF', group: 'CB', u: 19, w: 34 },
    { role: 'DEF', group: 'CB', u: 20, w: 48 },
    { role: 'MID', group: 'WB', u: 42, w: 6 },
    { role: 'MID', group: 'CM', u: 38, w: 24 },
    { role: 'MID', group: 'CM', u: 40, w: 34 },
    { role: 'MID', group: 'CM', u: 38, w: 44 },
    { role: 'MID', group: 'WB', u: 42, w: 62 },
    { role: 'FWD', group: 'ST', u: 62, w: 26 },
    { role: 'FWD', group: 'ST', u: 62, w: 42 },
  ],
};
