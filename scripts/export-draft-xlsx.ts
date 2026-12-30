/**
 * 导出梦幻选秀用的 Excel：
 * - Sheet1「球员能力总表」：每个球员一行，后接每项能力；含中文名（有映射则填）、星数（游戏内 abilityStars）、能力值、评级 SSSR/SSR/SR/R、A1–A8 空列。
 * - Sheet2「评级汇总」：分级人数与能力值范围。
 *
 * 能力值 = 16 项引擎属性之和；星数用 src/ui/playerRating.ts 的 abilityStars（按位置加权，1–5，保留一位小数）。
 * 评级按能力值降序：前 16=SSSR，其后 40=SSR，其后 120=SR，其余=R。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { sourceFromBundle } from '../src/data/radar';
import { toAttributes, posToRole } from '../src/data/sofascore';
import { abilityStars } from '../src/ui/playerRating';
import { ATTR_KEYS, ATTR_LABEL } from '../src/ui/labels';
import { GUIDE } from '../src/ui/attributeGuideData';

const out = process.argv[2] ?? 'docs/validation/球员能力总表.xlsx';
const live = sourceFromBundle(JSON.parse(readFileSync('public/data/radar.json', 'utf8')));
const legends = sourceFromBundle(JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8')));
const market = JSON.parse(readFileSync('public/data/market-values.json', 'utf8')) as {
  entries: Array<{ id: string; marketValueEur: number; valueSource: string }>;
};
const zhNames = existsSync('public/data/zh-names.json') ? JSON.parse(readFileSync('public/data/zh-names.json', 'utf8')) as Record<string, string> : {};
const mv = new Map(market.entries.map((e) => [e.id, e]));

interface Row {
  category: string; team: string; league: string; id: string; name: string; zh: string; pos: string;
  source: string; rating: number | ''; apps: number | ''; eur: number | ''; valueSource: string;
  attrs: number[]; portrait: string; ability: number; stars: number; tier?: string;
}
const rows: Row[] = [];
function add(p: ReturnType<typeof live.all>[number], category: string) {
  const attr = toAttributes(p);
  const m = mv.get(p.id);
  const portrait = p.source === 'fc27-icon' || p.source === 'fc27-hero'
    ? `portraits/legends-webp/${p.id.split(':')[1]}.webp`
    : m?.valueSource === 'tm' && m.id.startsWith('tm:') ? `portraits/active-webp/${p.id}.webp` : '';
  rows.push({
    category, team: p.team, league: p.league ?? '', id: p.id, name: p.name, zh: zhNames[p.name] ?? '', pos: p.pos, source: p.source,
    rating: p.rating ?? '', apps: p.apps ?? '', eur: m?.marketValueEur ?? '', valueSource: m?.valueSource ?? '',
    attrs: ATTR_KEYS.map((k) => attr[k]), portrait,
    ability: ATTR_KEYS.reduce((s, k) => s + attr[k], 0),
    stars: abilityStars(attr, posToRole(p.pos)),
  });
}
for (const p of live.all()) add(p, '现役');
for (const p of legends.all()) add(p, '传奇/英雄');

const order = rows.slice().sort((a, b) =>
  b.ability - a.ability ||
  (typeof b.rating === 'number' ? b.rating : 0) - (typeof a.rating === 'number' ? a.rating : 0) ||
  (typeof b.eur === 'number' ? b.eur : 0) - (typeof a.eur === 'number' ? a.eur : 0) ||
  a.name.localeCompare(b.name));
order.forEach((r, i) => { r.tier = i < 16 ? 'SSSR' : i < 56 ? 'SSR' : i < 176 ? 'SR' : 'R'; });

const header = [
  '类别', '球队', '联赛', '球员ID', '姓名', '中文名', '位置', '卡种/来源', '外部评分', '出场样本',
  '身价(欧元)', '身价来源', '能力值', '星数', '评级',
  ...ATTR_KEYS.map((k) => ATTR_LABEL[k]),
  '头像文件', ...['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'],
];
const flat = [header, ...rows.map((r) => [
  r.category, r.team, r.league, r.id, r.name, r.zh, r.pos, r.source, r.rating, r.apps,
  r.eur, r.valueSource, r.ability, `${r.stars}/5`, r.tier, ...r.attrs, r.portrait,
  ...Array(8).fill(''),
])];
const summary: Array<Array<string | number>> = [['评级', '人数', '能力值范围', '说明']];
for (const [tier, desc] of [['SSSR', '最强 16 人'], ['SSR', '第 17–56 名'], ['SR', '第 57–176 名'], ['R', '其余球员']] as const) {
  const grp = rows.filter((r) => r.tier === tier);
  const min = Math.min(...grp.map((r) => r.ability)), max = Math.max(...grp.map((r) => r.ability));
  summary.push([tier, grp.length, `${min}–${max}`, desc]);
}
const guideRows: Array<Array<string>> = [['分组', '分组说明', '属性名', '属性键', '引擎实际作用'], ['总说明', '', '', '', '每项属性 1–20 分制，10 为中等；属性影响概率、倾向与质量，最终结果还受对手属性、位置角色、职责、体能与随机判定影响。']];
for (const g of GUIDE) for (const a of g.attrs) guideRows.push([g.title, g.note, ATTR_LABEL[a.key], a.key, a.effect]);
const tmpJson = 'docs/validation/_draft-xlsx-rows.json';
writeFileSync(tmpJson, JSON.stringify({ flat, summary, guideRows }));
const py = `
import json, sys
from collections import Counter
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter
data = json.load(open(sys.argv[1], encoding='utf-8'))
wb = Workbook()
ws = wb.active
ws.title = '球员能力总表'
for r in data['flat']:
    ws.append(r)
for c in ws[1]:
    c.font = Font(bold=True, color='FFFFFF')
    c.fill = PatternFill('solid', fgColor='20324D')
    c.alignment = Alignment(horizontal='center', vertical='center')
ws.freeze_panes = 'F2'
ws.auto_filter.ref = ws.dimensions
widths = [10, 26, 12, 18, 26, 16, 7, 16, 10, 10, 16, 12, 9, 9, 8] + [10]*16 + [30] + [8]*8
for i, w in enumerate(widths, 1):
    ws.column_dimensions[get_column_letter(i)].width = w
for row in ws.iter_rows(min_row=2, min_col=11, max_col=11):
    for cell in row:
        cell.number_format = '#,##0'
tier_colors = {'SSSR':'FFD700','SSR':'C0C0C0','SR':'CD7F32','R':'64748B'}
for row in ws.iter_rows(min_row=2):
    c = row[14]
    if c.value in tier_colors:
        c.fill = PatternFill('solid', fgColor=tier_colors[c.value])
        c.font = Font(bold=True, color='111827')
    for ac in row[32:40]:
        ac.fill = PatternFill('solid', fgColor='F8FAFC')
    row[5].fill = PatternFill('solid', fgColor='FEFCE8')
ws2 = wb.create_sheet('评级汇总')
for r in data['summary']:
    ws2.append(r)
for c in ws2[1]:
    c.font = Font(bold=True, color='FFFFFF')
    c.fill = PatternFill('solid', fgColor='20324D')
for i, w in enumerate([10, 10, 16, 24], 1):
    ws2.column_dimensions[get_column_letter(i)].width = w
for row in ws2.iter_rows(min_row=2):
    if row[0].value in tier_colors:
        row[0].fill = PatternFill('solid', fgColor=tier_colors[row[0].value])
        row[0].font = Font(bold=True, color='111827')
ws3 = wb.create_sheet('16项属性说明')
for r in data['guideRows']:
    ws3.append(r)
for c in ws3[1]:
    c.font = Font(bold=True, color='FFFFFF')
    c.fill = PatternFill('solid', fgColor='20324D')
for i, w in enumerate([18, 34, 12, 14, 100], 1):
    ws3.column_dimensions[get_column_letter(i)].width = w
for row in ws3.iter_rows(min_row=2):
    row[4].alignment = Alignment(wrap_text=True, vertical='top')
    ws3.row_dimensions[row[0].row].height = 46
wb.save(sys.argv[2])
print('saved', sys.argv[2], 'players', len(data['flat'])-1, 'tiers', dict(Counter(r[14] for r in data['flat'][1:])))
`;
execFileSync(process.env.FM_PYTHON || 'C:\\Users\\sei_w\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\python.exe', ['-c', py, tmpJson, out], { stdio: 'inherit', maxBuffer: 64 * 1024 * 1024 });
console.log('exported', out, 'players', rows.length - 1);
