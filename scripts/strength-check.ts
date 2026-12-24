/** Verify that the stronger pre-match starting XI retains an outcome advantage. */
import { writeFileSync } from 'node:fs';
import { startMatch, runToEnd } from '../src/engine/engine';
import { playerValue } from '../src/engine/ai';
import { fixture, realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';

const [rawN='500', mode='real', rawSeed='2026', output] = process.argv.slice(2);
const n=Number(rawN), seed=Number(rawSeed);
if(!Number.isInteger(n)||n<100)throw Error('至少模拟 100 场');
if(mode!=='real'&&mode!=='demo')throw Error('mode 必须为 real 或 demo');
const teams=mode==='real'?realTeams(null):null;
if(mode==='real'&&!teams?.length)throw Error('真实球队数据不可用');

function play(i:number) {
  const s=fixture(i,seed,teams);
  const strength:[number,number]=[0,1].map(side=>{
    const xi=s.players.filter(p=>p.side===side&&p.onPitch);
    return xi.reduce((sum,p)=>sum+playerValue(p,p.slotRole),0)/Math.max(1,xi.length);
  }) as [number,number];
  startMatch(s);runToEnd(s);
  if(!s.done)throw Error(`比赛未结束 ${i}`);
  const stronger:0|1=strength[0]>=strength[1]?0:1, weaker=(1-stronger) as 0|1;
  const goalDiff=s.stats[stronger].goals-s.stats[weaker].goals;
  return {gap:Math.abs(strength[0]-strength[1]),goalDiff,strongerGoals:s.stats[stronger].goals,
    weakerGoals:s.stats[weaker].goals,result:goalDiff>0?'win':goalDiff===0?'draw':'loss'};
}
const rows=await parallel(import.meta.url,n,play);
if(!rows)process.exit(0);
const mean=(xs:number[])=>xs.reduce((a,b)=>a+b,0)/Math.max(1,xs.length);
const sorted=rows.slice().sort((a,b)=>a.gap-b.gap);
const quartiles=[0,1,2,3].map(q=>{
  const group=sorted.slice(Math.floor(q*n/4),Math.floor((q+1)*n/4));
  return {quartile:q+1,matches:group.length,meanStrengthGap:+mean(group.map(x=>x.gap)).toFixed(3),
    strongerWin:+(group.filter(x=>x.result==='win').length/group.length).toFixed(3),
    draw:+(group.filter(x=>x.result==='draw').length/group.length).toFixed(3),
    strongerLoss:+(group.filter(x=>x.result==='loss').length/group.length).toFixed(3),
    strongerGoalDiff:+mean(group.map(x=>x.goalDiff)).toFixed(3)};
});
const avgGap=mean(rows.map(x=>x.gap)),avgDiff=mean(rows.map(x=>x.goalDiff));
const covariance=mean(rows.map(x=>(x.gap-avgGap)*(x.goalDiff-avgDiff)));
const sdGap=Math.sqrt(mean(rows.map(x=>(x.gap-avgGap)**2)));
const sdDiff=Math.sqrt(mean(rows.map(x=>(x.goalDiff-avgDiff)**2)));
const report={matches:n,mode,seed,ai:'on',strongSideMeasuredBy:'pre-match XI playerValue',
  strongerWin:+(rows.filter(x=>x.result==='win').length/n).toFixed(3),
  draw:+(rows.filter(x=>x.result==='draw').length/n).toFixed(3),
  strongerLoss:+(rows.filter(x=>x.result==='loss').length/n).toFixed(3),
  meanStrengthGap:+avgGap.toFixed(3),meanStrongerGoalDiff:+avgDiff.toFixed(3),
  strengthGapGoalDiffCorrelation:+(covariance/(sdGap*sdDiff)).toFixed(3),quartiles};
const json=JSON.stringify(report,null,2)+'\n';console.log(json);if(output)writeFileSync(output,json);
