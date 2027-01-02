/**
 * 单机生涯的比赛结果与赛季推进（纯逻辑，不依赖 React，可被脚本直接验证）。
 *
 * 关键顺序：先模拟「本轮其他 AI 比赛」，再写入用户本场结果并推进轮次。
 * 旧实现先推进轮次再模拟，会错误地把下一轮 AI 比赛提前算进积分榜。
 */
import type { RadarProfile } from '../data/radar';
import { createMatch, DEFAULT_PARAMS, runToEnd, startMatch, FORMATIONS } from '../engine/engine';
import type { MatchState } from '../engine/types';
import {
  addNews, advanceInjuries, applyResult, abilityOf, isInjured,
  type CareerSave, type CareerSeasonRecord,
} from './career';
import { buildCareerAiTeam } from './careerTeam';

export type CareerMatchOutcome = {
  userSide: 0 | 1;
  goals: Array<{ scorerId?: string; assistId?: string }>;
  injuries: string[];
  ratings: Array<{ playerId: string; rating: number }>;
};

/** 从已结束的比赛状态提取生涯需要的进球/助攻/伤员/评分。 */
export function collectCareerOutcome(s: MatchState, userSide: 0 | 1): CareerMatchOutcome {
  const goals: CareerMatchOutcome['goals'] = [];
  for (const e of s.events) {
    if (e.type !== 'goal') continue;
    const scorer = s.players[e.player]?.meta?.radarId;
    const assist = e.second >= 0 ? s.players[e.second]?.meta?.radarId : undefined;
    if (scorer) goals.push({ scorerId: scorer, assistId: assist });
  }
  const injuries: string[] = [];
  const ratings: CareerMatchOutcome['ratings'] = [];
  for (const p of s.players) {
    const id = p.meta?.radarId;
    if (!id) continue;
    if (p.side === userSide && p.injury === 'out' && !injuries.includes(id)) injuries.push(id);
    if (p.st.rating > 0) ratings.push({ playerId: id, rating: p.st.rating });
  }
  return { userSide, goals, injuries, ratings };
}

function cloneSave(s: CareerSave): CareerSave {
  return {
    ...s,
    fixtures: s.fixtures.map((f) => ({ ...f })),
    standings: s.standings.map((x) => ({ ...x })),
    goals: { ...s.goals },
    assists: { ...s.assists },
    ratings: { ...s.ratings },
    apps: { ...(s.apps ?? {}) },
    injuries: s.injuries.map((i) => ({ ...i })),
    transfers: s.transfers.slice(),
    news: s.news.slice(),
    lineup: {
      ...s.lineup,
      starters: s.lineup.starters.slice(),
      roles: s.lineup.roles.map((r) => ({ ...r })),
      zones: s.lineup.zones.map((z) => (z ? { ...z } : null)),
      offStarters: s.lineup.offStarters.slice(),
      offRoles: s.lineup.offRoles.map((r) => ({ ...r })),
      offZones: s.lineup.offZones.map((z) => (z ? { ...z } : null)),
    },
  };
}

function profileIndex(profiles: RadarProfile[]): Map<string, RadarProfile[]> {
  const byTeam = new Map<string, RadarProfile[]>();
  for (const p of profiles) {
    if (!p.team || p.source === 'league-estimate') continue;
    const list = byTeam.get(p.team) ?? [];
    list.push(p);
    byTeam.set(p.team, list);
  }
  return byTeam;
}

