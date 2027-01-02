/**
 * 单机生涯模式核心：存档、赛程、积分榜、转会、训练、伤病、赛季总结。
 * 纯数据逻辑，不依赖 React；所有状态可序列化为 JSON 保存到 localStorage。
 */
import type { RadarProfile } from '../data/radar';
import type { Market } from '../data/market';
import type { Attributes, Duty, TacticRoleId, Tactics } from '../engine/types';
import { DEFAULT_TACTICS, FORMATIONS } from '../engine/engine';
import { ATTR_KEYS } from '../ui/labels';
import { toAttributes } from '../data/sofascore';
import {
  autoLineupFor, buildInitialSquad, defaultRolesForFormation, lineupAbility,
} from './careerLineup';

export const CAREER_VERSION = 1;
export const SAVE_KEY = 'fm-career-saves-v1';

export type CareerInjury = { playerId: string; daysLeft: number; type: string };
export type CareerTransfer = {
  id: string; at: string; playerId: string; playerName: string;
  from: string; to: string; fee: number; kind: 'buy' | 'sell' | 'free';
};
export type CareerFixture = {
  id: number; round: number; home: string; away: string;
  played: boolean; homeGoals?: number; awayGoals?: number;
  userMatch?: boolean; seed: number;
};
export type CareerStanding = {
  team: string; played: number; won: number; drawn: number; lost: number;
  gf: number; ga: number; points: number;
};
export type CareerSeasonRecord = {
  season: number; team: string; position: number; points: number;
  won: number; drawn: number; lost: number; gf: number; ga: number;
  champion: string; topScorer: string; topAssists: string; playerOfSeason: string;
  objectiveMet: boolean;
};
export type CareerNews = { at: string; title: string; body: string };
export type CareerMatchLog = {
  round: number; home: string; away: string; homeGoals: number; awayGoals: number;
  userSide?: 0 | 1; scoredBy?: string[]; assistedBy?: string[];
  stats?: {
    home: { shots: number; onTarget: number; xg: number };
    away: { shots: number; onTarget: number; xg: number };
  };
};

export type CareerSave = {
  version: number;
  id: string;
  name: string;
  manager: string;
  teamKey: string;
  season: number;
  round: number;
  totalRounds: number;
  clubs: string[];
  squad: string[];
  freeAgents: string[];
  formation: string;
  formationOff: string;
  tactics: Tactics;
  lineup: {
    starters: string[];
    roles: Array<{ role: TacticRoleId; duty: Duty }>;
    zones: Array<{ col: number; row: number } | null>;
    offStarters: string[];
    offRoles: Array<{ role: TacticRoleId; duty: Duty }>;
    offZones: Array<{ col: number; row: number } | null>;
  };
  budget: number;
  wageBudget: number;
  wageBill: number;
  trainingFocus: 'attack' | 'defense' | 'fitness' | 'technical';
  trainingIntensity: 'light' | 'normal' | 'high';
  trainingTicks?: number;
  attrDeltas?: Record<string, Partial<Attributes>>;
  injuries: CareerInjury[];
  transfers: CareerTransfer[];
  fixtures: CareerFixture[];
  standings: CareerStanding[];
  goals: Record<string, number>;
  assists: Record<string, number>;
  ratings: Record<string, number>;
  /** 本季出场次数（只统计有评分的出场） */
  apps?: Record<string, number>;
  /** 本季逐场赛事记录（最新在前，最多保留 40 场） */
  matchLog?: CareerMatchLog[];
  news: CareerNews[];
  history: CareerSeasonRecord[];
  objective: string;
  /** 董事会目标名次：赛季结束时 <= 该名次即视为达成 */
  objectiveTarget?: number;
  updatedAt: string;
};

/** 合并默认值，兼容旧存档（旧版本缺少 apps/objectiveTarget 等字段）。 */
export function normalizeCareerSave(raw: CareerSave): CareerSave {
  return {
    ...raw,
    apps: raw.apps ?? {},
    matchLog: raw.matchLog ?? [],
    objectiveTarget: raw.objectiveTarget ?? 4,
    lineup: {
      ...raw.lineup,
      starters: raw.lineup?.starters ?? [],
      roles: raw.lineup?.roles ?? [],
      zones: raw.lineup?.zones ?? [],
      offStarters: raw.lineup?.offStarters ?? [],
      offRoles: raw.lineup?.offRoles ?? [],
      offZones: raw.lineup?.offZones ?? [],
    },
    injuries: raw.injuries ?? [],
    transfers: raw.transfers ?? [],
    news: raw.news ?? [],
    history: raw.history ?? [],
    goals: raw.goals ?? {},
    assists: raw.assists ?? {},
    ratings: raw.ratings ?? {},
  };
}

