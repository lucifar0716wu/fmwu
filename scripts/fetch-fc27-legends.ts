/**
 * 抓取 FC27 Base Icon / Base Hero 基础卡名单（来源：futgg FC27 数据库）。
 *
 * 用法：
 *   npx tsx scripts/fetch-fc27-legends.ts [输出路径]
 *
 * 只使用用户本机已有的 CRAWLORA_API_KEY（不写入仓库文件），
 * 按 API 的 15 req/min 限速逐页拉取并保存完整 JSON，便于离线复核与数据生成。
 */
import { readFileSync, writeFileSync } from 'node:fs';

const key = process.env.CRAWLORA_API_KEY?.trim() || readFileSync('D:/杂项/crawlora api.txt', 'utf8').trim();
const out = process.argv[2] ?? 'docs/validation/fc27-legends-raw.json';
const base = 'https://api.crawlora.net/api/v1/futgg/fc27/players';
const MAX_PAGES = 140;

interface Card {
  id: number;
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
  league?: { name: string } | null;
  uniqueClub?: { name: string; isIconClub?: boolean } | null;
  club?: { name: string } | null;
  faceStatsV2: Record<string, number>;
  height?: number;
  age?: number;
  foot?: string;
  skillMoves?: number;
  weakFoot?: number;
  attackingWorkrate?: string | null;
  defensiveWorkrate?: string | null;
}

async function getPage(page: number): Promise<{ data: Card[]; next: number | null; currentPage: number; total: number }> {
  const url = `${base}?name=&count=100&page=${page}`;
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = await fetch(url, { headers: { 'x-api-key': key } });
    if (res.ok) {
      const json = await res.json() as { code: number; data: { data: Card[]; next: number | null; currentPage: number; total: number } };
      if (json.code === 200) return json.data;
      throw new Error(`API code ${json.code}`);
    }
    if (res.status === 429) {
      const body = await res.json().catch(() => ({})) as { data?: { retry_after_seconds?: number } };
      const wait = (body.data?.retry_after_seconds ?? 5) + 1;
      console.log(`rate limit, wait ${wait}s (page ${page})`);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    throw new Error(`HTTP ${res.status}`);
  }
  throw new Error(`failed to fetch page ${page}`);
}

const cards: Card[] = [];
const seen = new Set<number>();
let maxPage = 1;
for (let page = 1; page <= MAX_PAGES; page++) {
  const r = await getPage(page);
  maxPage = Math.max(maxPage, r.currentPage);
  for (const c of r.data) {
    if ((c.isIcon && c.rarityName === 'Base Icon') || (c.isHero && c.rarityName === 'Base Hero')) {
      if (!seen.has(c.eaId)) {
        seen.add(c.eaId);
        cards.push(c);
      }
    }
  }
  if (page % 10 === 0 || !r.next) console.log(`page ${page}/${r.total ? Math.ceil(r.total / 100) : '?'} cards=${cards.length}`);
  if (!r.next) break;
  await new Promise((r) => setTimeout(r, 4200));
}

cards.sort((a, b) => (b.isIcon ? 1 : 0) - (a.isIcon ? 1 : 0) || b.overall - a.overall || a.commonName.localeCompare(b.commonName));
const outData = {
  source: 'futgg fc27 /api/v1/futgg/fc27/players',
  fetchedAt: new Date().toISOString(),
  pages: maxPage,
  counts: {
    baseIcon: cards.filter((c) => c.rarityName === 'Base Icon').length,
    baseHero: cards.filter((c) => c.rarityName === 'Base Hero').length,
    total: cards.length,
  },
  cards,
};
writeFileSync(out, JSON.stringify(outData, null, 2) + '\n');
console.log('saved', out, outData.counts);
