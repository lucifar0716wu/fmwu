/**
 * 生成全球员身价表：现役优先 Transfermarkt 实测，其余（含传奇/英雄）按公开公式生成。
 *
 * 用法：npx tsx scripts/build-market-values.ts [out.json]
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { toAttributes } from '../src/data/sofascore';
import { sourceFromBundle } from '../src/data/radar';
import { legendMarketValue } from './lib/legendPricing';

const out = process.argv[2] ?? 'public/data/market-values.json';
const tm = JSON.parse(readFileSync('docs/validation/transfermarkt-raw.json', 'utf8')) as {
  fetchedAt: string;
  rows: Array<{ name: string; age: number; club: string; marketValueEur: number; tmId: number; portraitUrl: string; league: string }>;
};
const live = sourceFromBundle(JSON.parse(readFileSync('public/data/radar.json', 'utf8')));
const legends = sourceFromBundle(JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8')));

const norm = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const tmByName = new Map<string, typeof tm.rows[number]>();
for (const r of tm.rows) {
  const k = norm(r.name);
  if (!tmByName.has(k)) tmByName.set(k, r);
}

/** 公式身价（欧元）：能力星级 + 位置溢价 + 传奇/英雄系数，取整到 50 万。 */
function formulaValue(p: ReturnType<typeof live.all>[number]): number {
  if (p.source === 'fc27-icon' || p.source === 'fc27-hero') {
    const ability = Object.values(toAttributes(p)).reduce((a, b) => a + b, 0);
    return legendMarketValue(ability, p.source);
  }
  const attr = toAttributes(p);
  const vals = Object.values(attr).filter((_, i) => i !== 4); // 排除 keeping（非门将时恒为 1）
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const base = Math.pow(Math.max(0, mean - 5) / 8, 3) * 6e6;
  const ovr = p.stats?.ovr ?? (p.rating != null ? p.rating * 10 : 78);
  const posFactor = p.pos === 'G' ? 0.65 : p.pos === 'F' ? 1.2 : 1;
  const raw = Math.max(5e5, base * posFactor * (0.6 + ovr / 140));
  return Math.max(5e5, Math.round(raw / 5e5) * 5e5);
}

const entries: Array<{
  id: string; name: string; pos: string; team: string; source: string;
  marketValueEur: number; valueSource: 'tm' | 'formula';
  tmId?: number; age?: number; portrait?: string;
}> = [];
let tmMatched = 0;
for (const p of [...live.all(), ...legends.all()]) {
  const hit = tmByName.get(norm(p.name));
  const valueSource = hit ? 'tm' : 'formula';
  if (hit) tmMatched++;
  entries.push({
    id: p.id,
    name: p.name,
    pos: p.pos,
    team: p.team,
    source: p.source,
    marketValueEur: hit ? hit.marketValueEur : formulaValue(p),
    valueSource,
    ...(hit ? { tmId: hit.tmId, age: hit.age, portrait: `./data/portraits/active-webp/${hit.tmId}.webp` } : {}),
    ...(p.source === 'fc27-icon' || p.source === 'fc27-hero'
      ? { portrait: `./data/portraits/legends-webp/${p.id.split(':')[1]}.webp` } : {}),
  });
}
assert.equal(new Set(entries.map((e) => e.id)).size, entries.length);
assert.ok(entries.every((e) => Number.isInteger(e.marketValueEur) && e.marketValueEur >= 1e5));
writeFileSync(out, JSON.stringify({
  source: 'transfermarkt.com + formula',
  built: new Date().toISOString(),
  tmFetchedAt: tm.fetchedAt,
  tmMatched,
  formulaCount: entries.length - tmMatched,
  count: entries.length,
  entries,
}));
console.log('written', out, 'total', entries.length, 'tm', tmMatched, 'formula', entries.length - tmMatched);
