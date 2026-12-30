/**
 * 只重算传奇/英雄身价，保留现役 Transfermarkt 身价、头像和扩展资料。
 * 用法：npx tsx scripts/reprice-legends.ts [market-values.json]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { sourceFromBundle } from '../src/data/radar';
import { toAttributes } from '../src/data/sofascore';
import { legendMarketValue } from './lib/legendPricing';

const path = process.argv[2] ?? 'public/data/market-values.json';
const data = JSON.parse(readFileSync(path, 'utf8')) as {
  source: string; built: string; entries: Array<{ id: string; source: string; marketValueEur: number }>;
  count: number; tmMatched: number; formulaCount: number;
};
const legends = sourceFromBundle(JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8')));
const abilityOf = (p: ReturnType<typeof legends.all>[number]) =>
  Object.values(toAttributes(p)).reduce((a, b) => a + b, 0);
const abilities = new Map(legends.all().map((p) => [p.id, abilityOf(p)]));
let updated = 0;
for (const e of data.entries) {
  if (e.source !== 'fc27-icon' && e.source !== 'fc27-hero') continue;
  const ability = abilities.get(e.id);
  if (ability == null) throw Error(`missing legend ${e.id}`);
  e.marketValueEur = legendMarketValue(ability, e.source);
  updated++;
}
if (updated !== legends.all().length) throw Error(`updated ${updated} != legends ${legends.all().length}`);
data.built = new Date().toISOString();
writeFileSync(path, JSON.stringify(data));
const vals = data.entries.filter((e) => e.source === 'fc27-icon' || e.source === 'fc27-hero').map((e) => e.marketValueEur).sort((a, b) => a - b);
console.log('repriced legends', updated, 'min', vals[0], 'median', vals[Math.floor(vals.length / 2)], 'max', vals[vals.length - 1]);
