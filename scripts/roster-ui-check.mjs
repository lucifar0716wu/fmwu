import {closeTestBrowser} from './lib/browser-close.mjs';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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

const origin = process.env.FM_ROLE_UI_URL || 'http://127.0.0.1:5173';
const profile = mkdtempSync(join(tmpdir(), 'fm-roster-ui-'));
const outputDir=process.env.FM_BROWSER_OUTPUT||'docs/validation';
mkdirSync(outputDir, { recursive: true });
const child = spawn(browser, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--remote-debugging-port=0', `--user-data-dir=${profile}`, origin,
], { stdio: 'ignore', windowsHide: true });
let ws;
let closeBrowser = async () => {};
const errors = [];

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
  if (!target) throw new Error('Edge 没有打开本地比赛页面');

  ws = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let id = 0;
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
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
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await cdp('Page.navigate', { url: origin });
  await waitFor(`document.readyState==='complete' && !!document.querySelector('.setup')`, '开场选队页面');
  await waitFor(`!document.querySelector('.setup-foot .primary')?.disabled`, '赛前球队数据载入');
  const sources=await evaluate(`(() => {
    const notes=document.querySelector('.squad-sources');
    if(!notes)return null;
    notes.open=true;
    return {text:notes.innerText,count:notes.querySelectorAll('b').length,over:document.documentElement.scrollWidth>innerWidth};
  })()`);
  if(!sources||sources.count!==2||sources.over||!/能力资料 \d{4}-\d{2}-\d{2}/.test(sources.text)||!sources.text.includes('已核对'))throw Error('选队资料说明 '+JSON.stringify(sources));
  await evaluate("document.querySelector('.squad-sources').open=false");
  const next = await evaluate(`(() => {
    const button=[...document.querySelectorAll('button')].find(e=>e.textContent.includes('下一步：阵型与首发'));
    if(!button||button.disabled)return false;button.click();return true;
  })()`);
  if (!next) throw new Error('赛前阵型按钮不可用');
  await waitFor(`!!document.querySelector('.prep') && document.querySelectorAll('.role-row select').length>=11`, '赛前角色列表');

  await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  const tap=async selector=>{
    await waitFor('!!document.querySelector('+JSON.stringify(selector)+')',selector);
    const [x,y]=await evaluate('(()=>{const b=document.querySelector('+JSON.stringify(selector)+');b.scrollIntoView({block:"center",behavior:"instant"});const r=b.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height/2;return b.contains(document.elementFromPoint(x,y))?[x,y]:[-1,-1]})()');
    if(x<0||y<0)throw Error('触控目标被遮挡 '+selector);
    await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await new Promise(r=>setTimeout(r,130));
  };
  const view=async(width,height)=>cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
  const shot=async name=>{
    const image=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    writeFileSync(join(outputDir,name+'.png'),Buffer.from(image.data,'base64'));
  };
  const layout=async()=>evaluate('(()=>{const q=document.querySelector(".roster-list"),el=document.querySelector(".roster-sheet"),s=el.getBoundingClientRect();return {width:innerWidth,height:innerHeight,visible:q.clientHeight,full:q.scrollHeight,overflows:document.documentElement.scrollWidth>innerWidth+1||el.scrollWidth>el.clientWidth+1||q.scrollWidth>q.clientWidth+1||s.top<-.5||s.bottom>innerHeight+1,count:q.querySelectorAll(".roster-row").length}})()');
  const report={origin,layouts:[],errors};
  await tap('.squad-open');
  await waitFor('document.querySelectorAll(".roster-row").length>18','大名单');
  for (const [w,h] of [[390,844],[844,390],[320,568]]){
    await view(w,h);
    await new Promise(resolve=>setTimeout(resolve,220));
    const box=await layout();
    if(box.visible<105||box.overflows)throw Error('列表不可用 '+JSON.stringify(box));
    report.layouts.push(box);
    await shot('roster-'+w+'x'+h);
    await evaluate('document.querySelector(".roster-list").scrollTop=9999');
    await waitFor('(()=>{const q=document.querySelector(".roster-list");return q.scrollTop+q.clientHeight>=q.scrollHeight-2})()','名单滚动到底');
    await evaluate('document.querySelector(".roster-list").scrollTop=0');
  }
  await tap('.roster-filter button:last-child');
  await tap('.roster-profile');
  await tap('.player-evidence summary');
  await waitFor("!!document.querySelector('.player-evidence[open]')",'展开球员资料');
  report.source=await evaluate('document.querySelector(".player-evidence").innerText');
  if(!/联赛名单/.test(report.source))throw Error('球员缺少核对说明');
  report.squadSources=sources;
  console.log('资料',report.source);
  await shot('roster-evidence');
  if(!/身体(属性|指标)/.test(report.source) || !/场样本|出场样本未知|位置估算/.test(report.source) || !/五维资料|位置估算|FC27卡面/.test(report.source) || !report.source.includes('估算'))throw Error('缺少能力来源 '+report.source);
  await tap('.sheet-x');
  await waitFor('!document.querySelector(".player-evidence")','关闭资料');
  const row=await evaluate('(()=>{const rows=[...document.querySelectorAll(".roster-row.reserves")];const i=rows.findIndex(e=>!e.innerText.includes("门将"));return {i,name:rows[i]?.querySelector("b").innerText}})()');
  if(!row.name)throw Error('没有外场候选');
  await tap('.roster-row:nth-child('+(row.i+1)+') .roster-pick');
  await waitFor('!!document.querySelector(".roster-choice")','选择首发');
  report.options=await evaluate('document.querySelectorAll(".roster-row.players").length');
  if(report.options!==10)throw Error('应只允许替换十名外场首发');
  await shot('roster-choose');
  const out=await evaluate('document.querySelector(".roster-row.players .roster-profile b").innerText');
  await tap('.roster-row.players .roster-pick');
  await waitFor('!document.querySelector(".roster-choice")','替换完成');
  report.name=row.name;report.out=out;
  report.after=await evaluate('Array.from(document.querySelectorAll(".roster-row.players b")).map(e=>e.innerText)');
  if(!report.after.includes(row.name)||report.after.includes(out)||new Set(report.after).size!==11)throw Error('首发名单异常');
  await tap('.roster-search input');
  await cdp('Input.insertText',{text:row.name});
  await waitFor('document.querySelectorAll(".roster-row").length===1','球员搜索');
  await shot('roster-search');
  await tap('.roster-sheet header button');
  await waitFor('!document.querySelector(".roster-sheet")','关闭名单');
  await view(390,844);
  await evaluate('Array.from(document.querySelectorAll(".prep-actions button")).find(e=>e.innerText.includes("确认开赛")).click()');
  await waitFor('!!document.querySelector(".ready")','确认开赛');
  report.ready=await evaluate('document.querySelector(".ready").innerText.includes('+JSON.stringify(row.name)+')');
  if(!report.ready)throw Error('确认阵容没有保留手选首发');
  // Use the public team picker and read the selected squad's source data
  // for expected counts. An unverified position must stay selectable.
  await cdp('Page.navigate', {url:origin});
  await waitFor("!!document.querySelector('.setup-foot .primary:not(:disabled)')",'返回选队');
  await evaluate(`[...document.querySelectorAll('.picker .league-tab')].find(b=>b.textContent==='西甲').click()`);
  await waitFor(`[...document.querySelectorAll('.picker:first-of-type .team,.picker .team')].some(b=>b.textContent.includes('皇家马德里'))`,'西甲球队');
  await evaluate(`[...document.querySelector('.picker').querySelectorAll('.team')].find(b=>b.textContent.includes('皇家马德里')).click()`);
  await waitFor(`document.querySelector('.picker-name')?.textContent==='皇家马德里'`,'主队切换');
  const reference=await evaluate(`(async()=>{
    const data=await (await fetch('./data/radar.json')).json();
    const list=[...data.players,...(data.leagueSupplement?.players??[])].filter(p=>p.team==='Real Madrid');
    const pending=data.rosterReview.teams['Real Madrid'].pending;
    return {'待核':list.filter(p=>pending.includes(p.id)).map(p=>p.name).sort(),
      '估算':list.filter(p=>p.source==='estimated'||p.source==='league-estimate').map(p=>p.name).sort(),
      '补录':list.filter(p=>p.source==='league-estimate').map(p=>p.name).sort()};
  })()`);
  await tap('.setup-foot .primary');
  await tap('.squad-open');
  await view(320,568);
  await waitFor('document.querySelectorAll(".roster-row").length>18','皇马名单载入');
  report.labels={};
  for(const word of Object.keys(reference)){
    await tap('.roster-search input');
    await cdp('Input.insertText',{text:word});
    await waitFor('document.querySelectorAll(".roster-row").length==='+reference[word].length,word+'结果数');
    const found=await evaluate(`[...document.querySelectorAll('.roster-row')].map(e=>[e.querySelector('b').innerText,e.querySelector('.roster-note')?.innerText,!!e.querySelector('.roster-pick:disabled')])`);
    if(JSON.stringify(found.map(r=>r[0]).sort())!==JSON.stringify(reference[word])||found.some(r=>!r[1]?.includes(word)||r[2])) throw Error('名单筛选错误 '+JSON.stringify({word,found,reference}));
    report.labels[word]=found;
    if(word==='补录'){
      if(!found.length)throw Error('没有读到联赛补录名单');
      await tap('.roster-profile');
      await tap('.player-evidence summary');
      await waitFor("document.querySelector('.player-evidence')?.innerText.includes('中位数')",'补录位置估算说明');
      const meta=await evaluate(`(() => {
        const el=document.querySelector('.player-evidence');
        el.scrollIntoView({block:'center',behavior:'instant'});
        return {text:el.innerText,fit:el.scrollWidth<=el.clientWidth+1};
      })()`);
      if(!meta.fit||!meta.text.includes('暂无个人能力'))throw Error('补录能力来源显示错误 '+JSON.stringify(meta));
      report.supplement=meta;
      await shot('roster-supplement');
      await tap('.sheet-x');
      await waitFor('!document.querySelector(".player-evidence")','关闭资料');
    }
    if((await layout()).overflows)throw Error('名单标签溢出');
    if(word==='待核'&&found.length){
      await shot('roster-flags');
      await tap('.roster-profile');
      await tap('.player-evidence summary');
      await waitFor("document.querySelector('.player-evidence')?.innerText.includes('暂未核实')",'名单状态和个人资料一致');
      await tap('.sheet-x');
      await waitFor('!document.querySelector(".player-evidence")','关闭资料');
    }
    await evaluate(`(()=>{const el=document.querySelector('.roster-search input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'');el.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await waitFor('document.querySelectorAll(".roster-row").length>18','清除筛选');
  }
  await tap('.roster-search input');
  await cdp('Input.insertText',{text:'补录'});
  await waitFor('document.querySelectorAll(".roster-row").length==='+reference['补录'].length,'补录筛选');
  const player=await evaluate(`(() => {
    const rows=[...document.querySelectorAll('.roster-row')];
    const i=rows.findIndex(r=>!r.innerText.includes('门将'));
    return {i,name:rows[i].querySelector('b').innerText};
  })()`);
  await tap('.roster-row:nth-child('+(player.i+1)+') .roster-pick');
  await tap('.roster-row.players .roster-pick');
  await waitFor('!document.querySelector(".roster-choice")','补录球员入选');
  const included=await evaluate(`[...document.querySelectorAll('.roster-row.players')].find(r=>r.querySelector('b').innerText===${JSON.stringify(player.name)})?.innerText`);
  if(!included?.includes('联赛补录'))throw Error('手选球员未入选');
  report.newStarter=player.name;
  await tap('.roster-sheet header button');
  await view(390,844);
  await evaluate('Array.from(document.querySelectorAll(".prep-actions button")).find(e=>e.innerText.includes("确认开赛")).click()');
  await waitFor('document.querySelector(".ready")?.innerText.includes('+JSON.stringify(player.name)+')','补录选人保留');
  await shot('roster-supplement-ready');
  if(errors.length)throw Error(errors.join('|'));
  writeFileSync(join(outputDir,'roster-ui-check.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
} finally {
  await closeTestBrowser(child,ws,closeBrowser,profile);
}
