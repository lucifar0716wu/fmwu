/** Observe real possessions without changing RNG or match state. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {advance,startMatch} from '../src/engine/engine';
import {TICK} from '../src/engine/consts';
import {toLocal,dist} from '../src/engine/geom';
import type {Side} from '../src/engine/types';
import {fixture,realTeams} from './lib/fixtures';
import {parallel} from './lib/parallel';

const [raw='32', mode='demo', rawSeed='721314', output]=process.argv.slice(2);
const seed=Number(rawSeed),n=Number(raw);
assert.ok(['demo','ui','real'].includes(mode)&&Number.isSafeInteger(seed)&&n>0&&n%4===0);
const teams=mode!=='demo'&&process.env.FM_SHARD!==undefined?realTeams(null,mode==='ui'?'ui':'legacy'):null;
if(mode!=='demo'&&process.env.FM_SHARD!==undefined)assert.ok(teams?.length);
const rows=await parallel(import.meta.url,n,i=>{
  const s=fixture(i,seed,teams);
  startMatch(s);
  const m={regains:0,advanced:0,shot8:0,shot10:0,shot12:0,shot15:0,shot20:0,shotSamePossession:0,
    lostBy8:0,heldBy12:0,enteredBox:0,regainDeep:0,regainMiddle:0,regainHigh:0,
    passes:0,returns:0,flatReturns:0,freeReturns:0,loops:0,short:0,long:0,ground:0,wide:0,
    forward:0,cross:0,touches:0,heldTime:0,flightTime:0,looseTime:0,
    turnovers:0,quickLoss:0,swiftLoss:0,shot:0,tackle:0,reception:0,interception:0,otherWin:0};
  let chain:{side:Side;at:number;advanced:boolean;shot:boolean;box:boolean;retained:boolean}|undefined;
  let last:{from:number;to:number;t:number;u:number;w:number;returned:boolean}|undefined;
  let prevFlight=s.ball.flight,lastOwner=-1,won=-99;
  // A reception and a second challenge can occur in the same tick. Collect
  // every transition object, including ones cleared before advance returns.
  type Observation=NonNullable<typeof s.transition>;
  let current=s.transition;
  const starts:Observation[]=[];
  Object.defineProperty(s,'transition',{
    configurable:true,enumerable:true,get:()=>current,
    set:(v:Observation|undefined)=>{current=v;if(v)starts.push(v);},
  });
  let events=0;
  while(!s.done){
    const prior=s.transition;
    const oldSide=s.possSide;
    const prev=s.phase;
    advance(s,TICK);
    const b=s.ball;
    if(prior?.advanced&&chain&&!chain.advanced){chain.advanced=true;m.advanced++;}
    if(s.phase!=='play'||s.possSide!==oldSide||starts.length){
      if(chain?.advanced&&!chain.shot&&s.t-chain.at<=8.00001)m.lostBy8++;
      chain=undefined;last=undefined;
      if(s.phase==='play'&&prev==='play'&&s.possSide!==oldSide){
        m.turnovers++;
        if(s.t-won<=2.00001)m.quickLoss++;
        if(s.t-won<=4.00001)m.swiftLoss++;
        won=s.t;
        if(b.mode==='held'){
          const p=s.players[b.owner],u=toLocal(s,p.side,p.x,p.y)[0];
          if(u<35)m.regainDeep++;else if(u<60)m.regainMiddle++;else m.regainHigh++;
        }
      }else won=-99;
    }
    for(const start of starts){
      m.regains++;
      if(start.advanced)m.advanced++;
      if(start===current){
        chain={side:start.side,at:start.at,advanced:start.advanced,shot:false,box:false,retained:false};
      }
    }
    starts.length=0;
    if(chain&&chain.advanced){
      if(s.t-chain.at>=12-1e-6&&!chain.retained){m.heldBy12++;chain.retained=true;}
      if(b.mode==='held'&&!chain.box){
        const [u,w]=toLocal(s,chain.side,b.x,b.y);
        if(u>=88.5&&Math.abs(w-34)<20.16){m.enteredBox++;chain.box=true;}
      }
    }
    while(events<s.events.length){
      const e=s.events[events++];
      if(e.type!=='shot')continue;
      m.shot++;
      if(!chain?.advanced||chain.shot||chain.side!==e.side||e.shotKind==='penalty'||e.shotKind==='freekick')continue;
      chain.shot=true;
      const t=e.t-chain.at;
      if(t<=8.00001)m.shot8++;
      if(t<=10.00001)m.shot10++;
      if(t<=12.00001)m.shot12++;
      if(t<=15.00001)m.shot15++;
      if(t<=20.00001)m.shot20++;
      m.shotSamePossession++;
    }
    if(s.phase==='play'){
      if(b.mode==='held'){
        if(b.owner!==lastOwner)m.touches++;
        m.heldTime+=TICK;
      }else if(b.mode==='flight')m.flightTime+=TICK;
      else m.looseTime+=TICK;
    }
    lastOwner=b.mode==='held'?b.owner:-1;
    const f=b.flight;
    if(f&&f!==prevFlight&&!f.shot&&f.from>=0&&f.to>=0&&f.passKind!=='throw'&&!f.corner){
      const p=s.players[f.from],q=s.players[f.to];
      const [u,w]=toLocal(s,p.side,p.x,p.y),[v,y]=toLocal(s,p.side,q.x,q.y);
      const d=dist(u,w,v,y);
      m.passes++;
      if(d<12)m.short++;
      if(d>28)m.long++;
      if(v>u+12)m.forward++;
      if(f.passKind==='ground')m.ground++;
      if(f.passKind==='cross')m.cross++;
      if(Math.abs(y-34)>17)m.wide++;
      const returned=!!last&&last.from===q.id&&last.to===p.id&&s.t-last.t<=6;
      if(returned&&last){
        m.returns++;
        if(last.returned)m.loops++;
        if(Math.hypot(last.u-v,last.w-y)<5){
          m.flatReturns++;
          if(!s.players.some(o=>o.onPitch&&o.side!==p.side&&dist(o.x,o.y,p.x,p.y)<5))m.freeReturns++;
        }
      }
      last={from:p.id,to:q.id,t:s.t,u,w,returned};
    }
    prevFlight=f;
  }
  for(const a of s.stats){
    m.tackle+=a.tackles;m.reception+=a.receptionDuelsWon;m.interception+=a.interceptions;m.otherWin+=a.recoveries;
  }
  assert.equal(m.shot,s.stats[0].shots+s.stats[1].shots);
  assert.equal(m.regains,s.stats[0].regainsInBuildUp+s.stats[1].regainsInBuildUp);
  assert.equal(m.advanced,s.stats[0].counters+s.stats[1].counters);
  assert.equal(m.shot15,s.stats[0].counterShots+s.stats[1].counterShots,'15 秒内同一回合的首脚射门');
  return m;
});
if(rows){
  const mean=Object.fromEntries((Object.keys(rows[0]) as (keyof typeof rows[number])[]).map(k=>[k,+(rows.reduce((v,r)=>v+r[k],0)/n).toFixed(4)]));
  const report={mode,n,seed,mean};
  if(output)writeFileSync(output,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}
