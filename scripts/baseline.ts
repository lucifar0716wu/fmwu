/**
 * 真实数据基线：读 football-data.co.uk 的 E0.csv，汇总成和模拟一样的 Kpi。
 *
 * 用法：npx tsx scripts/baseline.ts [csv 路径]
 * 默认 ../epl-2627/E0.csv（相对工程目录）。
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyTally, KPI_ROWS, printScoreDist, SPLIT_ROWS, toKpi, type Tally } from './lib/kpi';

export function readCsv(path: string): Tally {
  const text = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const head = lines[0].split(',');
  const col = (name: string): number => head.indexOf(name);
  const num = (row: string[], name: string): number => {
    const i = col(name);
    if (i < 0) return 0;
    const v = Number(row[i]);
    return Number.isFinite(v) ? v : 0;
  };
  const t = emptyTally();
  t.hasXg = col('HxG') >= 0 && col('AxG') >= 0;
  for (let i = 1; i < lines.length; i++) {
    const row = lines[i].split(',');
    const hg = num(row, 'FTHG');
    const ag = num(row, 'FTAG');
    if (!Number.isFinite(hg) || !Number.isFinite(ag)) continue;
    if (col('FTHG') < 0) continue;
    t.matches++;
    t.goals += hg + ag;
    t.homeGoals += hg;
    t.awayGoals += ag;
    t.homeShots += num(row, 'HS');
    t.awayShots += num(row, 'AS');
    t.homeOnTarget += num(row, 'HST');
    t.awayOnTarget += num(row, 'AST');
    t.homeCorners += num(row, 'HC');
    t.awayCorners += num(row, 'AC');
    t.homeYellows += num(row, 'HY');
    t.awayYellows += num(row, 'AY');
    t.homeFouls += num(row, 'HF');
    t.awayFouls += num(row, 'AF');
    t.htGoals += num(row, 'HTHG') + num(row, 'HTAG');
    t.shots += num(row, 'HS') + num(row, 'AS');
    t.onTarget += num(row, 'HST') + num(row, 'AST');
    t.xg += num(row, 'HxG') + num(row, 'AxG');
    t.corners += num(row, 'HC') + num(row, 'AC');
    t.fouls += num(row, 'HF') + num(row, 'AF');
    t.yellows += num(row, 'HY') + num(row, 'AY');
    t.reds += num(row, 'HR') + num(row, 'AR');
    if (hg > ag) t.homeWins++;
    else if (hg < ag) t.awayWins++;
    else t.draws++;
    if (hg + ag > 2.5) t.over25++;
    if (hg > 0 && ag > 0) t.btts++;
    if (ag === 0) t.cleanSheets++;
    if (hg === 0) t.cleanSheets++;
    const key = `${hg}-${ag}`;
    t.scoreCounts.set(key, (t.scoreCounts.get(key) ?? 0) + 1);
  }
  return t;
}

/** 多个赛季合并成一份基线。只要有一个文件没有 xG 列，合并结果就不参与 xG 对比。 */
export function readCsvPool(paths: string[]): Tally {
  const pool = emptyTally();
  let allXg = paths.length > 0;
  for (const p of paths) {
    const t = readCsv(p);
    if (!t.hasXg) allXg = false;
    pool.matches += t.matches;
    pool.goals += t.goals;
    pool.shots += t.shots;
    pool.onTarget += t.onTarget;
    pool.xg += t.xg;
    pool.corners += t.corners;
    pool.fouls += t.fouls;
    pool.yellows += t.yellows;
    pool.reds += t.reds;
    pool.offsides += t.offsides;
    pool.passes += t.passes;
    pool.passesOk += t.passesOk;
    pool.penalties += t.penalties;
    pool.saves += t.saves;
    pool.htGoals += t.htGoals;
    pool.homeWins += t.homeWins;
    pool.draws += t.draws;
    pool.awayWins += t.awayWins;
    pool.over25 += t.over25;
    pool.btts += t.btts;
    pool.cleanSheets += t.cleanSheets;
    pool.homeGoals += t.homeGoals;
    pool.awayGoals += t.awayGoals;
    pool.homeShots += t.homeShots;
    pool.awayShots += t.awayShots;
    pool.homeOnTarget += t.homeOnTarget;
    pool.awayOnTarget += t.awayOnTarget;
    pool.homeCorners += t.homeCorners;
    pool.awayCorners += t.awayCorners;
    pool.homeYellows += t.homeYellows;
    pool.awayYellows += t.awayYellows;
    pool.homeFouls += t.homeFouls;
    pool.awayFouls += t.awayFouls;
    for (const [k, v] of t.scoreCounts) pool.scoreCounts.set(k, (pool.scoreCounts.get(k) ?? 0) + v);
  }
  pool.hasXg = allXg;
  return pool;
}

function main(): void {
  const path = process.argv[2] ?? '../epl-2627/E0.csv';
  if (!existsSync(path)) {
    console.error(`找不到 CSV：${path}`);
    process.exit(1);
  }
  const t = readCsv(path);
  const k = toKpi(t);
  console.log(`真实数据 ${path}：${t.matches} 场${t.hasXg ? '' : '（无 xG 列）'}`);
  for (const r of KPI_ROWS) {
    const v = k[r.key];
    if (r.key === 'passesPerTeam' || r.key === 'passAccPct' || r.key === 'savesPerTeam' || r.key === 'penaltiesPerMatch' || r.key === 'offsidesPerTeam' || r.key === 'redsPerMatch') {
      if (v === 0) continue; // CSV 里没有这些列
    }
    if (!t.hasXg && (r.key === 'xgPerTeam' || r.key === 'xgPerShot' || r.key === 'xgOverGoals')) continue;
    console.log(`  ${r.label.padEnd(18)} ${v.toFixed(r.digits)}`);
  }
  console.log('  —— 主客场拆分 ——');
  for (const r of SPLIT_ROWS) console.log(`  ${r.label.padEnd(18)} ${k[r.key].toFixed(r.digits)}`);
  printScoreDist(t);
}

const isMain = resolve(process.argv[1] ?? '') === resolve(fileURLToPath(import.meta.url));
if (isMain) main();