/** 模拟当前轮里不包含用户球队的所有比赛。返回新的存档对象，不修改入参。 */
export function simulateAiRound(
  save: CareerSave, profiles: RadarProfile[], byId: Map<string, RadarProfile>,
): CareerSave {
  const next = cloneSave(save);
  const byTeam = profileIndex(profiles);
  const teamCache = new Map<string, ReturnType<typeof buildCareerAiTeam>>();
  const roundFixtures = next.fixtures.filter((f) => f.round === next.round && !f.played);
  for (const f of roundFixtures) {
    if (f.home === next.teamKey || f.away === next.teamKey) continue;
    const home = teamCache.get(f.home) ?? buildCareerAiTeam(f.home, next, byId, f.seed);
    const away = teamCache.get(f.away) ?? buildCareerAiTeam(f.away, next, byId, f.seed + 7);
    if (home) teamCache.set(f.home, home);
    if (away) teamCache.set(f.away, away);
    if (!home || !away) continue;
    const m = createMatch([home, away], f.seed, DEFAULT_PARAMS, 0);
    startMatch(m);
    runToEnd(m);
    f.played = true;
    f.homeGoals = m.stats[0].goals;
    f.awayGoals = m.stats[1].goals;
    applyResult(next.standings, f.home, f.away, f.homeGoals, f.awayGoals);
    for (const e of m.events) {
      if (e.type !== 'goal') continue;
      const scorer = m.players[e.player]?.meta?.radarId;
      const assist = e.second >= 0 ? m.players[e.second]?.meta?.radarId : undefined;
      if (scorer) next.goals[scorer] = (next.goals[scorer] ?? 0) + 1;
      if (assist) next.assists[assist] = (next.assists[assist] ?? 0) + 1;
    }
  }
  void byTeam;
  return next;
}

function shortHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function nextHealthyReplacement(
  save: CareerSave, injuredId: string, byId: Map<string, RadarProfile>,
): string {
  const injured = byId.get(injuredId);
  const used = new Set(save.lineup.starters);
  const pool = save.squad
    .filter((id) => id !== injuredId && !used.has(id) && !isInjured(save, id))
    .map((id) => byId.get(id))
    .filter((p): p is RadarProfile => !!p);
  if (!pool.length) return '';
  pool.sort((a, b) => {
    const sameA = a.pos === injured?.pos ? 0 : 1;
    const sameB = b.pos === injured?.pos ? 0 : 1;
    return sameA - sameB || abilityOf(b) - abilityOf(a) || a.id.localeCompare(b.id);
  });
  return pool[0].id;
}

/**
 * 写入用户本场比赛：先用当前存档模拟本轮其他 AI 比赛，再写用户赛果、球员数据、
 * 伤员，最后把轮次 +1 并做赛季收尾。
 */
export function recordCareerMatch(
  save: CareerSave,
  input: {
    home: string; away: string; homeGoals: number; awayGoals: number;
    outcome: CareerMatchOutcome;
    stats?: {
      home: { shots: number; onTarget: number; xg: number };
      away: { shots: number; onTarget: number; xg: number };
    };
  },
  profiles: RadarProfile[],
  byId: Map<string, RadarProfile>,
): CareerSave {
  const completedRound = save.round;
  const apps: Record<string, number> = { ...(save.apps ?? {}) };
  const next = simulateAiRound(save, profiles, byId);
  const fixture = next.fixtures.find((f) => f.round === completedRound && f.home === input.home && f.away === input.away);
  if (!fixture) return save;
  fixture.played = true;
  fixture.userMatch = true;
  fixture.homeGoals = input.homeGoals;
  fixture.awayGoals = input.awayGoals;
  applyResult(next.standings, input.home, input.away, input.homeGoals, input.awayGoals);
  next.matchLog = [
    {
      round: completedRound, home: input.home, away: input.away,
      homeGoals: input.homeGoals, awayGoals: input.awayGoals,
      userSide: input.outcome.userSide,
      scoredBy: input.outcome.goals.map((g) => g.scorerId).filter((x): x is string => !!x),
      assistedBy: input.outcome.goals.map((g) => g.assistId).filter((x): x is string => !!x),
      ...(input.stats ? { stats: input.stats } : {}),
    },
    ...(next.matchLog ?? []),
  ].slice(0, 40);

  for (const g of input.outcome.goals) {
    if (g.scorerId) next.goals[g.scorerId] = (next.goals[g.scorerId] ?? 0) + 1;
    if (g.assistId) next.assists[g.assistId] = (next.assists[g.assistId] ?? 0) + 1;
  }
  for (const r of input.outcome.ratings) {
    if (!byId.has(r.playerId)) continue;
    const count = apps[r.playerId] ?? 0;
    const prev = next.ratings[r.playerId] ?? 0;
    apps[r.playerId] = count + 1;
    next.ratings[r.playerId] = Math.round(((prev * count + r.rating) / (count + 1)) * 10) / 10;
  }
  next.apps = apps;
  for (const id of input.outcome.injuries) {
    if (!next.squad.includes(id) || next.injuries.some((i) => i.playerId === id)) continue;
    const p = byId.get(id);
    const days = 7 + (shortHash(id) % 22);
    next.injuries.push({ playerId: id, daysLeft: days, type: '比赛中受伤' });
    const label = p?.name ?? id;
    const starterIndex = next.lineup.starters.indexOf(id);
    if (starterIndex >= 0) {
      const replacement = nextHealthyReplacement(next, id, byId);
      next.lineup.starters[starterIndex] = replacement;
      const offIndex = next.lineup.offStarters.indexOf(id);
      if (offIndex >= 0) next.lineup.offStarters[offIndex] = replacement;
      addNews(next, '伤病报告', `${label} 受伤，预计缺阵 ${days} 天，已移出首发。`);
    } else {
      addNews(next, '伤病报告', `${label} 训练受伤，预计缺阵 ${days} 天。`);
    }
  }
  next.round = completedRound + 1;
  finalizeSeasonIfDone(next, byId);
  return next;
}

