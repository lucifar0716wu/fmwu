/**
 * 决策漏斗：每场里持球人做了多少次决策、各选了什么、球到点后怎么结算、抢断尝试赢了几次。
 * 用法：npx tsx scripts/funnel.ts [场数=20] [--teams demo|real]
 */
import { existsSync, readFileSync } from 'node:fs';
import { createMatch, demoTeams, runToEnd, startMatch, RNG, DEFAULT_PARAMS } from '../src/engine/engine';
import { DBG, resetDbg } from '../src/engine/debug';
import type { Params, Team } from '../src/engine/types';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};
const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 20);
const teamMode = flag('teams') ?? 'demo';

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

const keys = Object.keys(DBG) as (keyof typeof DBG)[];
const tot: Record<string, number> = Object.fromEntries(keys.map((k) => [k, 0]));
let done = 0;
for (let i = 0; i < N; i++) {
  const rng = new RNG(31337 + i);
  let pair: [Team, Team];
  if (teams && teams.length >= 2) {
    const h = teams[i % teams.length];
    let aw = teams[(i + 1 + Math.floor(i / teams.length)) % teams.length];
    if (aw === h) aw = teams[(i + 2) % teams.length];
    pair = [h, aw];
  } else {
    pair = demoTeams(rng);
  }
  resetDbg();
  const s = createMatch(pair, 9001 + i, params, (i % 2) as 0 | 1);
  startMatch(s);
  runToEnd(s);
  if (!s.done) continue;
  done++;
  for (const k of keys) tot[k] += DBG[k];
}

const per = (k: keyof typeof DBG): number => tot[k] / Math.max(1, done);
const pct = (a: keyof typeof DBG, b: keyof typeof DBG): string =>
  tot[b] > 0 ? ((100 * tot[a]) / tot[b]).toFixed(1) + '%' : '-';
console.log(`${done} 场，${teamMode}；以下都是每场平均`);
console.log('\n持球人决策：');
console.log(`  射门 ${per('decideShots').toFixed(1)}  传球 ${per('decidePasses').toFixed(1)}  带球 ${per('decideDribbles').toFixed(1)}  解围 ${per('decideClears').toFixed(1)}`);
const dec = tot.decideShots + tot.decidePasses + tot.decideDribbles + tot.decideClears;
console.log(`  合计 ${(dec / Math.max(1, done)).toFixed(1)} 次/场`);
console.log('\n球到点结算：');
console.log(`  接稳 ${per('arriveReceive').toFixed(1)}  被断 ${per('arriveIntercept').toFixed(1)}  无主 ${per('arriveLoose').toFixed(1)}  越位 ${per('arriveOffside').toFixed(1)}  停球失误 ${per('arriveMiscontrol').toFixed(1)}`);
console.log(`  传中头球攻门 ${per('arriveHeaderShot').toFixed(1)}  头球解围 ${per('arriveHeaderClear').toFixed(1)}`);
console.log(`  途中断球 ${per('laneCuts').toFixed(1)}  空中解围 ${per('airCuts').toFixed(1)}`);
console.log(`  拿到球权 ${per('takeBall').toFixed(1)} 次/场`);
console.log('\n抢断：');
console.log(`  尝试 ${per('tackleAttempts').toFixed(1)}  成功 ${per('tackleWins').toFixed(1)}（${pct('tackleWins', 'tackleAttempts')}）  干净 ${per('tackleClean').toFixed(1)}  被过 ${per('tackleLost').toFixed(1)}  犯规 ${per('tackleFouls').toFixed(1)}（${pct('tackleFouls', 'tackleAttempts')}）`);
