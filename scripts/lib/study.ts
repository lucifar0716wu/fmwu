export function mean(xs: number[]): number {
  if (!xs.length || xs.some(x => !Number.isFinite(x))) throw Error('无有效观测值或存在非有限值');
  return xs.reduce((sum, x) => sum + x, 0) / xs.length;
}
export const round = (n: number) => +n.toFixed(4);

/** 将同一阵容的全部重复场次聚合成一个样本，避免把重复观测当成独立对阵。 */
export function estimate(xs: number[]) {
  if (xs.length < 2) throw Error('至少需要两组独立样本');
  const avg = mean(xs);
  const half = 1.96 * Math.sqrt(xs.reduce((sum, x) => sum + (x - avg) ** 2, 0) / (xs.length - 1) / xs.length);
  return { delta: round(avg), ci95: [round(avg - half), round(avg + half)] };
}

export function compareRows<T extends Record<string, number>>(a: T[], b: T[], cluster = 1) {
  if (!a.length || a.length !== b.length || a.length % cluster) throw Error('对照场次不匹配');
  return Object.fromEntries(Object.keys(a[0]).map(k => {
    const base = a.map(row => row[k]), trial = b.map(row => row[k]);
    const delta = trial.map((x, i) => x - base[i]);
    const clusters = Array.from({length:a.length/cluster}, (_, i) => mean(delta.slice(i * cluster, (i + 1) * cluster)));
    return [k, { base: round(mean(base)), trial: round(mean(trial)), ...estimate(clusters) }];
  }));
}
