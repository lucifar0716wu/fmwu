/** Observe each high cross immediately before the fixed tick resolves it. */
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {advance,startMatch} from '../src/engine/engine';
import {TICK} from '../src/engine/consts';
import {fixture,realTeams} from './lib/fixtures';
import {parallel} from './lib/parallel';
const [count='64',mode='demo',rawSeed='550033',out]=process.argv.slice(2);
const n=Number(count),seed=Number(rawSeed);
assert.ok(['demo','real','ui'].includes(mode)&&Number.isInteger(n)&&n>=4&&n%4===0&&Number.isSafeInteger(seed));
const teams=mode==='demo'||process.env.FM_SHARD===undefined?null:realTeams(null,mode==='ui'?'ui':'legacy');
if(mode!=='demo'&&process.env.FM_SHARD!==undefined)assert.ok(teams?.length);
function observe(i:number){
  const s=fixture(i,seed,teams);
  startMatch(s);
  const rows=[];
  let ticks=0;
  while(!s.done&&ticks++<90000){
    const b=s.ball,f=b.flight;
    if(s.phase!=='play'||!f||f.action!=='header'||(s.t+TICK-f.t0)/f.T<1){
      advance(s,TICK);continue;
    }
    const team=s.players[f.from].side;
    let ad=99,dd=99,kd=99;
    let ax=0,ay=0,dx=0,dy=0;
    for(const q of s.players){
      if(!q.onPitch||q.id===f.from||s.t+TICK<q.stun||s.t+TICK<q.noBallUntil)continue;
      const d=Math.hypot(q.x-f.x1,q.y-f.y1);
      if(q.role==='GK'){if(q.side!==team)kd=d;}
      else if(q.side===team){if(d<ad){ad=d;ax=q.x;ay=q.y;}}
      else if(d<dd){dd=d;dx=q.x;dy=q.y;}
    }
    const gap=Math.hypot(dx-ax,dy-ay);
    const start=s.events.length;
    advance(s,TICK);
    const events=s.events.slice(start);
    const shot=events.find(e=>e.type==='shot'&&e.shotKind==='header');
    rows.push({corner:f.corner,ad,dd,kd,gap,z:f.z1,shot:!!shot,xg:shot?.xg??0,goal:shot?.result==='goal',
      clear:events.some(e=>e.type==='clearance'),keeper:b.mode==='held'&&s.players[b.owner]?.role==='GK',
      loose:b.mode==='loose',offside:events.some(e=>e.type==='offside'),out:f.x1<0||f.x1>105||f.y1<0||f.y1>68});
  }
  assert.ok(s.done);
  assert.equal(rows.filter(t=>t.shot).length,s.events.filter(e=>e.type==='shot'&&e.shotKind==='header').length);
  return rows;
}
const batches=await parallel(import.meta.url,n,observe);
if(batches){
 const rows=batches.flat();
 const group=(test:(r:typeof rows[number])=>boolean)=>{
  const a=rows.filter(test),shots=a.filter(r=>r.shot);
  return {attempts:a.length,shots:shots.length,goals:a.filter(r=>r.goal).length,
   xg:+(a.reduce((sum,r)=>sum+r.xg,0)/n).toFixed(4),perGame:+(shots.length/n).toFixed(3),
   rate:+(shots.length/Math.max(1,a.length)).toFixed(3),cleared:a.filter(r=>r.clear).length,
   claimed:a.filter(r=>r.keeper).length,loose:a.filter(r=>r.loose).length};
 };
 const groups={all:group(()=>true),corner:group(r=>r.corner),ground:group(r=>r.z<.8),
   uncontested:group(r=>r.ad<=3.2&&r.dd>=3.2),contested:group(r=>r.ad<3.2&&r.dd<3.2),
   overlap:group(r=>r.ad<2&&r.dd<2&&r.gap<.45),bothNear:group(r=>r.ad<2&&r.dd<2),
   defenderFirst:group(r=>r.ad<3.2&&r.dd+.6<r.ad),attackerFirst:group(r=>r.dd<3.2&&r.ad+.6<r.dd),
   late:group(r=>r.ad>1.55&&r.ad<3.2),outOfReach:group(r=>r.ad>2.2&&r.ad<3.2),
   lateDefence:group(r=>r.dd>2.2&&r.dd<3.2),keeperFar:group(r=>r.kd>3.25&&r.kd<5),
   outside:group(r=>r.out)};
 if(out)writeFileSync(out,JSON.stringify({n,mode,seed,groups},null,2)+'\n');
 console.log(JSON.stringify(groups));
}
