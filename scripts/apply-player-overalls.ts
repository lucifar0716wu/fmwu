/**
 * 把 public/data/player-overalls.json 的「总评」合入 market-values.json。
 * 只追加字段，不改原有身价、头像、TM 匹配等任何数据。
 *
 * 用法：npx tsx scripts/apply-player-overalls.ts
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

type Entry = {
  id: string;
  name: string;
  overall?: number;
  overallSource?: 'fc27' | 'estimate';
  [key: string]: unknown;
};

const path = 'public/data/market-values.json';
const market = JSON.parse(readFileSync(path, 'utf8')) as { entries: Entry[]; count: number; [key: string]: unknown };
const overalls = JSON.parse(readFileSync('public/data/player-overalls.json', 'utf8')) as {
  entries: Record<string, { overall: number; source: 'fc27' | 'estimate' }>;
};

let added = 0;
for (const e of market.entries) {
  const o = overalls.entries[e.id];
  if (!o) throw Error('missing overall for ' + e.id + ' ' + e.name);
  e.overall = o.overall;
  e.overallSource = o.source;
  added++;
}
assert.equal(added, market.entries.length, 'not every entry got an overall');
assert.equal(market.entries.length, market.count, 'market count mismatch');
assert.ok(market.entries.every((e) => Number.isFinite(e.overall) && e.overall! >= 0 && e.overall! <= 100));

writeFileSync(path, JSON.stringify(market));
console.log('applied overalls', added, 'fc27', market.entries.filter((e) => e.overallSource === 'fc27').length, 'estimate', market.entries.filter((e) => e.overallSource === 'estimate').length);
