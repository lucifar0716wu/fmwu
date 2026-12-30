/** 把 735 张头像打包成 8 张 WebP 图集 + 索引，控制在 ship.page 免费版 100 文件以内。 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const outDir = 'public/data/portrait-atlas';
mkdirSync(outDir, { recursive: true });
const leg = JSON.parse(readFileSync('public/data/portraits/legends/manifest.json', 'utf8')) as { items: Array<{ id: string; file: string }> };
const act = JSON.parse(readFileSync('public/data/portraits/active/manifest.json', 'utf8')) as { items: Array<{ id: string; file: string }> };
const sofa = JSON.parse(readFileSync('public/data/portraits/sofascore/manifest.json', 'utf8')) as { items: Array<{ id: string; file: string }> };
const market = JSON.parse(readFileSync('public/data/market-values.json', 'utf8')) as {
  entries: Array<{ id: string; portrait?: string }>;
};
const tmIdByRadarId = new Map<string, number>();
for (const e of market.entries) {
  const m = e.portrait?.match(/active-webp\/(\d+)\.webp/);
  if (m) tmIdByRadarId.set(e.id, Number(m[1]));
}
// 图集索引同时以 RadarProfile.id 与 tm:<id> 为键，保证现役球员能命中。
const items = [
  ...leg.items.map((i) => ({ id: i.id, path: join('public/data/portraits/legends-webp', i.file.replace(/\.png$/, '.webp')) })),
  ...act.items.map((i) => {
    const path = join('public/data/portraits/active-webp', i.file.replace(/\.jpg$/, '.webp'));
    const radarIds = [...tmIdByRadarId.entries()].filter(([, tmId]) => `tm:${tmId}` === i.id).map(([rid]) => rid);
    return { id: i.id, path, alias: radarIds };
  }),
  // 缺 Transfermarkt 头像的现役球员用 Sofascore 官方头像补齐；id 直接按雷达 ID 索引。
  ...sofa.items.map((i) => ({ id: i.id, path: join('public/data/portraits/sofascore', i.file) })),
];
const CELL = 160, COLS = 12, ROWS = 12, PER_SHEET = COLS * ROWS;
const map: Record<string, [number, number]> = {};
const py = `
import sys, json
from PIL import Image
items = json.load(open(sys.argv[1], encoding='utf-8'))
out_dir, cell, cols, rows = sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5])
per = cols * rows
sheets = (len(items) + per - 1) // per
mapping = {}
for idx, it in enumerate(items):
    s, c = divmod(idx, per)
    r, col = divmod(c, cols)
    im = Image.open(it['path']).convert('RGB').resize((cell, cell), Image.Resampling.LANCZOS)
    if s == 0 and c == 0:
        canvas = Image.new('RGB', (cols*cell, rows*cell), '#e8edf4')
    if s != last_sheet:
        if last_sheet >= 0: canvas.save(f'{out_dir}/sheet-v3-{last_sheet}.webp', 'WEBP', quality=82, method=6)
        canvas = Image.new('RGB', (cols*cell, rows*cell), '#e8edf4')
        last_sheet = s
    canvas.paste(im, (col*cell, r*cell))
    mapping[it['id']] = [s, c]
    for alias in it.get('alias', []):
        mapping[alias] = [s, c]
canvas.save(f'{out_dir}/sheet-v3-{last_sheet}.webp', 'WEBP', quality=82, method=6)
json.dump({'cell':cell,'cols':cols,'rows':rows,'sheets':sheets,'map':mapping}, open(out_dir+'/index-v3.json','w'))
print('sheets', sheets, 'portraits', len(items), 'keys', len(mapping))
`;
const tmp = 'docs/validation/_atlas-items.json';
writeFileSync(tmp, JSON.stringify(items));
const code = py.replace('sheets = (len(items) + per - 1) // per', 'sheets = (len(items) + per - 1) // per\nlast_sheet = -1');
execFileSync(process.env.FM_PYTHON || 'C:\\Users\\sei_w\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\python.exe', ['-c', code, tmp, outDir, String(CELL), String(COLS), String(ROWS)], { stdio: 'inherit' });
console.log('atlas built', outDir, 'items', items.length);
