/** Classify what a player does after taking possession in the final third.
 * No RNG, tactics or game mutation apart from advancing fixed ticks. */
import { writeFileSync } from 'node:fs';
import { advance, startMatch } from '../src/engine/engine';
import { toLocal, dist, nearestOpp, attackX } from '../src/engine/geom';
import { TICK } from '../src/engine/consts';
import { fixture, realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';
import { round } from './lib/study';
import { shotXg } from '../src/engine/xg';
import { offsideLineU } from '../src/engine/actions';
import assert from 'node:assert/strict';

const [raw='80',rawSeed='721314',mode='ui',out]=process.argv.slice(2);
const n=Number(raw),seed=Number(rawSeed);
assert.ok(n>=4 && n%4===0 && Number.isSafeInteger(n) && Number.isSafeInteger(seed));
assert.ok(['demo','ui','real'].includes(mode));
const teams=mode==='demo'||process.env.FM_SHARD===undefined?null:realTeams(null,mode==='ui'?'ui':'legacy');
if(mode!=='demo'&&process.env.FM_SHARD!==undefined)assert.ok(teams?.length);
const empty=()=>({starts:0,moved:0,shoot:0,goals:0,pass:0,back:0,turnover:0,other:0,free:0,
  value:0,high:0,highPass:0,highLoss:0,support:0,options:0,forward:0,boxPass:0,boxOk:0,seconds:0,metres:0});
type Stats=ReturnType<typeof empty>;
const rows=await parallel(import.meta.url,n,i=>{
  const s=fixture(i,seed,teams);
  startMatch(s);
  const map:Record<string,Stats>={};
  let carrier=-1, groups:Stats[]=[], x=0,y=0,start=0,high=false;
  let previous=s.ball.flight;
  let delivery:Stats[]=[];
  while(!s.done){
    advance(s,TICK);
    const b=s.ball,playing=s.phase==='play',holder=playing&&b.mode==='held'?b.owner:-1;
    if(delivery.length&&(previous!==b.flight||!playing)){
      if(playing&&holder===previous?.to)for(const r of delivery)r.boxOk++;
      delivery=[];
    }
    if(holder!==carrier){
      if(carrier>=0&&groups.length){
        const p=s.players[carrier],side=p.side;
        const flight=b.flight;
        const [u]=toLocal(s,side,p.x,p.y);
        const move=dist(x,y,p.x,p.y);
        const shot=playing&&flight?.shot&&flight.shot.shooter===carrier;
        const receiver=playing&&flight&&!flight.shot&&flight.to>=0?s.players[flight.to]:null;
        const [v,w]=receiver?toLocal(s,side,receiver.x,receiver.y):[0,0];
        for(const r of groups){
          r.seconds+=s.t-start;
          r.metres+=move;
          if(move>=3)r.moved++;
          if(shot){
            r.shoot++;
            if(flight?.shot?.result==='goal')r.goals++;
          }else if(receiver&&receiver.side===side){
            r.pass++;
            if(v<u-2)r.back++;
            if(v>u+2)r.forward++;
            if(v>=88.5&&Math.abs(w-34)<=16.5){r.boxPass++;delivery.push(r);}
            if(high)r.highPass++;
          }else if(playing&&s.possSide!==side){
            r.turnover++;
            if(high)r.highLoss++;
          }else r.other++;
        }
      }
      groups=[];
      carrier=holder;
      if(holder>=0){
        const p=s.players[holder],side=p.side;
        const [u,w]=toLocal(s,side,p.x,p.y);
        if(u>=70){
          const group=s.teams[side].formation;
          const goal=attackX(s,side);
          const d=dist(p.x,p.y,goal,34);
          const zone=d<13?'near':Math.abs(w-34)>16?'wide':d<=21?'central':'deep';
          const nd=nearestOpp(s,side,p.x,p.y,false)?.d??50;
          const line=offsideLineU(s,side);
          const option=s.players.filter(q=>q.side===side&&q.id!==holder&&q.onPitch&&q.role!=='GK'&&
            Math.abs(q.y-34)<13&&dist(q.x,q.y,goal,34)<17&&toLocal(s,side,q.x,q.y)[0]<=line+.12);
          const free=option.filter(q=>(nearestOpp(s,side,q.x,q.y,false)?.d??50)>2.5);
          const value=shotXg(s,side,p.x,p.y,Math.max(0,1-nd/s.p.pressureDist));
          high=value>=.16;
          x=p.x;y=p.y;start=s.t;
          for(const key of [zone,group+'/'+zone,group+'/'+p.roleGroup,'all']){
            const r=map[key]??=empty();groups.push(r);r.starts++;
            if(nd>2.5)r.free++;
            r.value+=value;
            if(high)r.high++;
            if(free.length)r.support++;
            r.options+=option.length;
          }
        }
      }
    }
    previous=b.flight;
  }
  return {map,shapes:s.teams.map(t=>t.formation)};
});
if(rows){
  const totals:Record<string,Stats>={};
  for(const row of rows)for(const [key,stats] of Object.entries(row.map)){
    const r=totals[key]??=empty();
    for(const k of Object.keys(stats) as (keyof Stats)[])r[k]+=stats[k];
  }
  const results=Object.fromEntries(Object.entries(totals).map(([key,r])=>{
    const teams=key.includes('/')?rows.flatMap(t=>t.shapes).filter(t=>t===key.split('/')[0]).length:n*2;
    const count=r.starts;
    assert.equal(count,r.shoot+r.pass+r.turnover+r.other);
    assert.ok(r.boxOk<=r.boxPass);
    for(const k of Object.keys(r) as (keyof Stats)[])r[k]=round(r[k]/(['value','seconds','metres','options'].includes(k)?count:teams));
    return [key,{teams,...r}];
  }));
  if(out)writeFileSync(out,JSON.stringify({n,seed,mode,results},null,2)+'\n');
  console.table(['all','near','central','wide','deep'].map(zone=>({zone,...results[zone]})));
}
