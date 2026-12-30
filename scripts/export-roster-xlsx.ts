/**
 * 导出 96 支现役球队 + 传奇/英雄名单的 Excel：每个球员一行，后接每项能力。
 *
 * 用法：npx tsx scripts/export-roster-xlsx.ts [out.xlsx]
 * 依赖 Python openpyxl（本机 DSH 运行时自带）。
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { sourceFromBundle } from '../src/data/radar';
import { toAttributes } from '../src/data/sofascore';
import { ATTR_KEYS, ATTR_LABEL } from '../src/ui/labels';

const out = process.argv[2] ?? 'docs/validation/FC27-球员能力总表.xlsx';
const live = sourceFromBundle(JSON.parse((await import('node:fs')).readFileSync('public/data/radar.json', 'utf8')));
const legends = sourceFromBundle(JSON.parse((await import('node:fs')).readFileSync('public/data/fc27-legends.json', 'utf8')));
const market = JSON.parse((await import('node:fs')).readFileSync('public/data/market-values.json', 'utf8')) as {
  entries: Array<{ id: string; marketValueEur: number; valueSource: string }>;
};
const mv = new Map(market.entries.map((e) => [e.id, e]));

const AXES: Record<string, string> = {
  G: '扑救,制空,预判,出球,战术',
  D: '进攻,创造,防守,战术,技术',
  M: '进攻,创造,防守,战术,技术',
  F: '进攻,创造,防守,战术,技术',
};
const header = [
  '类别', '球队', '联赛', '球员ID', '姓名', '位置', '卡种/来源', '外部评分', '出场样本',
  '身价(欧元)', '身价来源',
  ...ATTR_KEYS.map((k) => ATTR_LABEL[k]),
  ...['五维1', '五维2', '五维3', '五维4', '五维5'],
  '头像文件',
];
const rows: Array<Array<string | number>> = [header];

function add(p: ReturnType<typeof live.all>[number], category: string) {
  const attr = toAttributes(p);
  const m = mv.get(p.id);
  const face = p.pos === 'G' ? ['saves', 'aerial', 'anticipation', 'ball_distribution', 'tactical'] : ['attacking', 'creativity', 'defending', 'tactical', 'technical'];
  const axisVals: Array<string | number> = face.map((k) => p.axes.find((a) => a.key === k)?.value ?? '');
  const portrait = p.source === 'fc27-icon' || p.source === 'fc27-hero'
    ? `portraits/legends-webp/${p.id.split(':')[1]}.webp`
    : m?.valueSource === 'tm' && m.id.startsWith('tm:') ? `portraits/active-webp/${p.id}.webp` : '';
  rows.push([
    category, p.team, p.league ?? '', p.id, p.name, p.pos, p.source,
    p.rating ?? '', p.apps ?? '',
    m?.marketValueEur ?? '', m?.valueSource ?? '',
    ...ATTR_KEYS.map((k) => attr[k]),
    ...axisVals,
    portrait,
  ]);
}

for (const p of live.all()) add(p, '现役');
for (const p of legends.all()) add(p, '传奇/英雄');

const tmpJson = 'docs/validation/_roster-xlsx-rows.json';
writeFileSync(tmpJson, JSON.stringify(rows));
const py = `
import json, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter
rows = json.load(open(sys.argv[1], encoding='utf-8'))
wb = Workbook()
ws = wb.active
ws.title = '球员能力总表'
for r in rows:
    ws.append(r)
head = ws[1]
for c in head:
    c.font = Font(bold=True, color='FFFFFF')
    c.fill = PatternFill('solid', fgColor='20324D')
    c.alignment = Alignment(horizontal='center', vertical='center')
ws.freeze_panes = 'F2'
ws.auto_filter.ref = ws.dimensions
widths = [10, 26, 12, 18, 26, 7, 16, 10, 10, 16, 12] + [10]*16 + [8]*5 + [30]
for i, w in enumerate(widths, 1):
    ws.column_dimensions[get_column_letter(i)].width = w
for row in ws.iter_rows(min_row=2, min_col=10, max_col=10):
    for cell in row:
        cell.number_format = '#,##0'
wb.save(sys.argv[2])
print('saved', sys.argv[2], 'rows', len(rows)-1, 'cols', len(rows[0]))
`;
execFileSync(process.env.FM_PYTHON || 'C:\\Users\\sei_w\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\python.exe', ['-c', py, tmpJson, out], {
  stdio: 'inherit',
  maxBuffer: 64 * 1024 * 1024,
});
console.log('exported', out, 'players', rows.length - 1);
