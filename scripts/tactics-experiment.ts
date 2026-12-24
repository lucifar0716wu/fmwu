/** Paired, fixed-squad tactical experiments. Each pair changes one field only. */
import { writeFileSync } from 'node:fs';
import { createMatch, DEFAULT_PARAMS, demoTeams, RNG, runToEnd, setTactics, startMatch } from '../src/engine/engine';
import { parallel } from './lib/parallel';
import type { Tactics } from '../src/engine/types';

const [rawN='120', mode='demo', rawSeed='2026', output, profile='broad'] = process.argv.slice(2);
const n=Number(rawN), seed=Number(rawSeed);
if(!Number.isInteger(n)||n<20)throw Error('配对数至少为 20');
if(mode!=='demo')throw Error('当前配对实验固定使用虚构球队，真实球队对照另行运行');
if(!['broad','moderate'].includes(profile))throw Error('profile 必须是 broad 或 moderate');
const teams=demoTeams(new RNG(5512026));
const levels=profile==='moderate'?{direct:[0.35,0.65],pressing:[0.35,0.65],channel:[0.35,0.65],line:[0.35,0.65]}:
  {direct:[0.15,0.85],pressing:[0.2,0.9],channel:[0.15,0.85],line:[0.15,0.85]};

const scenarios=[
  {name:'短传 vs 直接进攻',a:{directness:levels.direct[0]},b:{directness:levels.direct[1]},metrics:['passLength','passes','accuracy','possession','xg','shots']},
  {name:'低压迫 vs 高位逼抢',a:{pressing:levels.pressing[0]},b:{pressing:levels.pressing[1]},metrics:['pressTicks','highPressTicks','tackles','fouls','endFitness']},
  {name:'中路 vs 边路推进',a:{progChannel:levels.channel[0]},b:{progChannel:levels.channel[1]},metrics:['widePasses','cutbacks','xg','shots','corners']},
  {name:'低防线 vs 高防线',a:{line:levels.line[0]},b:{line:levels.line[1]},metrics:['lineDepth','opponentXg','opponentGoals','offsides']},
] as const;

type Metrics={passLength:number;passes:number;accuracy:number;possession:number;xg:number;shots:number;goals:number;
  pressTicks:number;highPressTicks:number;tackles:number;fouls:number;endFitness:number;widePasses:number;cutbacks:number;
  corners:number;lineDepth:number;opponentXg:number;opponentGoals:number;offsides:number};
function run(index:number,patch:Partial<Tactics>):Metrics {
  const s=createMatch(teams,seed*7919+index,undefined,(index%2) as 0|1);
  s.aiSides=[false,false];
  setTactics(s,0,patch,'配对实验');
  startMatch(s);runToEnd(s);
  const a=s.stats[0],b=s.stats[1],players=s.players.filter(p=>p.side===0&&p.onPitch);
  return {
    passLength:a.passes?a.passMetres/a.passes:0,passes:a.passes,accuracy:a.passes?a.passesOk/a.passes:0,
    possession:s.possTicks[0]+s.possTicks[1]?s.possTicks[0]/(s.possTicks[0]+s.possTicks[1]):0.5,
    xg:a.xg,shots:a.shots,goals:a.goals,pressTicks:a.pressTicks,highPressTicks:a.highPressTicks,
    tackles:a.tackles,fouls:a.fouls,endFitness:players.reduce((sum,p)=>sum+p.stamina,0)/Math.max(1,players.length),
    widePasses:a.widePasses,cutbacks:a.cutbacks,corners:a.corners,
    lineDepth:a.lineSamples?a.lineSum/a.lineSamples:0,opponentXg:b.xg,opponentGoals:b.goals,offsides:a.offsides,
  };
}
function mean(values:number[]):number{return values.reduce((a,b)=>a+b,0)/Math.max(1,values.length)}
function compare(rows:Array<{a:Metrics;b:Metrics}>,metric:keyof Metrics){
  const av=rows.map(r=>r.a[metric]),bv=rows.map(r=>r.b[metric]),diff=bv.map((v,i)=>v-av[i]);
  const m=mean(diff),sd=Math.sqrt(diff.reduce((sum,v)=>sum+(v-m)**2,0)/Math.max(1,diff.length-1));
  const half=1.96*sd/Math.sqrt(diff.length);
  return {a:+mean(av).toFixed(3),b:+mean(bv).toFixed(3),delta:+m.toFixed(3),ci95:[+(m-half).toFixed(3),+(m+half).toFixed(3)],signal:m-half>0||m+half<0};
}

const rows=await parallel(import.meta.url,n,index=>{
  const result:Record<string,{a:Metrics;b:Metrics}>={};
  for(const sc of scenarios)result[sc.name]={a:run(index,sc.a),b:run(index,sc.b)};
  return result;
});
if(!rows)process.exit(0);
const report=scenarios.map(sc=>{
  const paired=rows.map(r=>r[sc.name]);
  return {name:sc.name,changed:Object.keys(sc.a)[0],a:Object.values(sc.a)[0],b:Object.values(sc.b)[0],pairs:n,
    metrics:Object.fromEntries(sc.metrics.map(k=>[k,compare(paired,k as keyof Metrics)]))};
});
const json=JSON.stringify({teamSeed:5512026,matchSeed:seed,pairs:n,profile,side0TacticsOnly:true,scenarios:report},null,2)+'\n';
console.log(json);
if(output)writeFileSync(output,json);
