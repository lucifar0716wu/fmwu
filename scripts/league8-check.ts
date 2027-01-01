/** 8 队联赛、8 账号、头像、身价、Excel 的非零退出回归检查。 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { buildDoubleRoundRobin, hashPasscode, LEAGUE8_CLUBS, LEAGUE8_IDS, type League8State } from '../src/data/league8';
import { sourceFromBundle } from '../src/data/radar';
import { toAttributes } from '../src/data/sofascore';
import { ATTR_KEYS } from '../src/ui/labels';
import { pricePlayer } from './lib/marketPricing';

const state = JSON.parse(readFileSync('public/data/league8.json', 'utf8')) as League8State;
const passcards = JSON.parse(readFileSync('docs/validation/league8-passcards.local.json', 'utf8')) as {
  salt: string; accounts: Record<string, string>;
};
assert.equal(state.schemaVersion, 1);
assert.equal(state.accounts.length, 8);
assert.equal(state.teams.length, 8);
assert.deepEqual(state.accounts.map((a) => a.id), [...LEAGUE8_IDS]);
assert.deepEqual(state.teams.map((t) => t.id), LEAGUE8_CLUBS.map((c) => c.id));
assert.equal(new Set(state.accounts.map((a) => a.teamId)).size, 8);
assert.equal(new Set(state.teams.map((t) => t.ownerAccountId)).size, 8);
assert.ok(state.accounts.every((a) => /^[0-9a-f]{64}$/.test(a.passcodeHash)), 'passcode must be SHA-256 hex');
assert.ok(!JSON.stringify(state).includes(Object.values(passcards.accounts)[0]), 'no plaintext passcode');
for (const a of state.accounts) {
  assert.equal(a.passcodeHash, await hashPasscode(passcards.salt, passcards.accounts[a.id]), 'passcode hash mismatch ' + a.id);
}
assert.ok(state.teams.every((t) => t.budgetEur >= 0 && t.playerIds.length === 0));

// 双循环赛程：14 轮 × 4 场，每轮每队恰好一场，每对球队主客各一次。
assert.equal(state.fixtures.length, 56);
for (let md = 1; md <= 14; md++) {
  const round = state.fixtures.filter((f) => f.matchday === md);
  assert.equal(round.length, 4);
  const teams = round.flatMap((f) => [f.homeId, f.awayId]);
  assert.equal(new Set(teams).size, 8, 'each team plays once per round');
}
const pairs = new Set(state.fixtures.map((f) => `${f.homeId}>${f.awayId}`));
assert.equal(pairs.size, 56);
for (const a of LEAGUE8_CLUBS) for (const b of LEAGUE8_CLUBS) {
  if (a.id !== b.id) assert.ok(pairs.has(`${a.id}>${b.id}`), 'missing home-' + a.id + '-away-' + b.id);
}
assert.deepEqual(buildDoubleRoundRobin(LEAGUE8_CLUBS.map((c) => c.id), 2026), state.fixtures);

// 头像与身价完整性。
const active = sourceFromBundle(JSON.parse(readFileSync('public/data/radar.json', 'utf8')));
const legends = sourceFromBundle(JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8')));
const all = [...active.all(), ...legends.all()];

// 梦幻选秀分组：全部球员互不重复地均分到 A1–A8，能力分布一致。
type GroupEntry = { id: string; ability: number; pos: string };
const draftGroups = JSON.parse(readFileSync('public/data/draft-groups.json', 'utf8')) as {
  maxSquad: number; positionMin: Record<string, number>; positionMax: Record<string, number>;
  groups: Record<string, GroupEntry[]>;
};
assert.equal(draftGroups.maxSquad, 18);
assert.deepEqual(draftGroups.positionMin, { G: 2, D: 0, M: 0, F: 0 });
assert.deepEqual(draftGroups.positionMax, { G: 3, D: 18, M: 18, F: 18 });
assert.deepEqual(Object.keys(draftGroups.groups).sort(), [...LEAGUE8_IDS].sort());
const abilityOf = (p: (typeof all)[number]) => ATTR_KEYS.reduce((s, k) => s + toAttributes(p)[k], 0);
const sortedAll = all.slice().sort((a, b) => abilityOf(b) - abilityOf(a) || a.id.localeCompare(b.id));
const expectedGroup = new Map<string, string>();
sortedAll.forEach((p, idx) => {
  const slot = idx % LEAGUE8_IDS.length;
  expectedGroup.set(p.id, LEAGUE8_IDS[Math.floor(idx / LEAGUE8_IDS.length) % 2 === 0 ? slot : LEAGUE8_IDS.length - 1 - slot]);
});
const expectedSizes: Record<string, number> = {};
for (const acc of expectedGroup.values()) expectedSizes[acc] = (expectedSizes[acc] ?? 0) + 1;
const seenDraft = new Set<string>();
for (const [account, entries] of Object.entries(draftGroups.groups)) {
  assert.equal(entries.length, expectedSizes[account], 'group size uneven ' + account);
  for (const e of entries) {
    assert.ok(!seenDraft.has(e.id), 'duplicate player in draft groups ' + e.id);
    seenDraft.add(e.id);
    assert.equal(expectedGroup.get(e.id), account, 'snake assignment mismatch ' + e.id);
    assert.equal(e.ability, abilityOf(all.find((p) => p.id === e.id)!), 'ability mismatch ' + e.id);
  }
  const pos = { G: 0, D: 0, M: 0, F: 0 } as Record<string, number>;
  for (const e of entries) pos[e.pos] = (pos[e.pos] ?? 0) + 1;
  assert.ok(pos.G >= draftGroups.positionMax.G && pos.D >= draftGroups.positionMax.D && pos.M >= draftGroups.positionMax.M && pos.F >= draftGroups.positionMax.F, 'group not enough players per position ' + account);
}
assert.equal(seenDraft.size, all.length, 'draft groups must cover every player exactly once');
const topIds = (n: number) => new Set(sortedAll.slice(0, n).map((p) => p.id));
for (const n of [16, 56, 176]) {
  const top = topIds(n);
  for (const entries of Object.values(draftGroups.groups)) {
    assert.equal(entries.filter((e) => top.has(e.id)).length, n / 8, `top ${n} not evenly split`);
  }
}
const mv = JSON.parse(readFileSync('public/data/market-values.json', 'utf8')) as {
  count: number; tmMatched: number; entries: Array<{ id: string; source: string; marketValueEur: number; valueSource: string; overall?: number; overallSource?: string; portrait?: string }>;
};
assert.equal(mv.count, all.length);
assert.equal(new Set(mv.entries.map((e) => e.id)).size, all.length);
assert.ok(mv.entries.every((e) => Number.isInteger(e.marketValueEur) && e.marketValueEur >= 5e4));
assert.ok(mv.entries.every((e) => Number.isFinite(e.overall) && e.overall! >= 40 && e.overall! <= 100), 'every player must have an in-game overall');
assert.equal(mv.entries.filter((e) => e.overallSource === 'fc27').length, 2324, '2118 active + 206 legends use FC27 overall');
assert.equal(mv.entries.filter((e) => e.overallSource === 'estimate').length, 950, '950 unmatched players use position-fit estimate');
assert.equal(mv.entries.find((e) => e.id === '1402912')?.overall, 90, 'Lamine Yamal overall');
assert.equal(mv.entries.find((e) => e.id === '839956')?.overall, 91, 'Erling Haaland overall');
assert.equal(mv.entries.find((e) => e.id === 'fc27-legend:51539')?.overall, 88, 'Van der Sar overall');
assert.equal(mv.entries.find((e) => e.id === 'fc27-legend:1397')?.overall, 94, 'Zidane overall');
const legendEntries = mv.entries.filter((e) => e.source === 'fc27-icon' || e.source === 'fc27-hero');
assert.equal(legendEntries.length, legends.all().length);
for (const p of legends.all()) {
  const e = legendEntries.find((x) => x.id === p.id);
  assert.equal(
    e?.marketValueEur,
    pricePlayer({ overall: e?.overall, pos: p.pos, source: p.source }),
    'legend price mismatch ' + p.name,
  );
}
const legs = JSON.parse(readFileSync('public/data/portraits/legends/manifest.json', 'utf8')) as { count: number; items: Array<{ id: string; file: string; sha256: string }> };
const acts = JSON.parse(readFileSync('public/data/portraits/active/manifest.json', 'utf8')) as { count: number; items: Array<{ id: string; file: string; sha256: string }> };
const rawCounts = JSON.parse(readFileSync('docs/validation/fc27-legends-raw.json', 'utf8')) as { counts: { baseIcon: number; baseHero: number } };
const rawWomen = JSON.parse(readFileSync('docs/validation/fc27-legends-raw.json', 'utf8')) as { cards: Array<{ eaId: number; gender: number }> };
const womenEa = new Set(rawWomen.cards.filter((c) => c.gender === 2).map((c) => c.eaId));
assert.equal(legends.all().length, rawCounts.counts.baseIcon + rawCounts.counts.baseHero - 1 - 29);
assert.equal(legends.all().filter((p) => womenEa.has(Number(p.id.split(':')[1]))).length, 0, 'women legends removed');
assert.equal(legs.count, legends.all().length);
assert.ok(acts.count >= 2200, 'active portrait manifest expanded');
for (const item of legs.items) {
  const path = 'public/data/portraits/legends/' + item.file;
  assert.ok(existsSync(path) && statSync(path).size > 1000, 'missing legend portrait ' + item.file);
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), item.sha256);
}
for (const item of acts.items) {
  const path = 'public/data/portraits/active/' + item.file;
  assert.ok(existsSync(path) && statSync(path).size > 500, 'missing active portrait ' + item.file);
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), item.sha256);
}
// 传奇/英雄 235 人全部有头像路径；TM 匹配者 500 人全部有头像路径。
assert.ok(legends.all().every((p) => mv.entries.find((e) => e.id === p.id)?.portrait?.endsWith(`${p.id.split(':')[1]}.webp`)));
assert.ok(mv.entries.every((e) => (e as { priceModel?: string }).priceModel === 'unified-v2'), 'all prices use unified model v2');
const legWebp = readdirSync('public/data/portraits/legends-webp').filter((f) => f.endsWith('.webp'));
const actWebp = readdirSync('public/data/portraits/active-webp').filter((f) => f.endsWith('.webp'));
assert.equal(legWebp.length, legends.all().length);
assert.ok(actWebp.length >= 2200);
const sofa = JSON.parse(readFileSync('public/data/portraits/sofascore/manifest.json', 'utf8')) as { items: Array<{ id: string }> };
const atlas = JSON.parse(readFileSync('public/data/portrait-atlas/index-v3.json', 'utf8')) as { sheets: number; map: Record<string, [number, number]> };
const atlasItems = legs.items.length + acts.items.length + sofa.items.length;
assert.equal(atlas.sheets, Math.ceil(atlasItems / 144), 'atlas sheet count must match portrait manifests');
assert.ok(Object.keys(atlas.map).length >= atlasItems, 'atlas must index all portraits');
assert.ok(atlas.map['934235'] && atlas.map['tm:433177'], 'active portraits must be indexed by radar id and tm id');
assert.ok(atlas.map['866469'], 'Bruno Guimarães must be indexed');
assert.ok(sofa.items.length >= 500, 'Sofascore fallback portraits expected');
assert.ok(atlas.map['151545'] && atlas.map['288205'] && atlas.map['70996'], 'Sofascore fallback portraits must be indexed');
assert.ok(mv.entries.filter((e) => !!e.portrait).length >= 2400, 'almost all players should have portraits');
// 图集背景必须使用百分比定位（整格缩放），避免 54px 框只裁到左上角一角
const marketSrc = readFileSync('src/data/market.ts', 'utf8');
assert.ok(marketSrc.includes('atlas!.cols - 1') && marketSrc.includes('atlas!.cols * 100'), 'atlas must use percentage sprite positioning');
for (let i = 0; i < atlas.sheets; i++) {
  assert.ok(statSync(`public/data/portrait-atlas/sheet-v3-${i}.webp`).size > 5000);
}
console.log(`league8-check: 8 账号/8 队、56 场双循环、${mv.count} 人身价、${atlasItems} 张头像全部通过`);
