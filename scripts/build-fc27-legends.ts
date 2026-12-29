/**
 * 把 FC27 Base Icon / Base Hero 基础卡转换成游戏的独立「传奇/英雄」名单。
 *
 * 用法：
 *   npx tsx scripts/build-fc27-legends.ts [raw.json] [out.json]
 *
 * 输入是 fetch-fc27-legends.ts 保存的 futgg FC27 卡面抓取结果；
 * 输出是 src/data/radar.ts 的 RadarBundle 格式（独立文件，不改动现役 radar.json）。
 *
 * 六维卡面 → 五维雷达映射（全部由 FC27 原始 faceStats 直接计算，不手工改能力）：
 *  - 门将：扑救 = 0.40*(DIV+HAN) + 0.20*REF + 0.20*POS + 0.10*KIC + 0.10*SPD*0.5
 *          制空 = 0.6*PHY + 0.4*SPD；预判 = 0.5*REF + 0.5*POS；
 *          出球 = (PAS+KIC)/2；战术 = (POS+REF+KIC)/3
 *  - 外场：进攻 = 0.65*SHO + 0.35*PAC；创造 = 0.70*PAS + 0.30*DRI；
 *          防守 = 0.75*DEF + 0.25*PHY；战术 = 0.40*DEF + 0.35*PAS + 0.25*PHY；
 *          技术 = 0.55*DRI + 0.25*PAS + 0.20*SHO
 *  - pace/strength/stamina 由 toAttributes 按位置基准估算，与现役名单同一条属性链路。
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_RADAR_LABEL } from '../src/data/sofascore';
import type { RadarAxis, RadarBundle, RadarPos, RadarProfile } from '../src/data/radar';
import { LEGEND_TEAM, LEGEND_LEAGUE } from '../src/data/legends';

const rawPath = process.argv[2] ?? 'docs/validation/fc27-legends-raw.json';
const outPath = process.argv[3] ?? 'public/data/fc27-legends.json';
const raw = JSON.parse(readFileSync(rawPath, 'utf8')) as {
  source: string;
  fetchedAt: string;
  counts: { baseIcon: number; baseHero: number; total: number };
  cards: Array<{
    eaId: number;
    basePlayerEaId: number;
    commonName: string;
    cardName: string;
    overall: number;
    rarityName: string;
    position: string;
    alternativePositions?: string[];
    isIcon: boolean;
    isHero: boolean;
    gender: number;
    nation?: { name: string } | null;
    faceStatsV2: Record<string, number>;
    height?: number;
    age?: number;
  }>;
};

const POS_MAP: Record<string, RadarPos> = {
  GK: 'G', CB: 'D', LB: 'D', RB: 'D',
  CDM: 'M', CM: 'M', CAM: 'M', LM: 'M', RM: 'M',
  LW: 'F', RW: 'F', ST: 'F',
};
const clamp = (v: number) => Math.max(0, Math.min(100, v));
const round = (v: number) => Math.round(clamp(v));
const axis = (key: string, value: number): RadarAxis => ({ key, label: DEFAULT_RADAR_LABEL[key] ?? key, value: round(value) });

function axesOf(f: Record<string, number>, pos: RadarPos): RadarAxis[] {
  if (pos === 'G') {
    const div = f.gkFaceDiving, han = f.gkFaceHandling, kic = f.gkFaceKicking;
    const ref = f.gkFaceReflexes, spd = f.gkFaceSpeed, gpos = f.gkFacePositioning;
    return [
      axis('saves', 0.40 * (div + han) + 0.20 * ref + 0.20 * gpos + 0.10 * kic + 0.05 * spd),
      axis('aerial', 0.6 * f.facePhysicality + 0.4 * spd),
      axis('anticipation', 0.5 * ref + 0.5 * gpos),
      axis('ball_distribution', 0.5 * f.facePassing + 0.5 * kic),
      axis('tactical', (gpos + ref + kic) / 3),
    ];
  }
  const pac = f.facePace, sho = f.faceShooting, pas = f.facePassing;
  const dri = f.faceDribbling, def = f.faceDefending, phy = f.facePhysicality;
  return [
    axis('attacking', 0.65 * sho + 0.35 * pac),
    axis('creativity', 0.70 * pas + 0.30 * dri),
    axis('defending', 0.75 * def + 0.25 * phy),
    axis('tactical', 0.40 * def + 0.35 * pas + 0.25 * phy),
    axis('technical', 0.55 * dri + 0.25 * pas + 0.20 * sho),
  ];
}

const seenEa = new Set<number>();
const seenName = new Map<string, number>();
const profiles: RadarProfile[] = [];
for (const c of raw.cards) {
  // Louisa Necib 的重复条目里有一个同时带 isIcon/isHero 标志，按 rarityName 定卡种。
  const isIcon = c.rarityName === 'Base Icon';
  assert.ok(isIcon || c.rarityName === 'Base Hero', 'unknown rarity ' + c.rarityName);
  assert.ok(POS_MAP[c.position], 'unknown FC27 position ' + c.position);
  assert.ok(!seenEa.has(c.eaId), 'duplicate eaId ' + c.eaId);
  seenEa.add(c.eaId);
  const key = c.commonName.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  // 同一名球员若因不同 futgg 条目重复，优先保留 eaId 更小的那一张（如 Louisa Necib）。
  const prev = seenName.get(key);
  if (prev !== undefined) {
    const idx = profiles.findIndex((p) => p.id === `fc27-legend:${prev}`);
    assert.ok(idx >= 0);
    if (prev <= c.eaId) continue;
    profiles.splice(idx, 1);
  }
  seenName.set(key, c.eaId);
  const pos = POS_MAP[c.position];
  const axes = axesOf(c.faceStatsV2, pos);
  assert.equal(axes.length, 5);
  assert.ok(axes.every((a) => Number.isFinite(a.value) && a.value >= 0 && a.value <= 100));
  profiles.push({
    id: `fc27-legend:${c.eaId}`,
    name: c.commonName,
    pos,
    team: LEGEND_TEAM,
    league: LEGEND_LEAGUE,
    axes,
    // 卡面总评放在 rating 的 0..10 量纲以便 UI 展示；不作为外部比赛评分使用。
    rating: c.overall / 10,
    source: isIcon ? 'fc27-icon' : 'fc27-hero',
    stats: {
      ovr: c.overall,
      ...(c.nation?.name ? { nation: c.nation.name.length } : {}),
      ...(c.gender === 2 ? { women: 1 } : {}),
    },
  });
}

const bySource = profiles.reduce<Record<string, number>>((m, p) => ((m[p.source] = (m[p.source] ?? 0) + 1), m), {});
const byPos = profiles.reduce<Record<string, number>>((m, p) => ((m[p.pos] = (m[p.pos] ?? 0) + 1), m), {});
assert.equal(bySource['fc27-icon'], raw.counts.baseIcon);
assert.equal(bySource['fc27-hero'], raw.counts.baseHero - 1, 'one duplicate name removed');
assert.ok(byPos.G >= 8 && byPos.D >= 20 && byPos.M >= 40 && byPos.F >= 40, 'position coverage');

const bundle: RadarBundle = {
  source: 'futgg fc27 base icons & heroes',
  season: 'FC27',
  built: raw.fetchedAt,
  legends: { season: 'FC27', built: raw.fetchedAt, players: profiles },
  label: DEFAULT_RADAR_LABEL,
  players: profiles,
  extras: {} as Record<string, Record<string, number>>,
};
writeFileSync(outPath, JSON.stringify(bundle));
console.log('written', outPath, 'players', profiles.length, 'bySource', bySource, 'byPos', byPos);
