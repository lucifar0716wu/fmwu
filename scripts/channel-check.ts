/** Paired test of how strongly progChannel changes pass-target selection. */
import { writeFileSync } from 'node:fs';
import { createMatch, DEFAULT_PARAMS, demoTeams, runToEnd, RNG, setTactics, startMatch } from '../src/engine/engine';
import { realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';

const [rawN='120', mode='demo', rawSeed='2026', output] = process.argv.slice(2);
const n=Number(rawN), seed=Number(rawSeed);
if(!Number.isInteger(n)||n<60)throw Error('至少测试 60 个配对');
if(mode!=='real'&&mode!=='demo')throw Error('mode 必须为 real 或 demo');
const availableTeams=mode==='real'?realTeams(null):demoTeams(new RNG(5512026));
if(!availableTeams||availableTeams.length<2)throw Error('测试阵容不可用');
const pair:[typeof availableTeams[number],typeof availableTeams[number]]=[availableTeams[0],availableTeams[1]];

type Row={widePasses:number;cutbacks:number;passes:number;shots:number;onTarget:number;goals:number;xg:number;corners:number;};
function run(i:number,channelBiasStrength:number):Row {
  const p={...DEFAULT_PARAMS,channelBiasStrength};
  const s=createMatch(pair,seed*7919+i,p,(i%2) as 0|1);
  s.aiSides=[false,false];
  setTactics(s,0,{progChannel:0.85},'边路通道实验');
  startMatch(s);runToEnd(s);
  if(!s.done)throw Error('未完场 '+i);
  const a=s.stats[0];
  return {widePasses:a.widePasses,cutbacks:a.cutbacks,passes:a.passes,shots:a.shots,
    onTarget:a.onTarget,goals:a.goals,xg:a.xg,corners:a.corners};
}
const channels=[0.5,0];
const results=await parallel(import.meta.url,n,i=>({base:run(i,1),half:run(i,channels[0]),off:run(i,channels[1])}));
if(!results)process.exit(0);
const rows=results!;
function mean(xs:number[]){return xs.reduce((a,b)=>a+b,0)/xs.length;}
function compare(key:keyof Row,name:'half'|'off'){
  const d=rows.map(r=>r[name][key]-r.base[key]);
  const m=mean(d),sd=Math.sqrt(d.reduce((sum,v)=>sum+(v-m)**2,0)/Math.max(1,d.length-1));
  const half=1.96*sd/Math.sqrt(d.length);
  return {baseline:+mean(rows.map(r=>r.base[key])).toFixed(3),candidate:+mean(rows.map(r=>r[name][key])).toFixed(3),
    delta:+m.toFixed(3),ci95:[+(m-half).toFixed(3),+(m+half).toFixed(3)]};
}
const metrics=(name:'half'|'off')=>Object.fromEntries((Object.keys(rows[0].base) as (keyof Row)[]).map(k=>[k,compare(k,name)]));
const report={matchesPerCondition:n,mode,seed,teamPair:pair.map(t=>t.name),progChannel:0.85,pairedByIndex:true,
  halfStrength:{channelBiasStrength:0.5,metrics:metrics('half')},
  disabled:{channelBiasStrength:0,metrics:metrics('off')}};
const json=JSON.stringify(report,null,2)+'\n';console.log(json);if(output)writeFileSync(output,json);