export function defaultLineup(squad: string[], formation: string): CareerSave['lineup'] {
  const slots = FORMATIONS[formation] ?? FORMATIONS['4-3-3'];
  const starters = slots.map((_, i) => squad[i] ?? '');
  const roles = defaultRolesForFormation(formation);
  return {
    starters, roles, zones: slots.map(() => null),
    offStarters: [], offRoles: [], offZones: [],
  };
}

export function abilityOf(p: RadarProfile): number {
  return ATTR_KEYS.reduce((s, k) => s + toAttributes(p)[k], 0);
}

export function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 从真实俱乐部里挑选实力接近的联赛球队（按首发平均能力排名，保证竞技质量）。 */
export function pickCareerClubs(profiles: RadarProfile[], teamKey: string, size: number): string[] {
  const groups = new Map<string, RadarProfile[]>();
  for (const p of profiles) {
    if (!p.team || p.source === 'league-estimate') continue;
    const list = groups.get(p.team) ?? [];
    list.push(p);
    groups.set(p.team, list);
  }
  const strength = new Map<string, number>();
  for (const [club, list] of groups) {
    if (list.length < 18) continue;
    const top = list.slice().sort((a, b) => abilityOf(b) - abilityOf(a)).slice(0, 15);
    strength.set(club, top.reduce((s, p) => s + abilityOf(p), 0) / Math.max(1, top.length));
  }
  const myStrength = strength.get(teamKey) ?? 170;
  const ranked = [...strength.entries()]
    .sort((a, b) => Math.abs(b[1] - myStrength) - Math.abs(a[1] - myStrength) || b[1] - a[1])
    .map(([name]) => name);
  const chosen = ranked.includes(teamKey) ? [teamKey] : [teamKey, ...ranked];
  const rest = ranked.filter((c) => c !== teamKey);
  const rng = makeRng(teamKey.length * 7919 + size * 101);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return chosen.concat(rest).slice(0, size);
}

/** 双循环赛程：每轮队数/2 场，主客各一次。 */
export function buildCareerFixtures(clubs: string[], season: number): CareerFixture[] {
  const arr = clubs.slice();
  const n = arr.length;
  const half = n / 2;
  const out: CareerFixture[] = [];
  let id = 1;
  for (let r = 0; r < 2 * (n - 1); r++) {
    const turn = r % (n - 1);
    const order = [arr[0], ...arr.slice(1).map((_, i) => arr[1 + ((i + turn) % (n - 1))])];
    for (let m = 0; m < half; m++) {
      const home = order[m], away = order[n - 1 - m];
      const swap = r >= n - 1;
      out.push({
        id: id++, round: r + 1,
        home: swap ? away : home, away: swap ? home : away,
        played: false, seed: (season * 1000003 + r * 7919 + m * 104729) >>> 0,
      });
    }
  }
  return out;
}

export function buildStandings(clubs: string[]): CareerStanding[] {
  return clubs.map((team) => ({ team, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 }));
}

export function sortedStandings(table: CareerStanding[]): CareerStanding[] {
  return table.slice().sort((a, b) =>
    b.points - a.points || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || a.team.localeCompare(b.team));
}

export function applyResult(table: CareerStanding[], home: string, away: string, hg: number, ag: number): void {
  const h = table.find((x) => x.team === home);
  const a = table.find((x) => x.team === away);
  if (!h || !a) return;
  h.played++; a.played++;
  h.gf += hg; h.ga += ag; a.gf += ag; a.ga += hg;
  if (hg > ag) { h.won++; a.lost++; h.points += 3; }
  else if (hg < ag) { a.won++; h.lost++; a.points += 3; }
  else { h.drawn++; a.drawn++; h.points++; a.points++; }
}

