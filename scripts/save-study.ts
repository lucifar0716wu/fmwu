/** Measure the shot trajectory and goalkeeper position at the actual save tick. */
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {advance,startMatch} from '../src/engine/engine';
import {attackX,segDist} from '../src/engine/geom';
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
  let last=-1,ticks=0;
  const rows=[];
  while(!s.done&&ticks++<90000){
    const current=s.events.length;
    advance(s,TICK);
    const f=s.ball.flight,shot=f?.shot;
    if(s.ball.mode==='flight'&&f&&shot&&f.t0!==last&&shot.gk>=0&&!s.offsidePending){
      last=f.t0;
      const gk=s.players[shot.gk],gx=attackX(s,s.players[shot.shooter].side);
      const gap=segDist(gk.x,gk.y,f.x0,f.y0,gx,34).d;
      const behind=(gx-gk.x)*(gx-f.x0)>(gx-f.x0)**2;
      const offset=Math.abs(gk.y-34);
      const toLine=Math.abs(gx-gk.x);
      rows.push({gap,behind,offset,toLine,kind:shot.kind,xg:shot.xg,result:shot.result,contact:-1,reverse:shot.result==='saved'&&(gx-f.x0)*(f.x1-f.x0)<0});
    }
    for(let j=current;j<s.events.length;j++){
      const event=s.events[j];
      if(event.type!=='save')continue;
      const gk=s.players[event.player],row=rows.at(-1);
      if(row&&row.result==='saved')row.contact=Math.hypot(event.x-gk.x,event.y-gk.y);
    }
  }
  assert.ok(s.done);
  assert.equal(rows.filter(r=>r.contact>=0).length,s.stats[0].saves+s.stats[1].saves,'every save measured');
  return rows;
});
if(batch){
  const rows=batch.flat();
  const group=(test:(r:typeof rows[number])=>boolean)=>{
    const r=rows.filter(test);
    const saves=r.filter(x=>x.contact>=0),gap=saves.map(x=>x.contact).sort((a,b)=>a-b);
    return {shots:r.length,saves:saves.length,goals:r.filter(x=>x.result==='goal').length,
      xg:+(r.reduce((sum,x)=>sum+x.xg,0)/Number(count)).toFixed(4),
      reversed:saves.filter(x=>x.reverse).length,far:saves.filter(x=>x.contact>2.5).length,
      distant:saves.filter(x=>x.contact>3.2).length,
      median:+(gap[Math.floor(.5*gap.length)]??0).toFixed(3),p95:+(gap[Math.floor(.95*gap.length)]??0).toFixed(3),
      max:+(gap.at(-1)??0).toFixed(3)};
  };
  const groups={all:group(()=>true),open:group(x=>x.kind==='open'),header:group(x=>x.kind==='header'),
    beaten:group(x=>x.behind),wrongFoot:group(x=>x.gap>3.6),out:group(x=>x.toLine>6),
    near:group(x=>x.gap<1),far:group(x=>x.gap>2.5),penalty:group(x=>x.kind==='penalty')};
  if(out)writeFileSync(out,JSON.stringify({mode,seed:+seed,count:+count,groups},null,2)+'\n');
  if(process.argv.includes('--verify')){
    assert.ok(groups.all.saves>0);
    assert.equal(groups.all.reversed,0,'shot reversed toward a stranded keeper');
    assert.equal(groups.all.far,0,'unreachable save in full match');
  }
  console.log({all:groups.all,beaten:groups.beaten,wrongFoot:groups.wrongFoot});
}
