/**
 * 抓取 Transfermarkt 五大联赛球员身价与头像链接（仅抓取公开页面）。
 *
 * 用法：
 *   npx tsx scripts/fetch-transfermarkt.ts [out.json]
 *
 * 通过本机代理（默认 http://127.0.0.1:10801，可用 TM_PROXY=off 关闭）访问页面，
 * 按联赛分页解析表格中的球员姓名、年龄、俱乐部、身价与头像 URL；
 * 不把任何凭证写入仓库，输出保留来源与抓取时间便于复核。
 */
import { writeFileSync } from 'node:fs';
import { DEFAULT_LEAGUES } from './lib/tm-leagues';

const out = process.argv[2] ?? 'docs/validation/transfermarkt-raw.json';
const proxy = process.env.TM_PROXY === 'off' ? '' : (process.env.TM_PROXY || 'http://127.0.0.1:10801');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

export interface TmRow {
  name: string;
  age: number;
  club: string;
  tmId: number;
  marketValueEur: number;
  portraitUrl: string;
  profileUrl: string;
  position: string;
  lastUpdate: string;
  league: string;
}

const decode = (s: string) => s
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')
  .replace(/&quot;/g, '"')
  .replace(/&#x27;/g, "'")
  .replace(/&#39;/g, "'")
  .replace(/&oslash;/g, 'ø')
  .replace(/&uuml;/g, 'ü')
  .replace(/&ouml;/g, 'ö')
  .replace(/&auml;/g, 'ä')
  .replace(/&eacute;/g, 'é')
  .replace(/&aacute;/g, 'á')
  .replace(/&iacute;/g, 'í')
  .replace(/&oacute;/g, 'ó')
  .replace(/&uacute;/g, 'ú')
  .replace(/&ntilde;/g, 'ñ')
  .replace(/&ccedil;/g, 'ç')
  .replace(/&scaron;/g, 'š')
  .replace(/&lsquo;/g, '‘')
  .replace(/&rsquo;/g, '’')
  .trim();

const strip = (s: string) => decode(s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '));
const unescapeHtml = (s: string) => s.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

function parseEur(text: string): number | null {
  const t = strip(text).replace(/€/g, '').trim();
  const m = t.match(/^([\d.]+)\s*([BMK])?$/);
  if (!m) return null;
  const mult = m[2] === 'B' ? 1e9 : m[2] === 'M' ? 1e6 : m[2] === 'K' ? 1e3 : 1;
  const num = Number(m[1]);
  return Number.isFinite(num) && num > 0 ? Math.round(num * mult) : null;
}

async function get(url: string): Promise<string> {
  const headers: Record<string, string> = {
    'User-Agent': UA,
    'Accept-Language': 'en-US,en;q=0.9',
  };
  // Windows 上用 PowerShell 的 WebRequest 走本机代理；TM_PROXY=off 时直接连接。
  const fetchText = async (): Promise<{ ok: boolean; status: number; body: string }> => {
    if (!proxy) {
      const res = await fetch(url, { headers });
      return { ok: res.ok, status: res.status, body: await res.text() };
    }
    const d = '$';
    const q = "'";
    const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${d}r=Invoke-WebRequest -Uri ${d}env:TM_URL -Proxy ${d}env:TM_PROXY -TimeoutSec 30 -UseBasicParsing -Headers @{${q}User-Agent${q}=${d}env:TM_UA}; ${d}r.Content`;
    const { execFileSync } = await import('node:child_process');
    const lines = execFileSync(process.env.FM_PS_EXE || 'powershell.exe', ['-NoProfile', '-Command', ps], {
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, TM_URL: url, TM_PROXY: proxy, TM_UA: UA },
    });
    const body = Array.isArray(lines) ? lines.join('\n') : String(lines);
    if (!body.includes('<html')) throw new Error('empty response ' + url);
    return { ok: true, status: 200, body };
  };
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetchText();
    if (res.ok) return res.body;
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      continue;
    }
    throw new Error(`HTTP ${res.status} ${url}`);
  }
  throw new Error('fetch failed ' + url);
}

function parsePage(html: string, league: string): TmRow[] {
  const rows: TmRow[] = [];
  if (html.includes('captcha') || html.includes('Verification')) {
    console.log('BLOCKED', league, html.length, html.slice(0, 120));
    return rows;
  }
  const blocks: string[] = [];
  for (const m of html.matchAll(/<tr class="(?:odd|even)">([\s\S]*?)(?=<tr class="(?:odd|even)">|<\/tbody>)/g)) {
    const cell = m[1];
    if (!cell.includes('img.a.transfermarkt.technology/portrait')) continue;
    blocks.push(cell);
  }
  for (const cell of blocks) {
    const img = cell.match(/data-src="(https:\/\/img\.a\.transfermarkt\.technology\/portrait\/[^"]+)"/);
    const link = cell.match(/<a title="([^"]+)" href="\/([^/]+\/profil\/spieler\/(\d+))"/);
    if (!img || !link) {
      if (!img || !link) console.log('SKIP', { img: !!img, link: !!link, sample: cell.slice(0, 300) });
      continue;
    }
    const name = decode(link[1]);
    const tmId = Number(link[3]);
    const ageMatch = cell.match(/<td class="zentriert">(\d{1,2})<\/td>/);
    const clubMatch = cell.match(/<a title="([^"]+)" href="\/[^"]+\/startseite\/verein\/\d+/);
    const posMatch = cell.match(/<td>([^<]+)<\/td>/);
    const valueMatch = cell.match(/<td class="rechts hauptlink"><a[^>]*>([^<]*)<\/a>/);
    const dateMatch = cell.match(/<td class="zentriert">(\d{2}\/\d{2}\/\d{4})<\/td>/);
    const marketValueEur = valueMatch ? parseEur(valueMatch[1]) : null;
    if (!marketValueEur) continue;
    rows.push({
      name,
      age: ageMatch ? Number(ageMatch[1]) : 0,
      club: clubMatch ? decode(clubMatch[1]) : '',
      tmId,
      marketValueEur,
      portraitUrl: unescapeHtml(img[1]),
      profileUrl: 'https://www.transfermarkt.com/' + link[2],
      position: posMatch ? strip(posMatch[1]) : '',
      lastUpdate: dateMatch ? dateMatch[1] : '',
      league,
    });
  }
  return rows;
}

if (process.argv[1]?.endsWith('fetch-transfermarkt.ts')) {
  const all: TmRow[] = [];
  for (const lg of DEFAULT_LEAGUES) {
    let page = 1;
    const seen = new Set<number>();
    for (; page <= 40; page++) {
      const url = `https://www.transfermarkt.com/${lg.slug}/marktwerte/wettbewerb/${lg.code}/plus/1${page === 1 ? '' : '/page/' + page}`;
      const html = await get(url);
      const rows = parsePage(html, lg.key);
      if (!rows.length) break;
      const fresh = rows.filter((r) => !seen.has(r.tmId));
      for (const r of fresh) seen.add(r.tmId);
      all.push(...fresh);
      const last = page + (html.includes('Go to the next page') ? 1 : 0);
      console.log(`${lg.key} page ${page}: ${rows.length} rows (${fresh.length} new)`);
      if (!html.includes('Go to the next page') || !fresh.length) break;
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  const outObj = {
    source: 'transfermarkt.com five-league market values',
    fetchedAt: new Date().toISOString(),
    leagueCount: DEFAULT_LEAGUES.length,
    rows: all,
  };
  writeFileSync(out, JSON.stringify(outObj));
  console.log('written', out, 'rows', all.length, 'unique tmId', new Set(all.map((r) => r.tmId)).size);
}
