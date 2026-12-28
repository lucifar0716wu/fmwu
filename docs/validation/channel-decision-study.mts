/** Replay choices at identical, observed match positions. Does not advance the
 * live RNG or feed decisions into matches. Aggregate per match before inference. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {advance,startMatch,RNG} from '../../src/engine/engine.ts';
import {bestPass} from '../../src/engine/actions.ts';
import {nearestOpp,toLocal} from '../../src/engine/geom.ts';
import {TICK} from '../../src/engine/consts.ts';
import {realTeams,fixture} from '../../scripts/lib/fixtures.ts';
import {parallel} from '../../scripts/lib/parallel.ts';
import {mean,round,estimate} from '../../scripts/lib/study.ts';
import type {MatchState,Player} from '../../src/engine/types.ts';

const [count='48',seedString='799103',mode='ui',output]=process.argv.slice(2);
const n=Number(count),seed=Number(seedString);
assert.ok(n>=12&&n%4===0&&Number.isSafeInteger(seed)&&['ui','real','demo'].includes(mode));
const teams=mode==='demo'||process.env.FM_SHARD===undefined?null:realTeams(null,mode==='ui'?'ui':'legacy');
if(mode!=='demo'&&process.env.FM_SHARD!==undefined)assert.ok(teams?.length);
const measure=()=>({positions:0,changed:0,central:0,wide:0,centralBox:0,wideBox:0,centralBack:0,wideBack:0,centralCross:0,wideCross:0});
type Sample=ReturnType<typeof measure>;
function choice(s:MatchState,c:Player,pressure:number,progChannel:number,sequence:number){
  const side=c.side;
  const copy:MatchState={...s,rng:new RNG(sequence),tactics:[{...s.tactics[0]},{...s.tactics[1]}]};
  copy.tactics[side].progChannel=progChannel;
  const pass=bestPass(copy,c,pressure);
  if(!pass)return null;
  const [u,w]=toLocal(s,side,c.x,c.y),[x,y]=toLocal(s,side,pass.m.x,pass.m.y);
  return {id:pass.m.id,wide:Math.abs(y-34)>=17,box:x>=88.5&&Math.abs(y-34)<=20.16&&!pass.off,
    back:u>88&&Math.abs(w-34)>8&&x<u&&x>82&&Math.abs(y-34)<10&&!pass.off,cross:pass.cross&&!pass.off};
}
function observe(slot:Sample,s:MatchState,c:Player,sequence:number){
  const pressure=nearestOpp(s,c.side,c.x,c.y,false)?.d??99;
  const a=choice(s,c,pressure,.35,sequence),b=choice(s,c,pressure,.65,sequence);
  if(!a||!b)return;
  slot.positions++;
  slot.changed+=+(a.id!==b.id);
  slot.central+=+a.wide;slot.wide+=+b.wide;
  slot.centralBox+=+a.box;slot.wideBox+=+b.box;
  slot.centralBack+=+a.back;slot.wideBack+=+b.back;
  slot.centralCross+=+a.cross;slot.wideCross+=+b.cross;
}
const rows=await parallel(import.meta.url,n,i=>{
  const s=fixture(i,seed,teams);
  s.aiSides=[false,false];
  startMatch(s);
  const samples={build:measure(),finalWide:measure(),byline:measure()};
  let guard=0;
  while(!s.done&&guard++<90000){
    advance(s,TICK);
    if(s.phase!=='play'||s.ball.mode!=='held'||s.ball.owner<0||guard%5!==0)continue;
    const c=s.players[s.ball.owner];
    if(c.role==='GK'||!c.onPitch)continue;
    const [u,w]=toLocal(s,c.side,c.x,c.y);
    const sample=u>=25&&u<=70?samples.build:Math.abs(w-34)>=14&&u>88?samples.byline:Math.abs(w-34)>=14&&u>75?samples.finalWide:null;
    if(sample)observe(sample,s,c,seed*12517+i*91001+guard);
  }
  assert.ok(s.done);
  return samples;
});
if(rows){
  const result={mode,seed,matches:n,interval:TICK*5,comparison:[.35,.65],ai:false,groups:{} as Record<string,unknown>};
  for(const group of ['build','finalWide','byline'] as const){
    const data:Sample[]=rows.map(r=>r[group]).filter(r=>r.positions>0);
    assert.equal(data.length,n,'missing observations for '+group);
    const share=(k:keyof Sample)=>data.map(r=>100*r[k]/r.positions);
    const pair=(a:keyof Sample,b:keyof Sample)=>{
      const x=share(a),y=share(b);
      const paired=y.map((v,i)=>v-x[i]);
      // Consecutive fixtures share a roster. Treat both orientations as one cluster.
      const blocks=Array.from({length:n/2},(_,i)=>mean(paired.slice(i*2,i*2+2)));
      return {central:round(mean(x)),wide:round(mean(y)),...estimate(blocks)};
    };
    result.groups[group]={matches:data.length,positions:data.reduce((z,r)=>z+r.positions,0),changed:round(mean(share('changed'))),
      wideTarget:pair('central','wide'),onsideBox:pair('centralBox','wideBox'),cutback:pair('centralBack','wideBack'),cross:pair('centralCross','wideCross')};
  }
  if(output)writeFileSync(output,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result));
}
