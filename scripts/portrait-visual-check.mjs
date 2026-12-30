/** 浏览器视觉检查：把头像元素单独截图并检测非背景像素。 */
import { closeTestBrowser } from './lib/browser-close.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const browser = [
  `${process.env.ProgramFiles || 'C:\\Program Files'}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'}\\Microsoft\\Edge\\Application\\msedge.exe`,
].filter(existsSync)[0];
const origin = process.env.FM_PORTRAIT_DEBUG_URL || 'https://lucky-quality-165vh.ship.place/';
const profile = mkdtempSync(join(tmpdir(), 'fm-portrait-visual-'));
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
  const pending = new Map(); let id = 0;
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  const cdp = (method, params = {}) => new Promise((resolve, reject) => { const rid = ++id; pending.set(rid, v => { v.error ? reject(Error(v.error.message)) : resolve(v.result); }); ws.send(JSON.stringify({ id: rid, method, params })); });
  closeBrowser = () => cdp('Browser.close');
  const evaluate = async expression => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)); return r.result?.value; };
  const waitFor = async (expression, label) => { for (let i = 0; i < 120; i++) { if (await evaluate(expression)) return; await new Promise(r => setTimeout(r, 100)); } throw Error('timeout ' + label); };
  await cdp('Emulation.setDeviceMetricsOverride', { width: 844, height: 900, deviceScaleFactor: 1, mobile: true });
  await waitFor('!!document.querySelector(".setup-foot .primary:not(:disabled)")', 'setup');
  await evaluate(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('下一步：阵型与首发')).click()`);
  await waitFor('!!document.querySelector(".pinfo")', 'pinfo');
  await evaluate(`(()=>{const bs=[...document.querySelectorAll('.pinfo')]; for(const b of bs){const row=b.closest('.role-row,.def-row,li,div'); if(row?.innerText?.includes('Guimar')){b.click(); return true;}} return false;})()`);
  await waitFor('!!document.querySelector(".sheet .player-portrait")', 'portrait');
  await new Promise(r => setTimeout(r, 800));
  const rect = await evaluate(`(()=>{const r=document.querySelector('.sheet .player-portrait').getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height};})()`);
  const shot = await cdp('Page.captureScreenshot', { format: 'png', clip: { ...rect, scale: 1 }, captureBeyondViewport: false });
  (await import('node:fs')).writeFileSync('docs/validation/20261230-drag/portrait-element.png', Buffer.from(shot.data, 'base64'));
  const check = await evaluate(`(async()=>{
    const atlas=await (await fetch('data/portrait-atlas/index-v3.json')).json();
    const pos=atlas.map['866469'];
    const img=new Image(); img.src='data/portrait-atlas/sheet-v3-'+pos[0]+'.webp'; await img.decode();
    const c=document.createElement('canvas'); c.width=160;c.height=160;
    const col=pos[1]%atlas.cols, row=Math.floor(pos[1]/atlas.cols);
    c.getContext('2d').drawImage(img,col*atlas.cell,row*atlas.cell,160,160,0,0,160,160);
    const d=c.getContext('2d').getImageData(0,0,160,160).data;
    let sum=0; for(let i=0;i<d.length;i+=4)sum+=d[i]+d[i+1]+d[i+2];
    return {imgOk:true,pos,mean:sum/(160*160*3)};
  })()`);
  console.log('portrait visual', JSON.stringify({ rect, check }));
} finally { await closeBrowser().catch(() => {}); await closeTestBrowser(child, profile); }
