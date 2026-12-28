/** 通用统计工具：样本均值、样本标准差、95% 正态近似置信区间与配对差值估计。 */

export function mean(xs: readonly number[]): number {
  return xs.length ? xs.reduce((sum, x) => sum + x, 0) / xs.length : 0;
}

/** 无偏样本标准差（分母 n-1；n<2 时返回 0）。 */
export function sampleSd(xs: readonly number[], avg: number = mean(xs)): number {
  if (xs.length < 2) return 0;
  return Math.sqrt(xs.reduce((sum, x) => sum + (x - avg) ** 2, 0) / (xs.length - 1));
}

/** 均值的 95% 正态近似置信区间半宽：1.96 * sd / sqrt(n)。 */
export function ci95HalfWidth(xs: readonly number[], avg: number = mean(xs)): number {
  return (1.96 * sampleSd(xs, avg)) / Math.sqrt(Math.max(1, xs.length));
}

export interface PairedEstimate {
  meanA: number;
  meanB: number;
  delta: number;
  half: number;
  ci95: [number, number];
  signal: boolean;
}

/**
 * 配对样本差值估计（trial - baseline）。
 * ci95 与字段均值四舍五入到 digits 位；signal 用未舍入差值判断置信区间是否跨 0。
 */
export function pairedEstimate(a: readonly number[], b: readonly number[], digits = 4): PairedEstimate {
  if (a.length !== b.length) throw new Error(`配对样本长度不一致：${a.length} vs ${b.length}`);
  const n = a.length;
  const meanA = mean(a);
  const meanB = mean(b);
  const diffs = b.map((v, i) => v - a[i]);
  const delta = mean(diffs);
  const half = ci95HalfWidth(diffs, delta);
  const p = 10 ** digits;
  const r = (v: number) => Math.round(v * p) / p;
  return {
    meanA,
    meanB,
    delta,
    half,
    ci95: [r(delta - half), r(delta + half)],
    signal: delta - half > 0 || delta + half < 0,
  };
}

export const roundTo = (value: number, digits = 4): number => {
  const p = 10 ** digits;
  return Math.round(value * p) / p;
};
