/**
 * 统一身价模型：所有球员按 FC27 overall + 位置 + 来源定价，单位百万欧元。
 * 现役与传奇同一套锚点，避免传奇后卫/门将严重低估（如 Cannavaro 35.5M）。
 */
export type PriceTier = {
  overall: number;
  valueM: number;
};

/** 现役身价锚点：overall -> 百万欧元（中前场基准）。 */
export const ACTIVE_PRICE_TABLE: PriceTier[] = [
  { overall: 95, valueM: 300 },
  { overall: 94, valueM: 280 },
  { overall: 93, valueM: 255 },
  { overall: 92, valueM: 230 },
  { overall: 91, valueM: 205 },
  { overall: 90, valueM: 180 },
  { overall: 89, valueM: 155 },
  { overall: 88, valueM: 130 },
  { overall: 87, valueM: 108 },
  { overall: 86, valueM: 88 },
  { overall: 85, valueM: 70 },
  { overall: 84, valueM: 55 },
  { overall: 83, valueM: 43 },
  { overall: 82, valueM: 33 },
  { overall: 81, valueM: 25 },
  { overall: 80, valueM: 19 },
  { overall: 79, valueM: 14 },
  { overall: 78, valueM: 11 },
  { overall: 77, valueM: 8.5 },
  { overall: 76, valueM: 6.5 },
  { overall: 75, valueM: 5 },
  { overall: 74, valueM: 3.8 },
  { overall: 73, valueM: 2.9 },
  { overall: 72, valueM: 2.2 },
  { overall: 71, valueM: 1.7 },
  { overall: 70, valueM: 1.3 },
  { overall: 68, valueM: 0.9 },
  { overall: 65, valueM: 0.5 },
  { overall: 60, valueM: 0.25 },
];

/** 传奇/英雄比同 overall 现役更有收藏价值。 */
export const LEGEND_PRICE_TABLE: PriceTier[] = [
  { overall: 95, valueM: 420 },
  { overall: 94, valueM: 385 },
  { overall: 93, valueM: 350 },
  { overall: 92, valueM: 315 },
  { overall: 91, valueM: 280 },
  { overall: 90, valueM: 250 },
  { overall: 89, valueM: 220 },
  { overall: 88, valueM: 195 },
  { overall: 87, valueM: 170 },
  { overall: 86, valueM: 145 },
  { overall: 85, valueM: 120 },
  { overall: 84, valueM: 100 },
  { overall: 83, valueM: 80 },
  { overall: 82, valueM: 65 },
  { overall: 80, valueM: 40 },
];

export const POSITION_FACTOR: Record<string, number> = {
  G: 0.68,
  D: 0.82,
  M: 1,
  F: 1.12,
};

export const LEGEND_POSITION_FACTOR: Record<string, number> = {
  G: 0.72,
  D: 0.9,
  M: 1,
  F: 1.12,
};

export function interpolateTable(table: PriceTier[], overall: number): number {
  if (overall >= table[0].overall) return table[0].valueM;
  const last = table[table.length - 1];
  if (overall <= last.overall) return last.valueM;
  for (let i = 0; i < table.length - 1; i++) {
    const a = table[i];
    const b = table[i + 1];
    if (overall <= a.overall && overall >= b.overall) {
      const t = (overall - b.overall) / (a.overall - b.overall);
      return b.valueM + (a.valueM - b.valueM) * t;
    }
  }
  return last.valueM;
}

export function pricePlayer(opts: {
  overall?: number;
  pos?: string;
  source?: string;
}): number {
  const overall = Math.min(95, Math.max(55, opts.overall ?? 70));
  const pos = opts.pos ?? 'M';
  const legend = opts.source === 'fc27-icon' || opts.source === 'fc27-hero';
  if (legend) {
    const base = interpolateTable(LEGEND_PRICE_TABLE, overall);
    const factor = LEGEND_POSITION_FACTOR[pos] ?? 1;
    const mult = opts.source === 'fc27-hero' ? 0.82 : 1;
    return roundEur(base * factor * mult);
  }
  let base = interpolateTable(ACTIVE_PRICE_TABLE, overall);
  if (opts.source === 'league-estimate') base *= 0.72;
  const factor = POSITION_FACTOR[pos] ?? 1;
  return roundEur(base * factor);
}

export function roundEur(millions: number): number {
  const eur = millions * 1_000_000;
  if (eur >= 100_000_000) return Math.round(eur / 1_000_000) * 1_000_000;
  if (eur >= 10_000_000) return Math.round(eur / 100_000) * 100_000;
  return Math.max(100_000, Math.round(eur / 50_000) * 50_000);
}

export function priceMillions(eur: number): number {
  return Math.round((eur / 1_000_000) * 10) / 10;
}
