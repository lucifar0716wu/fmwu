import { writeFileSync } from 'node:fs';
import { DEFAULT_PARAMS, runToEnd, startMatch } from '../src/engine/engine';
import { fixture, realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';

const [n = '500', mode = 'demo', seed = '2026', output, config, aiMode = 'on'] = process.argv.slice(2);
if (!['real', 'demo'].includes(mode)) throw Error('球队来源错误');
if (!['on', 'off', 'no-subs'].includes(aiMode)) throw Error('AI 模式必须为 on、off 或 no-subs');
const teams = mode === 'real' && process.env.FM_SHARD !== undefined ? realTeams(null) : null;
if (mode === 'real' && process.env.FM_SHARD !== undefined && !teams?.length) throw Error('真实数据不可用');
const params = { ...DEFAULT_PARAMS };
if (config) for (const kv of config.split(',')) {
  const [key, raw] = kv.split('=');
  if (!(key in params) || !Number.isFinite(+raw)) throw Error(kv);
  Object.assign(params, { [key]: +raw });
}
function play(i: number) {
  const s = fixture(i, +seed, teams, params);
  if (aiMode === 'off') s.aiSides = [false, false];
  if (aiMode === 'no-subs') s.maxSubs = 0;
  startMatch(s);
  runToEnd(s);
  if (!s.done) throw Error('未完场 ' + i);
  const [h, a] = s.stats;
  const players = s.players.filter(p => p.played);
  const roleMetrics: Record<string,number> = {};
  for (const role of ['GK','DEF','MID','FWD'] as const) {
    const rated=players.filter(p=>p.slotRole===role&&p.st.rating>0);
    const key=role.toLowerCase();
    roleMetrics[`rating${key}Sum`]=rated.reduce((sum,p)=>sum+p.st.rating,0);
    roleMetrics[`rating${key}Count`]=rated.length;
  }
  const incoming=s.events.filter(e=>e.type==='sub'&&e.player>=0).map(e=>s.players[e.player]).filter(Boolean);
  const shots = s.events.filter(e => e.type === 'shot');
  const corners = s.events.filter(e => e.type === 'corner');
  const count = (events: typeof shots, gap: number) => events.filter((e, j) => j && events[j-1].side === e.side && e.t - events[j-1].t <= gap).length;
  return {
    open: shots.filter(e => e.shotKind==='open').length, headers: shots.filter(e => e.shotKind==='header').length,
    oneVone:shots.filter(e=>e.oneOnOne).length, fk:shots.filter(e=>e.shotKind==='freekick').length,
    attempts:h.duelAttempts+a.duelAttempts, cutbacks:h.cutbacks+a.cutbacks, wide:h.widePasses+a.widePasses, back:h.backPasses+a.backPasses,
    passLength:(h.passMetres+a.passMetres)/(h.passes+a.passes), presses:h.highPressTicks+a.highPressTicks,
    goals:h.goals+a.goals, shots:h.shots+a.shots, onTarget:h.onTarget+a.onTarget, xg:h.xg+a.xg,
    corners:h.corners+a.corners, fouls:h.fouls+a.fouls, offsides:h.offsides+a.offsides, yellows:h.yellows+a.yellows,
    reds:h.reds+a.reds, penalties:h.penalties+a.penalties, saves:h.saves+a.saves, blocked:h.blocked+a.blocked,
    tackles:h.tackles+a.tackles, interceptions:h.interceptions+a.interceptions, passes:h.passes+a.passes, completed:h.passesOk+a.passesOk,
    homeGoals:h.goals, awayGoals:a.goals, homeShots:h.shots, awayShots:a.shots, homeWins:+(h.goals>a.goals), draws:+(h.goals===a.goals),
    liveMin:(s.possTicks[0]+s.possTicks[1])/600, switches:s.chains[0]+s.chains[1], closeShots:count(shots,5),
    repeatCorners:count(corners,params.cornerPause+6), tens:players.filter(p=>p.st.rating===10).length,
    subs:s.subsUsed[0]+s.subsUsed[1], endFitness:players.filter(p=>p.onPitch).reduce((v,p)=>v+p.stamina,0)/players.filter(p=>p.onPitch).length,
    shutout:+(a.goals+h.goals===0), bothScore:+(a.goals*h.goals>0), over25:+(a.goals+h.goals>=3),
    ratingSum:players.reduce((sum,p)=>sum+p.st.rating,0),rated:players.filter(p=>p.st.rating>0).length,
    rating9Plus:players.filter(p=>p.st.rating>=9).length,
    incomingRated:incoming.filter(p=>p.st.rating>0).length,incomingCount:incoming.length,
    ...roleMetrics,
  };
}
const rows = await parallel(import.meta.url, +n, play);
if (rows) {
  const mean: Record<string,number> = {};
  const distribution: Record<string,number> = {};
  const scorelines: Record<string,number> = {};
  for (const k of Object.keys(rows[0]) as (keyof typeof rows[number])[]) {
    mean[k] = rows.reduce((sum, row) => sum + row[k], 0) / rows.length;
  }
  for (const row of rows) {
    distribution[row.goals] = (distribution[row.goals] ?? 0) + 1;
    const scoreline = `${row.homeGoals}-${row.awayGoals}`;
    scorelines[scoreline] = (scorelines[scoreline] ?? 0) + 1;
  }
  mean.conversion = mean.goals / mean.shots;
  mean.accuracy = mean.completed / mean.passes;
  const homeMean=mean.homeGoals,awayMean=mean.awayGoals;
  const homeVar=rows.reduce((sum,row)=>sum+(row.homeGoals-homeMean)**2,0)/rows.length;
  const awayVar=rows.reduce((sum,row)=>sum+(row.awayGoals-awayMean)**2,0)/rows.length;
  const scoreCov=rows.reduce((sum,row)=>sum+(row.homeGoals-homeMean)*(row.awayGoals-awayMean),0)/rows.length;
  mean.homeAwayScoreCorrelation=scoreCov/Math.sqrt(Math.max(1e-9,homeVar*awayVar));
  mean.goalDifferenceVariance=rows.reduce((sum,row)=>sum+(row.homeGoals-row.awayGoals-(homeMean-awayMean))**2,0)/rows.length;
  for (const key of Object.keys(mean)) mean[key] = +mean[key].toFixed(5);
  const ratingsByRole=Object.fromEntries(['gk','def','mid','fwd'].map(role=>[
    role,{mean:+(mean[`rating${role}Sum`]/Math.max(1,mean[`rating${role}Count`])).toFixed(3),
      ratedPlayersPerMatch:+mean[`rating${role}Count`].toFixed(3)}]));
  const report = { matches:rows.length, mode, seed:+seed, config, aiMode, mean, ratingsByRole, distribution, scorelines };
  console.log(JSON.stringify(report));
  if (output && output !== '-') writeFileSync(output, JSON.stringify(report,null,2)+'\n');
}
