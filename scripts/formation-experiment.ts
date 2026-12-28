/** Paired formation comparison with identical squads and balanced side/kickoff. */
import { writeFileSync } from 'node:fs';
import { createMatch, demoTeams, RNG, runToEnd, setFormation, startMatch } from '../src/engine/engine';
import { parallel } from './lib/parallel';
import type { Team } from '../src/engine/types';

const [rawN='80',rawSeed='2026',output]=process.argv.slice(2);
const n=Number(rawN),seed=Number(rawSeed);
if(!Number.isInteger(n)||n<40||n%4!==0)throw Error('阵型配对必须为至少 40 的 4 倍数，确保 side 和先开球各平衡');
const source=demoTeams(new RNG(5512026))[0];
function clone():Team {
  return {...source,name:'镜像竞技',short:'MIR',players:source.players.map(p=>({...p,attr:{...p.attr}})),
    subs:source.subs.map(p=>({...p,attr:{...p.attr}}))};
}
type Metrics={goals:number;shots:number;xg:number;passes:number;passLength:number;accuracy:number;possession:number;corners:number;fouls:number;tackles:number};
const formations=['4-3-3','4-2-3-1','3-5-2'] as const;
function play(index:number,formation:string,changed:boolean):Metrics {
  const teams:[Team,Team]=[clone(),clone()];
  const s=createMatch(teams,seed*7919+index,undefined,Math.floor(index/2)%2 as 0|1);
  s.aiSides=[false,false];
  if(!setFormation(s,0,'4-4-2')||!setFormation(s,1,'4-4-2'))throw Error('基准阵型设置失败');
  if(changed&&!setFormation(s,index%2 as 0|1,formation))throw Error('切换阵型失败 '+formation);
  startMatch(s);runToEnd(s);
  if(!s.done)throw Error(`未完场 ${index}/${formation}`);
  const side=index%2,st=s.stats[side],other=1-side;
  const total=s.possTicks[0]+s.possTicks[1];
  return {goals:st.goals,shots:st.shots,xg:st.xg,passes:st.passes,
    passLength:st.passes?st.passMetres/st.passes:0,accuracy:st.passes?st.passesOk/st.passes:0,
    possession:total?s.possTicks[side]/total:0.5,corners:st.corners,fouls:st.fouls,tackles:st.tackles};
}
function mean(a:number[]):number{return a.reduce((sum,v)=>sum+v,0)/Math.max(1,a.length)}
function compare(rows:Array<{base:Metrics;test:Metrics}>,key:keyof Metrics) {
  const a=rows.map(r=>r.base[key]),b=rows.map(r=>r.test[key]),diff=b.map((v,i)=>v-a[i]);
  const delta=mean(diff),sd=Math.sqrt(diff.reduce((sum,v)=>sum+(v-delta)**2,0)/Math.max(1,diff.length-1));
  const half=1.96*sd/Math.sqrt(diff.length);
  return {base:+mean(a).toFixed(3),test:+mean(b).toFixed(3),delta:+delta.toFixed(3),
    ci95:[+(delta-half).toFixed(3),+(delta+half).toFixed(3)],signal:delta-half>0||delta+half<0};
}
const results=await parallel(import.meta.url,n,index=>{
  const base=play(index,'4-4-2',false);
  return Object.fromEntries(formations.map(formation=>[
    formation,{base,test:play(index,formation,true)}
  ]));
});
if(!results)process.exit(0);
const metrics=['goals','shots','xg','passes','passLength','accuracy','possession','corners','fouls','tackles'] as const;
const report={pairs:n,seed,teamSeed:5512026,baseFormation:'4-4-2',changedSideBalanced:true,firstKickBalanced:true,
  scenarios:formations.map(formation=>({formation,pairs:n,metrics:Object.fromEntries(metrics.map(key=>[
    key,compare(results.map(r=>r[formation]),key)
  ]))}))};
const json=JSON.stringify(report,null,2)+'\n';console.log(json);if(output)writeFileSync(output,json);
