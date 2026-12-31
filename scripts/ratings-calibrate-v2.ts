/**
 * 离线评分校准 v2：不修改 public/data/radar.json、不写入 league8.db。
 * 目标：保留 16 项能力，用外部 FC27 overall 作为总能力锚点，压制极端值。
 * 生成 docs/validation/20261231-ratings-v2/ 下的审计文件。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { sourceFromBundle, type RadarProfile } from '../src/data/radar';
import { toAttributes } from '../src/data/sofascore';
import type { Attributes } from '../src/engine/types';
import { ATTR_KEYS } from '../src/ui/labels';

const OUT = 'docs/validation/20261231-ratings-v2';
mkdirSync(OUT, { recursive: true });

const active = sourceFromBundle(JSON.parse(readFileSync('public/data/radar.json', 'utf8')));
const legends = sourceFromBundle(JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8')));
const profiles = [...active.all(), ...legends.all()];

const market = new Map<string, number>();
if (existsSync('public/data/market-values.json')) {
  const file = JSON.parse(readFileSync('public/data/market-values.json', 'utf8')) as {
    entries: Array<{ id: string; overall?: number }>;
  };
  for (const e of file.entries) {
    if (typeof e.overall === 'number') market.set(e.id, e.overall);
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const attrSum = (a: Attributes) => ATTR_KEYS.reduce((s, k) => s + a[k], 0);
const totalOf = (p: RadarProfile) => attrSum(toAttributes(p));

/**
 * 外部总评 -> 16 项总和的目标区间。
 * 现役：FC27 90 => 220；91 => 223；86 => 208；75 => 175。
 * 传奇：90 => 220；93 => 232；94 => 236；95 => 240。
 * 只作为离线 v2，不改当前赛季。
 */
function targetFor(p: RadarProfile, overall: number | undefined, current: number) {
  if (overall == null) return clamp(current, 120, 241);
  const legend = p.id.startsWith('fc27-');
  if (legend) return clamp(Math.round(220 + (overall - 90) * 4), 180, 241);
  return clamp(Math.round(160 + (overall - 70) * 3), 120, 225);
}

/** 少量已确认的球探修正，先修关键身体/终结项，再整体缩放。 */
const overrides: Record<string, Partial<Attributes>> = {
  // Haaland: 当前 186，力量/争顶仅 8；按真实中锋模板补身体与终结。
  '839956': {
    pace: 14, finishing: 19, offBall: 17, firstTouch: 14,
    strength: 15, aerial: 15, composure: 17, anticipation: 16,
  },
};

function fitToTarget(source: Attributes, target: number, floors: Partial<Attributes>): Attributes {
  const out = { ...source } as Attributes;
  const factor = target / Math.max(1, attrSum(source));
  const next = {} as Record<keyof Attributes, number>;
  for (const k of ATTR_KEYS) next[k] = clamp(Math.round(out[k] * factor), 1, 20);
  let diff = target - ATTR_KEYS.reduce((s, k) => s + next[k], 0);
  while (diff !== 0) {
    if (diff > 0) {
      const k = ATTR_KEYS.filter((x) => next[x] < 20).sort((a, b) => (20 - next[b]) - (20 - next[a]))[0];
      if (!k) break;
      next[k]++; diff--;
    } else {
      const floorOf = (x: keyof Attributes) => floors[x] ?? 1;
      const k = ATTR_KEYS.filter((x) => next[x] > floorOf(x) && next[x] > 1)
        .sort((a, b) => (next[b] - floorOf(b)) - (next[a] - floorOf(a)))[0];
      if (!k) break;
      next[k]--; diff++;
    }
  }
  return next as Attributes;
}

