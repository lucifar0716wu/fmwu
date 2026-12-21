/**
 * 批量模拟：跑 N 场，把结果汇总成 Kpi，并和真实英超数据并排对比。
 *
 * 用法：
 *   npx tsx scripts/sim.ts [场数=500] [--csv ../epl-2627/E0.csv] [--no-compare] [--seed 1]
 *
 * --csv 可以给多个文件，用逗号隔开；多个文件会合并成一份基线（样本量更大、噪音更小）。
 * 老赛季的 CSV 没有 xG 列，合并后 xG 三项不参与对比。
 *
 * 球队来源（都可用 --teams 切换，默认 auto）：
 *   auto  有 public/data/radar.json 就用真实球员，否则用虚构球队
 *   demo  虚构球队
 *   real  强制真实球员
 */
import { existsSync, readFileSync } from 'node:fs';
import { createMatch, demoTeams, runToEnd, startMatch, RNG, DEFAULT_PARAMS } from '../src/engine/engine';
import { DBG, resetDbg } from '../src/engine/debug';
import type { MatchState, Params, Team } from '../src/engine/types';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';
import { emptyTally, KPI_ROWS, printScoreDist, SPLIT_ROWS, toKpi, type Kpi, type Tally } from './lib/kpi';
import { readCsvPool } from './baseline';

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};
const has = (name: string): boolean => args.includes(`--${name}`);

const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 500);
const seed0 = Number(flag('seed') ?? 1);
const csvArg = flag('csv') ?? '../epl-2627/E0.csv';
const csvPaths = csvArg
  .split(',')
  .map((s) => s.trim())
  .filter((s) => s.length > 0);
const teamMode = flag('teams') ?? 'auto';
const leagueArg = flag('leagues');
const leagues = leagueArg
  ? new Set(leagueArg.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean))
  : null;

/** --set "名称=值,名称=值"：临时覆盖引擎参数，方便试不同配置 */
const overrides: Record<string, number> = {};
for (let i = 0; i < args.length; i++) {
  if (args[i] !== '--set') continue;
  for (const kv of (args[i + 1] ?? '').split(',')) {
    const [k, v] = kv.split('=');
    if (k && v !== undefined && k.trim() !== '' && Number.isFinite(Number(v))) overrides[k.trim()] = Number(v);
  }
}
const params: Params = { ...DEFAULT_PARAMS, ...overrides };

function realTeams(onlyLeagues: Set<string> | null): Team[] | null {
  const path = process.env.RADAR_PATH || 'public/data/radar.json';
  if (!existsSync(path)) return null;
  const data = JSON.parse(readFileSync(path, 'utf8')) as {
    source: string;
    players: RadarProfile[];
    extras: Record<string, Record<string, number>>;
  };
  const source = new MemoryRadarSource(data.players, data.source, data.extras);
  const colors = ['#d6453d', '#2f6fd6', '#3fb950', '#d29922', '#8b5cf6', '#f85149', '#0ea5e9', '#f97316', '#14b8a6', '#e11d48'];
  let names = source.teams();
  if (onlyLeagues) {
    const leagueOf = new Map<string, string>();
    for (const p of data.players) {
      if (p.league) leagueOf.set(p.team, p.league);
    }
    names = names.filter((n) => onlyLeagues.has(leagueOf.get(n) ?? ''));
    if (names.length < 2) return null;
  }
  return names.map((name, i) => {
    const profiles = source.byTeam(name);
    const extras: Record<string, ExtraAttr> = {};
    for (const p of profiles) {
      const e = extraFromSource(source, p.id);
      if (e) extras[p.id] = e;
    }
    return buildSquad(profiles, {
      name,
      short: `T${i}`,
      color: colors[i % colors.length],
      color2: '#ffffff',
      formation: i % 2 === 0 ? '4-3-3' : '4-4-2',
      extras,
    }).team;
  });
}

