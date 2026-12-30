/** 调试：检查属性弹层头像背景图请求是否成功。 */
import { closeTestBrowser } from './lib/browser-close.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const browser = [
  `${process.env.ProgramFiles || 'C:\\Program Files'}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'}\\Microsoft\\Edge\\Application\\msedge.exe`,
].filter(existsSync)[0];
const origin = process.env.FM_PORTRAIT_DEBUG_URL || 'https://jealous-sponge-l958h.ship.place/';
const profile = mkdtempSync(join(tmpdir(), 'fm-portrait-debug-'));
mkdirSync('docs/validation/20261230-drag', { recursive: true });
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
  const pending = new Map(); let id = 0; const net = [];
  ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Network.responseReceived' && m.params.response.url.includes('sheet-v2-')) net.push(['resp', m.params.response.status, m.params.response.url, m.params.response.mimeType]);
    if (m.method === 'Network.loadingFailed') net.push(['fail', m.params.errorText, m.params.requestId]);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const cdp = (method, params = {}) => new Promise((resolve, reject) => { const rid = ++id; pending.set(rid, v => { v.error ? reject(Error(v.error.message)) : resolve(v.result); }); ws.send(JSON.stringify({ id: rid, method, params })); });
  closeBrowser = () => cdp('Browser.close');
  const evaluate = async expression => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)); return r.result?.value; };
  const waitFor = async (expression, label) => { for (let i = 0; i < 120; i++) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 100)); } throw Error('timeout ' + label); };
  await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 844, height: 900, deviceScaleFactor: 1, mobile: true });
  await waitFor('!!document.querySelector(".setup-foot .primary:not(:disabled)")', 'setup');
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('下一步：阵型与首发')).click()`);
  await waitFor('!!document.querySelector(".pinfo")', 'pinfo');
  await evaluate(`(()=>{const bs=[...document.querySelectorAll('.pinfo')]; for(const b of bs){const row=b.closest('.role-row,.def-row,li,div'); if(row?.innerText?.includes('Guimar')){b.click(); return true;}} return false;})()`);
  await waitFor('!!document.querySelector(".sheet .player-portrait")', 'portrait');
  await new Promise(r => setTimeout(r, 1500));
  const info = await evaluate(`(()=>{const el=document.querySelector('.sheet .player-portrait'); const cs=getComputedStyle(el); return {inline:el.getAttribute('style'), bg:cs.backgroundImage, bgColor:cs.backgroundColor, opacity:cs.opacity};})()`);
  console.log('portrait', JSON.stringify(info));
  console.log('net', JSON.stringify(net));
} finally { await closeBrowser().catch(() => {}); await closeTestBrowser(child, profile); }
