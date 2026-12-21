/**
 * Sofascore 五维数据适配器。
 *
 * 输入是 `球员能力图.html` 同目录 players.js 暴露的那两个全局变量的形状
 * （见 scripts/convert-radar.ts，它把 players.js 转成 public/data/radar.json）。
 * 输出是 src/data/radar.ts 里的 RadarProfile，以及引擎用的 1..20 Attributes。
 *
 * 引擎和 UI 都不直接 import 这里：只有「载入数据」这一步会碰到它。
 */

import { FORMATIONS, type Slot } from '../engine/formations';
import { defaultRoleFields, defaultRoleFieldsForLine } from '../engine/roles';
import { deriveTraits } from '../engine/traits';
import type { Attributes, PlayerDef, Role, Team } from '../engine/types';
import { zoneCenter } from '../engine/zones';
import { axisValue, type RadarAxis, type RadarPos, type RadarProfile } from './radar';

/** players.js 里 PLAYERS 每一项的形状 */
export interface SofaRawPlayer {
  id: number | string;
  /** name */
  n: string;
  /** G / D / M / F */
  pos: string;
  /** team */
  t: string;
  /** 联赛标识（EPL / LALIGA / ...） */
  lg?: string;
  season?: string;
  apps?: number;
  avg?: number;
  /** 五个维度名 */
  keys: string[];
  /** 与 keys 对应的 0..100 数值 */
  v: number[];
  /** official / data_driven */
  src?: string;
  st?: Record<string, number>;
}

/** players.js 里 RADAR_LABEL 的形状 */
export type SofaRadarLabel = Record<string, string>;

export const DEFAULT_RADAR_LABEL: SofaRadarLabel = {
  attacking: '进攻',
  creativity: '创造',
  defending: '防守',
  tactical: '战术',
  technical: '技术',
  saves: '扑救',
  aerial: '制空',
  anticipation: '预判',
  ball_distribution: '出球',
};

const POS_MAP: Record<string, RadarPos> = { G: 'G', D: 'D', M: 'M', F: 'F' };

function normPos(p: string): RadarPos {
  return POS_MAP[p] ?? 'M';
}

/** 把 players.js 的一项转成通用的 RadarProfile */
export function toRadarProfile(raw: SofaRawPlayer, labels: SofaRadarLabel = DEFAULT_RADAR_LABEL): RadarProfile {
  const n = Math.min(raw.keys?.length ?? 0, raw.v?.length ?? 0);
  const axes: RadarAxis[] = [];
  for (let i = 0; i < n; i++) {
    const key = raw.keys[i];
    axes.push({ key, label: labels[key] ?? key, value: raw.v[i] });
  }
  return {
    id: String(raw.id),
    name: raw.n,
    pos: normPos(raw.pos),
    team: raw.t,
    league: raw.lg,
    axes,
    apps: raw.apps,
    rating: raw.avg,
    source: raw.src ?? 'unknown',
    stats: raw.st && Object.keys(raw.st).length ? raw.st : undefined,
  };
}

/** 0..100 → 1..20。数据源的中位数在 50 左右，用略微上凸的曲线把头部拉开。 */
export function scaleAttr(v: number): number {
  const x = v < 0 ? 0 : v > 100 ? 100 : v;
  return Math.max(1, Math.min(20, Math.round(1 + 19 * Math.pow(x / 100, 1.2))));
}

export interface ExtraAttr {
  /** 冲刺极速 km/h（tier1 里的 top_speed），没有就不填 */
  topSpeed?: number;
  /** 场均冲刺次数 */
  sprintsPer90?: number;
  /** 对抗成功率 % */
  duelWonPct?: number;
  /** 传球成功率 % */
  passPct?: number;
}

/** 线性拉伸到 1..20：lo 以下算 1，hi 以上算 20 */
export function scaleLinear(v: number, lo: number, hi: number): number {
  const x = (v - lo) / (hi - lo);
  return Math.max(1, Math.min(20, Math.round(1 + 19 * Math.min(1, Math.max(0, x)))));
}

/** top_speed：外场球员实测 p10≈33.1 / 中位 34.9 / p90≈36.0 km/h，映射到 1..20 */
export function scaleTopSpeed(kmh: number): number {
  return scaleLinear(kmh, 31.5, 37);
}

/** 对抗成功率：外场实测 p10≈34.8 / 中位 49.3 / p90≈61.3 %，映射到 1..20 */
export function scaleDuelPct(pct: number): number {
  return scaleLinear(pct, 30, 68);
}

/**
 * 五维 → 引擎属性。
 *
 * 五维里没有「速度 / 力量 / 体能」，所以这三项：
 *  - 外场球员有 extras（tier1 的冲刺极速、对抗成功率）就用实测值换算；
 *  - 门将的这两项实测样本和位置完全不对口（门将冲刺极速 20..33 km/h、对抗成功率 50..100%），
 *    直接换算会得到「速度 1、力量 20」这种废数据，所以门将一律走估算；
 *  - 没有 extras 时按位置给基准，再用已有维度微调。这些是估算值，不是数据源原值。
 */
