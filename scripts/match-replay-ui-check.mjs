/** 浏览器实测：跑完一场比赛后，终场面板能看到回放列表并点开进球回放。 */
import { closeTestBrowser } from './lib/browser-close.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const candidates = [
  `${process.env.ProgramFiles || 'C:\\Program Files'}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'}\\Microsoft\\Edge\\Application\\msedge.exe`,
].filter(existsSync);
const browser = candidates[0];
if (!browser) throw new Error('no browser');
const origin = process.env.FM_REPLAY_UI_URL || 'http://127.0.0.1:5173';
const profile = mkdtempSync(join(tmpdir(), 'fm-replay-ui-'));
mkdirSync('docs/validation/20261230-league8', { recursive: true });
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
  const waitFor = async (expression, label) => { for (let i = 0; i < 180; i++) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 100)); } throw Error('timeout ' + label); };
  await waitFor('!!document.querySelector(".setup-foot .primary:not(:disabled)")', 'setup');
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('下一步：阵型与首发')).click()`);
  await waitFor('!!document.querySelector(".prep")', 'prep');
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('下一步：确认开赛')).click()`);
  await waitFor('!!document.querySelector(".ready")', 'ready');
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='开球').click()`);
  await waitFor('!!document.querySelector(".app") && !document.querySelector(".setup")', 'match');
  // 观赛「即时结果」直接跳到终场
  await evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('即时结果')); if(b)b.click();})()`);
  for (let i = 0; i < 180; i++) {
    if (await evaluate('!!document.querySelector(".replay-modal")')) {
      await evaluate(`[...document.querySelectorAll('.replay-modal button')].find(b=>b.textContent.includes('跳过回放')||b.textContent.includes('关闭回放'))?.click()`);
    }
    if (await evaluate('!!document.querySelector(".ft")')) break;
    await new Promise(r => setTimeout(r, 100));
  }
  await waitFor('!!document.querySelector(".ft")', 'full time sheet');
  const info = await evaluate(`(()=>{const b=[...document.querySelectorAll('.ft-replays button')]; return {count:b.length, text:b.slice(0,3).map(x=>x.textContent.trim()), hasPortrait:!!document.querySelector('.player-portrait')};})()`);
  if (info.count < 1) throw Error('no archived replays: ' + JSON.stringify(info));
  // 打开球员属性弹层，确认头像图集已加载
  await evaluate(`document.querySelector('.ft-replays button').click()`);
  await waitFor('!!document.querySelector(".replay-modal")', 'replay opened');
  await evaluate(`[...document.querySelectorAll('.replay-modal button')].find(b=>b.textContent.includes('关闭回放'))?.click()`);
  await evaluate(`document.querySelector('.ft-notes, .ft-scorers')?.click()`);
  const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync('docs/validation/20261230-league8/match-replay-fulltime.png', Buffer.from(shot.data, 'base64'));
  await evaluate(`document.querySelector('.ft-replays button').click()`);
  await waitFor('!!document.querySelector(".replay-modal") && !!document.querySelector(".replay-canvas")', 'archived replay opened');
  const title = await evaluate(`document.querySelector('.replay-title')?.textContent.trim()`);
  const closeText = await evaluate(`[...document.querySelectorAll('.replay-foot button')].at(-1)?.textContent.trim()`);
  if (!title || closeText !== '关闭回放') throw Error('replay modal wrong: ' + JSON.stringify({ title, closeText }));
  console.log('match-replay-ui-check: 终场回放', info.count, '段，点击后打开', title, '控制台错误', errors.length);
  if (errors.length) throw Error(errors.join('; '));
} finally { await closeBrowser().catch(() => {}); await closeTestBrowser(child, profile); }
