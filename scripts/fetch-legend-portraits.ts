/**
 * 下载 FC27 传奇/英雄头像（来自 docs/validation/fc27-legends-raw.json 的 imageUrl）。
 *
 * 用法：
 *   npx tsx scripts/fetch-legend-portraits.ts [outDir]
 *
 * 通过本机代理（默认 http://127.0.0.1:10801）下载并保存为 PNG/WebP 原图，
 * 同时生成 manifest.json 记录 eaId、姓名、卡种、来源 URL、字节数与 SHA-256。
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const outDir = process.argv[2] ?? 'public/data/portraits/legends';
const proxy = process.env.PORTRAIT_PROXY === 'off' ? '' : (process.env.PORTRAIT_PROXY || 'http://127.0.0.1:10801');
const raw = JSON.parse(readFileSync('docs/validation/fc27-legends-raw.json', 'utf8')) as {
  fetchedAt: string;
  cards: Array<{ eaId: number; commonName: string; rarityName: string; imageUrl?: string }>;
};
mkdirSync(outDir, { recursive: true });
const d = '$', q = "'";
const manifest: Array<{ id: string; eaId: number; name: string; rarity: string; file: string; sha256: string; source: string }> = [];
const seenName = new Set<string>();
let ok = 0, fail = 0;

for (const c of raw.cards) {
  const key = c.commonName.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (seenName.has(key)) continue;
  seenName.add(key);
  if (!c.imageUrl) continue;
  const file = `${c.eaId}.png`;
  const dest = join(outDir, file);
  if (existsSync(dest)) {
    const buf = readFileSync(dest);
    if (buf.length > 1000) {
      manifest.push({ id: `fc27-legend:${c.eaId}`, eaId: c.eaId, name: c.commonName, rarity: c.rarityName, file, sha256: createHash('sha256').update(buf).digest('hex'), source: c.imageUrl });
      ok++;
      continue;
    }
  }
  const ps = proxy
    ? `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${d}r=Invoke-WebRequest -Uri ${d}env:P_URL -Proxy ${d}env:P_PROXY -TimeoutSec 25 -UseBasicParsing; [IO.File]::WriteAllBytes(${d}env:P_OUT,[byte[]]${d}r.Content)`
    : `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${d}r=Invoke-WebRequest -Uri ${d}env:P_URL -TimeoutSec 25 -UseBasicParsing; [IO.File]::WriteAllBytes(${d}env:P_OUT,[byte[]]${d}r.Content)`;
  try {
    execFileSync(process.env.FM_PS_EXE || 'powershell.exe', ['-NoProfile', '-Command', ps], {
      stdio: 'ignore',
      env: { ...process.env, P_URL: c.imageUrl, P_PROXY: proxy, P_OUT: dest },
    });
    const buf = readFileSync(dest);
    if (buf.length < 1000 || buf[0] !== 0x89) throw new Error('invalid png ' + buf.length);
    manifest.push({ id: `fc27-legend:${c.eaId}`, eaId: c.eaId, name: c.commonName, rarity: c.rarityName, file, sha256: createHash('sha256').update(buf).digest('hex'), source: c.imageUrl });
    ok++;
  } catch (e) {
    fail++;
    console.log('FAIL', c.eaId, c.commonName, (e as Error).message.slice(0, 120));
  }
  if ((ok + fail) % 25 === 0) console.log('progress', ok + fail, 'ok', ok, 'fail', fail);
}
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({
  source: 'fut.gg FC27 player-item imageUrl via crawlora API',
  fetchedAt: new Date().toISOString(),
  rawFetchedAt: raw.fetchedAt,
  proxyUsed: !!proxy,
  count: manifest.length,
  items: manifest,
}));
console.log('done', outDir, 'ok', ok, 'fail', fail, 'manifest', manifest.length);
