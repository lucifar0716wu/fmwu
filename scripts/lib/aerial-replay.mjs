import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Exercise a real headed goal through the match UI, using an engine probe
 * only for the seed and the time to inspect. No access to the game store. */
export async function aerialReplay({cdp, evaluate, wait, waitFor, clickText, viewport, snap, outputDir}) {
  const path=process.env.FM_AERIAL_CASES || 'docs/validation/aerial-replay-cases.json';
  const sample=JSON.parse(readFileSync(path,'utf8')).find(row=>row.keeper>=0);
  assert.ok(sample && Number.isSafeInteger(sample.seed) && sample.beforeEnd>0,'找不到门将参与的争顶进球');
  await viewport(390,844);
  await clickText('button','下一步：阵型与首发');
  await waitFor("!!document.querySelector('.prep')",'阵型页');
  await clickText('.prep-actions button','下一步：确认开赛');
  await waitFor("!!document.querySelector('.ready')",'开球准备');
  await evaluate(`(() => {
    const button=[...document.querySelectorAll('.prep-actions button')].find(x=>x.textContent.trim()==='开球');
    const random=Math.random;
    try {Math.random=()=>(${sample.seed}+.25)/0x7fffffff;button.click()} finally {Math.random=random}
    return true;
  })()`);
  await waitFor("!!document.querySelector('.sb')",'比赛');
  await clickText('.watch-btn','仅进球');
  if(await evaluate("!!document.querySelector('.sb .seg-btn.on')?.textContent.includes('暂停')"))await clickText('.sb .seg-btn','继续');
  await waitFor("!!document.querySelector('.replay-progress input')",'头球进球',50000);
  const seek=async seconds=>{
    await evaluate(`(() => {
      const e=document.querySelector('.replay-progress input');
      e.value=Number(e.max)-${seconds};
      e.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    await waitFor("!!document.querySelector('.replay-foot [aria-pressed=true]')",'拖动暂停');
    await wait(200);
  };
  const inspect=()=>evaluate(`(() => {
    const canvas=document.querySelector('.replay-canvas'), r=canvas.getBoundingClientRect();
    const ctx=canvas.getContext('2d');
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    const counts=[0,0,0];
    for(let i=0;i<pixels.length;i+=4) {
      const rgb=pixels[i]*65536+pixels[i+1]*256+pixels[i+2];
      if(rgb===0xffe48b)counts[0]++;
      if(rgb===0xd5edff)counts[1]++;
      if(rgb===0x94f6de)counts[2]++;
    }
    const e=document.querySelector('.replay-progress input');
    return {counts,caption:document.querySelector('.replay-caption').innerText,
      remaining:Number(e.max)-e.valueAsNumber,clock:document.querySelector('.sb-time').innerText,
      fits:r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1,
      size:[r.width,r.height],viewport:[innerWidth,innerHeight]};
  })()`);
  await seek(sample.beforeEnd);
  const portrait=await inspect();
  const files=[await snap('aerial-portrait.png')];
  await seek(Math.max(.05,sample.beforeEnd-1.05));
  const contact=await inspect();
  await seek(sample.beforeEnd);
  const again=await inspect();
  await viewport(844,390);
  const landscape=await inspect();
  files.push(await snap('aerial-landscape.png'));
  await clickText('.replay-zoom','看全景');
  await wait(180);
  const overview=await inspect();
  files.push(await snap('aerial-overview.png'));
  const result={sample,portrait,contact,again,landscape,overview,files};
  writeFileSync(join(outputDir,'aerial-browser.json'),JSON.stringify(result,null,2)+'\n');
  assert.ok(portrait.caption.includes(sample.scorer.split(' ').at(-1)),portrait.caption);
  assert.deepEqual(again,portrait,'拖回同一时刻后参与者或画面变化');
  for (const row of [portrait,landscape,overview]) {
    assert.ok(row.fits && row.clock===portrait.clock && Math.abs(sample.beforeEnd-row.remaining)<.05,JSON.stringify(row));
  }
  assert.ok(landscape.counts.every(v=>v>0),'近景缺少参与者 '+landscape.counts);
  assert.ok(contact.counts.every(v=>!v),'球离开争顶者后仍标有落点');
  await clickText('.replay-foot .primary','跳过回放');
  await waitFor("!document.querySelector('.replay-sheet')",'关闭头球回放');
  return result;
}