/** 赛季结束后归档排名、目标与奖项，并把伤病推进到新赛季。 */
export function finalizeSeasonIfDone(s: CareerSave, byId: Map<string, RadarProfile>): void {
  if (s.round <= s.totalRounds) return;
  const table = s.standings.slice().sort((a, b) =>
    b.points - a.points || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || a.team.localeCompare(b.team));
  const pos = table.findIndex((x) => x.team === s.teamKey) + 1;
  const my = table[pos - 1];
  const topScorerId = Object.entries(s.goals).sort((a, b) => b[1] - a[1])[0]?.[0];
  const topAssistId = Object.entries(s.assists).sort((a, b) => b[1] - a[1])[0]?.[0];
  const bestMine = Object.entries(s.goals).filter(([id]) => s.squad.includes(id))
    .sort((a, b) => b[1] - a[1])[0]?.[0];
  const record: CareerSeasonRecord = {
    season: s.season, team: s.teamKey, position: pos, points: my?.points ?? 0,
    won: my?.won ?? 0, drawn: my?.drawn ?? 0, lost: my?.lost ?? 0,
    gf: my?.gf ?? 0, ga: my?.ga ?? 0, champion: table[0]?.team ?? '',
    topScorer: topScorerId ? (byId.get(topScorerId)?.name ?? '') : '',
    topAssists: topAssistId ? (byId.get(topAssistId)?.name ?? '') : '',
    playerOfSeason: bestMine ? (byId.get(bestMine)?.name ?? '') : '',
    objectiveMet: pos <= (s.objectiveTarget ?? 4),
  };
  s.history = [record, ...s.history];
  addNews(s, `${s.season} 赛季总结`,
    `${s.teamKey} 最终排名第 ${pos} 名，冠军 ${table[0]?.team}。董事会目标：${s.objective}（${record.objectiveMet ? '达成' : '未达成'}）。`);
  s.goals = {};
  s.assists = {};
  s.ratings = {};
  s.apps = {};
  s.matchLog = [];
  advanceInjuries(s, 21);
  s.updatedAt = new Date().toISOString();
}

/** 比赛前检查首发是否可用：完整、属于球队、无伤员。 */
export function careerLineupIssue(save: CareerSave): string | null {
  const slots = FORMATIONS[save.formation] ?? FORMATIONS['4-3-3'];
  if (save.lineup.starters.length !== slots.length || save.lineup.starters.some((id) => !id)) {
    return '首发未满 11 人，请到阵容页补齐';
  }
  if (new Set(save.lineup.starters).size !== save.lineup.starters.length) return '首发有重复球员';
  if (save.lineup.starters.some((id) => !save.squad.includes(id))) return '首发里有不在队的球员';
  if (save.lineup.starters.some((id) => isInjured(save, id))) return '首发里有伤员，请到阵容页调整';
  if (save.squad.filter((id) => !isInjured(save, id)).length < 11) return '健康球员不足 11 人，无法开赛';
  return null;
}
