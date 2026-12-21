/**
 * 参数扫描：一次跑多组参数，打印关键 KPI，省得一组一组手改。
 *
 * 用法：
 *   npx tsx scripts/sweep.ts [场数=30] [--teams demo|real] [--seed 1] --set "名称=值,名称=值" --set "名称=值"
 *
 * 每一组 --set 是一组覆盖参数（叠加在 DEFAULT_PARAMS 上），按顺序各跑一遍。
 */
import { existsSync, readFileSync } from 'node:fs';
import { createMatch, demoTeams, runToEnd, startMatch, RNG, DEFAULT_PARAMS } from '../src/engine/engine';
import type { Params, Team } from '../src/engine/types';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};
const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 30);
const teamMode = flag('teams') ?? 'demo';
const seed0 = Number(flag('seed') ?? 1);

const sets: Record<string, number>[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] !== '--set') continue;
  const o: Record<string, number> = {};
  for (const kv of (args[i + 1] ?? '').split(',')) {
    const [k, v] = kv.split('=');
    if (k && v !== undefined && k.trim() !== '') o[k.trim()] = Number(v);
  }
  sets.push(o);
}
if (!sets.length) sets.push({});

function realTeams(): Team[] | null {
  const path = 'public/data/radar.json';
  if (!existsSync(path)) return null;
  const data = JSON.parse(readFileSync(path, 'utf8')) as {
    source: string;
    players: RadarProfile[];
    extras: Record<string, Record<string, number>>;
  };
  const source = new MemoryRadarSource(data.players, data.source, data.extras);
  return source.teams().map((name, i) => {
    const profiles = source.byTeam(name);
    const extras: Record<string, ExtraAttr> = {};
    for (const p of profiles) {
      const e = extraFromSource(source, p.id);
      if (e) extras[p.id] = e;
    }
    return buildSquad(profiles, {
      name,
      short: `T${i}`,
      color: '#888',
      color2: '#fff',
      formation: i % 2 === 0 ? '4-3-3' : '4-4-2',
      extras,
    }).team;
  });
}

const teams = teamMode === 'demo' ? null : realTeams();

interface Row {
  shots: number;
  onTarget: number;
  goals: number;
  xg: number;
  corners: number;
  fouls: number;
  yellows: number;
  reds: number;
  pens: number;
  offsides: number;
  passes: number;
  passesOk: number;
  throwins: number;
  saves: number;
  hw: number;
  dr: number;
  aw: number;
  n: number;
  hShots: number;
  aShots: number;
  hGoals: number;
  aGoals: number;
  hCorners: number;
  aCorners: number;
}

function run(params: Params): Row {
  const r: Row = {
    shots: 0, onTarget: 0, goals: 0, xg: 0, corners: 0, fouls: 0, yellows: 0, reds: 0,
    pens: 0, offsides: 0, passes: 0, passesOk: 0, throwins: 0, saves: 0, hw: 0, dr: 0, aw: 0, n: 0,
    hShots: 0, aShots: 0, hGoals: 0, aGoals: 0, hCorners: 0, aCorners: 0,
  };
  for (let i = 0; i < N; i++) {
    const rng = new RNG(seed0 * 1000003 + i);
    let pair: [Team, Team];
    if (teams && teams.length >= 2) {
      const h = teams[Math.floor(rng.next() * teams.length)];
      let aw = teams[Math.floor(rng.next() * teams.length)];
      if (aw === h) aw = teams[(teams.indexOf(h) + 1) % teams.length];
      pair = [h, aw];
    } else {
      pair = demoTeams(rng);
    }
    const s = createMatch(pair, seed0 * 7919 + i, params, (i % 2) as 0 | 1);
    startMatch(s);
    runToEnd(s);
    if (!s.done) continue;
    const [a, b] = s.stats;
    r.n++;
    r.shots += a.shots + b.shots;
    r.onTarget += a.onTarget + b.onTarget;
    r.goals += a.goals + b.goals;
    r.xg += a.xg + b.xg;
    r.corners += a.corners + b.corners;
    r.fouls += a.fouls + b.fouls;
    r.yellows += a.yellows + b.yellows;
    r.reds += a.reds + b.reds;
    r.pens += a.penalties + b.penalties;
    r.offsides += a.offsides + b.offsides;
    r.passes += a.passes + b.passes;
    r.passesOk += a.passesOk + b.passesOk;
    r.saves += a.saves + b.saves;
    r.hShots += a.shots;
    r.aShots += b.shots;
    r.hGoals += a.goals;
    r.aGoals += b.goals;
    r.hCorners += a.corners;
    r.aCorners += b.corners;
    for (const e of s.events) if (e.type === 'throwin') r.throwins++;
    if (a.goals > b.goals) r.hw++;
    else if (a.goals < b.goals) r.aw++;
    else r.dr++;
  }
  return r;
}

