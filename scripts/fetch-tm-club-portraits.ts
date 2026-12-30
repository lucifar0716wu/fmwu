/**
 * 抓取 Transfermarkt 五大联赛全部 96 队阵容头像与身价（通过本机代理）。
 *
 * 用法：npx tsx scripts/fetch-tm-club-portraits.ts [out.json]
 * 输出：{ rows: [{ name, tmId, portraitUrl, marketValueEur, club, age }] }
 * 只抓公开页面，不写凭证；代理地址可用 TM_PROXY 覆盖。
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { DEFAULT_LEAGUES } from './lib/tm-leagues';

const out = process.argv[2] ?? 'docs/validation/transfermarkt-clubs-raw.json';
const proxy = process.env.TM_PROXY || 'http://127.0.0.1:10801';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
const d = '$', q = "'";
const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${d}r=Invoke-WebRequest -Uri ${d}env:TM_URL -Proxy ${d}env:TM_PROXY -TimeoutSec 30 -UseBasicParsing -Headers @{${q}User-Agent${q}=${d}env:TM_UA}; ${d}r.Content`;

function get(url: string): string {
  for (let i = 0; i < 3; i++) {
    try {
      const body = execFileSync(process.env.FM_PS_EXE || 'powershell.exe', ['-NoProfile', '-Command', ps], {
        encoding: 'utf8', maxBuffer: 12 * 1024 * 1024,
        env: { ...process.env, TM_URL: url, TM_PROXY: proxy, TM_UA: UA },
      });
      if (typeof body === 'string' && body.includes('<html')) return body;
    } catch { /* retry */ }
  }
  throw new Error('fetch failed ' + url);
}

const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').trim();
const strip = (s: string) => decode(s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '));
function parseEur(text: string): number | null {
  const m = strip(text).replace(/€/g, '').trim().match(/^([\d.]+)\s*([BMK])?$/);
  if (!m) return null;
  const mult = m[2] === 'B' ? 1e9 : m[2] === 'M' ? 1e6 : m[2] === 'K' ? 1e3 : 1;
  return Math.round(Number(m[1]) * mult);
}

interface Row { name: string; tmId: number; portraitUrl: string; marketValueEur: number | null; club: string; age: number; league: string }
const rows: Row[] = [];
for (const lg of DEFAULT_LEAGUES) {
  const home = get(`https://www.transfermarkt.com/${lg.slug}/startseite/wettbewerb/${lg.code}`);
  const clubIds = [...new Set([...home.matchAll(/href="\/[^"]+\/startseite\/verein\/(\d+)\/saison_id\/2026"/g)].map((m) => Number(m[1])))];
  console.log(lg.key, 'clubs', clubIds.length);
  for (const cid of clubIds) {
    const squad = get(`https://www.transfermarkt.com/${lg.slug}/kader/verein/${cid}/saison_id/2026/plus/1`);
    const blocks = [...squad.matchAll(/<tr class="(?:odd|even)">([\s\S]*?)(?=<tr class="(?:odd|even)">|<\/tbody>)/g)].map((m) => m[1]);
    let n = 0;
    for (const cell of blocks) {
      const img = cell.match(/data-src="(https:\/\/img\.a\.transfermarkt\.technology\/portrait\/[^"]+)"/);
      const link = cell.match(/<a href="\/([^/]+\/profil\/spieler\/(\d+))">\s*([^<]+?)\s*<\/a>/);
      if (!img || !link) continue;
      const age = cell.match(/\((\d{1,2})\)<\/td>/)?.[1];
      const val = cell.match(/<td class="rechts hauptlink">[\s\S]*?<a[^>]*>([^<]*)<\/a>/)?.[1];
      rows.push({
        name: decode(link[3]), tmId: Number(link[2]), portraitUrl: img[1].replace(/&amp;/g, '&'),
        marketValueEur: val ? parseEur(val) : null,
        club: '',
        age: age ? Number(age) : 0,
        league: lg.key,
      });
      n++;
    }
    console.log(' ', cid, 'players', n);
  }
  writeFileSync(out, JSON.stringify({ source: 'transfermarkt five-league club squads', fetchedAt: new Date().toISOString(), rows }));
}
const uniq = new Map<number, Row>();
for (const r of rows) if (!uniq.has(r.tmId)) uniq.set(r.tmId, r);
writeFileSync(out, JSON.stringify({ source: 'transfermarkt five-league club squads', fetchedAt: new Date().toISOString(), rows: [...uniq.values()] }));
console.log('DONE', out, 'rows', rows.length, 'unique tmId', uniq.size);
