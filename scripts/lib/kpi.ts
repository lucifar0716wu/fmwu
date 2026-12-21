/** 校准用的统计口径：模拟和真实数据都汇总成 Tally，再折算成可比的 Kpi。 */

export interface Tally {
  matches: number;
  /** 双方合计 */
  goals: number;
  shots: number;
  onTarget: number;
  xg: number;
  corners: number;
  fouls: number;
  yellows: number;
  reds: number;
  offsides: number;
  passes: number;
  passesOk: number;
  penalties: number;
  saves: number;
  htGoals: number;
  homeWins: number;
  draws: number;
  awayWins: number;
  over25: number;
  btts: number;
  /** 零封的「队·场」数 */
  cleanSheets: number;
  /** 下面这些按主客分开记，用来校准主场优势 */
  homeGoals: number;
  awayGoals: number;
  homeShots: number;
  awayShots: number;
  homeOnTarget: number;
  awayOnTarget: number;
  homeCorners: number;
  awayCorners: number;
  homeYellows: number;
  awayYellows: number;
  homeFouls: number;
  awayFouls: number;
  /** 这份数据里有没有 xG 列（老赛季的 football-data CSV 没有） */
  hasXg: boolean;
  /** 主队进球数 → 场次 */
  scoreCounts: Map<string, number>;
}

export function emptyTally(): Tally {
  return {
    matches: 0,
    goals: 0,
    shots: 0,
    onTarget: 0,
    xg: 0,
    corners: 0,
    fouls: 0,
    yellows: 0,
    reds: 0,
    offsides: 0,
    passes: 0,
    passesOk: 0,
    penalties: 0,
    saves: 0,
    htGoals: 0,
    homeWins: 0,
    draws: 0,
    awayWins: 0,
    over25: 0,
    btts: 0,
    cleanSheets: 0,
    homeGoals: 0,
    awayGoals: 0,
    homeShots: 0,
    awayShots: 0,
    homeOnTarget: 0,
    awayOnTarget: 0,
    homeCorners: 0,
    awayCorners: 0,
    homeYellows: 0,
    awayYellows: 0,
    homeFouls: 0,
    awayFouls: 0,
    hasXg: true,
    scoreCounts: new Map(),
  };
}

export interface Kpi {
  goalsPerMatch: number;
  /** 每队每场 */
  teamGoals: number;
  shotsPerTeam: number;
  onTargetPerTeam: number;
  /** 射正率 */
  sotPct: number;
  /** 射门转化率 = 进球 / 射门 */
  convPct: number;
  /** 射正转化率 = 进球 / 射正 */
  sotConvPct: number;
  xgPerTeam: number;
  xgPerShot: number;
  /** xG 与实际进球之比，1 表示模型准 */
  xgOverGoals: number;
  cornersPerTeam: number;
  foulsPerTeam: number;
  yellowsPerTeam: number;
  redsPerMatch: number;
  offsidesPerTeam: number;
  passesPerTeam: number;
  passAccPct: number;
  savesPerTeam: number;
  penaltiesPerMatch: number;
  htGoalPct: number;
  homeWinPct: number;
  drawPct: number;
  awayWinPct: number;
  over25Pct: number;
  bttsPct: number;
  cleanSheetPct: number;
  /* —— 主客场拆分（校准主场优势用）—— */
  homeGoalsPerMatch: number;
  awayGoalsPerMatch: number;
  homeShotsPerMatch: number;
  awayShotsPerMatch: number;
  homeOnTargetPerMatch: number;
  awayOnTargetPerMatch: number;
  homeCornersPerMatch: number;
  awayCornersPerMatch: number;
  homeYellowsPerMatch: number;
  awayYellowsPerMatch: number;
  homeFoulsPerMatch: number;
  awayFoulsPerMatch: number;
}

export function toKpi(t: Tally): Kpi {
  const teamMatches = t.matches * 2;
  const d = (v: number, n: number): number => (n > 0 ? v / n : 0);
  const pct = (v: number, n: number): number => (n > 0 ? (100 * v) / n : 0);
  return {
    goalsPerMatch: d(t.goals, t.matches),
    teamGoals: d(t.goals, teamMatches),
    shotsPerTeam: d(t.shots, teamMatches),
    onTargetPerTeam: d(t.onTarget, teamMatches),
    sotPct: pct(t.onTarget, t.shots),
    convPct: pct(t.goals, t.shots),
    sotConvPct: pct(t.goals, t.onTarget),
    xgPerTeam: d(t.xg, teamMatches),
    xgPerShot: d(t.xg, t.shots),
    xgOverGoals: d(t.xg, t.goals),
    cornersPerTeam: d(t.corners, teamMatches),
    foulsPerTeam: d(t.fouls, teamMatches),
    yellowsPerTeam: d(t.yellows, teamMatches),
    redsPerMatch: d(t.reds, t.matches),
    offsidesPerTeam: d(t.offsides, teamMatches),
    passesPerTeam: d(t.passes, teamMatches),
    passAccPct: pct(t.passesOk, t.passes),
    savesPerTeam: d(t.saves, teamMatches),
    penaltiesPerMatch: d(t.penalties, t.matches),
    htGoalPct: pct(t.htGoals, t.goals),
    homeWinPct: pct(t.homeWins, t.matches),
    drawPct: pct(t.draws, t.matches),
    awayWinPct: pct(t.awayWins, t.matches),
    over25Pct: pct(t.over25, t.matches),
    bttsPct: pct(t.btts, t.matches),
    cleanSheetPct: pct(t.cleanSheets, teamMatches),
    homeGoalsPerMatch: d(t.homeGoals, t.matches),
    awayGoalsPerMatch: d(t.awayGoals, t.matches),
    homeShotsPerMatch: d(t.homeShots, t.matches),
    awayShotsPerMatch: d(t.awayShots, t.matches),
    homeOnTargetPerMatch: d(t.homeOnTarget, t.matches),
    awayOnTargetPerMatch: d(t.awayOnTarget, t.matches),
    homeCornersPerMatch: d(t.homeCorners, t.matches),
    awayCornersPerMatch: d(t.awayCorners, t.matches),
    homeYellowsPerMatch: d(t.homeYellows, t.matches),
    awayYellowsPerMatch: d(t.awayYellows, t.matches),
    homeFoulsPerMatch: d(t.homeFouls, t.matches),
    awayFoulsPerMatch: d(t.awayFouls, t.matches),
  };
}

