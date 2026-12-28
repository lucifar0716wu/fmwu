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
import { assignSquad, lineupStrength, positionCost, slotFit } from '../engine/roleFit';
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

/** 外场极速原始量表。使用实测值前另外处理样本可靠性。 */
export function scaleTopSpeed(kmh: number): number {
  return scaleLinear(kmh, 31.5, 37);
}

/** 对抗成功率原始量表。位置与样本量影响其作为力量代理的可靠性。 */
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

  // 出场场次是可靠性代理，未提供实际跑动分钟与对抗次数。极速是极值观测，
  // 少量出场下的低记录比高记录更不可靠。对抗还受位置、对手和技术影响。
  const apps = Number.isFinite(p.apps) ? Math.max(0,p.apps!) : 0;
  const speed = extra?.topSpeed;
  const duel = extra?.duelWonPct;
  const sprint = extra?.sprintsPer90;
  const pacePrior = scaleAttr(estPace), strengthPrior = scaleAttr(estStrength);
  const blend = (prior:number, observed:number, weight:number) =>
    Math.round(prior + weight*(observed-prior));
  const pace = !gk && speed!=null && Number.isFinite(speed) && speed>0 && speed<=45
    ? blend(pacePrior,scaleTopSpeed(speed), apps/(apps+(scaleTopSpeed(speed)<pacePrior ? 4 : 1.8)))
    : pacePrior;
  const strength = !gk && duel!=null && Number.isFinite(duel) && duel>=0 && duel<=100
    ? blend(strengthPrior,scaleDuelPct(duel),apps/(apps+5)) : strengthPrior;
  const stamina = scaleAttr(estStamina);
  const sprintRaw = !gk && sprint!=null && Number.isFinite(sprint) && sprint>=0
    ? Math.max(0,Math.min(100,50+(sprint-11)*4*apps/(apps+4))) : 50;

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
  // 外场雷达一般没有预判轴。按实际信息来源的位置选取判断落点的线索，
  // 避免调整职责或手动换位时同一名球员的基础能力随之改变。
  const reading = p.pos === 'F'
    ? attacking*.46 + tactical*.32 + technical*.12 + creativity*.10
    : p.pos === 'M'
      ? tactical*.45 + creativity*.25 + attacking*.15 + defending*.15
      : tactical*.4 + defending*.5 + technical*.1;
  const observed = axisValue(p,'anticipation',reading);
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
    anticipation: scaleAttr(reading*.4 + observed*.6),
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
 * 先匹配所有首发槽位，再分配替补。资料中的位置与阵型槽位分别保留。
 */
export function buildSquad(profiles: RadarProfile[], o: SquadOpts): SquadResult {
  const warnings: string[] = [];
  const formation = FORMATIONS[o.formation ?? '4-3-3'] ? (o.formation ?? '4-3-3') : '4-3-3';
  const slots: Slot[] = FORMATIONS[formation];

  const pool = [...new Map(profiles.map(p => [p.id,p])).values()].map(p => ({
    p, role: posToRole(p.selectionPos ?? p.pos), attr: toAttributes(p, o.extras?.[p.id]),
  }));
  // Roster-only additions have no individual performance data. Keep them
  // available for a manual pick without displacing a measured player.
  const automatic = pool.filter(q=>q.p.source!=='league-estimate');
  const starters = assignSquad(automatic, slots, (candidate, slot) => slotFit(candidate,slot));
  const used = new Set(starters);
  const players: PlayerDef[] = slots.map((sl,i) => {
    const pick = starters[i];
    if (!pick) warnings.push(`${o.name}：${sl.role} 位置缺人，用占位球员`);
    else if (positionCost(pick.role,sl.role,sl.group) >= 3)
      warnings.push(`${o.name}：${sl.role} 由 ${pick.p.name}（${pick.role}）客串`);
    const role = pick?.role ?? sl.role;
    const attr = pick?.attr ?? padAttributes(role);
    return {
      name: pick?.p.name ?? `${o.short} 补位${i + 1}`, number: i + 1,
      role, slotRole: sl.role, attr, slotU: sl.u, slotW: sl.w,
      ...defaultRoleFields(sl.group), traits: deriveTraits(attr,role),
      meta: pick ? { radarId: pick.p.id, source: pick.p.source } : {source:'pad'},
    };
  });

  const reserveSlots = [
    {role:'GK',group:'GK'}, {role:'DEF',group:'CB'}, {role:'DEF',group:'FB'},
    {role:'MID',group:'DM'}, {role:'MID',group:'CM'}, {role:'FWD',group:'WIDE'}, {role:'FWD',group:'ST'},
  ] as const;
  const reserves = assignSquad(automatic.filter(p => !used.has(p)), reserveSlots, (p,sl) => slotFit(p,sl));
  const benchCol: Record<Role, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
  const subs: PlayerDef[] = reserveSlots.map((sl,i) => {
    const pick = reserves[i];
    const role = pick?.role ?? sl.role;
    const attr = pick?.attr ?? padAttributes(role);
    if (!pick) warnings.push(`${o.name}：替补席 ${role} 缺人，用占位球员`);
    const [slotU,slotW] = zoneCenter(benchCol[role],2);
    return {
      name: pick?.p.name ?? `${o.short} 替补${i+1}`, number: 12+i, role, attr, slotU, slotW,
      ...(role === sl.role ? defaultRoleFields(sl.group) : defaultRoleFieldsForLine(role)),
      traits: deriveTraits(attr,role),
      meta: pick ? { radarId: pick.p.id, source: pick.p.source } : {source:'pad'},
    };
  });
  const selected = new Set([...starters,...reserves]);
  const outside:PlayerDef[]=pool.filter(q=>!selected.has(q)).map(({p,role,attr},i)=>{
    const [slotU,slotW]=zoneCenter(benchCol[role],2);
    return {name:p.name,number:players.length+subs.length+i+1,role,attr,slotU,slotW,
      ...defaultRoleFieldsForLine(role),traits:deriveTraits(attr,role),meta:{radarId:p.id,source:p.source}};
  });
  const strength = lineupStrength(players);

  return {
    team: { name: o.name, short: o.short, color: o.color, color2: o.color2, formation, strength, players, subs, reserves:outside },
    warnings,
  };
}
