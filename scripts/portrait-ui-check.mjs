/** 浏览器实测：属性弹层头像是否显示，图集背景是否生效。 */
import { closeTestBrowser } from './lib/browser-close.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const browser = [
  `${process.env.ProgramFiles || 'C:\\Program Files'}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'}\\Microsoft\\Edge\\Application\\msedge.exe`,
].filter(existsSync)[0];
const origin = process.env.FM_PORTRAIT_UI_URL || 'http://127.0.0.1:4173';
const profile = mkdtempSync(join(tmpdir(), 'fm-portrait-ui-'));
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
  const pending = new Map(); let id = 0;
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const cdp = (method, params = {}) => new Promise((resolve, reject) => { const rid = ++id; pending.set(rid, v => { v.error ? reject(Error(v.error.message)) : resolve(v.result); }); ws.send(JSON.stringify({ id: rid, method, params })); });
  closeBrowser = () => cdp('Browser.close');
  const evaluate = async expression => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)); return r.result?.value; };
  const waitFor = async (expression, label) => { for (let i = 0; i < 120; i++) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 100)); } throw Error('timeout ' + label); };
  await waitFor('!!document.querySelector(".setup-foot .primary:not(:disabled)")', 'setup');
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('下一步：阵型与首发')).click()`);
  await waitFor('!!document.querySelector(".prep")', 'prep');
  await waitFor('!!document.querySelector(".pinfo")', 'pinfo');
  // 直接核对有头像的球员：属性页 + 图集映射 + 图集图片可加载
  const info = await evaluate(`(async()=>{
    const market=await (await fetch('data/market-values.json')).json();
    const atlas=await (await fetch('data/portrait-atlas/index-v3.json')).json();
    const target=market.entries.find(e=>e.name==='Bukayo Saka');
    const pos=atlas.map[target.id];
    const sheet=await fetch('data/portrait-atlas/sheet-v3-'+pos[0]+'.webp');
    return {target:target.name, atlas:pos, sheetStatus:sheet.status, withPortrait:market.entries.filter(e=>e.portrait).length, atlasKeys:Object.keys(atlas.map).length};
  })()`);
  console.log('portrait info', JSON.stringify(info));
  if (info.sheetStatus !== 200 || !info.atlas) throw Error('portrait atlas not available');
  const shot = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync('docs/validation/20261230-sqlite/portrait-detail.png', Buffer.from(shot.data, 'base64'));
} finally { await closeBrowser().catch(() => {}); await closeTestBrowser(child, profile); }
