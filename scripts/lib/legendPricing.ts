/**
 * 传奇/英雄身价公式：以 16 项能力值之和为基准，传奇高于英雄。
 * 与现役 Transfermarkt 以身价为来源不同，这里是按能力值的拟合价。
 */
export function legendMarketValue(ability: number, source: string): number {
  const factor = source === 'fc27-icon' ? 1 : source === 'fc27-hero' ? 0.8 : 1;
  const base = 10_000_000 + Math.pow(Math.max(0, (ability - 170) / 70), 2) * 200_000_000;
  return Math.max(5e5, Math.round((base * factor) / 5e5) * 5e5);
}