export function toAttributes(p: RadarProfile, extra?: ExtraAttr): Attributes {
  const gk = p.pos === 'G';
  const attacking = axisValue(p, 'attacking', gk ? 20 : 50);
  const creativity = axisValue(p, 'creativity', gk ? 40 : 50);
  const defending = axisValue(p, 'defending', gk ? 30 : 50);
  const tactical = axisValue(p, 'tactical', 50);
  const technical = axisValue(p, 'technical', gk ? 40 : 50);
  const saves = axisValue(p, 'saves', 50);
  const aerial = axisValue(p, 'aerial', 50);
  const anticipation = axisValue(p, 'anticipation', 50);
  const distribution = axisValue(p, 'ball_distribution', 50);

  const basePace = gk ? 40 : p.pos === 'D' ? 48 : p.pos === 'M' ? 52 : 58;
  const baseStrength = gk ? 55 : p.pos === 'D' ? 62 : p.pos === 'M' ? 52 : 50;
  const baseStamina = gk ? 45 : p.pos === 'D' ? 55 : p.pos === 'M' ? 62 : 55;

  // 进攻/技术好的球员通常也更快一点；防守好的通常更壮。只做小幅偏移。
  const estPace = basePace + (technical - 50) * 0.25 + (attacking - 50) * 0.2;
  const estStrength = gk ? baseStrength + (aerial - 50) * 0.4 : baseStrength + (defending - 50) * 0.35;
  const estStamina = baseStamina + (tactical - 50) * 0.3;

  const pace = !gk && extra?.topSpeed != null ? scaleTopSpeed(extra.topSpeed) : scaleAttr(estPace);
  const strength = !gk && extra?.duelWonPct != null ? scaleDuelPct(extra.duelWonPct) : scaleAttr(estStrength);
  const stamina = scaleAttr(estStamina);
  // 冲刺次数只有部分外场球员有；没有时按中位值处理，不参与区分。
  const sprintRaw = extra?.sprintsPer90 != null ? 50 + (extra.sprintsPer90 - 11) * 4 : 50;

  if (gk) {
    return {
      pace,
      passing: scaleAttr(distribution),
      finishing: 3,
      dribbling: scaleAttr(technical * 0.5),
      defending: scaleAttr(anticipation * 0.5),
      keeping: scaleAttr(saves * 0.6 + anticipation * 0.4),
      stamina,
      strength,
      offBall: scaleAttr(tactical * 0.4 + anticipation * 0.35 + technical * 0.25),
      firstTouch: scaleAttr(technical * 0.5 + distribution * 0.3 + creativity * 0.2),
      crossing: scaleAttr(distribution * 0.4 + technical * 0.3 + creativity * 0.3),
      aerial: scaleAttr(aerial),
      composure: scaleAttr(tactical * 0.4 + anticipation * 0.35 + saves * 0.25),
      vision: scaleAttr(tactical * 0.35 + creativity * 0.35 + distribution * 0.3),
      workRate: scaleAttr(tactical * 0.55 + anticipation * 0.25 + estStamina * 0.2),
      anticipation: scaleAttr(anticipation * 0.55 + tactical * 0.3 + saves * 0.15),
    };
  }
  return {
    pace,
    passing: scaleAttr(creativity * 0.7 + technical * 0.3),
    finishing: scaleAttr(attacking * 0.75 + technical * 0.25),
    dribbling: scaleAttr(technical * 0.7 + attacking * 0.3),
    defending: scaleAttr(defending * 0.8 + tactical * 0.2),
    keeping: 1,
    stamina,
    strength,
    offBall: scaleAttr(attacking * 0.35 + tactical * 0.4 + technical * 0.25),
    firstTouch: scaleAttr(technical * 0.7 + creativity * 0.3),
    crossing: scaleAttr(creativity * 0.35 + technical * 0.4 + attacking * 0.25),
    aerial: scaleAttr(estStrength + (aerial - 50) * 0.3),
    composure: scaleAttr(attacking * 0.5 + technical * 0.3 + tactical * 0.2),
    vision: scaleAttr(creativity * 0.65 + tactical * 0.35),
    workRate: scaleAttr(tactical * 0.5 + estStamina * 0.35 + sprintRaw * 0.15),
    anticipation: scaleAttr(anticipation * 0.3 + defending * 0.35 + tactical * 0.35),
  };
}

export function posToRole(pos: RadarPos): Role {
  return pos === 'G' ? 'GK' : pos === 'D' ? 'DEF' : pos === 'M' ? 'MID' : 'FWD';
}

/** 从 RadarSource 的 extras 里挑出引擎用得上的几项 */
export function extraFromSource(
  source: { extrasOf(id: string): Record<string, number> | undefined },
  id: string,
): ExtraAttr | undefined {
  const e = source.extrasOf(id);
  if (!e) return undefined;
  const out: ExtraAttr = {};
  if (typeof e.topSpeed === 'number') out.topSpeed = e.topSpeed;
  if (typeof e.sprintsPer90 === 'number') out.sprintsPer90 = e.sprintsPer90;
  if (typeof e.duelWonPct === 'number') out.duelWonPct = e.duelWonPct;
  if (typeof e.passPct === 'number') out.passPct = e.passPct;
  return Object.keys(out).length ? out : undefined;
}

