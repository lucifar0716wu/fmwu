/**
 * 全量身价重算：统一按 FC27 overall + 位置 + 来源定价（见 scripts/lib/marketPricing.ts）。
 * 保留 id/name/team/portrait/tmId/overall 等元数据；只改 marketValueEur/valueSource。
 * 用法：npx tsx scripts/reprice-market.ts [market-values.json]
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { pricePlayer, roundEur } from './lib/marketPricing';

const path = process.argv[2] ?? 'public/data/market-values.json';
type Entry = {
  id: string; name: string; pos: string; team: string; source: string;
  marketValueEur: number; valueSource: 'tm' | 'formula';
  overall?: number; overallSource?: string; age?: number; [k: string]: unknown;
};
const data = JSON.parse(readFileSync(path, 'utf8')) as {
  source: string; built: string; count: number;
  entries: Entry[]; [k: string]: unknown;
};

let changed = 0;
let min = Infinity, max = 0;
for (const e of data.entries) {
  assert.ok(Number.isFinite(e.overall), `missing overall for ${e.id} ${e.name}`);
  const next = pricePlayer({ overall: e.overall, pos: e.pos, source: e.source });
  if (next !== e.marketValueEur) changed++;
  e.marketValueEur = next;
  e.valueSource = 'formula';
  e.priceModel = 'unified-v2';
  // 原始抓取的 age 字段存在明显解析错误（如 1、70），只保留合理年龄
  if (e.age != null && (e.age < 15 || e.age > 42)) delete e.age;
  min = Math.min(min, next);
  max = Math.max(max, next);
}
data.source = 'unified market model v2 (overall + position + source)';
data.built = new Date().toISOString();
data.priceModel = 'unified-v2';
data.priceTables = {
  active: 'overall anchor table, position factor G .68 / D .82 / M 1 / F 1.12, league-estimate x0.72',
  legend: 'overall anchor table, position factor G .72 / D .9 / M 1 / F 1.12, hero x0.82',
};
assert.equal(data.entries.length, data.count);
assert.equal(new Set(data.entries.map((e) => e.id)).size, data.entries.length);
assert.ok(data.entries.every((e) => Number.isInteger(e.marketValueEur) && e.marketValueEur >= 50_000));
writeFileSync(path, JSON.stringify(data));

const pick = (id: string) => data.entries.find((e) => e.id === id);
const show = (name: string) => {
  const e = data.entries.find((x) => x.name === name);
  return e ? `${name} ${(e.marketValueEur / 1e6).toFixed(1)}M` : name + ' missing';
};
console.log(JSON.stringify({
  entries: data.entries.length, changed, minEur: min, maxEur: max,
  sample: ['Fabio Cannavaro', 'Zinedine Zidane', 'Gianluigi Buffon', 'Paolo Maldini', 'Erling Haaland', 'Lamine Yamal', 'Harry Kane', 'Virgil van Dijk', 'Bruno Fernandes'].map(show),
}, null, 2));
