/**
 * 通用五维图画图函数（不依赖 React，Canvas 2D）。
 *
 * 只认「一组轴」：外场五维和门将五维 key 不同，绘图完全一样。
 * 视觉参考 `球员能力图.html`：同心多边形网格 + 辐射线 + 半透明填充 + 顶点圆点 + 外圈文字。
 */

import { axisNorm, type RadarAxis } from '../data/radar';

export interface RadarStyle {
  /** 填充/描边颜色（#rrggbb） */
  color: string;
  /** 网格线颜色 */
  grid?: string;
  /** 文字颜色 */
  text?: string;
  /** 环数，默认 4 */
  rings?: number;
  /** 填充透明度（0..1），默认 0.33 */
  fillAlpha?: number;
  /** 是否在顶点旁显示数值 */
  showValues?: boolean;
  font?: string;
}

const TWO_PI = Math.PI * 2;

function rgba(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export interface RadarGeom {
  cx: number;
  cy: number;
  r: number;
  /** 每条轴的单位方向 */
  ux: number[];
  uy: number[];
  n: number;
}

export function radarGeom(width: number, height: number, n: number, pad = 0.62): RadarGeom {
  const r = Math.min(width, height) / 2;
  const cx = width / 2;
  const cy = height / 2;
  const ux: number[] = [];
  const uy: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (TWO_PI * i) / n;
    ux.push(Math.cos(a));
    uy.push(Math.sin(a));
  }
  return { cx, cy, r: r * pad, ux, uy, n };
}

export function radarPoint(g: RadarGeom, i: number, value: number): { x: number; y: number } {
  const k = axisNorm(value);
  return { x: g.cx + g.ux[i] * g.r * k, y: g.cy + g.uy[i] * g.r * k };
}

/** 画网格（同心多边形 + 辐射线）。可以先画好缓存成位图，轴数不变时不必重画。 */
export function drawRadarGrid(
  ctx: CanvasRenderingContext2D,
  g: RadarGeom,
  axes: readonly RadarAxis[],
  style: RadarStyle,
): void {
  const rings = style.rings ?? 4;
  const grid = style.grid ?? 'rgba(255,255,255,0.16)';
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = grid;
  for (let k = 1; k <= rings; k++) {
    const f = k / rings;
    ctx.beginPath();
    for (let i = 0; i < g.n; i++) {
      const x = g.cx + g.ux[i] * g.r * f;
      const y = g.cy + g.uy[i] * g.r * f;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  }
  ctx.beginPath();
  for (let i = 0; i < g.n; i++) {
    ctx.moveTo(g.cx, g.cy);
    ctx.lineTo(g.cx + g.ux[i] * g.r, g.cy + g.uy[i] * g.r);
  }
  ctx.stroke();

  ctx.fillStyle = style.text ?? 'rgba(230,237,243,0.9)';
  ctx.font = `600 ${Math.round(g.r * 0.14)}px ${style.font ?? '"Microsoft YaHei","PingFang SC",sans-serif'}`;
  ctx.textBaseline = 'middle';
  for (let i = 0; i < g.n; i++) {
    const lx = g.cx + g.ux[i] * (g.r + g.r * 0.2);
    const ly = g.cy + g.uy[i] * (g.r + g.r * 0.2);
    ctx.textAlign = Math.abs(g.ux[i]) < 0.2 ? 'center' : g.ux[i] > 0 ? 'left' : 'right';
    const label = axes[i]?.label ?? '';
    ctx.fillText(label, lx, ly);
    if (style.showValues) {
      const v = axes[i]?.value ?? 0;
      ctx.save();
      ctx.font = `400 ${Math.round(g.r * 0.115)}px ${style.font ?? '"Microsoft YaHei","PingFang SC",sans-serif'}`;
      ctx.globalAlpha = 0.75;
      ctx.fillText(String(Math.round(v)), lx, ly + g.r * 0.17);
      ctx.restore();
    }
  }
  ctx.restore();
}

/** 画数据多边形 */
export function drawRadarShape(
  ctx: CanvasRenderingContext2D,
  g: RadarGeom,
  axes: readonly RadarAxis[],
  style: RadarStyle,
): void {
  if (!g.n) return;
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < g.n; i++) {
    const p = radarPoint(g, i, axes[i]?.value ?? 0);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.fillStyle = rgba(style.color, style.fillAlpha ?? 0.33);
  ctx.fill();
  ctx.lineWidth = Math.max(2, g.r * 0.02);
  ctx.strokeStyle = style.color;
  ctx.lineJoin = 'round';
  ctx.stroke();

  const dot = Math.max(3, g.r * 0.035);
  ctx.fillStyle = style.color;
  for (let i = 0; i < g.n; i++) {
    const p = radarPoint(g, i, axes[i]?.value ?? 0);
    ctx.beginPath();
    ctx.arc(p.x, p.y, dot, 0, TWO_PI);
    ctx.fill();
  }
  ctx.restore();
}

/** 一次画完（网格 + 数据）。width/height 是 CSS 像素，内部按 dpr 放大。 */
export function drawRadar(
  canvas: HTMLCanvasElement,
  axes: readonly RadarAxis[],
  style: RadarStyle,
): void {
  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  const w = canvas.clientWidth || canvas.width;
  const h = canvas.clientHeight || canvas.height;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const g = radarGeom(w, h, axes.length);
  drawRadarGrid(ctx, g, axes, style);
  drawRadarShape(ctx, g, axes, style);
}
