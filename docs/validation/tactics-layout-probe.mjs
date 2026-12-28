import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const origin=process.env.FM_PREVIEW_URL??'http://127.0.0.1:4173';
const browser=process.env.CHROME_PATH??'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const profile=mkdtempSync(join(tmpdir(),'fm-tactics-layout-'));
const child=spawn(browser,['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',
  '--disable-background-networking','--remote-debugging-port=0',`--user-data-dir=${profile}`,origin],
  {stdio:'ignore',windowsHide:true});
let ws;
try {
  const portPath=join(profile,'DevToolsActivePort'),deadline=Date.now()+60000;
  while(!existsSync(portPath)&&Date.now()<deadline){
    if(child.exitCode!==null||child.signalCode!==null)throw Error('Chrome exited before DevTools started');
    await new Promise(r=>setTimeout(r,100));
  }
  if(!existsSync(portPath))throw Error('Chrome DevTools did not start');
  const port=Number(readFileSync(portPath,'utf8').split(/\r?\n/)[0]);
  let target;
  for(let i=0;i<100;i++){
    const rows=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    target=rows.find(row=>row.type==='page'&&row.url.startsWith(origin));
    if(target)break;
    await new Promise(r=>setTimeout(r,100));
  }
  if(!target)throw Error('Preview page did not open');
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
  const waiting=new Map();let seq=0;
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&waiting.has(m.id)){const {resolve,reject}=waiting.get(m.id);waiting.delete(m.id);m.error?reject(Error(m.error.message)):resolve(m.result)}});
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;waiting.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const evaluate=async expression=>{
    const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.text);
    return r.result?.value;
  };
  const waitFor=async(expression,label)=>{for(let i=0;i<400;i++){if(await evaluate(expression))return;await sleep(100)}throw Error('Timed out waiting for '+label)};
  const click=async(selector,label)=>{
    const result=await evaluate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(x=>x.textContent.trim().includes(${JSON.stringify(label)}));if(!e||e.disabled)return false;e.click();return true})()`);
    if(!result)throw Error('Cannot click '+label);
  };
  await cdp('Page.enable');await cdp('Runtime.enable');await cdp('Page.navigate',{url:origin});
  await waitFor("document.readyState==='complete'&&!!document.querySelector('.setup')",'setup');
  await waitFor("!document.querySelector('.setup-foot .primary')?.disabled",'loaded squads');
  await click('button','下一步：阵型与首发');
  await waitFor("!!document.querySelector('.prep')",'lineup');
  await click('.prep-actions button','下一步：确认开赛');await waitFor("!!document.querySelector('.ready')",'kickoff confirmation');
  await click('.prep-actions button','开球');await waitFor("!!document.querySelector('.sb')",'match');
  await click('.seg-btn','暂停');await click('.tab','战术');
  const viewports=[];
  for(const [width,height] of [[390,844],[568,320],[667,375],[844,390],[932,430]]){
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await sleep(150);
    const check=await evaluate(`(()=>{
      const panel=document.querySelector('.side .panel'),tab=document.querySelector('.tabs .tab.on');
      panel.scrollTop=0;
      const visible=(el)=>{if(!el)return false;const p=panel.getBoundingClientRect(),r=el.getBoundingClientRect();return r.top>=p.top-1&&r.bottom<=p.bottom+1&&!!document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('button,input,select')?.isSameNode(el)};
      const tabRect=tab?.getBoundingClientRect();
      const tabVisible=!!tab&&tabRect.top>=0&&tabRect.bottom<=innerHeight&&document.elementFromPoint(tabRect.left+tabRect.width/2,tabRect.top+tabRect.height/2)?.closest('button')?.isSameNode(tab);
      const forms=[...panel.querySelectorAll('.tactics .forms')].map(group=>{
        group.scrollIntoView({block:'start'});
        return [...group.querySelectorAll('.form')].map(el=>{
          const range=document.createRange();range.selectNodeContents(el);
          return {label:el.innerText.trim(),lines:new Set([...range.getClientRects()].map(r=>Math.round(r.top))).size,width:Math.round(el.getBoundingClientRect().width),height:Math.round(el.getBoundingClientRect().height),visible:visible(el)};
        });
      });
      const horizontal=panel.scrollWidth-panel.clientWidth;
      panel.scrollTop=panel.scrollHeight;
      const last=[...panel.querySelectorAll('button,input,select')].filter(el=>el.getBoundingClientRect().height>0).at(-1);
      const bottom=visible(last);
      panel.scrollTop=0;
      return {viewport:[innerWidth,innerHeight],panel:[panel.clientWidth,panel.clientHeight],tabVisible,horizontal,bottom,forms};
    })()`);
    viewports.push(check);
  }
  console.log(JSON.stringify(viewports,null,2));
  const bad=viewports.filter(v=>!v.tabVisible||v.horizontal>1||!v.bottom||v.forms.flat().some(f=>f.lines!==1||f.width<44||f.height<38||!f.visible));
  if(bad.length)throw Error('Tactical controls are inaccessible or labels wrap at tested viewport(s) '+JSON.stringify(bad.map(v=>v.viewport)));
} finally {
  try{if(ws?.readyState===WebSocket.OPEN){ws.send(JSON.stringify({id:999999,method:'Browser.close'}));await new Promise(r=>setTimeout(r,200));}}catch{}
  if(child.exitCode===null&&child.signalCode===null)child.kill();
  try{rmSync(profile,{recursive:true,force:true})}catch{}
}
