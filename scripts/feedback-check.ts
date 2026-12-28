import assert from 'node:assert/strict';
import {advance,createMatch,demoTeams,RNG,setTactics,startMatch,runToEnd} from '../src/engine/engine';
import {processWindow} from '../src/engine/process';
import {adjustmentWindows} from '../src/ui/matchReport';
import { TICK } from '../src/engine/consts';

const s=createMatch(demoTeams(new RNG(90890)),45222);
s.aiSides=[false,false];
startMatch(s);
assert.equal(processWindow(s,0,0,0),null);
const move=(time:number)=>{
  while(!s.done&&s.matchTicks*TICK<time-1e-5)advance(s,TICK);
  assert.ok(!s.done);
};
const sample=()=>s.stats.map(a=>({...a}));
move(1980);
const start=sample();
move(2700);
setTactics(s,0,{directness:.93});
const change=s.events.at(-1)!;
const middle=sample();
while(s.phase!=='half'&&!s.done)advance(s,TICK);
assert.ok(!s.done);
const beforeBreak=s.matchTicks;
for(let i=0;i<4;i++)advance(s,TICK);
assert.equal(beforeBreak,s.matchTicks);
setTactics(s,1,{pressing:.85});
const atBreak=s.events.at(-1)!;
move(3420);
const end=sample();
runToEnd(s);
assert.ok(s.done);
const windows=adjustmentWindows(s,change);
for(const [k,[earlier,later]] of [[start,middle],[middle,end]].entries()){
  const period=windows[k];
  assert.ok(period.process);
  assert.equal(period.process.passes,later[0].passes-earlier[0].passes);
  assert.equal(period.process.highWins,later[0].highWins-earlier[0].highWins);
  assert.equal(period.process.overlaps,later[0].overlapRuns-earlier[0].overlapRuns);
  for(const key of ['overlapReceives','cutbacks','counterShots','counters','crosses'] as const)
    assert.equal(period.process[key],later[0][key]-earlier[0][key],key);
  assert.ok(Math.abs(period.minutes-12)<1e-6);
  if(k===1)assert.ok(period.context>=1);
}
const [b,a]=adjustmentWindows(s,atBreak);
assert.ok(b.process&&a.process);
assert.equal(b.process.to,beforeBreak*TICK);
assert.equal(a.process.from,beforeBreak*TICK);
assert.ok(Math.abs(b.minutes-12)<1e-6 && Math.abs(a.minutes-12)<1e-6);
console.log('PASS 战术反馈，比赛时钟、中场调整、两队时段、传球、夺回和套边计数');

// Irregular forced samples must not move the regular five-second sample grid.
// Verify event and halftime boundaries against the exact per-tick totals.
const sampled=createMatch(demoTeams(new RNG(83114)),38464);
sampled.aiSides=[false,false];
startMatch(sampled);
const forcedTicks=new Set<number>([sampled.matchTicks]);
const snapshots=new Map<number,typeof sampled.stats>();
const capture=()=>snapshots.set(sampled.matchTicks,structuredClone(sampled.stats));
capture();
const marks=new Set([8398,8399,14500,17091,24884,27000,27001,29404,31752,34085,36502,39444,45607,53511]);
let breakCaptured=false;
while(!sampled.done){
  advance(sampled,TICK);
  const tick=sampled.matchTicks;
  if(sampled.phase==='half'&&!breakCaptured){
    breakCaptured=true;
    forcedTicks.add(tick);capture();
    setTactics(sampled,1,{tempo:.76});
    forcedTicks.add(tick);capture();
    marks.add(tick+1);
  }
  if(sampled.phase==='full')forcedTicks.add(tick);
  if(tick===8398||tick===24884||tick===34085){
    setTactics(sampled,0,{directness:tick===24884?.82:.21});
    forcedTicks.add(tick);capture();
    setTactics(sampled,1,{pressing:tick===24884?.28:.78});
    forcedTicks.add(tick);capture();
  }
  const last=sampled.processSamples.at(-1)!;
  if(Math.abs(last.at-tick*TICK)<1e-7){
    if(!forcedTicks.has(tick))assert.equal(tick%50,0,'regular sample drifted from five-second grid at '+tick);
    capture();
  }
  if(marks.has(tick))capture();
}
capture();
assert.ok(breakCaptured);
const points=[...snapshots.entries()].sort((a,b)=>a[0]-b[0]);
const selected=new Set(Array.from({length:28},(_,i)=>Math.round(i*(points.length-1)/27)));
for(const tick of forcedTicks){const index=points.findIndex(([at])=>at===tick);if(index>=0)selected.add(index)}
const chosen=[...selected].sort((a,b)=>a-b).map(i=>points[i]);
let intervalChecks=0;
const exactKeys=['passes','widePasses','passMetres','pressTicks','highPressTicks','highWins','lineSamples','lineSum',
  'overlapRuns','overlapReceives','cutbacks','crosses','counters','regainsInBuildUp','counterShots'] as const;
for(let i=0;i<chosen.length;i++)for(let j=i+1;j<chosen.length;j++){
  const [from,a]=chosen[i],[to,b]=chosen[j];
  for(const side of [0,1] as const){
    const window=processWindow(sampled,side,from*TICK,to*TICK)!;
    assert.ok(window,'missing process interval '+from+'–'+to);
    assert.equal(window.from,from*TICK);assert.equal(window.to,to*TICK);
    for(const key of exactKeys){
      const expected=b[side][key]-a[side][key];
      if(key==='overlapRuns')assert.equal(window.overlaps,expected);
      else if(key==='lineSamples'||key==='lineSum'||key==='widePasses'||key==='passMetres'||key==='highPressTicks')continue;
      else assert.equal(window[key],expected,key+' at '+from+'–'+to);
    }
    const ratio=(num:'passMetres'|'widePasses'|'highPressTicks'|'lineSum',den:'passes'|'pressTicks'|'lineSamples')=>{
      const n=b[side][num]-a[side][num],d=b[side][den]-a[side][den];
      return d?n/d:null;
    };
    assert.equal(window.passLength,ratio('passMetres','passes'));
    assert.equal(window.wideShare,ratio('widePasses','passes'));
    assert.equal(window.pressure,ratio('highPressTicks','pressTicks'));
    assert.equal(window.line,ratio('lineSum','lineSamples'));
    intervalChecks++;
  }
}
console.log('PASS 固定五秒采样网格与逐步累计对照',intervalChecks,'个时段');
// The counts either side of an early or late change must describe equal exposure.
const edge=createMatch(demoTeams(new RNG(412)),3986);
edge.aiSides=[false,false];
startMatch(edge);
while(edge.matchTicks*TICK<307)advance(edge,TICK);
setTactics(edge,0,{directness:.85});
const early=edge.events.at(-1)!;
while(edge.matchTicks*TICK<5280)advance(edge,TICK);
setTactics(edge,0,{width:.8});
const late=edge.events.at(-1)!;
runToEnd(edge);
for(const e of [early,late]){
  const [pre,post]=adjustmentWindows(edge,e);
  assert.ok(Math.abs(pre.minutes-post.minutes)<1e-6,'调阵前后必须按相同比赛时长统计 '+pre.minutes+'/'+post.minutes);
  assert.ok(pre.minutes>0&&pre.minutes<=12);
  assert.ok(pre.process&&post.process);
  assert.equal(pre.process.to,post.process.from);
  assert.ok(Math.abs((pre.process.to-pre.process.from)-(post.process.to-post.process.from))<=5.001);
}
console.log('PASS 开场和终场附近按相同长度比较');
