import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {advance,startMatch} from '../src/engine/engine';
import {attackX} from '../src/engine/geom';
import {TICK} from '../src/engine/consts';
import {fixture,realTeams} from './lib/fixtures';
import {parallel} from './lib/parallel';

const [count='64',mode='ui',seed='550033',out]=process.argv.slice(2);
assert.ok(['demo','ui','real'].includes(mode)&&+count%4===0&&+count>=4&&Number.isSafeInteger(+seed));
const teams=mode==='demo'||process.env.FM_SHARD===undefined?null:realTeams(null,mode==='ui'?'ui':'legacy');
if(mode!=='demo'&&process.env.FM_SHARD!==undefined)assert.ok(teams?.length);
const batch=await parallel(import.meta.url,+count,i=>{
  const s=fixture(i,+seed,teams);
  startMatch(s);
  const rows=[];
  let ticks=0;
  while(!s.done&&ticks++<90000){
    const current=s.events.length;
    advance(s,TICK);
    if(current===s.events.length)continue;
    for(let j=current;j<s.events.length;j++){
      const e=s.events[j];
      if(e.type!=='shot')continue;
      const d=Math.hypot(attackX(s,e.side)-e.x,34-e.y);
      assert.ok(Number.isFinite(e.positionXg) && Number.isFinite(e.keeperExposure));
      rows.push({kind:e.shotKind,group:e.shotGroup??'?',base:e.positionXg!,xg:e.xg,
        goal:e.result==='goal',save:e.result==='saved',prob:e.goalProbability??0,
        behind:e.keeperBeaten??false,d,width:Math.abs(e.y-34),ray:e.keeperGap??50,
        gap:e.keeperDepth??30,stun:e.keeperRecovering??false,exposure:e.keeperExposure!});
    }
  }
  assert.ok(s.done);
  return rows;
});
if(batch){
  const rows=batch.flat();
  const group=(test:(r:typeof rows[number])=>boolean)=>{
    const r=rows.filter(test);
    const mean=(fn:(x:typeof r[number])=>number)=>+(r.reduce((a,x)=>a+fn(x),0)/Number(count)).toFixed(4);
    return {shots:mean(()=>1),goals:mean(x=>+x.goal),saves:mean(x=>+x.save),xg:mean(x=>x.xg),prob:mean(x=>x.prob),standard:mean(x=>x.base),surplus:mean(x=>x.xg-x.base)};
  };
  const groups={all:group(()=>true),open:group(x=>x.kind==='open'),header:group(x=>x.kind==='header'),penalty:group(x=>x.kind==='penalty'),fk:group(x=>x.kind==='freekick'),
    close:group(x=>x.d<6),near:group(x=>x.d>=6&&x.d<12),middle:group(x=>x.d>=12&&x.d<18),far:group(x=>x.d>=18),
    st:group(x=>x.group==='ST'),am:group(x=>x.group==='AM'),wide:group(x=>x.group==='WIDE'),
    centered:group(x=>x.ray<1),offRay:group(x=>x.ray>2.5),beaten:group(x=>x.behind),delayed:group(x=>x.stun),
    out:group(x=>x.gap>6),unattended:group(x=>x.exposure===1),exposed:group(x=>x.xg-x.base>.08),narrow:group(x=>x.width>9)};
  if(out)writeFileSync(out,JSON.stringify({mode,seed:+seed,count:+count,groups},null,2)+'\n');
  console.log(groups.all,groups.exposed);
}
