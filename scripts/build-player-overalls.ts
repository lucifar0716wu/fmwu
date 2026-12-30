/**
 * 生成游戏内使用的「总评」表：
 * - 现役匹配到 FC27 Rare 基础卡、传奇/英雄匹配到 FC27 Base Icon/Hero：直接使用卡面 overall；
 * - 未匹配球员没有官方卡面总评，用同位置已匹配球员的线性关系从现有 16 项属性之和估算，
 *   并在数据里标 source=estimate（UI 会显示 *）。
 *
 * 输入：docs/validation/20261230-ability-baseline/ability-comparison.json
 * 输出：public/data/player-overalls.json
 * 用法：npx tsx scripts/build-player-overalls.ts
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

type Row = {
  id: string;
  name: string;
  category: string;
  pos: string;
  currentAbility: number;
  fc27Overall: number | null;
};

const comparison = JSON.parse(readFileSync('docs/validation/20261230-ability-baseline/ability-comparison.json', 'utf8')) as {
  rows: Row[];
};
const rows = comparison.rows;
assert.ok(rows.length > 0, 'empty ability comparison');

/** 现役已匹配球员按位置拟合：currentAbility(16项属性和) -> FC27 overall。 */
const fits = new Map<string, { a: number; b: number; n: number }>();
for (const pos of ['G', 'D', 'M', 'F']) {
  const xs = rows.filter((r) => r.category === '现役' && r.pos === pos && r.fc27Overall != null);
  assert.ok(xs.length >= 20, 'not enough fitted rows for ' + pos);
  const n = xs.length;
  const sx = xs.reduce((s, r) => s + r.currentAbility, 0);
  const sy = xs.reduce((s, r) => s + r.fc27Overall!, 0);
  const sxx = xs.reduce((s, r) => s + r.currentAbility * r.currentAbility, 0);
  const sxy = xs.reduce((s, r) => s + r.currentAbility * r.fc27Overall!, 0);
  const b = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  const a = (sy - b * sx) / n;
  fits.set(pos, { a, b, n });
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const entries: Record<string, { overall: number; source: 'fc27' | 'estimate' }> = {};
let matched = 0, estimated = 0;
for (const r of rows) {
  if (r.fc27Overall != null) {
    entries[r.id] = { overall: Math.round(r.fc27Overall), source: 'fc27' };
    matched++;
  } else {
    const fit = fits.get(r.pos);
    if (!fit) throw Error('missing fit for ' + r.pos + ' ' + r.name);
    entries[r.id] = { overall: clamp(Math.round(fit.a + fit.b * r.currentAbility), 40, 95), source: 'estimate' };
    estimated++;
  }
}

assert.equal(Object.keys(entries).length, rows.length, 'overall id count mismatch');
assert.equal(matched, 2324, 'expected 2118 active + 206 legends with FC27 overall');
assert.equal(estimated, 950, 'expected 950 estimated players');

writeFileSync('public/data/player-overalls.json', JSON.stringify({
  source: 'FC27 Rare base cards (active) / Base Icon+Base Hero (legends); unmatched estimated from 16-attribute sum fit by position',
  built: new Date().toISOString(),
  method: 'matched: card overall; unmatched: per-position linear fit of active matched currentAbility -> FC27 overall, clamped 40..95',
  matched,
  estimated,
  count: rows.length,
  fits: Object.fromEntries([...fits.entries()].map(([pos, f]) => [pos, { ...f, a: Number(f.a.toFixed(3)), b: Number(f.b.toFixed(4)) }])),
  entries,
}));
console.log(`player overalls: ${rows.length} total, ${matched} FC27, ${estimated} estimated`);
for (const [pos, f] of fits) console.log(pos, `overall=${f.a.toFixed(2)}+${f.b.toFixed(3)}*ability`, 'n=' + f.n);
