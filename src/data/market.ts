/** 身价与头像查询：从 public/data/market-values.json 加载，供 UI 与选人流程共用。 */
import type { RadarProfile, RadarSource } from './radar';

export interface MarketEntry {
  id: string;
  name: string;
  pos: string;
  team: string;
  source: string;
  marketValueEur: number;
  valueSource: 'tm' | 'formula';
  /** 游戏内总评：FC27 卡面总评；未匹配球员为按位置估算（overallSource=estimate）。 */
  overall?: number;
  overallSource?: 'fc27' | 'estimate';
  tmId?: number;
  age?: number;
  portrait?: string;
}

export interface MarketBundle {
  source: string;
  built: string;
  tmFetchedAt: string;
  tmMatched: number;
  formulaCount: number;
  count: number;
  entries: MarketEntry[];
}

export interface PortraitAtlas {
  cell: number;
  cols: number;
  rows: number;
  sheets: number;
  map: Record<string, [number, number]>;
}

export type Market = Map<string, MarketEntry>;

export async function loadMarket(url = './data/market-values.json'): Promise<Market | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as MarketBundle;
    if (!data || !Array.isArray(data.entries)) return null;
    return new Map(data.entries.map((e) => [e.id, e]));
  } catch {
    return null;
  }
}

export function marketValue(eur: number | undefined): string {
  if (eur == null) return '—';
  if (eur >= 1e6) return `€${(eur / 1e6).toFixed(eur >= 1e7 ? 0 : 1)}M`;
  return `€${Math.round(eur / 1e3)}K`;
}

export const ATLAS_VERSION = 'v3';

export async function loadPortraitAtlas(url = './data/portrait-atlas/index-v3.json'): Promise<PortraitAtlas | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = (await res.json()) as PortraitAtlas;
    return data?.map && data.cell > 0 && data.cols > 0 && data.sheets > 0 ? data : null;
  } catch {
    return null;
  }
}

/** 头像图集背景位置；ship.page 免费版文件数受限时用图集，否则可用单张 WebP。 */
export function atlasBackground(p: RadarProfile, atlas: PortraitAtlas | null): string | undefined {
  const pos = atlas?.map[p.id];
  if (!pos) return undefined;
  const [sheet, cell] = pos;
  const col = cell % atlas!.cols, row = Math.floor(cell / atlas!.cols);
  // CSS 百分比定位：整张图集缩放到 cols×rows 个头像框，每格正好占满一个框。
  const px = (col / (atlas!.cols - 1)) * 100;
  const py = (row / (atlas!.rows - 1)) * 100;
  return `url('data/portrait-atlas/sheet-${ATLAS_VERSION}-${sheet}.webp') ${px}% ${py}% / ${atlas!.cols * 100}% ${atlas!.rows * 100}% no-repeat`;
}

export function portraitOf(p: RadarProfile, market: Market | null): string | undefined {
  if (p.source === 'fc27-icon' || p.source === 'fc27-hero') {
    return `./data/portraits/legends-webp/${p.id.split(':')[1]}.webp`;
  }
  const e = market?.get(p.id);
  return e?.tmId ? `./data/portraits/active-webp/${e.tmId}.webp` : undefined;
}

export function allDraftPlayers(source: RadarSource | null): RadarProfile[] {
  if (!source) return [];
  return [...source.all(), ...(source.legends?.all() ?? [])];
}
