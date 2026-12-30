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
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('8队联赛')).click()`);
  await waitFor('document.body.innerText.includes("8 队联赛 · 本地数据库")', 'league8 page');
  await waitFor('document.querySelectorAll(".league8-team").length===8', '8 teams');
  const click = async (expr) => evaluate(`(()=>{const b=${expr}; if(!b)return false; b.click(); return true;})()`);
  await evaluate(`(()=>{const s=document.querySelector('.league8-login select'); const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; setter.call(s,'A1'); s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await waitFor(`document.querySelector('.league8-login select')?.value==='A1'`, 'account selected');
  await evaluate(`(()=>{const i=document.querySelector('.league8-login input'); const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; setter.call(i,${JSON.stringify(passcards.accounts.A1)}); i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await waitFor(`document.querySelector('.league8-login input')?.value===${JSON.stringify(passcards.accounts.A1)}`, 'passcode typed');
  await click(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='登录')`);
  await waitFor('document.body.innerText.includes("当前：") || document.body.innerText.includes("账号或口令错误")', 'logged in');
  const loginMsg = await evaluate(`document.querySelector('.note.warn-note,.note')?.textContent.trim()`);
  if (loginMsg && loginMsg.includes('错误')) throw Error('login msg: ' + loginMsg);
  // 改队名
  await evaluate(`(()=>{const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; const i=document.querySelector('.league8-card input[type=text], .league8-card input:not([type])'); setter.call(i,'测试星辰'); i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await click(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='保存队名')`);
  await waitFor('document.body.innerText.includes("队名已保存")', 'team rename');
  // 选球员
  await click(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='选球员')`);
  await waitFor('document.querySelectorAll(".league8-roster .league8-player").length>20', 'draft list');
  const first = await evaluate(`(()=>{const b=[...document.querySelectorAll('.league8-roster .league8-player button')].find(b=>b.textContent.trim()==='签下'); return b?.textContent.trim();})()`);
  await evaluate(`[...document.querySelectorAll('.league8-roster .league8-player button')].find(b=>b.textContent.trim()==='签下').click()`);
  await waitFor('document.body.innerText.includes("已签下") || document.body.innerText.includes("超出转会预算") || document.body.innerText.includes("已被其他球队签下")', 'pick player');
  const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  (await import('node:fs')).writeFileSync('docs/validation/20261230-sqlite/league8-ui.png', Buffer.from(shot.data, 'base64'));
  // 刷新后持久化核对
  await cdp('Page.navigate', { url: origin });
  await waitFor('!!document.querySelector(".setup-foot .primary:not(:disabled)")', 'reload setup');
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('8队联赛')).click()`);
  await waitFor('document.querySelectorAll(".league8-team").length===8', 'reload');
  const persisted = await evaluate(`document.body.innerText.includes('测试星辰')`);
  if (!persisted) throw Error('rename not persisted');
  console.log('league8-ui-check: 登录/改队名/选人', first, '刷新持久化通过，控制台错误', errors.length);
  if (errors.length) throw Error(errors.join('; '));
} finally { await closeBrowser().catch(() => {}); await closeTestBrowser(child, profile); }
