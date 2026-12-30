/**
 * 用中文维基百科搜索 API 批量获取球员中文译名，写入 public/data/zh-names.json。
 * 命中规则：标题含「·」且首段摘要（去 HTML 后）在开头 160 字内含完整英文名，避免正文引用误配。
 * 未命中留空，可在 Excel 里手工补。可重复运行续传。
 *
 * 用法：npx tsx scripts/fetch-zh-names.ts [out.json]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { sourceFromBundle } from '../src/data/radar';

const out = process.argv[2] ?? 'public/data/zh-names.json';
const live = sourceFromBundle(JSON.parse(readFileSync('public/data/radar.json', 'utf8')));
const legends = sourceFromBundle(JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8')));
const names = [...new Set([...live.all(), ...legends.all()].map((p) => p.name))];
const existing = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) as Record<string, string> : {};
const todo = names.filter((n) => !(n in existing));
console.log('total names', names.length, 'already', Object.keys(existing).length, 'todo', todo.length);

const py = `
import json, sys, re, html, urllib.parse, urllib.request
names = json.load(open(sys.argv[1], encoding='utf-8'))
out = json.load(open(sys.argv[2], encoding='utf-8'))
opener = urllib.request.build_opener()
opener.addheaders = [('User-Agent','FM-League8/1.0 (local roster translation)')]
def norm(s):
    return ''.join(c for c in s.lower() if c.isalnum())
def strip_tags(s):
    return html.unescape(re.sub(r'<[^>]+>', '', s))
ok = 0
for i, name in enumerate(names):
    q = urllib.parse.quote(name)
    url = 'https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + q + '&format=json&srlimit=5&utf8=1'
    chosen = ''
    try:
        data = json.loads(opener.open(url, timeout=12).read().decode('utf-8'))
        hits = data.get('query', {}).get('search', [])
        target = norm(name)
        for h in hits:
            title = h['title']
            if '·' not in title: continue
            lead = strip_tags(h.get('snippet', ''))[:180]
            if target in norm(lead):
                chosen = title
                break
    except Exception:
        pass
    out[name] = chosen
    if chosen: ok += 1
    if (i + 1) % 100 == 0:
        print('progress', i + 1, 'hit', ok, flush=True)
        json.dump(out, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)
json.dump(out, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)
print('DONE', len(names), 'hit', ok)
`;
const listPath = 'docs/validation/_zh-todo.json';
writeFileSync(listPath, JSON.stringify(todo));
writeFileSync(out, JSON.stringify(existing));
execFileSync(process.env.FM_PYTHON || 'C:\\Users\\sei_w\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\python.exe', ['-c', py, listPath, out], { stdio: 'inherit', maxBuffer: 16 * 1024 * 1024 });
console.log('written', out, 'total', Object.keys(JSON.parse(readFileSync(out, 'utf8'))).length);
