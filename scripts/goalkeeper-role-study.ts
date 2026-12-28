/** Paired sweeper-keeper study measuring advanced positioning and ball claims. */
import { writeFileSync } from 'node:fs';
import { advance, createMatch, demoTeams, RNG, setTacticRole, startMatch } from '../src/engine/engine';
import { CENTER_Y, TICK } from '../src/engine/consts';
import { toLocal } from '../src/engine/geom';
import { realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';
import type { Player, Side, Team } from '../src/engine/types';

const [rawN = '64', rawSeed = '20261224', output, mode = 'demo'] = process.argv.slice(2);
const n = Number(rawN);
const seed = Number(rawSeed);
if (!Number.isInteger(n) || n < 32 || n % 2 !== 0 || !Number.isSafeInteger(seed) || !['demo', 'real'].includes(mode)) {
  throw new Error('用法：goalkeeper-role-study [配对数≥32且为偶数] [种子] [输出文件] [demo|real]');
}

const sourceTeams = mode === 'real' ? realTeams(null) : demoTeams(new RNG(seed ^ 0x4d3a21));
if (!sourceTeams?.length) throw new Error('找不到门将角色研究阵容');
const baseTeam = sourceTeams[0];

type Sample = {
  defensiveTicks: number;
  meanKeeperU: number;
  advancedShare: number;
  eligiblePassTicks: number;
  sweepTargetShare: number;
  claims: number;
  outsideTargets: number;
  outsideWins: number;
  outsideLost: number;
  outsideClearances: number;
  outsideMisses: number;
  interceptions: number;
  saves: number;
  opponentShots: number;
  opponentXg: number;
  opponentGoals: number;
};
type Pair = { control: Sample; sweeper: Sample };

function cloneTeam(team: Team): Team {
  return {
    ...team,
    players: team.players.map((p) => ({ ...p, attr: { ...p.attr }, traits: p.traits ? [...p.traits] : undefined })),
    subs: team.subs.map((p) => ({ ...p, attr: { ...p.attr }, traits: p.traits ? [...p.traits] : undefined })),
  };
}

function trial(index: number, side: Side, sweeper: boolean): Sample {
  const teams: [Team, Team] = [cloneTeam(baseTeam), cloneTeam(baseTeam)];
  const firstKick = Math.floor(index / 2) % 2 as Side;
  const s = createMatch(teams, seed * 7919 + index, undefined, firstKick);
  s.aiSides = [false, false];
  const keeper = s.players.find((p): p is Player => p.side === side && p.onPitch && p.roleGroup === 'GK');
  if (!keeper) throw new Error(`no goalkeeper for side ${side}`);
  if (sweeper && !setTacticRole(s, keeper.id, 'GKS', 'defend')) throw new Error('cannot assign GKS');
  startMatch(s);

  let defensiveTicks = 0;
  let keeperU = 0;
  let advancedTicks = 0;
  let eligiblePassTicks = 0;
  let sweepTargetTicks = 0;
  let claims = 0, outsideTargets = 0, outsideWins = 0, outsideLost = 0;
  let chase: import('../src/engine/types').Flight | null = null;
  let awaiting = 0, outsideClearances=0, outsideMisses=0;
  let guard = 0;
  while (!s.done && guard++ < 100000) {
    const previousOwner = s.ball.owner;
    advance(s, TICK);
    const flight = s.ball.mode === 'flight' ? s.ball.flight : null;
    const targetU = flight ? toLocal(s, side, flight.x1, flight.y1)[0] : Infinity;
    const opponentControlPass = !!flight && !flight.shot && flight.action === 'control' &&
      s.players[flight.from]?.side !== side && targetU <= 34 &&
      Math.abs(flight.y1 - CENTER_Y) <= 14;
    const targetX = flight?.x1;
    const targetY = flight?.y1;

    if (s.phase === 'play' && s.possSide !== side && keeper.onPitch) {
      defensiveTicks++;
      keeperU += toLocal(s, side, keeper.x, keeper.y)[0];
      if (Math.abs(toLocal(s, side, keeper.x, keeper.y)[0]) > 9) advancedTicks++;
    }
    if (chase && flight!==chase) {
      const result=chase.sweep?.result;
      if (result==='clear') outsideClearances++;
      if (result==='miss') outsideMisses++;
      awaiting=result==='clear'?0:s.t+1.5;
      chase=null;
    }
    if (awaiting && (s.t>awaiting || s.phase!=='play')) awaiting=0;
    if (awaiting && s.ball.mode==='held') {
      if(s.ball.owner===keeper.id) outsideWins++;
      if(s.players[s.ball.owner].side!==side) outsideLost++;
      awaiting=0;
    }
    if (opponentControlPass && keeper.onPitch && s.phase === 'play') {
      eligiblePassTicks++;
      if (Math.hypot(keeper.tx - targetX!, keeper.ty - targetY!) < 0.05) {
        sweepTargetTicks++;
        if (targetU>16.5 && chase!==flight) { chase=flight; outsideTargets++; }
      }
    }
    if (s.ball.mode === 'held' && s.ball.owner === keeper.id && previousOwner !== keeper.id) claims++;
  }
  if (!s.done) throw new Error(`simulation failed to finish at pair ${index}`);
  const keeperStats = s.players[keeper.id].st;
  const opponent = s.stats[1 - side];
  return {
    defensiveTicks,
    meanKeeperU: keeperU / Math.max(1, defensiveTicks),
    advancedShare: advancedTicks / Math.max(1, defensiveTicks),
    eligiblePassTicks,
    sweepTargetShare: sweepTargetTicks / Math.max(1, eligiblePassTicks),
    claims, outsideTargets, outsideWins, outsideLost, outsideClearances, outsideMisses,
    interceptions: keeperStats.interceptions,
    saves: keeperStats.saves,
    opponentShots: opponent.shots,
    opponentXg: opponent.xg,
    opponentGoals: opponent.goals,
  };
}

function pair(index: number): Pair {
  const side = index % 2 as Side;
  return { control: trial(index, side, false), sweeper: trial(index, side, true) };
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

const rows = await parallel(import.meta.url, n, pair);
if (!rows) process.exit(0);
const metrics = Object.keys(rows[0].control) as (keyof Sample)[];
const comparisons = Object.fromEntries(metrics.map((metric) => {
  const base = rows.map((row) => row.control[metric]);
  const role = rows.map((row) => row.sweeper[metric]);
  const delta = role.map((value, index) => value - base[index]);
  const avg = mean(delta);
  const sd = Math.sqrt(delta.reduce((sum, value) => sum + (value - avg) ** 2, 0) / Math.max(1, delta.length - 1));
  const half = 1.96 * sd / Math.sqrt(Math.max(1, delta.length));
  return [metric, { control: +mean(base).toFixed(4), sweeper: +mean(role).toFixed(4), delta: +avg.toFixed(4), ci95: [+(avg - half).toFixed(4), +(avg + half).toFixed(4)] }];
}));
const report = {
  mode,
  seed,
  pairs: n,
  matches: n * 2,
  lineup: `fixed mirrored ${mode} squad (${baseTeam.name})`,
  ai: false,
  sideBalanced: true,
  kickoffBalanced: true,
  sampleSeconds: TICK,
  methods: 'Matched seed, goalkeeper, opponent, formations, side, and kickoff. Only the tested goalkeeper role changes. Sweep target share counts the goalkeeper being directed at a central opponent-controlled pass ending within 34 metres of the goal line.',
  metrics: comparisons,
};
if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ mode, seed, pairs: n, matches: n * 2, metrics: Object.fromEntries(
  ['meanKeeperU', 'advancedShare', 'eligiblePassTicks', 'sweepTargetShare', 'claims', 'outsideTargets', 'outsideWins', 'outsideLost', 'outsideClearances', 'outsideMisses', 'interceptions', 'opponentShots', 'opponentXg', 'opponentGoals']
    .map((metric) => [metric, comparisons[metric]]),
) }, null, 2));