function tallyMatch(t: Tally, s: MatchState): void {
  const [a, b] = s.stats;
  t.matches++;
  t.goals += a.goals + b.goals;
  t.homeGoals += a.goals;
  t.awayGoals += b.goals;
  t.shots += a.shots + b.shots;
  t.homeShots += a.shots;
  t.awayShots += b.shots;
  t.onTarget += a.onTarget + b.onTarget;
  t.homeOnTarget += a.onTarget;
  t.awayOnTarget += b.onTarget;
  t.xg += a.xg + b.xg;
  t.corners += a.corners + b.corners;
  t.homeCorners += a.corners;
  t.awayCorners += b.corners;
  t.fouls += a.fouls + b.fouls;
  t.homeFouls += a.fouls;
  t.awayFouls += b.fouls;
  t.yellows += a.yellows + b.yellows;
  t.homeYellows += a.yellows;
  t.awayYellows += b.yellows;
  t.reds += a.reds + b.reds;
  t.offsides += a.offsides + b.offsides;
  t.passes += a.passes + b.passes;
  t.passesOk += a.passesOk + b.passesOk;
  t.penalties += a.penalties + b.penalties;
  t.saves += a.saves + b.saves;
  for (const e of s.events) if (e.type === 'goal' && e.clock < 45 * 60) t.htGoals++;
  if (a.goals > b.goals) t.homeWins++;
  else if (a.goals < b.goals) t.awayWins++;
  else t.draws++;
  if (a.goals + b.goals > 2.5) t.over25++;
  if (a.goals > 0 && b.goals > 0) t.btts++;
  if (b.goals === 0) t.cleanSheets++;
  if (a.goals === 0) t.cleanSheets++;
  const key = `${a.goals}-${b.goals}`;
  t.scoreCounts.set(key, (t.scoreCounts.get(key) ?? 0) + 1);
}

export function simulate(n: number, params: Params, teams: Team[] | null, seed: number): Tally {
  const t = emptyTally();
  for (let i = 0; i < n; i++) {
    const rng = new RNG(seed * 1000003 + i);
    let pair: [Team, Team];
    if (teams && teams.length >= 2) {
      const h = teams[Math.floor(rng.next() * teams.length)];
      let aw = teams[Math.floor(rng.next() * teams.length)];
      if (aw === h) aw = teams[(teams.indexOf(h) + 1) % teams.length];
      pair = [h, aw];
    } else {
      pair = demoTeams(rng);
    }
    const s = createMatch(pair, seed * 7919 + i, params, (i % 2) as 0 | 1);
    startMatch(s);
    runToEnd(s);
    if (!s.done) {
      console.warn(`第 ${i} 场没有正常结束（tick=${Math.round(s.t / 0.1)}），已跳过`);
      continue;
    }
    tallyMatch(t, s);
  }
  return t;
}

