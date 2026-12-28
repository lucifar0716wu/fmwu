/** 对比纯机会 xG、包含射手/门将和主场的终结概率、实际结果。 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { DEFAULT_PARAMS, runToEnd, startMatch } from '../src/engine/engine';
import { fixture, realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';
import { estimate, round } from './lib/study';

const [count='500', mode='demo', rawSeed='8675309', out='-']=process.argv.slice(2);
const n=+count, seed=+rawSeed;
if(!Number.isSafeInteger(n)||n<20||n%4!==0||!Number.isSafeInteger(seed)||!['real','demo'].includes(mode))throw Error('无效分组');
const teams=mode==='real'&&process.env.FM_SHARD!==undefined?realTeams(null):null;
if(mode==='real'&&process.env.FM_SHARD!==undefined&&!teams?.length)throw Error('无真实球队');
const empty=()=>({shots:0,xg:0,expected:0,goals:0,blocked:0,onTarget:0,keeper:0,finishing:0});
const rows=await parallel(import.meta.url,n,i=>{
  const s=fixture(i,seed,teams);
  startMatch(s);
  runToEnd(s);
  assert.ok(s.done);
  const bins:Record<string,ReturnType<typeof empty>>={};
  for(const e of s.events) {
    if(e.type!=='shot')continue;
    assert.ok(e.goalProbability!==undefined&&e.goalProbability>=0&&e.goalProbability<=1);
    const dist=Math.hypot((e.attackDir===1?105:0)-e.x,34-e.y);
    const group=e.shotKind==='open'?dist<6?'open0to6':dist<11?'open6to11':dist<16?'open11to16':'open16plus':e.shotKind!;
    for(const key of ['all',group,e.side===0?'home':'away',e.xg<.05?'under05':e.xg<.12?'05to12':e.xg<.25?'12to25':'over25']){
      const b=bins[key]??=empty();
      b.shots++;
      b.xg+=e.xg;
      b.expected+=e.goalProbability;
      b.goals+=Number(e.result==='goal');
      b.blocked+=Number(e.result==='blocked');
      b.onTarget+=Number(e.result==='goal'||e.result==='saved');
      b.keeper+=s.players.find(p=>p.side!==e.side&&p.role==='GK'&&p.played)?.attr.keeping??0;
      b.finishing+=s.players[e.player].attr.finishing;
    }
  }
  assert.equal(bins.all?.goals??0,s.stats[0].goals+s.stats[1].goals);
  return bins;
});
if(rows) {
  const groups=Object.fromEntries([...new Set(rows.flatMap(r=>Object.keys(r)))].map(key=>{
    const bins=rows.map(r=>r[key]??empty());
    const avg=(k:keyof ReturnType<typeof empty>)=>bins.reduce((sum,b)=>sum+b[k],0)/n;
    const residuals=Array.from({length:n/2},(_,i)=>{
      const a=bins[2*i],b=bins[2*i+1];
      return (a.goals+b.goals-a.expected-b.expected)/2;
    });
    return [key,{shots:round(avg('shots')),goals:round(avg('goals')),xg:round(avg('xg')),
      expected:round(avg('expected')),blocked:round(avg('blocked')),onTarget:round(avg('onTarget')),
      keeper:round(avg('keeper')/avg('shots')),finishing:round(avg('finishing')/avg('shots')),
      actualMinusExpected:estimate(residuals)}];
  }));
  const report={matches:n,mode,seed,params:DEFAULT_PARAMS,groups};
  if(out!=='-')writeFileSync(out,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(groups.all));
}