export function createCareer(opts: {
  teamKey: string; manager: string; name: string; profiles: RadarProfile[];
  market: Market | null; leagueSize?: number;
}): CareerSave {
  const size = opts.leagueSize ?? 10;
  const clubs = pickCareerClubs(opts.profiles, opts.teamKey, size);
  const byTeam = new Map<string, RadarProfile[]>();
  for (const p of opts.profiles) {
    if (!p.team || p.source === 'league-estimate') continue;
    const list = byTeam.get(p.team) ?? [];
    list.push(p);
    byTeam.set(p.team, list);
  }
  const myPlayers = (byTeam.get(opts.teamKey) ?? [])
    .slice().sort((a, b) => abilityOf(b) - abilityOf(a));
  const squad = buildInitialSquad(myPlayers, 22);
  const squadProfiles = squad.map((id) => opts.profiles.find((p) => p.id === id)).filter((p): p is RadarProfile => !!p);
  const clubIds = new Set(clubs);
  const freeAgents = opts.profiles
    .filter((p) => p.source !== 'league-estimate' && !clubIds.has(p.team) && abilityOf(p) >= 140)
    .sort((a, b) => abilityOf(b) - abilityOf(a))
    .slice(0, 180)
    .map((p) => p.id);
  const formation = '4-3-3';
  const byId = new Map(opts.profiles.map((p) => [p.id, p]));
  const lineup = autoLineupFor({ squad, injuries: [] }, byId, formation, '');
  const wageBudget = Math.max(2_400_000, Math.round(squadProfiles.reduce((s, p) => s + wageOf(p), 0) * 1.6 / 100_000) * 100_000);
  const wageBill = squadProfiles.reduce((s, p) => s + wageOf(p), 0);
  const budget = 180_000_000;
  const season = 2026;
  const save: CareerSave = {
    version: CAREER_VERSION,
    id: `career-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    name: opts.name.trim() || `${opts.teamKey} 生涯`,
    manager: opts.manager.trim() || '新任主帅',
    teamKey: opts.teamKey,
    season, round: 1, totalRounds: 2 * (size - 1),
    clubs, squad, freeAgents,
    formation, formationOff: '', tactics: { ...DEFAULT_TACTICS },
    lineup: { ...lineup, offStarters: [], offRoles: [], offZones: [] },
    budget, wageBudget, wageBill,
    trainingFocus: 'attack', trainingIntensity: 'normal',
    injuries: [], transfers: [],
    fixtures: buildCareerFixtures(clubs, season),
    standings: buildStandings(clubs),
    goals: {}, assists: {}, ratings: {}, apps: {}, matchLog: [],
    news: [{ at: new Date().toISOString(), title: '任命公告', body: `${opts.manager || '新任主帅'} 正式接手 ${opts.teamKey}，董事会目标：赛季结束后进入联赛前四。` }],
    history: [], objective: '进入联赛前四', objectiveTarget: 4,
    updatedAt: new Date().toISOString(),
  };
  return save;
}

export function loadSaves(): CareerSave[] {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as CareerSave[];
    return Array.isArray(arr) ? arr.filter((s) => s && s.version === CAREER_VERSION).map(normalizeCareerSave) : [];
  } catch { return []; }
}

export function writeSaves(saves: CareerSave[]): void {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(saves)); } catch { /* 容量不足时忽略 */ }
}

export function upsertSave(save: CareerSave): CareerSave[] {
  const all = loadSaves();
  const next = save.updatedAt ? { ...save, updatedAt: new Date().toISOString() } : save;
  const idx = all.findIndex((s) => s.id === next.id);
  if (idx >= 0) all[idx] = next; else all.unshift(next);
  writeSaves(all);
  return all;
}

export function deleteSave(id: string): CareerSave[] {
  const all = loadSaves().filter((s) => s.id !== id);
  writeSaves(all);
  return all;
}

export function addNews(save: CareerSave, title: string, body: string): void {
  save.news = [{ at: new Date().toISOString(), title, body }, ...save.news].slice(0, 60);
}

/** 依据市场身价估算 AI 报价接受度。 */
export function transferFee(player: RadarProfile, market: Market | null, ability: number): number {
  const mv = market?.get(player.id)?.marketValueEur;
  if (mv && mv > 0) return Math.round(mv / 100_000) * 100_000;
  return Math.max(500_000, Math.round((ability - 100) ** 3 / 1000 / 100_000) * 100_000);
}

export function wageOf(player: RadarProfile, ability?: number): number {
  const value = ability ?? abilityOf(player);
  return Math.round((Math.max(100, value) - 90) * 12_000 / 10_000) * 10_000;
}

/** 按当前身价和年龄计算续约/转会时的工资要求（周薪，欧元）。 */
export function wageDemand(player: RadarProfile, marketValue: number | undefined, ability?: number): number {
  const base = wageOf(player, ability);
  const value = marketValue ?? 0;
  const byValue = value > 0 ? Math.round(value / 2_000_000) * 10_000 : 0;
  return Math.max(base, Math.min(byValue, 3_000_000));
}

/** 推进伤病恢复，按现实天数折算到每周。 */
export function advanceInjuries(save: CareerSave, days = 7): void {
  save.injuries = save.injuries
    .map((i) => ({ ...i, daysLeft: i.daysLeft - days }))
    .filter((i) => i.daysLeft > 0);
}

/** 训练/赛季推进时的随机伤病：高强度训练风险更高；同一球员不会重复受伤。 */
export function rollTrainingInjuries(save: CareerSave, intensity = save.trainingIntensity): CareerInjury[] {
  const added: CareerInjury[] = [];
  for (const id of save.squad) {
    if (save.injuries.some((i) => i.playerId === id)) continue;
    let h = 2166136261;
    for (let i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const roll = Math.abs(h) % 100;
    const threshold = intensity === 'high' ? 7 : intensity === 'normal' ? 3 : 1;
    if (roll >= threshold) continue;
    const days = intensity === 'high' ? 7 + (Math.abs(h >> 3) % 18) : 3 + (Math.abs(h >> 3) % 10);
    const types = ['肌肉拉伤', '脚踝扭伤', '膝部不适', '腿筋拉伤', '轻伤'];
    added.push({ playerId: id, daysLeft: days, type: types[Math.abs(h >> 5) % types.length] });
  }
  save.injuries.push(...added);
  return added;
}

export function isInjured(save: CareerSave, playerId: string): boolean {
  return save.injuries.some((i) => i.playerId === playerId);
}

/** 训练与年龄成长：每月小幅调整 16 项，避免剧烈跳变。 */
const FOCUS_ATTRS: Record<CareerSave['trainingFocus'], (keyof Attributes)[]> = {
  attack: ['finishing', 'offBall', 'composure', 'dribbling'],
  defense: ['defending', 'anticipation', 'aerial', 'strength'],
  fitness: ['pace', 'stamina', 'strength', 'workRate'],
  technical: ['passing', 'firstTouch', 'crossing', 'vision'],
};

/** 由存档 ID + 赛季 + 轮次生成的确定性 PRNG，避免训练结果依赖 Math.random。 */
export function careerRng(save: CareerSave, salt = 0): () => number {
  let h = 2166136261;
  const text = `${save.id}:${save.season}:${save.round}:${save.trainingTicks ?? 0}:${salt}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return h / 4294967296;
  };
}

