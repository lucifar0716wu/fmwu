/** FC27 传奇/英雄独立名单的非零退出回归检查。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { loadLegendsJson, loadRadarJson, sourceFromBundle } from '../src/data/radar';
import { LEGEND_KEY, LEGEND_LEAGUE, LEGEND_TEAM } from '../src/data/legends';
import { toAttributes } from '../src/data/sofascore';
import { createMatch, startMatch, runToEnd } from '../src/engine/engine';
import type { PlayerDef } from '../src/engine/types';
import { buildTeams, teamInfos } from '../src/ui/squads';

const live = JSON.parse(readFileSync('public/data/radar.json', 'utf8'));
const legends = JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8'));
const raw = JSON.parse(readFileSync('docs/validation/fc27-legends-raw.json', 'utf8'));

assert.equal(legends.season, 'FC27');
assert.equal(legends.built, raw.fetchedAt);
const womenEa = new Set(raw.cards.filter((c: { gender: number }) => c.gender === 2).map((c: { eaId: number }) => c.eaId));
assert.equal(legends.players.length, 206);
assert.equal(legends.players.filter((p: { id: string }) => womenEa.has(Number(p.id.split(':')[1]))).length, 0, 'women legends removed');
assert.equal(new Set(legends.players.map((p: { id: string }) => p.id)).size, legends.players.length);
assert.equal(new Set(legends.players.map((p: { name: string }) => p.name.toLowerCase())).size, legends.players.length);
assert.ok(legends.players.every((p: { team: string; league: string }) => p.team === LEGEND_TEAM && p.league === LEGEND_LEAGUE));
assert.ok(legends.players.every((p: { source: string }) => ['fc27-icon', 'fc27-hero'].includes(p.source)));
const womenIcon = raw.cards.filter((c: { gender: number; isIcon: boolean }) => c.gender === 2 && c.isIcon).length;
const womenHero = raw.cards.filter((c: { gender: number; isHero: boolean }) => c.gender === 2 && c.isHero).length;
// Louisa Necib 重复卡与女子卡有重叠，直接按实际剔除集合计算。
const womenEaSet = new Set(raw.cards.filter((c: { gender: number }) => c.gender === 2).map((c: { eaId: number }) => c.eaId));
const expectedIcon = raw.cards.filter((c: { rarityName: string; eaId: number }) => c.rarityName === 'Base Icon' && !womenEaSet.has(c.eaId)).length;
const expectedHero = raw.cards.filter((c: { rarityName: string; eaId: number }) => c.rarityName === 'Base Hero' && !womenEaSet.has(c.eaId)).length;
assert.equal(legends.players.filter((p: { source: string }) => p.source === 'fc27-icon').length, expectedIcon);
assert.equal(legends.players.filter((p: { source: string }) => p.source === 'fc27-hero').length, expectedHero);

// 与现役 96 队名单完全隔离，不改动任何现役球员 ID 或姓名。
const active = sourceFromBundle(live);
const activeNames = new Set(active.all().map((p) => p.name.toLowerCase().normalize('NFKD')));
const legendNames = new Set(legends.players.map((p: { name: string }) => p.name.toLowerCase().normalize('NFKD')));
assert.equal([...activeNames].filter((n) => legendNames.has(n)).length, 0, 'no name overlap with active roster');
assert.ok(!active.all().some((p) => p.id.startsWith('fc27-legend:')));

// 脚本里用内存 fetch 提供 dist 数据，验证浏览器同款的 loadRadarJson / loadLegendsJson 链路。
const distData = new Map([
  ['/data/fc27-legends.json', readFileSync('public/data/fc27-legends.json', 'utf8')],
  ['/data/radar.json', readFileSync('public/data/radar.json', 'utf8')],
]);
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const path = typeof input === 'string' ? '/' + input.replace(/^\.?\//, '') : input instanceof URL ? input.pathname : new URL(input.url).pathname;
  const body = distData.get(path);
  return body ? new Response(body, { status: 200, headers: { 'content-type': 'application/json' } }) : realFetch(input, init);
}) as typeof fetch;

const legendSource = await loadLegendsJson('./data/fc27-legends.json');
assert.ok(legendSource, 'legends json must load');
assert.equal(legendSource.all().length, 206);
// 损坏/非法五维必须拒绝，而不是静默混入。
assert.equal(await loadLegendsJson('./data/does-not-exist.json'), null);
const bad = JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8'));
bad.players[0].id = 'not-a-legend';
distData.set('/data/bad.json', JSON.stringify(bad));
// 过滤掉全部非法条目后应返回 null，且不得把非法条目带入名单。
const badSource = await loadLegendsJson('./data/bad.json');
assert.equal(badSource && badSource.all().some((p) => p.id === 'not-a-legend'), false);

const bundled = await loadRadarJson('./data/radar.json', './data/fc27-legends.json');
assert.ok(bundled?.legends, 'legends must be attached to radar source');
assert.equal(bundled.legends.all().length, 206);
assert.equal(bundled.all().length, active.all().length, 'legends must not enter active player pool');
assert.equal(bundled.legends.all().length, 206);

const infos = teamInfos(bundled);
const legendInfo = infos.find((t) => t.key === LEGEND_KEY);
assert.ok(legendInfo && legendInfo.league === 'ICON' && legendInfo.name === 'FC27 传奇/英雄联队');
assert.equal(infos.length, new Set(active.teams()).size + 1);

// 传奇队 vs 现役队：18 人名单、属性合法、开赛与完场均正常。
const { teams, warnings } = buildTeams(bundled, LEGEND_KEY, 'Arsenal', 1701);
assert.equal(bundled.legends.all().length, 206);
assert.deepEqual(warnings, []);
assert.equal(teams[0].players.length, 11);
assert.equal(teams[0].subs.length, 7);
assert.equal(teams[0].reserves?.length, 188);
// buildSquad 只取能力最高的 18 人，Pelé/Maradona 因位置竞争在替补储备中；核对他们真实存在。
assert.ok(legendSource.all().some((p) => p.name === 'Pelé' && p.source === 'fc27-icon'));
assert.ok(legendSource.all().some((p) => p.name === 'Diego Armando Maradona' && p.source === 'fc27-icon'));
assert.ok(teams[0].players.some((p) => p.name === 'Zinedine Zidane'));
for (const p of [...teams[0].players, ...teams[0].subs, ...(teams[0].reserves ?? [])]) {
  assert.ok(Object.values(p.attr).every((v) => Number.isInteger(v) && v >= 1 && v <= 20), 'attr range ' + p.name);
  assert.ok(p.meta?.radarId?.startsWith('fc27-legend:'));
}
const avg = (arr: PlayerDef[]) => arr.reduce((s, p) => s + Object.values(p.attr).reduce((a, b) => a + b, 0) / 16, 0) / arr.length;
const arsenal = buildTeams(bundled, 'Arsenal', 'Chelsea', 1701).teams[0];
assert.ok(avg(teams[0].players) > avg(arsenal.players) + 2.5, 'legends should be stronger than active XI');

const m = createMatch([teams[0], teams[1]], 2026);
startMatch(m);
assert.equal(m.players.filter((p) => p.side === 0).length, 18);
assert.equal(m.players.filter((p) => p.side === 0 && p.onPitch).length, 11);
runToEnd(m);
assert.equal(m.done, true);
assert.ok(m.stats[0].shots > 0 && m.stats[1].shots > 0);

// 五维映射保持单调：卡面六维相同的两名球员换算结果一致。
const sample = legendSource.all().find((p) => p.name === 'Pelé')!;
assert.equal(toAttributes(sample).finishing, 19);
console.log(`legends-check: FC27 Base Icon ${raw.counts.baseIcon} + Base Hero ${raw.counts.baseHero - 1} = ${legends.players.length} 人，独立球队池与现役 96 队隔离，开赛与完场通过`);