function main(): void {
  let teams: Team[] | null = null;
  if (teamMode === 'real') {
    teams = realTeams(leagues);
    if (!teams) {
      console.error('public/data/radar.json 不存在，或筛选后没有足够的球队');
      process.exit(1);
    }
  } else if (teamMode === 'auto') {
    teams = realTeams(leagues);
  }
  console.log(`模拟 ${N} 场，球队来源：${teams ? `真实球员（${teams.length} 支）` : '虚构'}${Object.keys(overrides).length ? `；覆盖参数 ${JSON.stringify(overrides)}` : ''}`);

  const t0 = Date.now();
  if (has('dbg')) resetDbg();
  const tally = simulate(N, params, teams, seed0);
  const sim = toKpi(tally);
  console.log(`用时 ${((Date.now() - t0) / 1000).toFixed(1)}s\n`);
  if (has('dbg')) {
    const per = (v: number): string => (v / N).toFixed(2);
    console.log(
      `每场：主动射门决策 ${per(DBG.decideShots)}  头球射门 ${per(DBG.arriveHeaderShot)}  头球解围 ${per(DBG.arriveHeaderClear)}  传中/角球头球占比 ${(
        (100 * DBG.arriveHeaderShot) /
        Math.max(1, DBG.arriveHeaderShot + DBG.arriveHeaderClear)
      ).toFixed(1)}%\n`,
    );
    console.log(
      `每场：反击窗口 ${per(DBG.counterStarts)}  反击中射门 ${per(DBG.counterShots)}  前插跑动 ${per(DBG.runForward)}  边后卫套上 ${per(DBG.runWide)}  中场后插 ${per(DBG.runBox)}\n`,
    );
    console.log(
      `每场：中锋回撤 ${per(DBG.runDrop)}（传到 ${per(DBG.passToDrop)}）  第三人前插 ${per(DBG.runThird)}（传到 ${per(DBG.passToThird)}）  远端后点 ${per(DBG.runFar)}（传到 ${per(DBG.passToFar)}）\n`,
    );
  }
  printScoreDist(tally);

  const found = csvPaths.filter((p) => existsSync(p));
  const hasCsv = !has('no-compare') && found.length > 0;
  const realTally = hasCsv ? readCsvPool(found) : null;
  const real: Kpi | null = realTally ? toKpi(realTally) : null;
  if (hasCsv) console.log(`\n对比真实数据 ${found.join(' + ')}（${realTally?.matches} 场${realTally?.hasXg ? '' : '，无 xG 列'}）`);
  else console.log('\n（没有真实数据可对比）');

  const pad = (s: string, n: number): string => s.padEnd(n);
  console.log(`\n${pad('指标', 20)} ${pad('模拟', 8)} ${pad('真实', 8)} ${pad('偏差', 8)} 状态`);
  let bad = 0;
  for (const r of KPI_ROWS) {
    const sv = sim[r.key];
    if (real && realTally) {
      const rv = real[r.key];
      // CSV 里没有的列（传球、扑救、点球、越位、红牌）在真实侧为 0，不参与对比
      const missing = rv === 0 && ['passesPerTeam', 'passAccPct', 'savesPerTeam', 'penaltiesPerMatch', 'offsidesPerTeam', 'redsPerMatch'].includes(r.key);
      const noXg = !realTally.hasXg && (r.key === 'xgPerTeam' || r.key === 'xgPerShot' || r.key === 'xgOverGoals');
      const diff = sv - rv;
      const ok = missing || noXg || Math.abs(diff) <= r.tol;
      if (!ok) bad++;
      console.log(
        `${pad(r.label, 20)} ${pad(sv.toFixed(r.digits), 8)} ${pad(missing || noXg ? '-' : rv.toFixed(r.digits), 8)} ${pad(missing || noXg ? '-' : (diff >= 0 ? '+' : '') + diff.toFixed(r.digits), 8)} ${missing || noXg ? '（无数据）' : ok ? 'ok' : `超出 ±${r.tol}`}`,
      );
    } else {
      console.log(`${pad(r.label, 20)} ${pad(sv.toFixed(r.digits), 8)}`);
    }
  }
  if (real) console.log(`\n${bad} 项超出容差`);

  console.log(`\n主客场拆分（只作参考，不判容差）`);
  console.log(`${pad('指标', 20)} ${pad('模拟', 8)} ${pad('真实', 8)} ${pad('偏差', 8)}`);
  for (const r of SPLIT_ROWS) {
    const sv = sim[r.key];
    const rv = real ? real[r.key] : NaN;
    const shown = Number.isFinite(rv) && rv !== 0;
    console.log(
      `${pad(r.label, 20)} ${pad(sv.toFixed(r.digits), 8)} ${pad(shown ? rv.toFixed(r.digits) : '-', 8)} ${pad(shown ? (sv - rv >= 0 ? '+' : '') + (sv - rv).toFixed(r.digits) : '-', 8)}`,
    );
  }
}

main();
