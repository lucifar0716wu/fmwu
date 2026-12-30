/**
 * 下载 Transfermarkt 500 名现役球员头像（直连 img.a.transfermarkt.technology）。
 *
 * 用法：
 *   npx tsx scripts/fetch-active-portraits.ts [outDir]
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const outDir = process.argv[2] ?? 'public/data/portraits/active';
const raw = JSON.parse(readFileSync('docs/validation/transfermarkt-raw.json', 'utf8')) as {
  fetchedAt: string;
  rows: Array<{ tmId: number; name: string; portraitUrl: string; marketValueEur: number; club: string; age: number; league: string }>;
};
mkdirSync(outDir, { recursive: true });
const d = '$';
const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${d}r=Invoke-WebRequest -Uri ${d}env:P_URL -TimeoutSec 25 -UseBasicParsing; [IO.File]::WriteAllBytes(${d}env:P_OUT,[byte[]]${d}r.Content)`;
const manifest: Array<{ id: string; tmId: number; name: string; file: string; sha256: string; source: string }> = [];
let ok = 0, fail = 0;

for (const c of raw.rows) {
  const file = `${c.tmId}.jpg`;
  const dest = join(outDir, file);
  if (!existsSync(dest)) {
    try {
      execFileSync(process.env.FM_PS_EXE || 'powershell.exe', ['-NoProfile', '-Command', ps], {
        stdio: 'ignore',
        env: { ...process.env, P_URL: c.portraitUrl, P_OUT: dest },
      });
    } catch (e) {
      fail++;
      console.log('FAIL', c.tmId, c.name, (e as Error).message.slice(0, 100));
      continue;
    }
  }
  const buf = readFileSync(dest);
  if (buf.length < 500) { fail++; continue; }
  manifest.push({ id: `tm:${c.tmId}`, tmId: c.tmId, name: c.name, file, sha256: createHash('sha256').update(buf).digest('hex'), source: c.portraitUrl });
  ok++;
  if ((ok + fail) % 50 === 0) console.log('progress', ok + fail, 'ok', ok, 'fail', fail);
}
writeFileSync(join(outDir, 'manifest.json'), JSON.stringify({
  source: 'transfermarkt.com portrait CDN (direct)',
  fetchedAt: new Date().toISOString(),
  rawFetchedAt: raw.fetchedAt,
  count: manifest.length,
  items: manifest,
}));
console.log('done', outDir, 'ok', ok, 'fail', fail, 'manifest', manifest.length);
