/** 浏览器实测：赛前 5×5 方格与换位/换人/负责区域交互。 */
import { closeTestBrowser } from './lib/browser-close.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const browser = [
  `${process.env.ProgramFiles || 'C:\\Program Files'}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'}\\Microsoft\\Edge\\Application\\msedge.exe`,
].filter(existsSync)[0];
const origin = process.env.FM_ZONE_UI_URL || 'http://127.0.0.1:4173';
const profile = mkdtempSync(join(tmpdir(), 'fm-zone-ui-'));
mkdirSync('docs/validation/20261230-sqlite', { recursive: true });
const child = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, origin], { stdio: 'ignore', windowsHide: true });
let ws, closeBrowser = async () => {};
try {
  const portPath = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 120 && !existsSync(portPath); i++) await new Promise(r => setTimeout(r, 100));
  const port = Number(readFileSync(portPath, 'utf8').split(/\r?\n/)[0]);
  let targets = [];
  for (let i = 0; i < 120; i++) {
    targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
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
  const evaluate = async expression => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)); return r.result?.value; };
  const waitFor = async (expression, label) => { for (let i = 0; i < 120; i++) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 100)); } throw Error('timeout ' + label); };
  await waitFor('!!document.querySelector(".setup-foot .primary:not(:disabled)")', 'setup');
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('下一步：阵型与首发')).click()`);
  await waitFor('!!document.querySelector(".fv-p")', 'formation pitch');
  const start = await evaluate(`(()=>{const ps=[...document.querySelectorAll('.fv-p')]; return {count:ps.length, zones:document.querySelectorAll('.fv-zone').length, first:ps[1]?.title, second:ps[2]?.title};})()`);
  console.log('initial', JSON.stringify(start));
  // 点击两个场上球员换位
  await evaluate(`(()=>{const ps=[...document.querySelectorAll('.fv-p')]; ps[1].click();})()`);
  const afterFirst = await evaluate(`document.querySelector('.pre-msg')?.textContent.trim()`);
  await evaluate(`(()=>{const ps=[...document.querySelectorAll('.fv-p')]; ps[2].click();})()`);
  const afterSecond = await evaluate(`document.querySelector('.pre-msg')?.textContent.trim()`);
  console.log('clicks', JSON.stringify({ afterFirst, afterSecond }));
  await waitFor('document.querySelector(".pre-msg")?.textContent.includes("已互换位置")', 'swap');
  const afterSwap = await evaluate(`document.querySelector('.pre-msg')?.textContent.trim()`);
  // 统一画面：选中球员后直接点 5×5 格子
  await evaluate(`(()=>{const ps=[...document.querySelectorAll('.fv-p')]; ps[1].click();})()`);
  await waitFor('document.querySelector(".pre-msg")?.textContent.includes("点 5×5 格子")', 'zone select');
  const z = await evaluate(`(()=>{const z=document.querySelector('.fv-zone:not(.occ)'); return {col:z.dataset.col,row:z.dataset.row,pe:getComputedStyle(z).pointerEvents};})()`);
  await evaluate(`document.querySelector('.fv-zone:not(.occ)').click()`);
  await waitFor('document.querySelector(".pre-msg")?.textContent.includes("负责区域")', 'zone pick');
  const afterZone = await evaluate(`document.querySelector('.pre-msg')?.textContent.trim()`);
  const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  (await import('node:fs')).writeFileSync('docs/validation/20261230-sqlite/zone-ui.png', Buffer.from(shot.data, 'base64'));
  // 真实指针拖拽：负责区域模式下把球员拖到 5×5 格子
  await cdp('Emulation.setDeviceMetricsOverride', { width: 844, height: 900, deviceScaleFactor: 1, mobile: true });
  await evaluate(`document.querySelector('.fv-pitch').scrollIntoView({block:'center',behavior:'instant'})`);
  const rect = await evaluate(`(()=>{const ps=[...document.querySelectorAll('.fv-p')]; const p=ps[1].getBoundingClientRect(); const z=document.querySelector('.fv-zone[data-col="4"][data-row="0"]').getBoundingClientRect(); return {x1:p.left+p.width/2,y1:p.top+p.height/2,x2:z.left+z.width/2,y2:z.top+z.height/2};})()`);
  console.log('drag rect', JSON.stringify(rect));
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x1, y: rect.y1, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: (rect.x1 + rect.x2) / 2, y: (rect.y1 + rect.y2) / 2, button: 'left' });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x2, y: rect.y2, button: 'left' });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x2, y: rect.y2, button: 'left', clickCount: 1 });
  const afterDrag = await evaluate(`document.querySelector('.pre-msg')?.textContent.trim()`);
  console.log('zone-ui-check:', afterSwap, '|', z, '|', afterZone, '| drag:', afterDrag, '| errors', errors.length);
  if (!afterDrag?.includes('5-1') && !afterDrag?.includes('前场')) throw Error('drag to zone failed: ' + afterDrag);
  if (errors.length) throw Error(errors.join('; '));
} finally { await closeBrowser().catch(() => {}); await closeTestBrowser(child, profile); }
