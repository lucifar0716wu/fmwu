/** Paired, fixed-squad tactical experiments. Each pair changes one field only. */
import { writeFileSync } from 'node:fs';
import { createMatch, DEFAULT_PARAMS, demoTeams, RNG, runToEnd, setTactics, startMatch } from '../src/engine/engine';
import { realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';
import type { Tactics } from '../src/engine/types';

const [rawN='120', mode='demo', rawSeed='2026', output, profile='broad'] = process.argv.slice(2);
const n=Number(rawN), seed=Number(rawSeed);
if(!Number.isInteger(n)||n<20)throw Error('配对数至少为 20');
if(!['demo','real'].includes(mode)||!Number.isSafeInteger(seed)||n%4!==0)throw Error('请选择 demo/real、整数种子及 4 的倍数场次');
if(!['broad','moderate'].includes(profile))throw Error('profile 必须是 broad 或 moderate');
const teams=mode==='real'?realTeams(null)?.slice(0,2):demoTeams(new RNG(5512026));
if(!teams||teams.length<2)throw Error('缺少实验阵容');
const [subject,opponent]=teams;
const levels=profile==='moderate'?{direct:[0.35,0.65],pressing:[0.35,0.65],channel:[0.35,0.65],line:[0.35,0.65]}:
  {direct:[0.15,0.85],pressing:[0.2,0.9],channel:[0.15,0.85],line:[0.15,0.85]};

const scenarios=[
  {name:'短传 vs 直接进攻',a:{directness:levels.direct[0]},b:{directness:levels.direct[1]},metrics:['passLength','passes','accuracy','possession','xg','shots']},
  {name:'低压迫 vs 高位逼抢',a:{pressing:levels.pressing[0]},b:{pressing:levels.pressing[1]},metrics:['pressTicks','highPressTicks','tackles','fouls','endFitness']},
  {name:'中路 vs 边路推进',a:{progChannel:levels.channel[0]},b:{progChannel:levels.channel[1]},metrics:['widePasses','crosses','cutbacks','xg','shots','corners']},
  {name:'内套 vs 边后卫套边',a:{overlap:0.2},b:{overlap:0.8},metrics:['wideRuns','overlapTargets','overlapReceives','overlapDeliveries','widePasses','crosses','cutbacks','farTargets','farFinishes','xg','shots']},
  {name:'保持阵型 vs 快速反击',a:{attackTransition:0},b:{attackTransition:1},metrics:['regainProgressRate','regains','progressions','counterShots','possession','shots','xg']},
  {name:'低防线 vs 高防线',a:{line:levels.line[0]},b:{line:levels.line[1]},metrics:['lineDepth','opponentXg','opponentGoals','opponentOffsides','offsides']},
] as const;

type Metrics={regainProgressRate:number;regains:number;progressions:number;counterShots:number;passLength:number;passes:number;accuracy:number;possession:number;xg:number;shots:number;goals:number;wideRuns:number;crosses:number;
  overlapTargets:number;overlapReceives:number;overlapDeliveries:number;farTargets:number;farFinishes:number;
  pressTicks:number;highPressTicks:number;tackles:number;fouls:number;endFitness:number;widePasses:number;cutbacks:number;
  corners:number;lineDepth:number;opponentXg:number;opponentGoals:number;opponentOffsides:number;offsides:number;
  shotQuality:number;boxShots:number;wideShots:number;opponentShots:number;netXg:number;wideXg:number};
function run(index:number,patch:Partial<Tactics>):Metrics {
  const side=(index%2) as 0|1;
  const s=createMatch(side===0?[subject,opponent]:[opponent,subject],seed*7919+index,DEFAULT_PARAMS,(Math.floor(index/2)%2) as 0|1);
  s.aiSides=[false,false];
  const before=s.tactics[side];
  const after=setTactics(s,side,patch,'配对实验');
  const changed=(Object.keys(after) as (keyof Tactics)[]).filter(k=>after[k]!==before[k]);
  if(changed.length!==1||after[changed[0]]!==patch[changed[0]])throw Error('实验必须只修改一个有效战术变量');
  startMatch(s);runToEnd(s);
  if(!s.done)throw Error('未完场 '+index);
  const a=s.stats[side],b=s.stats[1-side],players=s.players.filter(p=>p.side===side&&p.onPitch);
  const shots=s.events.filter(e=>e.type==='shot'&&e.side===side);
  if(shots.length!==a.shots)throw Error('射门事件与统计不符 '+index);
  const wide=shots.filter(e=>e.shotGroup==='WIDE'||e.shotGroup==='WB'||e.shotGroup==='FB');
  const box=shots.filter(e=>{
    const direction=e.attackDir??(e.half===s.half?s.dir[side]:-s.dir[side]);
    return (direction===1?105-e.x:e.x)<=16.5 && Math.abs(e.y-34)<=20.16;
  });
  return {
    shotQuality:a.shots?a.xg/a.shots:0,boxShots:box.length,wideShots:wide.length,
    opponentShots:b.shots,netXg:a.xg-b.xg,wideXg:wide.reduce((sum,e)=>sum+e.xg,0),
    regainProgressRate:100*a.counters/Math.max(1,a.regainsInBuildUp),regains:a.regainsInBuildUp,progressions:a.counters,counterShots:a.counterShots,
    passLength:a.passes?a.passMetres/a.passes:0,passes:a.passes,accuracy:a.passes?a.passesOk/a.passes:0,
    possession:s.possTicks[0]+s.possTicks[1]?s.possTicks[side]/(s.possTicks[0]+s.possTicks[1]):0.5,
    xg:a.xg,shots:a.shots,goals:a.goals,pressTicks:a.pressTicks,highPressTicks:a.highPressTicks,
    tackles:a.tackles,fouls:a.fouls,endFitness:players.reduce((sum,p)=>sum+p.stamina,0)/Math.max(1,players.length),
    wideRuns:a.overlapRuns,crosses:a.crosses,overlapTargets:a.overlapTargets,overlapReceives:a.overlapReceives,
    overlapDeliveries:a.overlapDeliveries,farTargets:a.farTargets,farFinishes:a.farFinishes,widePasses:a.widePasses,cutbacks:a.cutbacks,corners:a.corners,
    lineDepth:a.lineSamples?a.lineSum/a.lineSamples:0,opponentXg:b.xg,opponentGoals:b.goals,opponentOffsides:b.offsides,offsides:a.offsides,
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
  const outcomes=['xg','opponentXg','netXg','shots','opponentShots','boxShots','shotQuality',
    'wideShots','wideXg','widePasses','crosses','cutbacks','endFitness'] as const;
  const metrics=Object.fromEntries([...new Set([...sc.metrics,...outcomes])].map(k=>[k,compare(paired,k)]));
  const changed=Object.keys(sc.a)[0];
  const primaryMetric=({directness:'passLength',pressing:'highPressTicks',progChannel:'widePasses',overlap:'wideRuns',attackTransition:'regainProgressRate',line:'lineDepth'} as Record<string,string>)[changed];
  return {name:sc.name,changed,a:Object.values(sc.a)[0],b:Object.values(sc.b)[0],pairs:n,primaryMetric,
    primaryDirectionSupported:metrics[primaryMetric].ci95[0]>0,metrics};
});
const json=JSON.stringify({mode,teams:[subject.name,opponent.name],teamSeed:mode==='demo'?5512026:undefined,matchSeed:seed,pairs:n,profile,balancedSideAndKick:true,ai:false,scenarios:report},null,2)+'\n';
console.log(json);
if(output)writeFileSync(output,json);
