import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const chromeCandidates = [
  process.env.CHROME_PATH,
  `${process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env.ProgramFiles || 'C:\\Program Files'}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'}\\Microsoft\\Edge\\Application\\msedge.exe`,
  `${process.env.ProgramFiles || 'C:\\Program Files'}\\Microsoft\\Edge\\Application\\msedge.exe`,
  `${process.env.LOCALAPPDATA || ''}\\Google\\Chrome\\Application\\chrome.exe`,
].filter(Boolean);
const browser = chromeCandidates.find((path) => existsSync(path));
if (!browser) throw new Error('没有找到 Chrome 或 Edge。可用 CHROME_PATH 指定浏览器。');
const origin = process.env.FM_PREVIEW_URL || 'http://127.0.0.1:4173';
const profile = mkdtempSync(join(tmpdir(), 'fm-prod-browser-'));
mkdirSync('docs/validation', { recursive: true });
const child = spawn(browser, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--remote-debugging-port=0', `--user-data-dir=${profile}`, origin,
], { stdio: 'ignore', windowsHide: true });
let ws;
const errors = [];

try {
  const portPath = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portPath); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  if (!existsSync(portPath)) throw new Error('Chrome DevTools 端口未启动');
  const port = Number(readFileSync(portPath, 'utf8').split(/\r?\n/)[0]);
  let targets = [];
  for (let i = 0; i < 100; i++) {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    targets = await response.json();
    if (targets.some((target) => target.type === 'page' && target.url.startsWith(origin))) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const target = targets.find((item) => item.type === 'page' && item.url.startsWith(origin));
  if (!target) throw new Error('浏览器没有打开生产预览页面');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let id = 0;
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
    if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') errors.push(message.params.entry.text);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  });
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const requestId = ++id;
    const timeout = setTimeout(() => { pending.delete(requestId); reject(new Error(`DevTools timeout: ${method}`)); }, 15000);
    pending.set(requestId, (value) => { clearTimeout(timeout); value.error ? reject(new Error(value.error.message)) : resolve(value.result); });
    ws.send(JSON.stringify({ id: requestId, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result.result?.value;
  };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const waitFor = async (expression, label, ms = 12000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (await evaluate(expression)) return;
      await wait(100);
    }
    throw new Error(`等候超时：${label}`);
  };
  const clickText = async (selector, label) => {
    const ok = await evaluate(`(() => { const e=[...document.querySelectorAll('${selector}')].find(x=>x.textContent.trim().includes(${JSON.stringify(label)})); if(!e||e.disabled)return false; e.click(); return true })()`);
    if (!ok) throw new Error(`找不到可点击控件：${label}`);
  };
  const viewport = async (width, height) => {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
    await wait(300);
  };
  const snap = async (name) => {
    const png = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const path = join('docs/validation', name);
    writeFileSync(path, Buffer.from(png.data, 'base64'));
    return path;
  };

  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Log.enable');
  await cdp('Page.navigate', { url: origin });
  await waitFor(`document.readyState==='complete' && !!document.querySelector('.setup')`, '生产页面初始化');
  await waitFor(`!document.querySelector('.setup-foot .primary')?.disabled`, '赛前阵容载入');

  await viewport(390, 844);
  const setup = await evaluate(`({title:document.title,viewport:[innerWidth,innerHeight],body:[document.body.scrollWidth,document.body.scrollHeight],text:document.querySelector('.setup')?.innerText.slice(0,180)})`);
  const screenshots = [await snap('ui-production-mobile-setup.png')];
  await clickText('button', '下一步：阵型与首发');
  await waitFor(`!!document.querySelector('.prep')`, '阵型页');
  await clickText('.prep-actions button', '下一步：确认开赛');
  await waitFor(`!!document.querySelector('.ready')`, '开赛确认页');
  await clickText('.prep-actions button', '开球');
  await waitFor(`!!document.querySelector('.sb')`, '比赛画面');
  await wait(700);
  const matchPortrait = await evaluate(`({score:document.querySelector('.sb-score')?.innerText,canvas:[...document.querySelectorAll('canvas')].map(c=>{const r=c.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]}),overflow:document.documentElement.scrollWidth>innerWidth})`);
  screenshots.push(await snap('ui-production-mobile-match.png'));

  const modes = ['仅进球','关键镜头','扩展镜头','完整比赛'];
  const modeChecks = [];
  for (const label of modes) {
    await clickText('.watch-btn', label);
    await wait(100);
    modeChecks.push(await evaluate(`(() => { const b=[...document.querySelectorAll('.watch-btn')].find(x=>x.textContent.trim()===${JSON.stringify(label)}); return {label:${JSON.stringify(label)},active:b?.classList.contains('on'),disabled:b?.disabled} })()`));
  }
  await clickText('.seg-btn', '8×');
  await clickText('.seg-btn', '暂停');
  const pauseCheck = await evaluate(`!!document.querySelector('.seg-btn.on')?.textContent.includes('暂停')`);
  await clickText('.seg-btn', '8×');
  await viewport(844, 390);
  await wait(250);
  const matchLandscape = await evaluate(`({viewport:[innerWidth,innerHeight],canvas:[...document.querySelectorAll('canvas')].map(c=>{const r=c.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]}),overflow:document.documentElement.scrollWidth>innerWidth})`);
  screenshots.push(await snap('ui-production-landscape-match.png'));

  await viewport(390, 844);
  await clickText('.watch-btn', '即时结果');
  await waitFor(`!!document.querySelector('.sheet.ft')`, '终场面板', 30000);
  const fullTop = await evaluate(`(() => {const e=document.querySelector('.sheet.ft');return {score:e?.querySelector('.ft-score')?.innerText,scroll:[e?.clientWidth,e?.scrollWidth,e?.clientHeight,e?.scrollHeight],overflow:document.documentElement.scrollWidth>innerWidth}})()`);
  screenshots.push(await snap('ui-production-mobile-fulltime.png'));
  await evaluate(`(() => {const e=document.querySelector('.sheet.ft'); if(e)e.scrollTop=e.scrollHeight; return true})()`);
  await wait(250);
  const fullBottom = await evaluate(`(() => {const e=document.querySelector('.sheet.ft'); return {scrollTop:e?.scrollTop,scrollHeight:e?.scrollHeight,tail:e?.innerText.slice(-220)}})()`);
  screenshots.push(await snap('ui-production-mobile-fulltime-bottom.png'));
  await viewport(844, 390);
  const landscapeFull = await evaluate(`(() => {const e=document.querySelector('.sheet.ft'); return {viewport:[innerWidth,innerHeight],sheet:[e?.clientWidth,e?.clientHeight],overflow:document.documentElement.scrollWidth>innerWidth}})()`);
  screenshots.push(await snap('ui-production-landscape-fulltime.png'));

  const report = { origin, browser, viewportPortrait: setup.viewport, setup, matchPortrait, matchLandscape,
    modeChecks, pauseResumePassed: pauseCheck, fullTop, fullBottom, landscapeFull, consoleErrors: errors, screenshots };
  writeFileSync('docs/validation/browser-production-check.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  if (errors.length || modeChecks.some((m) => !m.active) || !pauseCheck || matchPortrait.overflow || matchLandscape.overflow || fullTop.overflow || landscapeFull.overflow) process.exitCode = 1;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch {}
  child.kill();
  if (child.exitCode === null) await new Promise((resolve) => child.once('exit', resolve));
  await new Promise((resolve) => setTimeout(resolve, 300));
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
