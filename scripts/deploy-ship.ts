/**
 * 把 dist 部署到 ship.page（免费版 100 文件限制）：
 * 只上传运行所需核心文件 + 8 张头像图集 + 索引，用 ZIP 上传以保留 WebP 二进制。
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const core = [
  'index.html',
  ...readdirSync('dist/assets').map((f) => 'assets/' + f),
  'data/radar.json',
  'data/fc27-legends.json',
  'data/league8.json',
  'data/market-values.json',
  'data/portrait-atlas/index-v2.json',
  ...readdirSync('dist/data/portrait-atlas').filter((f) => f.startsWith('sheet-v2-') && f.endsWith('.webp')).map((f) => 'data/portrait-atlas/' + f),
];
console.log('deploy files', core.length, 'bytes', core.reduce((s, f) => s + readFileSync('dist/' + f).length, 0));
const zipPath = 'docs/validation/_ship-deploy.zip';
const listPath = 'docs/validation/_ship-deploy-list.json';
const py = 'C:\\Users\\sei_w\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\python.exe';
writeFileSync(listPath, JSON.stringify(core));
execFileSync(py, ['-c', 'import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED); [z.write("dist/"+n,n) for n in json.load(open(sys.argv[2]))]; z.close()', zipPath, listPath]);
const zip = readFileSync(zipPath);
const res = await fetch('https://ship.page/deploy?agent=dsh', {
  method: 'POST',
  headers: { 'Content-Type': 'application/zip' },
  body: new Uint8Array(zip),
});
const text = await res.text();
if (!res.ok) throw new Error(`deploy HTTP ${res.status}: ${text.slice(0, 500)}`);
const out = JSON.parse(text) as { url: string; slug: string; expires_at: string };
writeFileSync('docs/validation/ship-league8-url.txt', out.url + '\n');
console.log('url', out.url, 'expires', out.expires_at);
const js = core.find((f) => /^assets\/index-.*\.js$/.test(f))!;
for (const f of [js, 'data/portrait-atlas/sheet-v2-2.webp', 'data/portrait-atlas/index-v2.json']) {
  const live = await fetch(out.url + f);
  const liveBuf = Buffer.from(await live.arrayBuffer());
  const localBuf = readFileSync('dist/' + f);
  console.log(f, 'status', live.status, 'match', liveBuf.equals(localBuf), 'sha256', createHash('sha256').update(liveBuf).digest('hex'));
}