export interface KpiRow {
  label: string;
  key: keyof Kpi;
  digits: number;
  /** 允许的绝对偏差，超出就在对比表里标出来 */
  tol: number;
}

export const KPI_ROWS: KpiRow[] = [
  { label: '场均进球（双方）', key: 'goalsPerMatch', digits: 2, tol: 0.3 },
  { label: '每队进球', key: 'teamGoals', digits: 2, tol: 0.15 },
  { label: '每队射门', key: 'shotsPerTeam', digits: 1, tol: 1.5 },
  { label: '每队射正', key: 'onTargetPerTeam', digits: 1, tol: 0.6 },
  { label: '射正率 %', key: 'sotPct', digits: 1, tol: 4 },
  { label: '射门转化率 %', key: 'convPct', digits: 1, tol: 1.5 },
  { label: '射正转化率 %', key: 'sotConvPct', digits: 1, tol: 4 },
  { label: '每队 xG', key: 'xgPerTeam', digits: 2, tol: 0.15 },
  { label: '每次射门 xG', key: 'xgPerShot', digits: 3, tol: 0.015 },
  { label: 'xG / 进球', key: 'xgOverGoals', digits: 2, tol: 0.15 },
  { label: '每队角球', key: 'cornersPerTeam', digits: 1, tol: 0.8 },
  { label: '每队犯规', key: 'foulsPerTeam', digits: 1, tol: 1.5 },
  { label: '每队黄牌', key: 'yellowsPerTeam', digits: 2, tol: 0.35 },
  { label: '每场红牌', key: 'redsPerMatch', digits: 3, tol: 0.06 },
  { label: '每队越位', key: 'offsidesPerTeam', digits: 2, tol: 0.5 },
  { label: '每队传球', key: 'passesPerTeam', digits: 0, tol: 50 },
  { label: '传球成功率 %', key: 'passAccPct', digits: 1, tol: 4 },
  { label: '每队扑救', key: 'savesPerTeam', digits: 1, tol: 0.6 },
  { label: '每场点球', key: 'penaltiesPerMatch', digits: 3, tol: 0.08 },
  { label: '上半场进球占比 %', key: 'htGoalPct', digits: 1, tol: 5 },
  { label: '主胜 %', key: 'homeWinPct', digits: 1, tol: 6 },
  { label: '平局 %', key: 'drawPct', digits: 1, tol: 4 },
  { label: '客胜 %', key: 'awayWinPct', digits: 1, tol: 6 },
  { label: '大于 2.5 球 %', key: 'over25Pct', digits: 1, tol: 6 },
  { label: '双方进球 %', key: 'bttsPct', digits: 1, tol: 6 },
  { label: '零封率 %', key: 'cleanSheetPct', digits: 1, tol: 5 },
];

/** 主客场拆分指标：不做容差判定，只用来对照主场优势的形状对不对 */
export const SPLIT_ROWS: KpiRow[] = [
  { label: '主队进球/场', key: 'homeGoalsPerMatch', digits: 2, tol: 0 },
  { label: '客队进球/场', key: 'awayGoalsPerMatch', digits: 2, tol: 0 },
  { label: '主队射门/场', key: 'homeShotsPerMatch', digits: 1, tol: 0 },
  { label: '客队射门/场', key: 'awayShotsPerMatch', digits: 1, tol: 0 },
  { label: '主队射正/场', key: 'homeOnTargetPerMatch', digits: 1, tol: 0 },
  { label: '客队射正/场', key: 'awayOnTargetPerMatch', digits: 1, tol: 0 },
  { label: '主队角球/场', key: 'homeCornersPerMatch', digits: 1, tol: 0 },
  { label: '客队角球/场', key: 'awayCornersPerMatch', digits: 1, tol: 0 },
  { label: '主队黄牌/场', key: 'homeYellowsPerMatch', digits: 2, tol: 0 },
  { label: '客队黄牌/场', key: 'awayYellowsPerMatch', digits: 2, tol: 0 },
  { label: '主队犯规/场', key: 'homeFoulsPerMatch', digits: 1, tol: 0 },
  { label: '客队犯规/场', key: 'awayFoulsPerMatch', digits: 1, tol: 0 },
];

export function topScores(t: Tally, n = 10): Array<[string, number]> {
  return [...t.scoreCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

export function printScoreDist(t: Tally, n = 10): void {
  const top = topScores(t, n);
  const parts = top.map(([k, v]) => `${k} ${((100 * v) / Math.max(1, t.matches)).toFixed(1)}%`);
  console.log('常见比分: ' + parts.join('  '));
}
