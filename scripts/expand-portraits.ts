/**
 * 用 Transfermarkt 96 队阵容数据扩充本地头像与身价：
 * 1. 按规范化姓名把 tmId/头像/身价挂到 market-values.json；
 * 2. 下载新增头像到 public/data/portraits/active-webp 与原始 jpg；
 * 3. 重建 v2 图集索引。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { RadarProfile } from '../src/data/radar';

const tm = JSON.parse(readFileSync('docs/validation/transfermarkt-clubs-raw.json', 'utf8')) as {
  fetchedAt: string;
  rows: Array<{ name: string; tmId: number; portraitUrl: string; marketValueEur: number | null; age: number; league: string }>;
};
const market = JSON.parse(readFileSync('public/data/market-values.json', 'utf8')) as {
  source: string; built: string; tmFetchedAt: string; tmMatched: number; formulaCount: number; count: number;
  entries: Array<{ id: string; name: string; pos: string; team: string; source: string; marketValueEur: number; valueSource: 'tm' | 'formula'; tmId?: number; age?: number; portrait?: string }>;
};
const norm = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const byName = new Map<string, typeof tm.rows[number]>();
for (const r of tm.rows) {
  const k = norm(r.name);
  if (!byName.has(k)) byName.set(k, r);
}
const before = market.entries.filter((e) => !!e.portrait).length;
let added = 0, upgraded = 0;
for (const e of market.entries) {
  if (e.id.startsWith('fc27-legend:')) continue;
  const hit = byName.get(norm(e.name));
  if (!hit) continue;
  if (hit.marketValueEur && !e.tmId) {
    e.marketValueEur = hit.marketValueEur;
    e.valueSource = 'tm';
    e.age = hit.age || e.age;
    upgraded++;
  }
  if (!e.portrait) {
    e.tmId = hit.tmId;
    e.portrait = `./data/portraits/active-webp/${hit.tmId}.webp`;
    added++;
  }
}
market.tmMatched = market.entries.filter((e) => e.valueSource === 'tm').length;
market.formulaCount = market.entries.length - market.tmMatched;
market.tmFetchedAt = tm.fetchedAt;
market.built = new Date().toISOString();
writeFileSync('public/data/market-values.json', JSON.stringify(market));
console.log('portrait entries before', before, 'added', added, 'now', market.entries.filter((e) => !!e.portrait).length, 'tm values', market.tmMatched);

// 下载新增头像（直连 img.a.transfermarkt.technology 可用）
const d = '$';
const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${d}r=Invoke-WebRequest -Uri ${d}env:P_URL -TimeoutSec 25 -UseBasicParsing; [IO.File]::WriteAllBytes(${d}env:P_OUT,[byte[]]${d}r.Content)`;
const py = 'C:\\Users\\sei_w\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\python.exe';
mkdirSync('public/data/portraits/active', { recursive: true });
mkdirSync('public/data/portraits/active-webp', { recursive: true });
const toFetch = tm.rows.filter((r) => !existsSync(`public/data/portraits/active-webp/${r.tmId}.webp`));
console.log('download needed', toFetch.length);
let ok = 0, fail = 0;
for (const r of toFetch) {
  const raw = `public/data/portraits/active/${r.tmId}.jpg`;
  const webp = `public/data/portraits/active-webp/${r.tmId}.webp`;
  try {
    if (!existsSync(raw)) {
      execFileSync(process.env.FM_PS_EXE || 'powershell.exe', ['-NoProfile', '-Command', ps], {
        stdio: 'ignore', env: { ...process.env, P_URL: r.portraitUrl, P_OUT: raw },
      });
    }
    if (!existsSync(webp)) {
      execFileSync(py, ['-c', 'import sys; from PIL import Image; im=Image.open(sys.argv[1]).convert("RGB"); im.thumbnail((160,160),Image.Resampling.LANCZOS); im.save(sys.argv[2],"WEBP",quality=80,method=6)', raw, webp]);
    }
    ok++;
  } catch {
    fail++;
    if (fail <= 5) console.log('FAIL', r.tmId, r.name);
  }
  if ((ok + fail) % 100 === 0) console.log('progress', ok + fail, 'ok', ok, 'fail', fail);
}
console.log('download done ok', ok, 'fail', fail);

// 更新 active manifest（含新增）
const items = [...new Set([...market.entries.filter((e) => e.tmId).map((e) => e.tmId!)])].map((tmId) => {
  const file = `${tmId}.jpg`;
  const p = `public/data/portraits/active/${file}`;
  return existsSync(p) ? { id: `tm:${tmId}`, tmId, name: '', file, sha256: createHash('sha256').update(readFileSync(p)).digest('hex'), source: '' } : null;
}).filter(Boolean);
writeFileSync('public/data/portraits/active/manifest.json', JSON.stringify({
  source: 'transfermarkt.com portrait CDN (96 club squads)',
  fetchedAt: new Date().toISOString(),
  count: items.length,
  items,
}));
console.log('manifest', items.length);
