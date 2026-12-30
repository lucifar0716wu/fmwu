/**
 * 为 8 队梦幻选秀生成「能力均衡的 8 个球员池」。
 *
 * 规则：
 * - 全体现役 + 传奇/英雄球员（互不重复）按能力值（16 项引擎属性之和）从高到低排序；
 * - 蛇形分配到 A1–A8：第 1 轮 A1→A8，第 2 轮 A8→A1，依次往复；
 * - 因此每组拿到几乎相同的能力分布（前 16 名每组 2 人、前 56 名每组 7 人、前 176 名每组 22 人）；
 * - 每人最多选 18 人；门将 2–3 人、其余三个位置各 5–8 人。
 *
 * 输出 public/data/draft-groups.json，UI 和本地服务共用。
 * 用法：npx tsx scripts/build-draft-groups.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { sourceFromBundle } from '../src/data/radar';
import { toAttributes } from '../src/data/sofascore';
import { ATTR_KEYS } from '../src/ui/labels';
import { LEAGUE8_IDS } from '../src/data/league8';

const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const live = sourceFromBundle(read('public/data/radar.json'));
const legends = sourceFromBundle(read('public/data/fc27-legends.json'));
const all = [...live.all(), ...legends.all()];
const ability = (p: ReturnType<typeof live.all>[number]) => ATTR_KEYS.reduce((s, k) => s + toAttributes(p)[k], 0);
const sorted = all.slice().sort((a, b) => ability(b) - ability(a) || a.id.localeCompare(b.id));

const accounts = [...LEAGUE8_IDS];
const groups: Record<string, Array<{ id: string; ability: number; pos: string }>> = Object.fromEntries(accounts.map((a) => [a, []]));
sorted.forEach((p, idx) => {
  const round = Math.floor(idx / accounts.length);
  const slot = idx % accounts.length;
  const account = accounts[round % 2 === 0 ? slot : accounts.length - 1 - slot];
  groups[account].push({ id: p.id, ability: ability(p), pos: p.pos });
});

// 不变式检查：全部球员恰好出现一次；能力分层均分；位置足够选人。
const seen = new Set<string>();
for (const a of accounts) for (const p of groups[a]) {
  if (seen.has(p.id)) throw Error('duplicate player ' + p.id);
  seen.add(p.id);
}
if (seen.size !== all.length) throw Error(`group union ${seen.size} != ${all.length}`);
const top16 = sorted.slice(0, 16).map((p) => p.id);
const top56 = sorted.slice(0, 56).map((p) => p.id);
const top176 = sorted.slice(0, 176).map((p) => p.id);
const summary = accounts.map((a) => {
  const ids = new Set(groups[a].map((p) => p.id));
  const pos = { G: 0, D: 0, M: 0, F: 0 } as Record<string, number>;
  for (const p of groups[a]) pos[p.pos] = (pos[p.pos] ?? 0) + 1;
  const avg = groups[a].reduce((s, p) => s + p.ability, 0) / groups[a].length;
  return {
    account: a, size: groups[a].length, avg: Math.round(avg * 10) / 10,
    max: Math.max(...groups[a].map((p) => p.ability)),
    top16: top16.filter((id) => ids.has(id)).length,
    top56: top56.filter((id) => ids.has(id)).length,
    top176: top176.filter((id) => ids.has(id)).length,
    pos,
  };
});
for (const s of summary) {
  if (s.size !== summary[0].size && s.size !== summary[0].size + 1) throw Error('group sizes uneven: ' + s.size);
  if (s.top16 !== 2 || s.top56 !== 7 || s.top176 !== 22) throw Error('tier distribution uneven ' + JSON.stringify(s));
  if (s.pos.G < 3 || s.pos.D < 18 || s.pos.M < 18 || s.pos.F < 18) throw Error('group position pool too small ' + JSON.stringify(s));
}
const avgSpread = Math.max(...summary.map((s) => s.avg)) - Math.min(...summary.map((s) => s.avg));
if (avgSpread > 3) throw Error('group ability average spread too wide: ' + avgSpread);

const out = {
  version: 1,
  snake: accounts,
  maxSquad: 18,
  positionMin: { G: 2, D: 0, M: 0, F: 0 },
  positionMax: { G: 3, D: 18, M: 18, F: 18 },
  source: 'radar-2026-12-17+fc27-legends (women removed)',
  built: new Date().toISOString(),
  groups,
};
writeFileSync('public/data/draft-groups.json', JSON.stringify(out));
console.log('draft groups written', summary.length, 'groups', seen.size, 'players');
console.table(summary);
console.log('ability average spread', avgSpread.toFixed(2));