export interface SquadOpts {
  name: string;
  short: string;
  color: string;
  color2: string;
  formation?: string;
  /** 额外的身体数据，key 是 radar id */
  extras?: Record<string, ExtraAttr>;
}

export interface SquadResult {
  team: Team;
  /** 凑不够人、位置不对口等情况，逐条说明 */
  warnings: string[];
}

function overall(a: Attributes): number {
  return (a.pace + a.passing + a.finishing + a.dribbling + a.defending + a.stamina + a.strength) / 7;
}

/** 缺人时占位球员的属性 */
function padAttributes(role: Role): Attributes {
  return {
    pace: 10,
    passing: 10,
    finishing: 8,
    dribbling: 9,
    defending: 9,
    keeping: role === 'GK' ? 10 : 1,
    stamina: 11,
    strength: 10,
    offBall: 9,
    firstTouch: 9,
    crossing: 8,
    aerial: 9,
    composure: 8,
    vision: 8,
    workRate: 9,
    anticipation: 8,
  };
}

/**
 * 从一批 RadarProfile 里挑出首发 11 人 + 7 个替补，组成引擎能直接用的 Team。
 *
 * 数据源里各家俱乐部人数不齐（有的只有 19 人、只有 1 个门将），
 * 所以这里按「阵型槽位需要的位置 → 该位置里综合最高的球员」来选，
 * 某位置没人时退而求其次用剩下最好的球员，并把该球员的引擎位置改成槽位位置。
 */
export function buildSquad(profiles: RadarProfile[], o: SquadOpts): SquadResult {
  const warnings: string[] = [];
  const formation = FORMATIONS[o.formation ?? '4-3-3'] ? (o.formation ?? '4-3-3') : '4-3-3';
  const slots: Slot[] = FORMATIONS[formation];

  const pool = profiles.map((p) => ({ p, role: posToRole(p.pos), attr: toAttributes(p, o.extras?.[p.id]) }));
  pool.sort((a, b) => overall(b.attr) - overall(a.attr));

  const used = new Set<string>();
  const take = (role: Role): (typeof pool)[number] | null => {
    const hit = pool.find((x) => x.role === role && !used.has(x.p.id));
    if (hit) {
      used.add(hit.p.id);
      return hit;
    }
    return null;
  };

  const players: PlayerDef[] = slots.map((sl, i) => {
    let pick = take(sl.role);
    if (!pick) {
      pick = pool.find((x) => !used.has(x.p.id)) ?? null;
      if (pick) {
        used.add(pick.p.id);
        warnings.push(`${o.name}：${sl.role} 位置无人，由 ${pick.p.name}（${pick.p.pos}）顶替`);
      }
    }
    if (!pick) {
      // 连人都凑不够：造一个中庸的占位球员，保证引擎能开球
      warnings.push(`${o.name}：${sl.role} 位置缺人，用占位球员`);
      pick = {
        p: { id: `pad-${o.short}-${i}`, name: `${o.short} 替补${i + 1}`, pos: 'M', team: o.name, axes: [], source: 'pad' },
        role: sl.role,
        attr: padAttributes(sl.role),
      };
    }
    return {
      name: pick.p.name,
      number: i + 1,
      role: sl.role,
      attr: pick.attr,
      slotU: sl.u,
      slotW: sl.w,
      ...defaultRoleFields(sl.group),
      traits: deriveTraits(pick.attr, sl.role),
      meta: { radarId: pick.p.id, source: pick.p.source },
    };
  });

  const benchRoles: Role[] = ['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD', 'FWD'];
  const benchCol: Record<Role, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
  const subs: PlayerDef[] = benchRoles.map((role, i) => {
    const pick = take(role) ?? pool.find((x) => !used.has(x.p.id)) ?? null;
    if (pick) used.add(pick.p.id);
    const attr: Attributes = pick ? pick.attr : padAttributes(role);
    if (!pick) warnings.push(`${o.name}：替补席 ${role} 缺人，用占位球员`);
    const [bu, bw] = zoneCenter(benchCol[role], 2);
    return {
      name: pick ? pick.p.name : `${o.short} 替补${i + 1}`,
      number: 12 + i,
      role,
      attr,
      slotU: bu,
      slotW: bw,
      ...defaultRoleFieldsForLine(role),
      traits: deriveTraits(attr, role),
      meta: pick ? { radarId: pick.p.id, source: pick.p.source } : undefined,
    };
  });

  const avg = players.reduce((s, pl) => s + overall(pl.attr), 0) / players.length;
  const strength = Math.max(0.1, Math.min(0.95, (avg - 8) / 8));

  return {
    team: { name: o.name, short: o.short, color: o.color, color2: o.color2, formation, strength, players, subs },
    warnings,
  };
}
