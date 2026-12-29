/**
 * 五维图接口层（与数据来源无关）。
 *
 * 设计目标：以后不管五维数据来自 `球员能力图.html` 里的 players.js、还是别的抓取脚本、
 * 还是玩家自己捏的球员，引擎和 UI 都只认这里的 RadarProfile，不直接依赖任何具体来源。
 *
 * 约定：
 *  - 每个维度 0..100；顺序即绘图顺序。
 *  - 外场和门将用不同的 key 集合，所以这里不写死「哪五维」，
 *    渲染器拿到的永远是「一组带 key / label / value 的轴」。
 *  - 引擎属性是 1..20，由 sofascoreAdapter 负责换算，渲染器不做换算。
 */

export type RadarPos = 'G' | 'D' | 'M' | 'F';

export interface RadarAxis {
  /** 数据源里的原始维度名，例如 attacking / saves */
  key: string;
  /** 界面展示名，例如 进攻 / 扑救 */
  label: string;
  /** 0..100 */
  value: number;
}

export interface RadarProfile {
  /** 数据源内的球员 id，统一转成字符串 */
  id: string;
  name: string;
  pos: RadarPos;
  /** 可选的官方阵容位置覆盖。原始来源位置保留给能力映射使用。 */
  selectionPos?: RadarPos;
  /** selectionPos 的来源，例如 PL 2026/27 official squad。 */
  selectionPosSource?: string;
  team: string;
  /** 所属联赛标识（EPL / LALIGA / SERIEA / BUNDESLIGA / LIGUE1） */
  league?: string;
  /** 五维，顺序即绘图顺序 */
  axes: RadarAxis[];
  /** 出场数 */
  apps?: number;
  /** 场均评分（数据源口径，0..10） */
  rating?: number;
  /** official / data_driven / fictional 之类 */
  source: string;
  /** 附带的赛季统计，原样保留 */
  stats?: Record<string, number>;
}

export const RADAR_MAX = 100;

/** 取某个维度的值；没有这个维度时返回 fallback */
export function axisValue(p: RadarProfile, key: string, fallback = 50): number {
  const axes = Array.isArray(p.axes) ? p.axes : [];
  const a = axes.find((x) => x.key === key);
  return a && Number.isFinite(a.value) ? a.value : fallback;
}

/** 0..100 → 0..1，并夹到合法区间 */
export function axisNorm(v: number): number {
  if (!Number.isFinite(v)) return 0.5;
  return v < 0 ? 0 : v > RADAR_MAX ? 1 : v / RADAR_MAX;
}

/** 五维平均（0..100），用作粗略的「综合能力」 */
export function profileAverage(p: RadarProfile): number {
  const axes = Array.isArray(p.axes) ? p.axes : [];
  if (!axes.length) return 0;
  const sum = axes.reduce((s, a) => s + (Number.isFinite(a.value) ? a.value : 0), 0);
  return sum / axes.length;
}

/** 数据源接口：UI 只通过它取五维图 */
export interface RosterReview {
  season:string;
  built:string;
  teams:Record<string,{date:string;total:number;matched:number;pending:string[]}>;
}

export interface RadarBundle {
  source?: string;
  season?: string;
  built?: string;
  label?: Record<string, string>;
  players: RadarProfile[];
  extras?: Record<string, Record<string,number>>;
  rosterReview?: RosterReview;
  leagueSupplement?: {season:string;built:string;players:RadarProfile[]};
  legends?: {season:string;built:string;players:RadarProfile[]};
}

export interface RadarSource {
  readonly rosterReview?: RosterReview;
  readonly name: string;
  all(): RadarProfile[];
  byId(id: string): RadarProfile | undefined;
  byTeam(team: string): RadarProfile[];
  teams(): string[];
  /** 数据源附带的额外数值（五维之外的，例如冲刺速度），原样透传 */
  extrasOf(id: string): Record<string, number> | undefined;
  /** 独立的 FC27 传奇/英雄名单；与现役球员池隔离 */
  readonly legends?: RadarSource;
}

export class MemoryRadarSource implements RadarSource {
  readonly name: string;
  private readonly list: RadarProfile[];
  private readonly index = new Map<string, RadarProfile>();
  readonly extras: Record<string, Record<string, number>>;

  constructor(
    list: RadarProfile[],
    name = 'memory',
    extras: Record<string, Record<string, number>> = {},
    readonly rosterReview?: RosterReview,
    readonly legends?: RadarSource,
  ) {
    this.name = name;
    this.list = list;
    this.extras = extras;
    for (const p of list) this.index.set(p.id, p);
  }

  all(): RadarProfile[] {
    return this.list;
  }

  byId(id: string): RadarProfile | undefined {
    return this.index.get(id);
  }

  byTeam(team: string): RadarProfile[] {
    return this.list.filter((p) => p.team === team);
  }

  teams(): string[] {
    return [...new Set(this.list.map((p) => p.team))].sort();
  }

  extrasOf(id: string): Record<string, number> | undefined {
    return this.extras[id];
  }
}

/**
 * 从打包好的 JSON 载入。JSON 形状：{ source, players: RadarProfile[], extras? }。
 * 载入失败（文件不存在等）返回 null，调用方应当回退到虚构球员，而不是抛错。
 */
export function sourceFromBundle(data:RadarBundle):MemoryRadarSource {
  const supplement=data.leagueSupplement;
  const list=data.players.slice();
  if(supplement && data.rosterReview && supplement.season===data.rosterReview.season &&
     supplement.built===data.rosterReview.built && Array.isArray(supplement.players)) {
    const known=new Set(list.map(p=>p.id));
    const teams=new Map(list.map(p=>[p.team,p.league]));
    for(const p of supplement.players) {
      if(!p || p.source!=='league-estimate'||!p.league||teams.get(p.team)!==p.league ||
        !p.id?.startsWith('league:'+p.league+':')||known.has(p.id)||!p.name?.trim()||
        !['G','D','M','F'].includes(p.pos)||!Array.isArray(p.axes)||p.axes.length!==5||
        p.axes.some(a=>!a||!Number.isFinite(a.value)||a.value<0||a.value>100))continue;
      known.add(p.id);
      list.push(p);
    }
  }
  return new MemoryRadarSource(list,data.source??'json',data.extras??{},data.rosterReview);
}

/** 载入独立的 FC27 传奇/英雄名单；与现役名单完全隔离，载入失败返回 null。 */
export async function loadLegendsJson(url: string): Promise<RadarSource | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as RadarBundle;
    if (!data || !Array.isArray(data.players) || !data.players.length) return null;
    const players = data.players.filter((p) =>
      p && p.id?.startsWith('fc27-legend:') && ['fc27-icon','fc27-hero'].includes(p.source) &&
      p.name?.trim() && ['G','D','M','F'].includes(p.pos) &&
      Array.isArray(p.axes) && p.axes.length === 5 &&
      p.axes.every((a) => a && Number.isFinite(a.value) && a.value >= 0 && a.value <= 100),
    );
    if (!players.length) return null;
    return new MemoryRadarSource(players, data.source ?? 'fc27-legends', data.extras ?? {});
  } catch {
    return null;
  }
}

export async function loadRadarJson(url: string, legendsUrl?: string): Promise<RadarSource | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as RadarBundle;
    if (!data || !Array.isArray(data.players)) return null;
    const source = sourceFromBundle(data);
    if (legendsUrl) {
      const legends = await loadLegendsJson(legendsUrl);
      return legends ? new MemoryRadarSource(source.all(), source.name, source.extras, source.rosterReview, legends) : source;
    }
    return source;
  } catch {
    return null;
  }
}