const cols: [string, (r: Row) => string][] = [
  ['射门/队', (r) => (r.shots / 2 / r.n).toFixed(1)],
  ['射正/队', (r) => (r.onTarget / 2 / r.n).toFixed(2)],
  ['进球/队', (r) => (r.goals / 2 / r.n).toFixed(2)],
  ['xG/队', (r) => (r.xg / 2 / r.n).toFixed(2)],
  ['角球/队', (r) => (r.corners / 2 / r.n).toFixed(2)],
  ['犯规/队', (r) => (r.fouls / 2 / r.n).toFixed(1)],
  ['黄牌/队', (r) => (r.yellows / 2 / r.n).toFixed(2)],
  ['红牌/场', (r) => (r.reds / r.n).toFixed(2)],
  ['点球/场', (r) => (r.pens / r.n).toFixed(2)],
  ['越位/队', (r) => (r.offsides / 2 / r.n).toFixed(1)],
  ['界外球/场', (r) => (r.throwins / r.n).toFixed(1)],
  ['传球/队', (r) => (r.passes / 2 / r.n).toFixed(0)],
  ['成功率%', (r) => ((100 * r.passesOk) / Math.max(1, r.passes)).toFixed(1)],
  ['主/平/客%', (r) => `${((100 * r.hw) / r.n).toFixed(0)}/${((100 * r.dr) / r.n).toFixed(0)}/${((100 * r.aw) / r.n).toFixed(0)}`],
  ['主/客射门', (r) => `${(r.hShots / r.n).toFixed(1)}/${(r.aShots / r.n).toFixed(1)}`],
  ['主/客进球', (r) => `${(r.hGoals / r.n).toFixed(2)}/${(r.aGoals / r.n).toFixed(2)}`],
  ['主/客角球', (r) => `${(r.hCorners / r.n).toFixed(1)}/${(r.aCorners / r.n).toFixed(1)}`],
];

const head = `目标      13.9   4.40   1.40   1.51   4.90   11.7   2.08   0.17   0.27   4.0   22.5    450   82.0  42/30/28  14.2/11.7  1.62/1.34  5.6/4.7`;
console.log(`每组 ${N} 场，${teamMode}，seed ${seed0}`);
console.log(`${'组'.padEnd(4)} ${cols.map(([n]) => n.padStart(9)).join(' ')}`);
console.log(`${'目标'.padEnd(4)} ${head.split(' ').slice(1).map((x) => x.padStart(9)).join(' ')}`);
sets.forEach((o, i) => {
  const params: Params = { ...DEFAULT_PARAMS, ...o };
  const r = run(params);
  const label = Object.keys(o).length
    ? Object.entries(o)
        .map(([k, v]) => `${k}=${v}`)
        .join(' ')
        .slice(0, 60)
    : '默认';
  console.log(`${String(i + 1).padEnd(4)} ${cols.map(([, f]) => f(r).padStart(9)).join(' ')}   ${label}`);
});
