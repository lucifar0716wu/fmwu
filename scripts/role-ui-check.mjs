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
const profile = mkdtempSync(join(tmpdir(), 'fm-role-ui-'));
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
  const next = await evaluate(`(() => {
    const button=[...document.querySelectorAll('button')].find(e=>e.textContent.includes('下一步：阵型与首发'));
    if(!button||button.disabled)return false;button.click();return true;
  })()`);
  if (!next) throw new Error('赛前阵型按钮不可用');
  await waitFor(`!!document.querySelector('.prep') && document.querySelectorAll('.role-row select').length>=11`, '赛前角色列表');

  const before = await evaluate(`(() => {
    const selects=[...document.querySelectorAll('.role-row select:not(.duty-select)')];
    const has=(name)=>selects.some(s=>[...s.options].some(o=>o.textContent.trim()===name));
    return {selects:selects.length,hasIWB:has('内收边后卫'),hasWCB:has('宽中卫')};
  })()`);
  if (!before.hasIWB || !before.hasWCB) throw new Error(`角色下拉缺项：${JSON.stringify(before)}`);

  const changed = await evaluate(`(() => {
    const labels=['内收边后卫','宽中卫'];
    return labels.map(label=>{
      const select=[...document.querySelectorAll('.role-row select:not(.duty-select)')]
        .find(s=>[...s.options].some(o=>o.textContent.trim()===label));
      const option=[...select.options].find(o=>o.textContent.trim()===label);
      const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;
      setter.call(select,option.value);select.dispatchEvent(new Event('change',{bubbles:true}));
      return {label,selected:select.value,options:[...select.options].map(o=>o.textContent.trim())};
    });
  })()`);
  if (changed.some((row) => !row.selected || !row.options.includes(row.label))) {
    throw new Error(`选择角色失败：${JSON.stringify(changed)}`);
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
  const after = await evaluate(`([...document.querySelectorAll('.role-row select:not(.duty-select)')]
    .filter(s=>s.value==='IWB'||s.value==='WCB').map(s=>s.value))`);
  if (!after.includes('IWB') || !after.includes('WCB')) throw new Error(`React 状态未保留角色选择：${JSON.stringify(after)}`);

  await evaluate(`(() => {const button=[...document.querySelectorAll('.prep-card .forms')[0].querySelectorAll('.form')].find(b=>b.textContent.trim()==='3-5-2');if(!button)throw new Error('3-5-2 formation button missing');button.click()})()`);
  await waitFor(`document.querySelector('.prep-formation-tag')?.textContent.trim()==='3-5-2'`, '3-5-2 pre-match formation');
  const duties = [];
  for(const [role,duty,expected] of [['WB','support','收向后点'],['WB','attack','站得更高'],['IF','attack','留在中场接应']]){
    await evaluate(`(() => {
      const row=[...document.querySelectorAll('.role-row')].find(row=>
        row.querySelector('.role-select:not(.duty-select) option[value=WB]')&&
        row.querySelector('.role-select:not(.duty-select) option[value=IF]'));
      const update=(selector,value)=>{
        const input=row.querySelector(selector);
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(input,value);
        input.dispatchEvent(new Event('change',{bubbles:true}));
      };
      update('.role-select:not(.duty-select)',${JSON.stringify(role)});
      update('.duty-select',${JSON.stringify(duty)});
    })()`);
    await waitFor(`[...document.querySelectorAll('.role-row')].some(r=>r.querySelector('option[value=WB]')&&r.querySelector('option[value=IF]')&&r.querySelector('.role-select').value==='${role}'&&r.querySelector('.duty-select').value==='${duty}')`, '翼卫职责更新');
    await evaluate(`[...document.querySelectorAll('.role-row')].find(r=>r.querySelector('option[value=WB]')&&r.querySelector('option[value=IF]')).querySelector('.pinfo').click()`);
    await waitFor(`document.querySelector('.fit-recovery')?.innerText.includes('${expected}')`,'翼卫回防说明');
    const detail=await evaluate(`(() => {
      const panel=document.querySelector('.fit-panel');
      panel.scrollIntoView({block:'center'});
      const text=panel.querySelector('.fit-recovery');
      const box=text.getBoundingClientRect();
      return {text:text.innerText,visible:box.top>=0&&box.bottom<=innerHeight&&box.left>=0&&box.right<=innerWidth,overflow:panel.scrollWidth>panel.clientWidth+1};
    })()`);
    if (!detail.visible||detail.overflow) throw Error('翼卫职责说明显示不完整 '+JSON.stringify(detail));
    duties.push({role,duty,...detail});
    if(role==='WB'&&duty==='support'){
      const screen=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      writeFileSync(join(outputDir,'role-wing-recovery.png'),Buffer.from(screen.data,'base64'));
    }
    await evaluate("document.querySelector('.sheet .sheet-x').click()");
    await waitFor("!document.querySelector('.fit-panel')", '返回翼卫设置');
  }
  const wingbackSelection = await evaluate(`(() => {
    const row=[...document.querySelectorAll('.role-row')].find(item=>[...item.querySelector('.role-select:not(.duty-select)').options]
      .some(option=>option.textContent.trim()==='翼卫'));
    if(!row)throw new Error('no selectable wingback role row');
    const selector=row.querySelector('.role-select:not(.duty-select)');
    const roleOption=[...selector.options].find(option=>option.textContent.trim()==='内切边锋');
    const duty=row.querySelector('.duty-select');
    const attackOption=[...duty.options].find(option=>option.textContent.trim()==='进攻');
    const setValue=(select,option)=>{const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set;setter.call(select,option.value);select.dispatchEvent(new Event('change',{bubbles:true}))};
    if(!roleOption||!attackOption)throw new Error('IF attack choice missing from WB row');
    setValue(selector,roleOption);setValue(duty,attackOption);
    return selector.getAttribute('aria-label');
  })()`);
  await evaluate(`(() => {const button=[...document.querySelectorAll('.prep-card .forms')[0].querySelectorAll('.form')].find(b=>b.textContent.trim()==='4-2-3-1');if(!button)throw new Error('4-2-3-1 formation button missing');button.click()})()`);
  await waitFor(`document.querySelector('.prep-formation-tag')?.textContent.trim()==='4-2-3-1'`, '4-2-3-1 pre-match formation');
  const preFormationRetention = await evaluate(`(() => {
    const playerLabel=${JSON.stringify(wingbackSelection)};
    const mapped=[...document.querySelectorAll('.role-row select:not(.duty-select)')]
      .find(select=>select.getAttribute('aria-label')===playerLabel);
    return {playerLabel,sourceFormation:'3-5-2',targetFormation:'4-2-3-1',mappedRole:mapped?.value||null,
      targetSupportsIf:!!mapped&&[...mapped.options].some(option=>option.value==='IF'),
      ok:!!mapped&&mapped.value==='IF'&&mapped.parentElement.querySelector('.duty-select')?.value==='attack'};
  })()`);
  if (!preFormationRetention.ok) throw new Error(`赛前换阵丢失兼容角色：${JSON.stringify(preFormationRetention)}`);

  await evaluate(`document.querySelector('.role-row select:not(.duty-select)')?.scrollIntoView({block:'center'})`);
  const png = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(outputDir,'role-ui-check.png'), Buffer.from(png.data, 'base64'));

  const fit = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('.role-row')];
    const row = rows.find(r=>r.querySelector('.role-select').value==='IF');
    const list = Number(row.querySelector('.fit-number').innerText.split(' ')[1]);
    row.querySelector('.pinfo').click();
    return {count:rows.filter(r=>r.querySelector('.fit-number')).length, list};
  })()`);
  await waitFor("!!document.querySelector('.fit-panel .chosen')", '赛前适配依据');
  const detail = await evaluate(`(() => {
    const sheet = document.querySelector('.sheet');
    const row = sheet.querySelector('.fit-line.chosen');
    return {header:row.innerText, value:Number(row.querySelector('b').textContent),
      keys:sheet.querySelectorAll('.fit-keys span').length, overflow:sheet.scrollWidth>sheet.clientWidth+1};
  })()`);
  if(fit.count!==11 || !detail.header.includes('内切边锋') || detail.keys!==3 || detail.value!==fit.list || detail.overflow)
    throw Error('角色适配与详情不一致 '+JSON.stringify({fit,detail}));
  const fitPng = await cdp('Page.captureScreenshot', {format:'png',captureBeyondViewport:false});
  writeFileSync(join(outputDir,'role-fit-detail.png'),Buffer.from(fitPng.data,'base64'));
  await evaluate("document.querySelector('.sheet .sheet-x').click()");
  await waitFor("!document.querySelector('.fit-panel')", '返回阵容');
  const readyButton = await evaluate(`(() => {
    const button=[...document.querySelectorAll('.prep-actions button')].find(e=>e.textContent.includes('下一步：确认开赛'));
    if(!button||button.disabled)return false;button.click();return true;
  })()`);
  if (!readyButton) throw new Error('赛前确认按钮不可用');
  await waitFor(`!!document.querySelector('.ready')`, '开赛确认页');
  await evaluate(`(() => {
    const button=[...document.querySelectorAll('.prep-actions button')].find(e=>e.textContent.trim()==='开球');
    const random=Math.random;try{Math.random=()=>${20261224}/0x7fffffff;button.click()}finally{Math.random=random}
    return true;
  })()`);
  await waitFor(`!!document.querySelector('.sb') && !!document.querySelector('canvas.pitch')`, '比赛画面');
  await evaluate(`(() => {
    const button=[...document.querySelectorAll('.seg-btn')].find(e=>e.textContent.includes('暂停'));
    if(button&&!button.classList.contains('on'))button.click();return true;
  })()`);
  await new Promise((resolve) => setTimeout(resolve, 200));
  const canvasPoint = await evaluate(`(() => {const r=document.querySelector('canvas.pitch').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: canvasPoint.x, y: canvasPoint.y, button: 'left', clickCount: 1 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: canvasPoint.x, y: canvasPoint.y, button: 'left', clickCount: 1 });
  await waitFor(`!!document.querySelector('.sheet[role=dialog]')`, '球员详情');
  await waitFor("!!document.querySelector('.sheet .fit-panel .chosen')", '临场适配依据');
  const playerStats = await evaluate(`(() => {
    const text=document.querySelector('.sheet[role=dialog]')?.innerText||'';
    return {averagePassLength:text.includes('平均传球距离'),progressivePasses:text.includes('推进传球（前进20米+）'),text:text.slice(-900)};
  })()`);
  if (!playerStats.averagePassLength || !playerStats.progressivePasses) throw new Error(`球员详情缺少传球统计：${JSON.stringify(playerStats)}`);
  playerStats.scrollCheck = await evaluate(`(() => {
    const row=[...document.querySelectorAll('.dstat')].find(e=>e.textContent.includes('推进传球（前进20米+）'));
    row?.scrollIntoView({block:'center'});
    const r=row?.getBoundingClientRect();
    return {rowVisible:!!r&&r.top>=0&&r.bottom<=innerHeight,scrollable:document.querySelector('.sheet').scrollHeight>document.querySelector('.sheet').clientHeight};
  })()`);
  if (!playerStats.scrollCheck.rowVisible || !playerStats.scrollCheck.scrollable) throw new Error(`球员统计行无法在移动端滚动查看：${JSON.stringify(playerStats.scrollCheck)}`);
  const detailPng = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(outputDir,'role-player-detail-ui-check.png'), Buffer.from(detailPng.data, 'base64'));

  const report = { duties, origin, fit, detail, viewport: await evaluate(`({width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth})`), before, changed, after, preFormationRetention, playerStats, errors };
  writeFileSync(join(outputDir,'role-ui-check.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  if (errors.length) throw new Error(`浏览器运行时异常：${errors.join(' | ')}`);
} finally {
  await closeTestBrowser(child,ws,closeBrowser,profile);
}
