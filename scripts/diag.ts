/**
 * 诊断：看射门从哪儿来、控球链怎么结束、各项事件的数量级。
 * 用法：npx tsx scripts/diag.ts [场数=100] [--teams demo|real|auto] [--shots]
 */
import { existsSync, readFileSync } from 'node:fs';
import { createMatch, demoTeams, runToEnd, startMatch, RNG, DEFAULT_PARAMS } from '../src/engine/engine';
import { PITCH_L, PITCH_W } from '../src/engine/consts';
import type { MatchState, Params, Team } from '../src/engine/types';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};
const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 100);
const teamMode = flag('teams') ?? 'demo';
const showShots = args.includes('--shots');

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
const params: Params = { ...DEFAULT_PARAMS };

const evCount = new Map<string, number>();
const distBuckets = [0, 6, 11, 16.5, 22, 30, 200];
const distN = new Array(distBuckets.length - 1).fill(0);
const distXg = new Array(distBuckets.length - 1).fill(0);
const xgBuckets = [0, 0.03, 0.06, 0.1, 0.2, 0.35, 1.01];
const xgN = new Array(xgBuckets.length - 1).fill(0);
let matches = 0;
let chains = 0;
let passes = 0;
let passesOk = 0;
let shots = 0;
let goals = 0;
let blocked = 0;
let onTarget = 0;
let inBoxShots = 0;
let totalTicks = 0;
let possTicks = 0;

for (let i = 0; i < N; i++) {
  const rng = new RNG(9973 + i);
  let pair: [Team, Team];
  if (teams && teams.length >= 2) {
    const h = teams[i % teams.length];
    const aw = teams[(i + 1 + Math.floor(i / teams.length)) % teams.length];
    pair = [h, aw === h ? teams[(i + 2) % teams.length] : aw];
  } else {
    pair = demoTeams(rng);
  }
  const s: MatchState = createMatch(pair, 4242 + i, params, (i % 2) as 0 | 1);
  startMatch(s);
  runToEnd(s);
  if (!s.done) continue;
  matches++;
  chains += s.chains[0] + s.chains[1];
  passes += s.stats[0].passes + s.stats[1].passes;
  passesOk += s.stats[0].passesOk + s.stats[1].passesOk;
  shots += s.stats[0].shots + s.stats[1].shots;
  goals += s.stats[0].goals + s.stats[1].goals;
  blocked += s.stats[0].blocked + s.stats[1].blocked;
  onTarget += s.stats[0].onTarget + s.stats[1].onTarget;
  totalTicks += Math.round(s.t / 0.1);
  possTicks += s.possTicks[0] + s.possTicks[1];
  for (const e of s.events) {
    evCount.set(e.type, (evCount.get(e.type) ?? 0) + 1);
    if (e.type !== 'shot') continue;
    const dirx = (e.side === 0 ? 1 : -1) * (e.half === 1 ? 1 : -1);
    const gx = dirx > 0 ? PITCH_L : 0;
    const d = Math.hypot(gx - e.x, PITCH_W / 2 - e.y);
    if (Math.abs(gx - e.x) <= 16.5 && Math.abs(e.y - PITCH_W / 2) <= 20.16) inBoxShots++;
    for (let b = 0; b < distBuckets.length - 1; b++) {
      if (d >= distBuckets[b] && d < distBuckets[b + 1]) {
        distN[b]++;
        distXg[b] += e.xg;
        break;
      }
    }
    for (let b = 0; b < xgBuckets.length - 1; b++) {
      if (e.xg >= xgBuckets[b] && e.xg < xgBuckets[b + 1]) {
        xgN[b]++;
        break;
      }
    }
    if (showShots && i === 0) {
      console.log(`  ${e.clock.toFixed(0).padStart(5)}s side${e.side} d=${d.toFixed(1).padStart(5)} xg=${e.xg.toFixed(3)} ${e.detail}`);
    }
  }
}

const per = (v: number): string => (v / matches).toFixed(2);
const perTeam = (v: number): string => (v / matches / 2).toFixed(2);
console.log(`${matches} 场，${teamMode}`);
console.log(`每队每场：射门 ${perTeam(shots)}  射正 ${perTeam(onTarget)}  进球 ${perTeam(goals)}  传球 ${perTeam(passes)}  控球链 ${perTeam(chains)}`);
console.log(`传球成功率 ${((100 * passesOk) / Math.max(1, passes)).toFixed(1)}%  每次控球链传球 ${(passes / Math.max(1, chains)).toFixed(2)}`);
console.log(`封堵率 ${((100 * blocked) / Math.max(1, shots)).toFixed(1)}%  禁区内射门占比 ${((100 * inBoxShots) / Math.max(1, shots)).toFixed(1)}%`);
console.log(`有效比赛时间 ${(possTicks / 10 / matches).toFixed(0)}s / 场（总 ${(totalTicks / 10 / matches).toFixed(0)}s）`);
console.log('\n射门距离分布：');
for (let b = 0; b < distBuckets.length - 1; b++) {
  const lo = distBuckets[b];
  const hi = distBuckets[b + 1];
  const label = hi > 100 ? `${lo}m+` : `${lo}-${hi}m`;
  const pct = (100 * distN[b]) / Math.max(1, shots);
  console.log(`  ${label.padEnd(9)} ${pct.toFixed(1).padStart(5)}%  平均 xG ${(distXg[b] / Math.max(1, distN[b])).toFixed(3)}`);
}
console.log('\n射门 xG 分布：');
for (let b = 0; b < xgBuckets.length - 1; b++) {
  const pct = (100 * xgN[b]) / Math.max(1, shots);
  console.log(`  ${xgBuckets[b].toFixed(2)}-${xgBuckets[b + 1].toFixed(2)}  ${pct.toFixed(1).padStart(5)}%`);
}
console.log('\n每场事件：');
for (const [k, v] of [...evCount.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${k.padEnd(13)} ${per(v)}`);
}
