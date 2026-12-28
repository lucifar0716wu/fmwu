/**
 * 带球段诊断：统计「一名球员连续持球」的段数、时长、推进距离，看看个人带球到底发生得怎么样。
 * 用法：npx tsx scripts/carry-check.ts [场数=20] [--teams real|demo]
 */
import { existsSync, readFileSync } from 'node:fs';
import { advance, createMatch, DEFAULT_PARAMS, demoTeams, RNG, startMatch } from '../src/engine/engine';
import { TICK } from '../src/engine/consts';
import type { MatchState, Team } from '../src/engine/types';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';

const args = process.argv.slice(2);
const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 20);
const teamMode = args.includes('--teams') ? args[args.indexOf('--teams') + 1] : 'demo';

function realTeams(): Team[] | null {
  const path = 'public/data/radar.json';
  if (!existsSync(path)) return null;
  const data = JSON.parse(readFileSync(path, 'utf8')) as { source: string; players: RadarProfile[]; extras: Record<string, Record<string, number>> };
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
let matches = 0;
let segments = 0;
let totalTicks = 0;
let totalDist = 0;
let long3 = 0;
let long6 = 0;
let long10 = 0;
let passes = 0;
const phaseDist: Record<string, { n: number; dist: number }> = {};

for (let i = 0; i < N; i++) {
  const rng = new RNG(9973 + i);
  const pair: [Team, Team] = teams && teams.length >= 2 ? [teams[i % teams.length], teams[(i + 7) % teams.length]] : demoTeams(rng);
  const s: MatchState = createMatch(pair, 4242 + i, DEFAULT_PARAMS, (i % 2) as 0 | 1);
  startMatch(s);
  let prevOwner = -1;
  let prevX = 0;
  let prevY = 0;
  let segDist = 0;
  let segTicks = 0;
  let segSide = 0;
  const flush = (): void => {
    if (prevOwner < 0 || segTicks < 2) return;
    segments++;
    totalTicks += segTicks;
    totalDist += segDist;
    if (segDist > 3) long3++;
    if (segDist > 6) long6++;
    if (segDist > 10) long10++;
    const ph = segSide === 0 ? 'home' : 'away';
    if (!phaseDist[ph]) phaseDist[ph] = { n: 0, dist: 0 };
    phaseDist[ph].n++;
    phaseDist[ph].dist += segDist;
  };
  while (!s.done) {
    advance(s, TICK);
    if (!s.done) {
      const b = s.ball;
      if (b.mode === 'held' && b.owner >= 0) {
        const p = s.players[b.owner];
        if (b.owner !== prevOwner) {
          flush();
          prevOwner = b.owner;
          prevX = p.x;
          prevY = p.y;
          segDist = 0;
          segTicks = 0;
          segSide = p.side;
        } else {
          segDist += Math.hypot(p.x - prevX, p.y - prevY);
          prevX = p.x;
          prevY = p.y;
          segTicks++;
        }
      } else if (prevOwner >= 0) {
        flush();
        prevOwner = -1;
        segDist = 0;
        segTicks = 0;
      }
    }
  }
  flush();
  passes += s.stats[0].passes + s.stats[1].passes;
  matches++;
}

const per = (v: number): string => (v / matches).toFixed(2);
console.log(`${matches} 场，${teamMode}`);
console.log(`每场传球 ${per(passes)}  连续持球段 ${per(segments)}  平均每段距离 ${(totalDist / Math.max(1, segments)).toFixed(2)}m  平均每段时长 ${((totalTicks / Math.max(1, segments)) * TICK).toFixed(2)}s`);
console.log(`带球段 >3m ${(100 * long3 / Math.max(1, segments)).toFixed(1)}%  >6m ${(100 * long6 / Math.max(1, segments)).toFixed(1)}%  >10m ${(100 * long10 / Math.max(1, segments)).toFixed(1)}%`);

const failures: string[] = [];
if (matches !== N || segments === 0) failures.push(`样本或持球段不足（matches=${matches}, segments=${segments}）`);
const avgDist = totalDist / Math.max(1, segments);
const avgSec = (totalTicks / Math.max(1, segments)) * TICK;
if (segments > 0 && (avgDist <= 0.1 || avgDist > 25 || avgSec <= 0.05 || avgSec > 20)) failures.push(`持球段均值异常（${avgDist.toFixed(2)}m / ${avgSec.toFixed(2)}s）`);
if (failures.length) {
  console.error('持球段检查失败：\n' + failures.join('\n'));
  process.exitCode = 1;
}
