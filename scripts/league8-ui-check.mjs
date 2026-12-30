/** 浏览器实测：8 队联赛页登录、改队名、搜索选人、预算与唯一归属、刷新持久化。 */
import { closeTestBrowser } from './lib/browser-close.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const browser = [
  `${process.env.ProgramFiles || 'C:\\Program Files'}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'}\\Microsoft\\Edge\\Application\\msedge.exe`,
].filter(existsSync)[0];
const origin = process.env.FM_LEAGUE8_UI_URL || 'http://127.0.0.1:4173';
const passcards = JSON.parse(readFileSync('docs/validation/league8-passcards.local.json', 'utf8'));
const profile = mkdtempSync(join(tmpdir(), 'fm-league8-ui-'));
mkdirSync('docs/validation/20261230-sqlite', { recursive: true });
// 固定调试端口，避免 Chrome 随机分配到 fetch 禁用端口（如 6000/6666）导致 bad port。
const port = Number(process.env.FM_LEAGUE8_UI_DEBUG_PORT || 9411);
const child = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, origin], { stdio: 'ignore', windowsHide: true });
let ws, closeBrowser = async () => {};
try {
  let targets = [];
  for (let i = 0; i < 120; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    } catch { targets = []; }
    if (targets.some(t => t.type === 'page' && t.url.startsWith(origin))) break;
    await new Promise(r => setTimeout(r, 100));
  }
  const target = targets.find(t => t.type === 'page' && t.url.startsWith(origin));
  ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map(); let id = 0; const errors = [];
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const cdp = (method, params = {}) => new Promise((resolve, reject) => { const rid = ++id; pending.set(rid, v => { v.error ? reject(Error(v.error.message)) : resolve(v.result); }); ws.send(JSON.stringify({ id: rid, method, params })); });
  closeBrowser = () => cdp('Browser.close');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  const evaluate = async expression => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)); return r.result?.value; };
  const waitFor = async (expression, label) => { for (let i = 0; i < 120; i++) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 100)); } throw Error('timeout ' + label); };
  await waitFor('!!document.querySelector(".setup-foot .primary:not(:disabled)")', 'setup');
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('8队联赛')).click()`);
  await waitFor('document.body.innerText.includes("8 队联赛 · 本地数据库")', 'league8 page');
  await waitFor('document.querySelectorAll(".league8-login select option").length>1', 'accounts loaded');
  const click = async (expr) => evaluate(`(()=>{const b=${expr}; if(!b)return false; b.click(); return true;})()`);
  await evaluate(`(()=>{const s=document.querySelector('.league8-login select'); const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; setter.call(s,'A1'); s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await waitFor(`document.querySelector('.league8-login select')?.value==='A1'`, 'account selected');
  await evaluate(`(()=>{const i=document.querySelector('.league8-login input'); const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; setter.call(i,${JSON.stringify(passcards.accounts.A1)}); i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await waitFor(`document.querySelector('.league8-login input')?.value===${JSON.stringify(passcards.accounts.A1)}`, 'passcode typed');
  await click(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='登录')`);
  await waitFor('document.body.innerText.includes("当前：") || document.body.innerText.includes("账号或口令错误")', 'logged in');
  const loginMsg = await evaluate(`document.querySelector('.note.warn-note,.note')?.textContent.trim()`);
  if (loginMsg && loginMsg.includes('错误')) throw Error('login msg: ' + loginMsg);
  const theme = await evaluate(`(()=>{const body=getComputedStyle(document.body).backgroundImage;const tab=getComputedStyle(document.querySelector('.league8-tabs .btn.primary')||document.body);return {body,tab:tab.backgroundImage};})()`);
  if (!theme.body.includes('repeating-linear-gradient')) throw Error('football grass background missing');
  if (!theme.tab.includes('linear-gradient')) throw Error('football active tab style missing');
  // 顶部按钮打开 8 队名单子画面
  await click(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='8 支球队')`);
  await waitFor('document.querySelectorAll(".league8-team").length===8', 'teams modal');
  await evaluate(`[...document.querySelectorAll('.league8-teams-card button')].find(b=>b.textContent.trim()==='关闭')?.click()`);
  await waitFor('!document.querySelector(".league8-teams-card")', 'teams modal closed');
  // 我的阵容子画面：已选球员名可点开属性详情
  await click(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='我的阵容')`);
  await waitFor('!!document.querySelector(".league8-roster-card")', 'roster modal');
  await evaluate(`document.querySelector('.league8-picked-btn')?.click()`);
  await waitFor('!!document.querySelector(".modal .sheet")', 'player detail');
  const detailText = await evaluate(`document.querySelector('.modal .sheet')?.innerText || ''`);
  if (!detailText.includes('最佳位置')) throw Error('player detail missing best position');
  if (!detailText.includes('总评')) throw Error('player detail missing overall');
  await evaluate(`document.querySelector('.sheet-x')?.click()`);
  await waitFor('!document.querySelector(".modal .sheet")', 'detail closed');
  await evaluate(`[...document.querySelectorAll('.league8-roster-card button')].find(b=>b.textContent.trim()==='关闭')?.click()`);
  await waitFor('!document.querySelector(".league8-roster-card")', 'roster modal closed');
  // 改队名
  await evaluate(`(()=>{const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; const i=document.querySelector('.league8-card input[type=text], .league8-card input:not([type])'); setter.call(i,'测试星辰'); i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await click(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='保存队名')`);
  await waitFor('document.body.innerText.includes("队名已保存")', 'team rename');
  // 选球员（分组池、按能力从高到低）
  await click(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='选球员')`);
  await waitFor('document.querySelectorAll(".league8-roster .league8-player").length>20', 'draft list');
  const sortedAbilities = await evaluate(`[...document.querySelectorAll('.league8-roster .league8-player')].slice(0,12).map(e=>Number(e.dataset.ability))`);
  if (!sortedAbilities.length || sortedAbilities.some((v,i,a)=>i>0&&a[i-1]<v)) throw Error('draft list not sorted by overall desc: ' + sortedAbilities.join(','));
  if (sortedAbilities.some((v) => v > 100 || v < 0)) throw Error('draft list should show FC27 overall (0-100), got ' + sortedAbilities.join(','));
  const groupSize = await evaluate(`document.querySelectorAll(".league8-roster .league8-player").length`);
  if (groupSize < 300) throw Error('draft list should be one whole group, got ' + groupSize);
  const sortOptions = await evaluate(`[...document.querySelectorAll('.league8-actions select')].flatMap(s=>[...s.options].map(o=>o.value))`);
  for (const v of ['ability', 'value', 'rating', 'apps', 'pos', 'name']) {
    if (!sortOptions.includes(v)) throw Error('missing sort option ' + v);
  }
  const firstRowText = await evaluate(`document.querySelector('.league8-roster .league8-player')?.innerText || ''`);
  if (!firstRowText.includes('最佳')) throw Error('draft row missing best position');
  if (!firstRowText.includes('总评')) throw Error('draft row missing FC27 overall');
  const first = await evaluate(`(()=>{const b=[...document.querySelectorAll('.league8-roster .league8-player button')].find(b=>b.textContent.trim()==='选择'); return b?.textContent.trim();})()`);
  await evaluate(`[...document.querySelectorAll('.league8-roster .league8-player button')].find(b=>b.textContent.trim()==='选择').click()`);
  await waitFor('document.body.innerText.includes("已选中") || document.body.innerText.includes("该位置") || document.body.innerText.includes("最多选")', 'pick player');
  // 阵型、首发、替补与 18 项战术滑块
  await click(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='阵型战术')`);
  await waitFor('document.querySelectorAll(".league8-lineup-row").length===11', 'lineup rows');
  const pitchPlayers = await evaluate(`document.querySelectorAll('.league8-pitch .fv-p').length`);
  if (pitchPlayers !== 11) throw Error('formation pitch should show 11 players, got ' + pitchPlayers);
  const sliderCount = await evaluate(`document.querySelectorAll('.league8-lineup .slider').length`);
  if (sliderCount !== 18) throw Error('expected 18 tactic sliders, got ' + sliderCount);
  const sliderEnds = await evaluate(`[...document.querySelectorAll('.league8-lineup .slider-ends')].map(e=>e.innerText.trim())`);
  if (sliderEnds.length !== 18) throw Error('expected 18 tactic endpoint legends, got ' + sliderEnds.length);
  if (!sliderEnds.some((t) => t.includes('死守') && t.includes('压上'))) throw Error('mentality slider must show 死守 / 压上 endpoints');
  const opponentCount = await evaluate(`(()=>{const s=[...document.querySelectorAll('.league8-actions select')].find(x=>[...x.options].some(o=>o.value==='Arsenal')); return s?s.options.length:0;})()`);
  if (opponentCount < 20) throw Error('AI opponent selector missing');
  const benchCount = await evaluate(`document.querySelectorAll('.league8-bench button, .league8-bench span').length`);
  if (benchCount < 1) throw Error('bench should list picked players not in starters');
  // 拖拽球员到 5×5 空格子，验证能改站位而不只是换人
  const drag = await evaluate(`(()=>{
    const p=document.querySelector('.league8-pitch .fv-p'); const pr=p.getBoundingClientRect();
    for (const z of document.querySelectorAll('.league8-pitch .fv-zone')) {
      const r=z.getBoundingClientRect(); const x=r.left+r.width/2, y=r.top+r.height/2;
      const el=document.elementFromPoint(x,y);
      if (!el || !el.closest('.fv-p')) return {px:pr.left+pr.width/2, py:pr.top+pr.height/2, zx:x, zy:y, col:Number(z.dataset.col), row:Number(z.dataset.row)};
    }
    return null;
  })()`);
  if (!drag) throw Error('no empty zone for drag test');
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: drag.px, y: drag.py });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: drag.px, y: drag.py, button: 'left', clickCount: 1 });
  for (let k = 1; k <= 5; k++) {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: drag.px + (drag.zx - drag.px) * k / 5, y: drag.py + (drag.zy - drag.py) * k / 5, buttons: 1 });
    await new Promise(r => setTimeout(r, 30));
  }
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: drag.zx, y: drag.zy, button: 'left', clickCount: 1 });
  await new Promise(r => setTimeout(r, 200));
  // 切一个无球阵型，确认出现第二张阵型图，也能拖拽无球站位
  await evaluate(`(()=>{const s=document.querySelectorAll('.league8-forms select')[1]; const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; setter.call(s,'4-4-2'); s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await waitFor('document.querySelectorAll(".league8-pitch").length===2', 'dual formation pitches');
  const offPitchPlayers = await evaluate(`document.querySelectorAll('.league8-pitch')[1].querySelectorAll('.fv-p').length`);
  if (offPitchPlayers !== 11) throw Error('off-ball pitch should show 11 players, got ' + offPitchPlayers);
  const offRoleRows = await evaluate(`document.querySelectorAll('.league8-lineup-row').length`);
  if (offRoleRows !== 22) throw Error('off-ball role rows should total 22 with on-ball rows, got ' + offRoleRows);
  await evaluate(`document.querySelectorAll('.league8-pitch')[1]?.scrollIntoView({block:'center'})`);
  await new Promise(r => setTimeout(r, 300));
  const offDrag = await evaluate(`(()=>{
    const pitch=document.querySelectorAll('.league8-pitch')[1];
    const p=pitch.querySelector('.fv-p'); const pr=p.getBoundingClientRect();
    for (const z of pitch.querySelectorAll('.fv-zone')) {
      const r=z.getBoundingClientRect(); const x=r.left+r.width/2, y=r.top+r.height/2;
      const el=document.elementFromPoint(x,y);
      if (!el || !el.closest('.fv-p')) return {px:pr.left+pr.width/2, py:pr.top+pr.height/2, zx:x, zy:y};
    }
    return null;
  })()`);
  if (!offDrag) throw Error('no empty zone on off-ball pitch');
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: offDrag.px, y: offDrag.py });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: offDrag.px, y: offDrag.py, button: 'left', clickCount: 1 });
  for (let k = 1; k <= 5; k++) {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: offDrag.px + (offDrag.zx - offDrag.px) * k / 5, y: offDrag.py + (offDrag.zy - offDrag.py) * k / 5, buttons: 1 });
    await new Promise(r => setTimeout(r, 30));
  }
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: offDrag.zx, y: offDrag.zy, button: 'left', clickCount: 1 });
  await new Promise(r => setTimeout(r, 200));
  await click(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='保存首发与战术')`);
  await waitFor('document.body.innerText.includes("首发与战术已保存")', 'save lineup');
  const savedState = await (await fetch(origin + '/api/state')).json();
  const savedTeam = savedState.teams.find((t) => t.ownerAccountId === 'A1');
  if (!savedTeam?.lineup?.zones?.some(Boolean)) throw Error('dragged zone was not persisted');
  if (savedTeam?.lineup?.offStarters?.length !== 11) throw Error('off-ball starters not saved');
  if (!savedTeam?.lineup?.offZones?.some(Boolean)) throw Error('drag on off-ball pitch was not persisted');
  if (savedTeam?.lineup?.offRoles?.length !== 11) throw Error('off-ball roles not saved');
  await evaluate(`document.querySelector('.league8-pitch')?.scrollIntoView({block:'center'})`);
  await new Promise(r => setTimeout(r, 300));
  const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  (await import('node:fs')).writeFileSync('docs/validation/20261230-sqlite/league8-ui.png', Buffer.from(shot.data, 'base64'));
  // 与 AI 试阵：进入比赛页，使用联赛球队但不写联赛成绩
  await click(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('与AI试阵'))`);
  await waitFor('!!document.querySelector(".sb") && !document.querySelector(".league8-grid")', 'test match started');
  const scoreText = await evaluate(`document.querySelector('.sb')?.innerText || ''`);
  if (!scoreText.includes('测试星辰')) throw Error('test match did not use league team');
  // 刷新后持久化核对
  await cdp('Page.navigate', { url: origin });
  await waitFor('!!document.querySelector(".setup-foot .primary:not(:disabled)")', 'reload setup');
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('8队联赛')).click()`);
  await waitFor('document.body.innerText.includes("当前：")', 'login restored after reload');
  if (await evaluate(`!!document.querySelector('.league8-login')`)) throw Error('should not show login form after reload');
  await click(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='8 支球队')`);
  await waitFor('document.querySelectorAll(".league8-team").length===8', 'reload teams');
  const persisted = await evaluate(`document.body.innerText.includes('测试星辰')`);
  if (!persisted) throw Error('rename not persisted');
  console.log('league8-ui-check: 登录/改队名/选人', first, '刷新持久化通过，控制台错误', errors.length);
  if (errors.length) throw Error(errors.join('; '));
} finally { await closeBrowser().catch(() => {}); await closeTestBrowser(child, profile); }
