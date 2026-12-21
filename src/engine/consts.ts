/** 球场尺寸（米）。x: 0..105 沿球门线方向，y: 0..68 沿宽度方向。 */
export const PITCH_L = 105;
export const PITCH_W = 68;
export const CENTER_X = PITCH_L / 2;
export const CENTER_Y = PITCH_W / 2;
export const GOAL_HALF = 3.66;
export const GOAL_H = 2.44;
export const BOX_DEPTH = 16.5;
export const BOX_HALF_W = 20.16;
export const SIX_DEPTH = 5.5;
export const SIX_HALF_W = 9.16;
export const PEN_SPOT = 11;
export const CIRCLE_R = 9.15;

/** 引擎固定步长（秒）：10 Hz。渲染层在两步之间插值。 */
export const TICK = 0.1;
export const HALF_SEC = 45 * 60;