/** 从市场档案取年龄；无年龄数据时按 ID 稳定映射到 19–35 岁。 */
export function ageOf(playerId: string, market?: Market | null): number {
  const entry = market?.get(playerId);
  if (entry && typeof entry.age === 'number' && entry.age >= 15 && entry.age <= 42) return entry.age;
  let h = 2166136261;
  for (let i = 0; i < playerId.length; i++) {
    h ^= playerId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 19 + (Math.abs(h) % 17);
}

export function applyTraining(save: CareerSave, profiles: Map<string, RadarProfile>, market?: Market | null): void {
  const gain = save.trainingIntensity === 'high' ? 0.28 : save.trainingIntensity === 'light' ? 0.08 : 0.16;
  const keys = FOCUS_ATTRS[save.trainingFocus];
  const rng = careerRng(save, 17);
  const ageBonus = (id: string) => {
    const age = ageOf(id, market);
    return age <= 23 ? 1.5 : age <= 29 ? 1 : 0.5;
  };
  // 用轻量可序列化增量：记录在 attrDeltas，不改动静态 radar.json
  save.trainingTicks = (save.trainingTicks ?? 0) + gain;
  if (save.trainingTicks < 1) return;
  const delta = Object.fromEntries(save.squad.map((id) => [id, {} as Partial<Attributes>]));
  for (const id of save.squad) {
    const p = profiles.get(id);
    if (!p) continue;
    const k = keys[Math.floor(rng() * keys.length)];
    const cur = save.attrDeltas?.[id]?.[k] ?? 0;
    const next = Math.max(-3, Math.min(3, cur + (rng() < 0.72 * ageBonus(id) ? 1 : 0)));
    delta[id][k] = next;
  }
  save.attrDeltas = { ...(save.attrDeltas ?? {}), ...delta };
  save.trainingTicks = 0;
}

export function trainedAttributes(p: RadarProfile, delta?: Partial<Attributes>): Attributes {
  const a = toAttributes(p);
  if (!delta) return a;
  for (const k of ATTR_KEYS) {
    if (delta[k] != null) a[k] = Math.max(1, Math.min(20, a[k] + delta[k]!));
  }
  return a;
}

export function trainedAbility(p: RadarProfile, delta?: Partial<Attributes>): number {
  return ATTR_KEYS.reduce((s, k) => s + trainedAttributes(p, delta)[k], 0);
}

export function transferBudgetLabel(v: number): string {
  if (v >= 1_000_000_000) return `€${(v / 1_000_000_000).toFixed(2)}B`;
  if (v >= 1_000_000) return `€${(v / 1_000_000).toFixed(1)}M`;
  return `€${Math.round(v / 1000)}K`;
}

