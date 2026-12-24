/** Paired one-variable calibration of contested pass reception. */
import { writeFileSync } from 'node:fs';
import { DBG, resetDbg } from '../src/engine/debug';
import { createMatch, DEFAULT_PARAMS, demoTeams, runToEnd, RNG, startMatch } from '../src/engine/engine';
import { realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';

const [rawN='120',mode='demo',rawSeed='2026',output,rawCandidate='0.78']=process.argv.slice(2);
const n=Number(rawN),seed=Number(rawSeed);
const candidate=Number(rawCandidate);
if(!Number.isInteger(n)||n<60)throw Error('至少测试 60 个配对');
if(mode!=='demo'&&mode!=='real')throw Error('mode 必须为 demo 或 real');
if(!Number.isFinite(candidate)||candidate<0||candidate>1)throw Error('接应概率必须在 0 到 1 之间');
const teams=mode==='demo'?demoTeams(new RNG(5512026)):realTeams(null);
if(!teams||teams.length<2)throw Error('测试阵容不可用');
const pair:[typeof teams[number],typeof teams[number]]=[teams[0],teams[1]];

type Metrics={laneCuts:number;arrivalInterceptions:number;interceptions:number;passes:number;passesOk:number;
  shots:number;onTarget:number;xg:number;goals:number;corners:number;};
function run(i:number,arriveMateBase:number):Metrics {
  resetDbg();
  const s=createMatch(pair,seed*7919+i,{...DEFAULT_PARAMS,arriveMateBase},(i%2) as 0|1);
  s.aiSides=[false,false];
  startMatch(s);runToEnd(s);
  if(!s.done)throw Error('未完场 '+i);
  const [a,b]=s.stats;
  return {laneCuts:DBG.laneCuts,arrivalInterceptions:DBG.arriveIntercept,interceptions:a.interceptions+b.interceptions,
    passes:a.passes+b.passes,passesOk:a.passesOk+b.passesOk,shots:a.shots+b.shots,onTarget:a.onTarget+b.onTarget,
    xg:a.xg+b.xg,goals:a.goals+b.goals,corners:a.corners+b.corners};
}
const rows=await parallel(import.meta.url,n,i=>({base:run(i,0.72),candidate:run(i,candidate)}));
if(!rows)process.exit(0);
const results=rows!;
function mean(xs:number[]){return xs.reduce((a,b)=>a+b,0)/xs.length;}
function compare(key:keyof Metrics){
  const d=results.map(r=>r.candidate[key]-r.base[key]);
  const delta=mean(d),sd=Math.sqrt(d.reduce((sum,v)=>sum+(v-delta)**2,0)/Math.max(1,d.length-1));
  const half=1.96*sd/Math.sqrt(d.length);
  const baseline=mean(results.map(r=>r.base[key])),candidate=mean(results.map(r=>r.candidate[key]));
  return {baseline:+baseline.toFixed(3),candidate:+candidate.toFixed(3),delta:+delta.toFixed(3),
    ci95:[+(delta-half).toFixed(3),+(delta+half).toFixed(3)]};
}
const acc=(field:'base'|'candidate')=>mean(results.map(r=>r[field].passesOk/Math.max(1,r[field].passes)));
const report={pairs:n,mode,seed,teams:pair.map(t=>t.name),ai:false,changed:{arriveMateBase:{baseline:0.72,candidate}},
  metrics:Object.fromEntries((Object.keys(results[0].base) as (keyof Metrics)[]).map(k=>[k,compare(k)])),
  accuracy:{baseline:+acc('base').toFixed(4),candidate:+acc('candidate').toFixed(4),delta:+(acc('candidate')-acc('base')).toFixed(4)}};
const json=JSON.stringify(report,null,2)+'\n';console.log(json);if(output)writeFileSync(output,json);
