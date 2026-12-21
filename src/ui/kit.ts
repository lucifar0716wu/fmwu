import type { Team } from '../engine/types';

/** 颜色工具：球衣撞色时给客队换一套 */

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  if (full.length !== 6 || Number.isNaN(n)) return [128, 128, 128];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function colorDist(a: string, b: string): number {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2);
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** 压在某个底色上时文字用黑还是白 */
export function textOn(hex: string): string {
  return luminance(hex) > 0.62 ? '#10151f' : '#ffffff';
}

const CLASH = 150;

/** 主客队球衣颜色太接近时，把客队换成它的第二配色（再不行就用纯白 / 纯黑）。会改 away 的 color / color2。 */
export function resolveKits(home: Team, away: Team): void {
  if (colorDist(home.color, away.color) >= CLASH) return;
  const cands = [away.color2, '#ffffff', '#111827'];
  let pick = cands[0];
  let far = -1;
  for (const c of cands) {
    const d = colorDist(home.color, c);
    if (d >= CLASH) {
      pick = c;
      far = -1;
      break;
    }
    if (d > far) {
      far = d;
      pick = c;
    }
  }
  const second = pick === away.color2 ? away.color : away.color2;
  away.color = pick;
  away.color2 = colorDist(pick, second) < 60 ? (pick === '#ffffff' ? '#111827' : '#ffffff') : second;
}

const GK_CANDIDATES = ['#f59e0b', '#a855f7', '#06b6d4', '#ec4899', '#84cc16'];

/** 两队门将的标记颜色：不能和任何一队的球衣撞，也不能互相撞 */
export function gkColorsFor(home: Team, away: Team): [string, string] {
  const out: string[] = [];
  for (const side of [home, away]) {
    let pick = GK_CANDIDATES[0];
    let far = -1;
    for (const c of GK_CANDIDATES) {
      let d = Math.min(colorDist(c, home.color), colorDist(c, away.color));
      if (out.length) d = Math.min(d, colorDist(c, out[0]) * 1.5);
      if (d >= CLASH) {
        pick = c;
        far = -1;
        break;
      }
      if (d > far) {
        far = d;
        pick = c;
      }
    }
    out.push(pick);
  }
  return [out[0], out[1]];
}
