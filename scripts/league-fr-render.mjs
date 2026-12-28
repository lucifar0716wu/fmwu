import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const candidates = [
  `${process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'}\\Microsoft\\Edge\\Application\\msedge.exe`,
  `${process.env.ProgramFiles || 'C:\\Program Files'}\\Microsoft\\Edge\\Application\\msedge.exe`,
  `${process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'}\\Google\\Chrome\\Application\\chrome.exe`,
  `${process.env.ProgramFiles || 'C:\\Program Files'}\\Google\\Chrome\\Application\\chrome.exe`,
].filter(existsSync);
const browser = candidates[0];
if (!browser) throw new Error('没有找到 Chrome 或 Edge');

const root='.shots/league-pages/';
const jobs=[
  {
    "id": "fr-squad-13",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_13/info",
    "title": "1\nPSG",
    "team": "Paris Saint-Germain"
  },
  {
    "id": "fr-squad-1",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_1/info",
    "title": "2\nOM",
    "team": "Olympique de Marseille"
  },
  {
    "id": "fr-squad-90",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_90/info",
    "title": "3\nParis FC",
    "team": "Paris FC"
  },
  {
    "id": "fr-squad-159",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_159/info",
    "title": "4\nOL",
    "team": "Olympique Lyonnais"
  },
  {
    "id": "fr-squad-9",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_9/info",
    "title": "5\nAS Monaco",
    "team": "AS Monaco"
  },
  {
    "id": "fr-squad-14",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_14/info",
    "title": "6\nRennes",
    "team": "Stade Rennais"
  },
  {
    "id": "fr-squad-158",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_158/info",
    "title": "7\nLOSC",
    "team": "LOSC Lille"
  },
  {
    "id": "fr-squad-7",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_7/info",
    "title": "8\nFC Lorient",
    "team": "Lorient"
  },
  {
    "id": "fr-squad-44",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_44/info",
    "title": "9\nBrest",
    "team": "Stade Brestois"
  },
  {
    "id": "fr-squad-6",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_6/info",
    "title": "10\nRC Lens",
    "team": "RC Lens"
  },
  {
    "id": "fr-squad-30",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_30/info",
    "title": "11\nOGC Nice",
    "team": "OGC Nice"
  },
  {
    "id": "fr-squad-16",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_16/info",
    "title": "12\nToulouse FC",
    "team": "Toulouse"
  },
  {
    "id": "fr-squad-26",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_26/info",
    "title": "13\nLe Mans FC",
    "team": "Le Mans"
  },
  {
    "id": "fr-squad-33",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_33/info",
    "title": "14\nTroyes",
    "team": "Troyes"
  },
  {
    "id": "fr-squad-15",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_15/info",
    "title": "15\nStrasbourg",
    "team": "RC Strasbourg"
  },
  {
    "id": "fr-squad-2",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_2/info",
    "title": "16\nAJ Auxerre",
    "team": "AJ Auxerre"
  },
  {
    "id": "fr-squad-37",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_37/info",
    "title": "17\nAngers SCO",
    "team": "Angers"
  },
  {
    "id": "fr-squad-5",
    "url": "https://ligue1.com/fr/club-sheet/l1_championship_club_2026_5/info",
    "title": "18\nHavre AC",
    "team": "Le Havre"
  }
];
const selection=process.argv.slice(2);
const origin='about:blank';
const profile = mkdtempSync(join(tmpdir(), 'fm-squad-docs-'));

const child = spawn(browser, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--remote-debugging-port=0', `--user-data-dir=${profile}`, origin,
], { stdio: 'ignore', windowsHide: true });
let ws;
let closeBrowser = async () => {};


try {
  const portPath = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 120 && !existsSync(portPath); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  if (!existsSync(portPath)) throw new Error('Edge DevTools 端口未启动');
  const port = Number(readFileSync(portPath, 'utf8').split(/\r?\n/)[0]);
  let targets = [];
  for (let i = 0; i < 120; i++) {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`);
    targets = await response.json();
    if (targets.some((target) => target.type === 'page' && target.url.startsWith(origin))) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const target = targets.find((item) => item.type === 'page' && item.url.startsWith(origin));
  if (!target) throw new Error('浏览器启动失败');

  ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let id = 0;
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);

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
    const timeout = setTimeout(() => { pending.delete(requestId); reject(new Error(`DevTools timeout: ${method}`)); }, 12000);
    pending.set(requestId, (value) => {
      clearTimeout(timeout);
      value.error ? reject(new Error(value.error.message)) : resolve(value.result);
    });
    ws.send(JSON.stringify({ id: requestId, method, params }));
  });
  closeBrowser = () => cdp('Browser.close');
  const evaluate = async (expression) => {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || JSON.stringify(result.exceptionDetails));
    return result.result?.value;
  };
  const waitFor = async (expression, label) => {
    const until = Date.now() + 12000;
    while (Date.now() < until) {
      if (await evaluate(expression)) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`等候超时：${label}`);
  };

  await cdp('Page.enable');
  await cdp('Runtime.enable');
  for(const job of jobs.filter(j=>!selection.length||selection.includes(j.id))){
    const path=root+job.id+'.public.json';
    if(existsSync(path)&&!selection.length && JSON.parse(readFileSync(path,'utf8')).version===2)continue;
    if(!job.url.startsWith('https://ligue1.com/fr/club-sheet/l1_championship_club_2026_'))throw Error('unexpected squad page');
    try {
      await cdp('Page.navigate',{url:job.url});
      await waitFor("location.pathname==="+JSON.stringify(new URL(job.url).pathname)+"&& document.readyState==='complete'",job.id);
      const button="Array.from(document.querySelectorAll('button,[role=tab],a,span,div')).find(e=>e.innerText?.trim()==='Effectif' && e.childElementCount===0)";
      await waitFor('!!'+button,'onglet Effectif');
      await evaluate(button+'.click()');
      await waitFor("/gardiens?|attaquants?/i.test(document.body.innerText)",'gardiens');
      for(let k=0;k<6;k++){
        await evaluate('window.scrollBy(0,innerHeight*.8)');
        await new Promise(resolve=>setTimeout(resolve,300));
      }
      const page=await evaluate(`(() => {
        const rows=[...document.querySelectorAll('h1,h2,h3,h4,h5,a[href]')].map(e=>({
          tag:e.tagName, title:e.innerText.trim(),path:e.getAttribute('href'),
          label:e.getAttribute('aria-label'),image:e.querySelector('img')?.alt,card:e.tagName==='A'&&/player|joueur/i.test(e.getAttribute('href'))?e.closest('div')?.parentElement?.innerText.slice(0,210):undefined
        })).filter(e=>e.tag!=='A'||!!e.path);
        return {version:2,title:document.title,url:location.href,rows,body:document.body.innerText};
      })()`);
      if(!page.url.includes(job.url.split('/info')[0]))throw Error(job.id+' roster season mismatch '+page.title);
      console.log(job.id,page.rows.length,page.body.length);
      if(page.rows.length<10){
        throw Error('名单没有加载完整 '+job.id);
      }
      writeFileSync(path,JSON.stringify({...page,team:job.team,date:new Date().toISOString()},null,2));
    }catch(e){console.error(String(e));process.exitCode=1;}
  }
} finally {
  try { await closeBrowser(); } catch {}
  try { ws?.close(); } catch {}
  try { execFileSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); }
  catch { child.kill(); }
  if (child.exitCode === null) await new Promise((resolve) => child.once('exit', resolve));
  await new Promise((resolve) => setTimeout(resolve, 300));
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
}