const rows = profiles.map((p) => {
  const oldAttrs = toAttributes(p);
  const oldTotal = attrSum(oldAttrs);
  const overall = market.get(p.id);
  const target = targetFor(p, overall, oldTotal);
  const base = { ...oldAttrs, ...(overrides[p.id] ?? {}) } as Attributes;
  const floors: Partial<Attributes> = {};
  for (const k of ATTR_KEYS) {
    const overrideValue = overrides[p.id]?.[k];
    floors[k] = overrideValue != null ? Math.max(1, Math.min(20, overrideValue)) : 1;
  }
  const newAttrs = fitToTarget(base, target, floors);
  return {
    id: p.id, name: p.name, team: p.team, pos: p.pos, source: p.source,
    overall, oldTotal, target, newTotal: attrSum(newAttrs),
    oldAttrs, newAttrs,
  };
});

const byOld = [...rows].sort((a, b) => b.oldTotal - a.oldTotal);
const byNew = [...rows].sort((a, b) => b.newTotal - a.newTotal);
const show = (r: (typeof rows)[number]) => ({
  id: r.id, name: r.name, team: r.team, pos: r.pos, overall: r.overall,
  oldTotal: r.oldTotal, newTotal: r.newTotal,
  old: r.oldAttrs, new: r.newAttrs,
});
const count = (list: (typeof rows)[number][], threshold: number) => ({
  all: list.filter((r) => r.oldTotal >= threshold).length,
  active: list.filter((r) => !r.id.startsWith('fc27-') && r.oldTotal >= threshold).length,
  legend: list.filter((r) => r.id.startsWith('fc27-') && r.oldTotal >= threshold).length,
});
const newCount = (list: (typeof rows)[number][], threshold: number) => ({
  all: list.filter((r) => r.newTotal >= threshold).length,
  active: list.filter((r) => !r.id.startsWith('fc27-') && r.newTotal >= threshold).length,
  legend: list.filter((r) => r.id.startsWith('fc27-') && r.newTotal >= threshold).length,
});

const examples = ['839956', '1402912', '992587', '795222', '831005', '108579', 'fc27-legend:1397', 'fc27-legend:190042']
  .map((id) => rows.find((r) => r.id === id))
  .filter((r): r is (typeof rows)[number] => !!r)
  .map(show);

const audit = {
  built: new Date().toISOString(),
  formula: {
    active: 'target = 160 + (FC27 overall - 70) * 3, clamp 120..225',
    legend: 'target = 220 + (FC27 overall - 90) * 4, clamp 180..241',
    scoring: '16 attrs proportional fit; Haaland physical/finishing scout override',
    notUsedByCurrentSeason: true,
  },
  counts: {
    players: rows.length,
    old220: count(rows, 220), new220: newCount(rows, 220),
    old230: count(rows, 230), new230: newCount(rows, 230),
    oldTop: byOld.slice(0, 15).map(show),
    newTop: byNew.slice(0, 15).map(show),
    oldBottom: byOld.slice(-15).map(show),
    newBottom: byNew.slice(-15).map(show),
    examples,
  },
};
writeFileSync(`${OUT}/audit.json`, JSON.stringify(audit, null, 2));
const ratings: Record<string, unknown> = {};
for (const r of rows) ratings[r.id] = { name: r.name, pos: r.pos, team: r.team, source: r.source, overall: r.overall, oldTotal: r.oldTotal, newTotal: r.newTotal, attrs: r.newAttrs };
writeFileSync(`${OUT}/ratings-v2.json`, JSON.stringify({ version: 'v2-offline', built: audit.built, formula: audit.formula, players: ratings }));

console.log(JSON.stringify({
  players: rows.length,
  old220: audit.counts.old220, new220: audit.counts.new220,
  old230: audit.counts.old230, new230: audit.counts.new230,
  examples: examples.map((r: any) => `${r.name}:${r.oldTotal}->${r.newTotal}`),
  top: byNew.slice(0, 8).map((r) => `${r.name}(${r.oldTotal}->${r.newTotal})`),
  bottom: byNew.slice(-5).map((r) => `${r.name}(${r.oldTotal}->${r.newTotal})`),
}, null, 2));
