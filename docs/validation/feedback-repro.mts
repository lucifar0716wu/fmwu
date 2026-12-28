import assert from 'node:assert/strict';
import {advance,createMatch,demoTeams,RNG,setTactics,startMatch,runToEnd} from '../../src/engine/engine';
import {processWindow} from '../../src/engine/process';
import {adjustmentWindows} from '../../src/ui/matchReport';
import { TICK } from '../../src/engine/consts';

const s=createMatch(demoTeams(new RNG(90890)),45222);
s.aiSides=[false,false];
startMatch(s);
assert.equal(processWindow(s,0,0,0),null);
const logSnapshots:any[]=[];
const move=(time:number)=>{
  while(!s.done&&s.matchTicks*TICK<time-1e-5)advance(s,TICK);
  assert.ok(!s.done);
};
const sample=()=>{const pt={ticks:s.matchTicks,t:s.t,clock:s.clock,passes:s.stats[0].passes,phase:s.phase,half:s.half,at:processWindow(s,0,0,s.matchTicks*TICK)?.passes};logSnapshots.push(pt);return s.stats.map(a=>({...a}))};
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
console.log(JSON.stringify({logSnapshots,change,atBreak,beforeBreak,windows,final:s.stats[0].passes}));for(const [k,[earlier,later]] of [[start,middle],[middle,end]].entries()){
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
