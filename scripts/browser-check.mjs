import {closeTestBrowser} from './lib/browser-close.mjs';
import {aerialReplay} from './lib/aerial-replay.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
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
const outputDir=process.env.FM_BROWSER_OUTPUT||'docs/validation';
mkdirSync(outputDir, { recursive: true });
const child = spawn(browser, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--remote-debugging-port=0', `--user-data-dir=${profile}`, origin,
], { stdio: 'ignore', windowsHide: true });
let ws;
let closeBrowser;
const errors = [];

try {
  const portPath = join(profile, 'DevToolsActivePort');
  const launchDeadline=Date.now()+60000;
  while(!existsSync(portPath)&&Date.now()<launchDeadline){
    if(child.exitCode!==null||child.signalCode!==null)throw Error('浏览器提前退出 '+(child.exitCode??child.signalCode));
    await new Promise(resolve=>setTimeout(resolve,150));
  }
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
  closeBrowser=()=>cdp('Browser.close');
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
    const path = join(outputDir, name);
    writeFileSync(path, Buffer.from(png.data, 'base64'));
    return path;
  };

  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Log.enable');
  await cdp('Page.navigate', { url: origin });
  await waitFor(`document.readyState==='complete' && !!document.querySelector('.setup')`, '生产页面初始化');
  await waitFor(`!document.querySelector('.setup-foot .primary')?.disabled`, '赛前阵容载入');

  const aerial = await aerialReplay({cdp, evaluate, wait, waitFor, clickText, viewport, snap, outputDir});
  await cdp('Page.reload',{ignoreCache:true});
  await waitFor("!!document.querySelector('.setup') && !document.querySelector('.setup-foot .primary')?.disabled",'重新载入赛前名单');
  await viewport(390, 844);
  const setup = await evaluate(`({title:document.title,viewport:[innerWidth,innerHeight],body:[document.body.scrollWidth,document.body.scrollHeight],text:document.querySelector('.setup')?.innerText.slice(0,180)})`);
  const screenshots = [await snap('ui-revision-mobile-setup.png')];
  await clickText('button', '下一步：阵型与首发');
  await waitFor(`!!document.querySelector('.prep')`, '阵型页');
  await clickText('.prep-actions button', '下一步：确认开赛');
  await waitFor(`!!document.querySelector('.ready')`, '开赛确认页');
  const matchSeed=20261224;
  await evaluate(`(() => {
    const button=[...document.querySelectorAll('.prep-actions button')].find(x=>x.textContent.trim()==='开球');
    const random=Math.random;
    try { Math.random=()=>${matchSeed}/0x7fffffff;button.click(); } finally { Math.random=random; }
    return true;
  })()`);
  await waitFor(`!!document.querySelector('.sb')`, '比赛画面');
  await wait(700);
  const matchPortrait = await evaluate(`({score:document.querySelector('.sb-score')?.innerText,canvas:[...document.querySelectorAll('canvas')].map(c=>{const r=c.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]}),overflow:document.documentElement.scrollWidth>innerWidth})`);
  screenshots.push(await snap('ui-revision-mobile-match.png'));

  await clickText('.seg-btn', '暂停');
  const modes = ['仅进球','关键镜头','扩展镜头','完整比赛'];
  const modeChecks = [];
  for (const label of modes) {
    await clickText('.watch-btn', label);
    await wait(100);
    modeChecks.push(await evaluate(`(() => { const b=[...document.querySelectorAll('.watch-btn')].find(x=>x.textContent.trim()===${JSON.stringify(label)}); return {label:${JSON.stringify(label)},active:b?.classList.contains('on'),disabled:b?.disabled} })()`));
  }
  await clickText('.seg-btn', '暂停');
  await clickText('.watch-btn','关键镜头');
  const frozen=await evaluate("document.querySelector('.sb-time').innerText");
  await wait(350);
  const retained=await evaluate("document.querySelector('.watch-btn.on')?.innerText==='关键镜头' && document.querySelector('.sb-time').innerText==="+JSON.stringify(frozen));
  const pauseCheck = await evaluate(`!!document.querySelector('.seg-btn.on')?.textContent.includes('暂停')`);
  await clickText('.seg-btn','继续');
  await waitFor("!!document.querySelector('.replay-sheet') || !!document.querySelector('.sheet.ft')", '关键镜头自动播放', 45000);
  await clickText('.replay-foot button','暂停');
  await waitFor("!!document.querySelector('.replay-foot [aria-pressed=true]')", '回放暂停');
  const replay=await evaluate("({text:document.querySelector('.replay-foot').innerText, width:document.querySelector('.replay-canvas').clientWidth,clock:document.querySelector('.sb-time').innerText})");
  await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  const seek=await evaluate(`(() => {
    const e=document.querySelector('.replay-progress input'),r=e.getBoundingClientRect();
    return {x:r.x+r.width*.62,y:r.y+r.height/2,duration:+e.max};
  })()`);
  await clickText('.replay-foot button','继续');
  await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:seek.x,y:seek.y}]});
  await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await waitFor("!!document.querySelector('.replay-foot [aria-pressed=true]')",'触摸进度条暂停回放');
  await wait(150);
  replay.scrub=await evaluate(`(() => {
    const e=document.querySelector('.replay-progress input');
    return {fraction:e.valueAsNumber/Number(e.max),readout:document.querySelector('.replay-progress output').value,
      clock:document.querySelector('.sb-time').innerText};
  })()`);
  screenshots.push(await snap('ui-revision-mobile-replay.png'));
  const pixelSample=()=>evaluate(`(() => {
    const c=document.querySelector('.replay-canvas');
    const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    let result=0;
    for(let i=0;i<data.length;i+=44) result=(result+data[i]*17+data[i+1]*7+data[i+2])%1000000007;
    return result;
  })()`);
  const nearPixels=await pixelSample();
  await clickText('.replay-zoom','看全景');
  await waitFor("document.querySelector('.replay-zoom').innerText==='看近景'",'全景视角');
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  const farPixels=await pixelSample();
  screenshots.push(await snap('ui-revision-mobile-wide.png'));
  await clickText('.replay-zoom','看近景');
  await waitFor("document.querySelector('.replay-zoom').innerText==='看全景'",'近景视角');
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  replay.cameraChecked=nearPixels!==farPixels&&nearPixels===await pixelSample();
  const replayFits = async () => evaluate(`(() => {
    const sheet=document.querySelector('.replay-sheet'), fields=[...sheet.querySelectorAll('canvas,.replay-progress input,.replay-foot button')];
    return {size:[innerWidth,innerHeight],fits:sheet.scrollWidth<=sheet.clientWidth+1&&fields.every(e=>{
      const r=e.getBoundingClientRect();return r.width>30 && r.height>=32 && r.top>=0 && r.bottom<=innerHeight+1 &&
        r.left>=0 && r.right<=innerWidth+1 && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===e;
    })};
  })()`);
  await viewport(844,390);
  replay.landscape=await replayFits();
  screenshots.push(await snap('ui-revision-landscape-replay.png'));
  await viewport(320,568);
  replay.small=await replayFits();
  screenshots.push(await snap('ui-revision-small-replay.png'));
  await viewport(390,844);
  replay.still=await evaluate("document.querySelector('.replay-progress output').value");
  await clickText('.replay-foot button','继续');
  await waitFor("!document.querySelector('.replay-progress input') || document.querySelector('.replay-progress input').valueAsNumber>"+(seek.duration*replay.scrub.fraction+.01),'进度向前播放');
  await clickText('.replay-foot button','跳过回放');
  await waitFor("!document.querySelector('.replay-sheet')",'跳过回放');
  await clickText('.watch-btn','完整比赛');
  await clickText('.seg-btn','暂停');
  await clickText('.tabs button','战术');
  await waitFor("!!document.querySelector('.tactic-feedback summary')",'临场战术反馈');
  await evaluate("document.querySelector('.tactic-feedback summary').click()");
  await waitFor("!!document.querySelector('.tactic-feedback[open]')",'展开战术反馈');
  const liveFeedback=await evaluate("document.querySelector('.tactic-feedback').innerText");
  if(!/传球距离|踢满 1 分钟/.test(liveFeedback)||/NaN|Infinity|undefined/.test(liveFeedback))throw Error('临场战术数据无效 '+liveFeedback);
  if(liveFeedback.includes('传球次数')&&!['套边接球','反击射门','倒三角传球'].every(k=>liveFeedback.includes(k)))throw Error('临场战术反馈缺少接应数据');
  await evaluate("document.querySelector('.tactic-feedback').scrollIntoView({block:'center'})");
  screenshots.push(await snap('ui-live-feedback.png'));
  await evaluate("document.querySelector('.tactic-feedback summary').click()");
  const manual=await evaluate(`(() => {
    const slider=document.querySelector('.tactics input[type=range]');
    const prev=+slider.value;
    slider.scrollIntoView({block:'center'});
    slider.focus();
    return {prev,team:document.querySelector('.tactics .side-switch .on').innerText,time:document.querySelector('.sb-time').innerText};
  })()`);
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  await wait(200);
  manual.after=await evaluate("Number(document.querySelector('.tactics input[type=range]').value)");
  manual.frozen=await evaluate("document.querySelector('.sb-time').innerText==="+JSON.stringify(manual.time));
  screenshots.push(await snap('ui-revision-mobile-tactics.png'));
  await clickText('.seg-btn','8×');
  await viewport(844, 390);
  await wait(250);
  const matchLandscape = await evaluate(`({viewport:[innerWidth,innerHeight],canvas:[...document.querySelectorAll('canvas')].map(c=>{const r=c.getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]}),overflow:document.documentElement.scrollWidth>innerWidth})`);
  screenshots.push(await snap('ui-revision-landscape-match.png'));
  const layoutSizes=[];
  for(const [w,h] of [[568,320],[667,375],[844,390],[932,430]]){
    await viewport(w,h);
    await wait(200);
    const reading=await evaluate(`(() => {
      const bar=document.querySelector('.sb'),canvas=document.querySelector('.pitch canvas')??document.querySelector('canvas');
      const a=bar.getBoundingClientRect(),c=canvas.getBoundingClientRect();
      const buttons=[...bar.querySelectorAll('button,select')].filter(el=>el.getBoundingClientRect().height>0);
      const clock=bar.querySelector('.sb-time').getBoundingClientRect();
      const tools=bar.querySelector('.sb-tools').getBoundingClientRect();
      const controls=bar.querySelector('.sb-actions');
      const dims=(el)=>{const style=getComputedStyle(el);const r=el.getBoundingClientRect();return [el.className,style.display,style.gridRow,style.gridColumn,...[r.x,r.y,r.width,r.height].map(n=>Math.round(n))]};
      const boxes=[bar,...bar.querySelectorAll('.sb-row,.sb-tools,.sb-actions,.seg,.watch-modes')].map(dims);
      return {boxes,w:innerWidth,h:innerHeight,bar:a.height,field:c.height,buttons:buttons.length,
        minHeight:Math.min(...buttons.map(el=>el.getBoundingClientRect().height)),
        fits:document.documentElement.scrollWidth<=innerWidth && bar.scrollWidth<=bar.clientWidth+1,
        clear:clock.right<=tools.left+1, controlScroll:controls.scrollWidth-controls.clientWidth};
    })()`);
    layoutSizes.push(reading);
    const panelCheck=await evaluate(`(() => {
      const panel=document.querySelector('.side .panel');
      const inside=(el)=>{
        if(!el)return false;
        const p=panel.getBoundingClientRect(),r=el.getBoundingClientRect();
        return r.top>=p.top-1&&r.bottom<=p.bottom+1&&
          document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('button,input,select')===el;
      };
      panel.scrollTop=0;
      const switcher=panel.querySelector('.tactics .side-switch button');
      const topClear=inside(switcher);
      const horizontal=panel.scrollWidth-panel.clientWidth;
      const formations=[...panel.querySelectorAll('.tactics .forms')].flatMap(group=>{
        group.scrollIntoView({block:'start'});
        return [...group.querySelectorAll('.form')].map(el=>{
          const range=document.createRange();
          range.selectNodeContents(el);
          const lines=new Set(Array.from(range.getClientRects(),r=>Math.round(r.top))).size;
          const rect=el.getBoundingClientRect();
          return {label:el.innerText.trim(),lines,width:rect.width,height:rect.height,visible:inside(el)};
        });
      });
      panel.scrollTop=panel.scrollHeight;
      const controls=[...panel.querySelectorAll('button,input,select')].filter(el=>el.getBoundingClientRect().height>0);
      const last=controls.at(-1);
      const bottomClear=inside(last);
      panel.scrollTop=0;
      return {topClear,bottomClear,horizontal,formations};
    })()`);
    reading.panel=panelCheck;
    if(!panelCheck.topClear||!panelCheck.bottomClear||panelCheck.horizontal>1||
       !panelCheck.formations.some(f=>f.label==='4-2-3-1')||
       panelCheck.formations.some(f=>f.lines!==1||f.width<44||f.height<38||!f.visible))
      throw Error('战术阵型按钮折行或不可触达 '+JSON.stringify([w,h,panelCheck]));
    if(w<=700){
      const compact=await evaluate(`(() => {
        const select=document.querySelector('.watch-picker');
        const active=document.querySelector('.watch-btn.on');
        const r=select.getBoundingClientRect();
        return select.options.length===5&&select.selectedOptions[0]?.textContent===active.textContent&&
          r.width>75&&r.height>=34&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===select;
      })()`);
      if(!compact)throw Error('小屏模式选择框不可用');
    }
    if(!reading.fits||!reading.clear||reading.bar>96||reading.field<h-108||reading.minHeight<33||
       reading.controlScroll>2)throw Error('横屏布局异常 '+JSON.stringify(reading));
    if(w===568||w===844)screenshots.push(await snap('ui-game-landscape-'+w+'.png'));
  }
  matchLandscape.layoutSizes=layoutSizes;

  await viewport(390, 844);
  await clickText('.watch-btn', '即时结果');
  await waitFor(`!!document.querySelector('.sheet.ft')`, '终场面板', 30000);
  const fullTop = await evaluate(`(() => {const e=document.querySelector('.sheet.ft');return {score:e?.querySelector('.ft-score')?.innerText,scroll:[e?.clientWidth,e?.scrollWidth,e?.clientHeight,e?.scrollHeight],overflow:document.documentElement.scrollWidth>innerWidth}})()`);
  screenshots.push(await snap('ui-revision-mobile-fulltime.png'));
  const shotCheck=await evaluate(`(() => {
    const score=[...document.querySelectorAll('.ft-nums b')].map(n=>+n.textContent);
    const markers=['home','away'].map(k=>document.querySelectorAll('.chart-'+k+'-point').length);
    const maps=[...document.querySelectorAll('.analysis-map-wrap')];
    const trials=maps.map(m=>m.querySelectorAll('.map-shot').length);
    const stats=document.querySelector('.ft-stats').innerText;
    const sheet=document.querySelector('.sheet.ft');
    return {score,markers,trials,allDefence:['线路拦截','落点争抢成功','回收误传'].every(k=>stats.includes(k)),players:document.querySelectorAll('.analysis-player').length,
      sheetOverflow:sheet.scrollWidth>sheet.clientWidth+1};
  })()`);
  await evaluate("document.querySelector('.analysis-chart').scrollIntoView({block:'center'})");
  await wait(200);
  screenshots.push(await snap('ui-revision-mobile-chart.png'));
  await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  const touchTarget=await evaluate(`(() => {
    const map=[...document.querySelectorAll('.analysis-map-wrap')].find(m=>m.querySelectorAll('.map-shot').length>1);
    if(!map)return null;
    const b=map.querySelector('button[aria-label="下一次射门"]');
    b.scrollIntoView({block:'center'});
    const r=b.getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2,index:[...document.querySelectorAll('.analysis-map-wrap')].indexOf(map),
      before:[...map.querySelectorAll('.map-shot')].findIndex(n=>n.getAttribute('aria-pressed')==='true')};
  })()`);
  if(!touchTarget)throw Error('没有可切换射门的球队');
  await wait(150);
  await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:touchTarget.x,y:touchTarget.y}]});
  await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await wait(200);
  shotCheck.after=await evaluate(`[...document.querySelectorAll('.analysis-map-wrap')[${touchTarget.index}].querySelectorAll('.map-shot')].findIndex(n=>n.getAttribute('aria-pressed')==='true')`);
  shotCheck.touchPassed=shotCheck.after===(touchTarget.before+1)%shotCheck.trials[touchTarget.index];
  screenshots.push(await snap('ui-revision-mobile-shot.png'));
  // Exercise the actual touch target, then keep the same disclosure open across shots.
  const sceneIndex=touchTarget.index;
  const sceneSelect='.analysis-map-wrap';
  async function tapScene(selector) {
    const p=await evaluate(`(async()=>{
      const root=document.querySelectorAll('${sceneSelect}')[${sceneIndex}];
      const el=root.querySelector(${JSON.stringify(selector)});
      if(!el)throw Error('missing '+${JSON.stringify(selector)});
      el.scrollIntoView({block:'center',behavior:'instant'});
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const b=el.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
      return {x,y,h:b.height,ok:el.contains(document.elementFromPoint(x,y))};
    })()`);
    if(!p.ok||p.h<39)throw Error('站位触控不可用 '+JSON.stringify(p));
    await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]});
    await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await wait(160);
  }
  const readScene=async()=>evaluate(`(() => {
    const root=document.querySelectorAll('${sceneSelect}')[${sceneIndex}];
    const scene=root.querySelector('.shot-scene');
    const sheet=document.querySelector('.sheet.ft');
    const active=root.querySelector('.map-shot[aria-pressed=true]');
    const shooter=scene.querySelector('[data-position=shot]');
    const rect=shooter?.getBoundingClientRect();
    const svg=scene.querySelector('svg')?.getBoundingClientRect();
    return {id:scene.dataset.scene,current:active.dataset.shot,open:scene.open,
      shooter:!!rect&&rect.width>0&&rect.left>=svg.left-1&&rect.right<=svg.right+1,
      keeper:!!scene.querySelector('[data-position=keeper]'),
      keeperTag:scene.querySelector('[data-marker=keeper] text')?.textContent,
      fits:sheet.scrollWidth<=sheet.clientWidth+1&&scene.scrollWidth<=scene.clientWidth+1,
      text:scene.innerText};
  })()`);
  await tapScene('.shot-scene summary');
  const sceneFirst=await readScene();
  await tapScene('button[aria-label="下一次射门"]');
  const sceneSecond=await readScene();
  await evaluate(`document.querySelectorAll('.analysis-map-wrap')[${sceneIndex}].querySelector('.shot-scene').scrollIntoView({block:'center',behavior:'instant'})`);
  await wait(180);
  screenshots.push(await snap('ui-shot-context.png'));
  await viewport(320,568);
  await wait(160);
  await evaluate(`document.querySelectorAll('.analysis-map-wrap')[${sceneIndex}].querySelector('.shot-scene').scrollIntoView({block:'center',behavior:'instant'})`);
  await wait(180);
  const sceneSmall=await readScene();
  screenshots.push(await snap('ui-shot-context-compact.png'));
  await viewport(390,844);
  await wait(180);
  await tapScene('button[aria-label="上一次射门"]');
  await tapScene('.shot-scene summary');
  const sceneClosed=await readScene();
  shotCheck.scenes={sceneFirst,sceneSecond,sceneSmall,sceneClosed};
  if([sceneFirst,sceneSecond,sceneSmall].some(row=>!row.open||!row.shooter||!row.fits||row.id!==row.current||/NaN|undefined/.test(row.text))||
     sceneFirst.id===sceneSecond.id||sceneSecond.id!==sceneSmall.id||sceneClosed.open||sceneClosed.id!==sceneFirst.id)
    throw Error('起脚站位切换异常 '+JSON.stringify(shotCheck.scenes));
  const mapTap=await evaluate(`(() => {
    const maps=[...document.querySelectorAll('.analysis-map-wrap')];
    let best=null;
    for(const [index,m] of maps.entries()){
      const svg=m.querySelector('svg');
      const nodes=[...m.querySelectorAll('.map-shot')];
      const pts=nodes.map(n=>n.querySelector('circle')).map(c=>[+c.getAttribute('cx'),+c.getAttribute('cy')]);
      const r=Math.max(3.4,13/svg.getScreenCTM().a);
      for(const [x,y] of pts) {
        const ids=pts.map(([u,v],id)=>({id,d:Math.hypot(x-u,y-v)})).filter(p=>p.d<=r).sort((a,b)=>a.d-b.d||a.id-b.id);
        if(!best || ids.length>best.ids.length)best={index,x,y,ids:ids.map(q=>q.id)};
      }
    }
    if(!best)return null;
    const svg=maps[best.index].querySelector('svg');
    svg.scrollIntoView({block:'center'});
    const target=new DOMPoint(best.x,best.y).matrixTransform(svg.getScreenCTM());
    return {...best,x:target.x,y:target.y};
  })()`);
  if(!mapTap||mapTap.ids.length<2)throw Error('此场缺少可以验证重叠选择的射门');
  const selection=[];
  for(let n=0;n<3;n++){
    await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:mapTap.x,y:mapTap.y}]});
    await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await wait(225);
    selection.push(await evaluate(`[...document.querySelectorAll('.analysis-map-wrap')[${mapTap.index}].querySelectorAll('.map-shot')].findIndex(n=>n.getAttribute('aria-pressed')==='true')`));
  }
  shotCheck.near={size:mapTap.ids.length,selection,changed:selection[0]!==selection[1]&&selection[1]!==selection[2]};
  screenshots.push(await snap('ui-revision-mobile-overlap.png'));
  shotCheck.periods=await evaluate(`(() => {
    const rows=[...document.querySelectorAll('.period-summary tbody tr')];
    const goals=[0,0],shots=[0,0];
    for(const row of rows)for(const [col,sum] of [goals,shots].entries()) {
      const cells=row.querySelectorAll('td')[col].querySelectorAll('span');
      for(const side of [0,1])sum[side]+=+cells[side].textContent;
    }
    return {rows:rows.length,goals,shots};
  })()`);
  if(shotCheck.periods.rows!==6||[0,1].some(i=>shotCheck.periods.goals[i]!==shotCheck.score[i]||shotCheck.periods.shots[i]!==shotCheck.trials[i]))
    throw Error('比赛分段与终场数据不一致');
  const reviews=await evaluate(`[...document.querySelectorAll('.review-chance')].map(el=>({id:Number(el.dataset.target),text:el.innerText}))`);
  if(reviews.length!==4)throw Error('缺少球队进攻或防守观察 '+JSON.stringify(reviews));
  for(const [index,review] of reviews.entries()){
    const p=await evaluate(`(async()=>{
      const el=document.querySelectorAll('.review-chance')[${index}];
      el.scrollIntoView({block:'center',behavior:'instant'});
      await new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)));
      const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      return {x,y,hit:document.elementFromPoint(x,y)?.closest('.review-chance')===el};
    })()`);
    if(!p.hit)throw Error('触摸位置被遮挡 '+index);
    if(index===0)screenshots.push(await snap('ui-revision-mobile-observations.png'));
    await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y}]});
    await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await waitFor(`document.activeElement?.getAttribute('data-shot')==='${review.id}'`,'选中赛后观察对应的射门');
    const check=await evaluate(`(() => {
      const selected=document.activeElement,wrap=selected.closest('.analysis-map-wrap');
      const sheet=document.querySelector('.sheet.ft');
      const r=wrap.querySelector('.shot-detail').getBoundingClientRect();
      const nav=document.querySelector('.ft-links').getBoundingClientRect();
      return {index:[...document.querySelectorAll('.analysis-map-wrap')].indexOf(wrap),
        pressed:selected.getAttribute('aria-pressed')==='true',
        detail:wrap.querySelector('.shot-detail span').innerText,
        visible:r.top>nav.bottom-1&&r.bottom<=sheet.getBoundingClientRect().bottom+1,
        fits:sheet.scrollWidth<=sheet.clientWidth+1};
    })()`);
    if(!check.pressed||!check.fits||!check.visible||check.index!==[0,1,1,0][index]||
      !check.detail.includes(review.text.match(/[0-9]+(?:[+][0-9]+)?′/)[0]))throw Error('射门定位错误 '+JSON.stringify({review,check}));
    Object.assign(review,check);
    if(index===1)screenshots.push(await snap('ui-revision-mobile-reviewed.png'));
  }
  shotCheck.reviews=reviews;
  await viewport(320,568);
  const compact=await evaluate("(() => { const e=document.querySelector('.sheet.ft'); return {outer:document.documentElement.scrollWidth>innerWidth,inner:e.scrollWidth>e.clientWidth+1};})()");
  compact.navigation=[];
  for (const section of ['走势','事件','射门','战术','评分','概览']) {
    await clickText('.ft-links button',section);
    await wait(90);
    const place=await evaluate(`(() => {
      const heading=document.querySelector('[data-section="'+${JSON.stringify(section)}+'"]');
      const y=heading.getBoundingClientRect().top;
      const nav=document.querySelector('.ft-links').getBoundingClientRect();
      const panel=document.querySelector('.sheet.ft').getBoundingClientRect();
      return {section:heading.dataset.section,top:Math.round(y),visible:y>=panel.top && y+16<=panel.bottom &&
        (y>=nav.bottom-1 || y+16<=nav.top) && nav.right<=panel.right && nav.left>=panel.left};
    })()`);
    compact.navigation.push(place);
    if(section==='评分'){
      const activityTap=async(selector)=>{
        const point=await evaluate(`(async()=>{
          const el=document.querySelector(${JSON.stringify(selector)});
          if(!el)throw Error('球员活动区域缺少控件');
          el.scrollIntoView({block:'center',behavior:'instant'});
          await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
          const b=el.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
          return {x,y,h:b.height,ok:el.contains(document.elementFromPoint(x,y))};
        })()`);
        if(!point.ok||point.h<39)throw Error('活动图控件无法触摸 '+selector+' '+JSON.stringify(point));
        await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y}]});
        await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await wait(180);
      };
      const readActivity=async()=>evaluate(`(()=>{
        const p=document.querySelector('.activity-expanded .activity');
        const row=document.querySelector('.analysis-player[aria-expanded=true]');
        const sheet=document.querySelector('.sheet.ft');
        if(!p||!row)return null;
        const pin=p.querySelector('[data-position=mean]');
        return {id:p.dataset.player,selected:row.dataset.id,phase:p.dataset.phase,half:p.dataset.half,
          width:p.clientWidth,fit:sheet.scrollWidth<=sheet.clientWidth+1&&p.scrollWidth<=p.clientWidth+1,
          samples:p.querySelector('p')?.textContent,role:p.querySelector('.activity-roles')?.textContent,
          position:pin?.getAttribute('transform'),metrics:p.querySelector('dl')?.innerText};
      })()`);
      const take=async(name)=>{
        await evaluate("document.querySelector('.activity-expanded').scrollIntoView({block:'start',behavior:'instant'})");
        await wait(180);
        const report=await evaluate(`(()=>{
          const rect=(q)=>document.querySelector(q).getBoundingClientRect();
          return {title:rect('.activity-expanded .activity-title').top,nav:rect('.ft-links').bottom,
            map:rect('.activity-expanded svg').bottom,bottom:rect('.sheet.ft').bottom};
        })()`);
        if(report.title<report.nav-1 || report.map>report.bottom+1)throw Error('姓名或站位图被遮挡 '+JSON.stringify(report));
        screenshots.push(await snap(name));
      };
      await activityTap('.analysis-player-list button.analysis-player:first-child');
      const attack=await readActivity();
      if(!attack?.fit||attack.selected!==attack.id||!attack.position||!attack.metrics?.includes('对方禁区')||!attack.role)
        throw Error('进攻活动图异常 '+JSON.stringify(attack));
      await take('ui-activity-attack.png');
      await activityTap('.activity-expanded [aria-label="按控球方查看"] button:last-child');
      const defence=await readActivity();
      if(!defence?.fit||defence.phase!=='defence'||!defence.metrics?.includes('盯人')||!defence.position||defence.position===attack.position)
        throw Error('防守活动图异常 '+JSON.stringify(defence));
      await activityTap('.activity-expanded [aria-label="选择半场"] button:nth-child(2)');
      const first=await readActivity();
      await activityTap('.activity-expanded [aria-label="选择半场"] button:nth-child(3)');
      const second=await readActivity();
      if(first?.half!=='1'||second?.half!=='2'||!first.fit||!second.fit||first.id!==second.id)
        throw Error('活动图半场切换失败');
      const total=(x)=>parseInt(x.samples,10)||0;
      if(total(first)+total(second)!==total(defence))throw Error('上下半场站位总数不匹配');
      await take('ui-activity-defence.png');
      await activityTap('.analysis-player-list button.analysis-player:nth-child(2)');
      const other=await readActivity();
      if(!other?.fit||other.selected!==other.id||other.id===attack.id||other.phase!=='attack'||other.half!=='0')
        throw Error('活动图换人后状态错误 '+JSON.stringify(other));
      await activityTap('.analysis-player-list button.analysis-player[aria-expanded=true]');
      if(await readActivity())throw Error('活动图未收起');
      compact.activity={attack,defence,first,second,other};
    }
    if(section==='战术'){
      screenshots.push(await snap('ui-revision-small-adjustments.png'));
      const comparison=await evaluate(`(() => {
        const el=document.querySelector('.process-comparison');
        if(!el)return null;
        el.querySelector('summary').click();
        el.querySelector('table').scrollIntoView({block:'center'});
        return {count:el.querySelectorAll('tbody tr').length,over:el.scrollWidth>el.clientWidth+2,content:el.innerText};
      })()`);
      if(!comparison||comparison.count!==12||!['套边接球','倒三角传球','反击射门'].every(label=>comparison.content.includes(label))||comparison.over||/NaN|Infinity|undefined/.test(comparison.content))throw Error('赛后对比失效 '+JSON.stringify(comparison));
      const header=await evaluate(`(() => {
        const root=document.querySelector('.sheet.ft');
        const nav=root.querySelector('.ft-links');
        const table=root.querySelector('.process-comparison[open] table');
        const heading=table.querySelector('thead th:last-child');
        root.scrollTop+=table.getBoundingClientRect().top-nav.getBoundingClientRect().bottom+90;
        const h=heading.getBoundingClientRect(),n=nav.getBoundingClientRect();
        const hit=document.elementFromPoint(h.left+h.width/2,h.top+h.height/2);
        return {top:h.top,bottom:h.bottom,navEnd:n.bottom,visible:h.top>=n.bottom-1 &&
          h.bottom<=root.getBoundingClientRect().bottom && heading.contains(hit) &&
          table.getBoundingClientRect().top<n.bottom-50};
      })()`);
      comparison.headerVisible=header.visible;
      if(!header.visible)throw Error('滚动中调整前后列名被遮挡 '+JSON.stringify(header));
      await snap('ui-small-process-scrolled.png');
      await evaluate("document.querySelector('.process-comparison[open] table').scrollIntoView({block:'center'})");
      manual.process=comparison;
      manual.feedback=liveFeedback;
      screenshots.push(await snap('ui-small-process.png'));
    }
  }
  compact.timeline=await evaluate(`(() => {
    const rows=[...document.querySelectorAll('.key-event')];
    const tail=rows.find(e=>e.querySelector('time').innerText.includes('+'))||rows.at(-1);
    tail?.scrollIntoView({block:'center'});
    return {rows:rows.length,collisions:rows.filter(e=>{
      const t=e.querySelector('time'),r=t.getBoundingClientRect();
      return t.scrollWidth>t.clientWidth+1||r.right>=e.getBoundingClientRect().left+parseFloat(getComputedStyle(e,'::before').left);
    }).length};
  })()`);
  screenshots.push(await snap('ui-revision-small-timeline.png'));
  manual.logged=await evaluate("[...document.querySelectorAll('.analysis-adjustment')].some(n=>n.innerText.includes('心态 均衡→进攻'))");
  await viewport(390,844);
  await evaluate("(() => { const e=document.querySelector('.sheet.ft'); e.scrollTop=e.scrollHeight; return true })()");
  await wait(250);
  const fullBottom = await evaluate(`(() => {const e=document.querySelector('.sheet.ft'); return {scrollTop:e?.scrollTop,scrollHeight:e?.scrollHeight,tail:e?.innerText.slice(-220)}})()`);
  screenshots.push(await snap('ui-revision-mobile-fulltime-bottom.png'));
  await viewport(844, 390);
  const landscapeFull = await evaluate(`(() => {const e=document.querySelector('.sheet.ft'); return {viewport:[innerWidth,innerHeight],sheet:[e?.clientWidth,e?.clientHeight],overflow:document.documentElement.scrollWidth>innerWidth}})()`);
  screenshots.push(await snap('ui-revision-landscape-fulltime.png'));

  const injuryCase=JSON.parse(readFileSync(process.env.FM_INJURY_CASES??'docs/validation/browser-injury-cases.json','utf8'))
    .find(row=>row.t>12&&row.t<70*60&&!row.goalBefore);
  if(!injuryCase)throw Error('缺少默认阵容的伤退样本，请重新运行 probe-browser-injury');
  const injurySeed=injuryCase.seed;
  await viewport(390,844);
  await clickText('.ft-actions button','重选球队');
  await waitFor("!!document.querySelector('.setup-foot .primary')",'返回选队');
  await clickText('.setup-foot button','下一步：阵型与首发');
  await waitFor("!!document.querySelector('.prep')",'重新载入阵型');
  await clickText('.prep-actions button','下一步：确认开赛');
  await waitFor("!!document.querySelector('.ready')",'准备伤退场景');
  await evaluate(`(() => {
    const button=[...document.querySelectorAll('.prep-actions button')].find(x=>x.textContent.trim()==='开球');
    const random=Math.random;
    try { Math.random=()=>(${injurySeed}+.25)/0x7fffffff;button.click(); } finally { Math.random=random; }
    return true;
  })()`);
  await waitFor("!!document.querySelector('.sb')",'伤退测试开球');
  await clickText('.watch-btn','仅进球');
  const untilInjury=Date.now()+55000;
  while(Date.now()<untilInjury) {
    if(await evaluate("!!document.querySelector('.injury-alert')&&!document.querySelector('.replay-sheet')"))break;
    if(await evaluate("!!document.querySelector('.sheet.ft')"))throw Error('未出现指定的伤退场景');
    if(await evaluate("!!document.querySelector('.replay-sheet')"))await clickText('.replay-foot button','跳过回放');
    await wait(60);
  }
  const injuryShown=await evaluate("document.querySelector('.sb-time').innerText");
  await clickText('.injury-alert','暂停并补位');
  await waitFor("!!document.querySelector('.injury-choices button')",'手动补位名单');
  await evaluate("document.querySelector('.injury-choices button').scrollIntoView({block:'center',behavior:'instant'})");
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  await wait(250);
  screenshots.push(await snap('ui-revision-mobile-injury.png'));
  const injury=await evaluate(`(() => {
    const candidates=[...document.querySelectorAll('.injury-choices button')];
    const section=document.querySelector('.injury-slot');
    const chosen=candidates[0];
    const r=chosen.getBoundingClientRect();
    return {name:section.querySelector('b').textContent,count:candidates.length,chosen:chosen.querySelector('span').textContent,
      before:+document.querySelector('.sub-bar b').textContent,clock:document.querySelector('.sb-time').innerText,
      players:document.querySelector('.players h3.sec').textContent,
      paused:document.querySelector('.sb .seg-btn.on')?.innerText==='暂停',
      hit:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===chosen,
      x:r.x+r.width/2,y:r.y+r.height/2};
  })()`);
  const touched=await evaluate(`document.elementFromPoint(${injury.x},${injury.y})?.closest('.injury-choices button')?.querySelector('span')?.textContent`);
  if(touched!==injury.chosen)throw Error('候选列表移动 '+touched+' / '+injury.chosen);
  await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:injury.x,y:injury.y}]});
  await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await waitFor("!document.querySelector('.injury-list')&&!document.querySelector('.injury-alert')",'完成补位');
  injury.after=await evaluate(`(() => {
    const names=[...document.querySelectorAll('.players .plist')[0].querySelectorAll('.pname')].map(p=>p.textContent);
    return {used:+document.querySelector('.sub-bar b').textContent,
      clock:document.querySelector('.sb-time').innerText,players:names.length,
      incoming:names.at(-1),inLineup:names.includes(${JSON.stringify(injury.chosen.split(' · ').slice(1).join(' · '))}),overflow:document.documentElement.scrollWidth>innerWidth+1};
  })()`);
  injury.firstShown=injuryShown;
  injury.seed=injurySeed;
  // Roster-position updates can change which player is injured and when. The
  // invariant is that the injury alert is actionable before full time and the
  // clock stays frozen while the replacement chooser is open.
  if(injury.clock!==injuryShown)throw Error('伤退提示期间比赛时钟仍在推进 '+injuryShown+' → '+injury.clock);
  if(!injury.paused||!injury.hit||!injury.players.includes('10')||injury.after.players!==11||!injury.after.inLineup||
     injury.after.used!==injury.before+1||injury.clock!==injury.after.clock||injury.after.overflow)
    throw Error('伤退补位界面异常 '+JSON.stringify(injury));
  screenshots.push(await snap('ui-revision-mobile-replaced.png'));
  await clickText('.sb .seg-btn','继续');
  await waitFor("document.querySelector('.sb-time').innerText!=="+JSON.stringify(injury.clock),'伤退后继续');
  injury.resumed=await evaluate("document.querySelector('.watch-btn.on')?.innerText");
  if(injury.resumed!=='仅进球')throw Error('换人改变观看模式');
  const report = { origin, browser, aerial, matchSeed,manual,injury,viewportPortrait: setup.viewport, setup, matchPortrait, matchLandscape,
    modeChecks, retained, replay, shotCheck, compact, pauseResumePassed: pauseCheck, fullTop, fullBottom, landscapeFull, consoleErrors: errors, screenshots };
  writeFileSync(join(outputDir,'browser-revision-check.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  if (!retained || !replay.cameraChecked || !replay.width || !shotCheck.touchPassed || !shotCheck.near.changed || !shotCheck.allDefence ||
      Math.abs(replay.scrub.fraction-.62)>.09 || replay.still!==replay.scrub.readout || replay.clock!==replay.scrub.clock ||
      !replay.landscape.fits || !replay.small.fits || compact.timeline.collisions || !manual.logged || !manual.frozen ||
      compact.navigation.some(p=>!p.visible) ||
      manual.after!==manual.prev+1 ||
      shotCheck.score.some((v,i)=>v!==shotCheck.markers[i]) || shotCheck.players<22 || shotCheck.sheetOverflow ||
      compact.inner || compact.outer || fullBottom.scrollTop+fullTop.scroll[2]<fullBottom.scrollHeight-2 ||
      errors.length || modeChecks.some((m) => !m.active) || !pauseCheck || matchPortrait.overflow || matchLandscape.overflow || fullTop.overflow || landscapeFull.overflow) process.exitCode = 1;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await closeTestBrowser(child,ws,closeBrowser,profile);
}
