/** Paired, one-variable test for the minute when AI starts protecting a lead. */
import { writeFileSync } from 'node:fs';
import { playerValue } from '../src/engine/ai';
import { DEFAULT_PARAMS, startMatch, runToEnd } from '../src/engine/engine';
import { fixture, realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';

const [rawN='500',mode='real',rawSeed='2026',aiMode='both',output]=process.argv.slice(2);
const n=Number(rawN),seed=Number(rawSeed);
if(!Number.isInteger(n)||n<200)throw Error('至少模拟 200 个配对');
if(mode!=='real'&&mode!=='demo')throw Error('mode 必须为 real 或 demo');
if(aiMode!=='both'&&aiMode!=='one')throw Error('aiMode 必须为 both 或 one');
const teams=mode==='real'?realTeams(null):null;
if(mode==='real'&&!teams?.length)throw Error('真实球队数据不可用');

type Metrics={goals:number;shots:number;xg:number;draw:number;homeWin:number;awayWin:number;
  homeGoals:number;awayGoals:number;strongerGoalDiff:number;subs:number;};
function play(i:number,protect:number):Metrics {
  const s=fixture(i,seed,teams,{...DEFAULT_PARAMS,aiProtectMinute:protect});
  if(aiMode==='one')s.aiSides=[false,true];
  const strength:[number,number]=[0,1].map(side=>{
    const xi=s.players.filter(p=>p.side===side&&p.onPitch);
    return xi.reduce((sum,p)=>sum+playerValue(p,p.slotRole),0)/Math.max(1,xi.length);
  }) as [number,number];
  const stronger:0|1=strength[0]>=strength[1]?0:1,weaker=(1-stronger) as 0|1;
  startMatch(s);runToEnd(s);
  if(!s.done)throw Error('未完场 '+i);
  const [home,away]=s.stats;
  return {goals:home.goals+away.goals,shots:home.shots+away.shots,xg:home.xg+away.xg,
    draw:+(home.goals===away.goals),homeWin:+(home.goals>away.goals),awayWin:+(home.goals<away.goals),
    homeGoals:home.goals,awayGoals:away.goals,strongerGoalDiff:s.stats[stronger].goals-s.stats[weaker].goals,
    subs:s.subsUsed[0]+s.subsUsed[1]};
}
function mean(xs:number[]){return xs.reduce((a,b)=>a+b,0)/xs.length;}
function paired(name:keyof Metrics,base:Metrics[],candidate:Metrics[]){
  const d=base.map((r,i)=>candidate[i][name]-r[name]);
  const delta=mean(d),sd=Math.sqrt(d.reduce((sum,v)=>sum+(v-delta)**2,0)/Math.max(1,d.length-1));
  const half=1.96*sd/Math.sqrt(d.length);
  return {baseline:+mean(base.map(r=>r[name])).toFixed(4),candidate:+mean(candidate.map(r=>r[name])).toFixed(4),
    delta:+delta.toFixed(4),ci95:[+(delta-half).toFixed(4),+(delta+half).toFixed(4)]};
}
const rows=await parallel(import.meta.url,n,i=>({base:play(i,60),candidate:play(i,70)}));
if(!rows)process.exit(0);
const results=rows!;
const base=results.map(r=>r.base),candidate=results.map(r=>r.candidate);
const report={pairs:n,mode,seed,aiMode,teams:results.length?fixture(0,seed,teams).teams.map(t=>t.name):[],
  changed:{aiProtectMinute:{baseline:60,candidate:70}},
  metrics:Object.fromEntries((Object.keys(base[0]) as (keyof Metrics)[]).map(k=>[k,paired(k,base,candidate)]))};
const json=JSON.stringify(report,null,2)+'\n';console.log(json);if(output)writeFileSync(output,json);
