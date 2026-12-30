/**
 * 把 dist 部署到 ship.page（免费版 100 文件 / 10MB 限制）：
 * 只上传运行所需的核心文件 + 8 张头像图集 + 索引，共 20 个文件、约 3.3 MB。
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const core = [
  'index.html',
  ...readdirSync('dist/assets').map((f) => 'assets/' + f),
  'data/radar.json',
  'data/fc27-legends.json',
  'data/league8.json',
  'data/market-values.json',
  'data/portrait-atlas/index.json',
  ...readdirSync('dist/data/portrait-atlas').filter((f) => f.endsWith('.webp')).map((f) => 'data/portrait-atlas/' + f),
].filter((f) => !f.endsWith('.zip'));
console.log('deploy files', core.length, 'bytes', core.reduce((s, f) => s + readFileSync('dist/' + f).length, 0));
const files: Record<string, string> = Object.fromEntries(core.map((f) => [f, readFileSync('dist/' + f, 'utf8')]));
const res = await fetch('https://ship.page/deploy?agent=dsh', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ files }),
});
const text = await res.text();
if (!res.ok) throw new Error(`deploy HTTP ${res.status}: ${text.slice(0, 500)}`);
const out = JSON.parse(text) as { url: string; slug: string; expires_at: string; claim_url?: string };
writeFileSync('docs/validation/ship-league8-url.txt', out.url + '\n');
console.log('url', out.url, 'expires', out.expires_at, 'claim_url', !!out.claim_url);
const js = core.find((f) => /^assets\/index-.*\.js$/.test(f))!;
const live = await fetch(out.url + js);
const liveBuf = Buffer.from(await live.arrayBuffer());
const localBuf = readFileSync('dist/' + js);
console.log('js', js, 'status', live.status, 'match', liveBuf.equals(localBuf), 'sha256', createHash('sha256').update(liveBuf).digest('hex'));
