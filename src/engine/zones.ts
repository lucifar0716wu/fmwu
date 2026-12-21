import { PITCH_L, PITCH_W } from './consts';

/** 全场横向 5 列（防守→进攻）、纵向 5 路（左→右），共 25 个负责区域。 */
export const ZONE_COLS = 5;
export const ZONE_ROWS = 5;

export interface ZoneCell {
  col: number;
  row: number;
}

const COL_NAMES = ['后场深处', '后场', '中场', '前场', '前场深处'];
const ROW_NAMES = ['左路', '左肋', '中路', '右肋', '右路'];

function clampCell(col: number, row: number): ZoneCell {
  return {
    col: Math.max(0, Math.min(ZONE_COLS - 1, Math.floor(col))),
    row: Math.max(0, Math.min(ZONE_ROWS - 1, Math.floor(row))),
  };
}

/** 该区域中心在阵列坐标里的位置（u 0..105 球门→球门，w 0..68 边线→边线）。 */
export function zoneCenter(col: number, row: number): [number, number] {
  const c = clampCell(col, row);
  return [((c.col + 0.5) * PITCH_L) / ZONE_COLS, ((c.row + 0.5) * PITCH_W) / ZONE_ROWS];
}

/** 任意站位坐标落在哪个 5×5 区域。 */
export function zoneOf(u: number, w: number): ZoneCell {
  return clampCell((u / PITCH_L) * ZONE_COLS, (w / PITCH_W) * ZONE_ROWS);
}

export function zoneCode(col: number, row: number): string {
  const c = clampCell(col, row);
  return `${c.col + 1}-${c.row + 1}`;
}

export function zoneLabel(col: number, row: number): string {
  const c = clampCell(col, row);
  return `${COL_NAMES[c.col]}·${ROW_NAMES[c.row]}`;
}

export function zoneTitle(col: number, row: number): string {
  return `区域 ${zoneCode(col, row)} · ${zoneLabel(col, row)}`;
}
