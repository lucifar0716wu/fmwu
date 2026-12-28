/** 每副球员在相同对手、种子和开球条件下只换一次阵型。兼顾本职阵型与对手阵型。 */
import {writeFileSync} from 'node:fs';
import {createMatch,DEFAULT_PARAMS,demoTeams,RNG,runToEnd,setFormation,startMatch} from '../src/engine/engine';
import type {Team,Side} from '../src/engine/types';
import {parallel} from './lib/parallel';
import {estimate,mean,round} from './lib/study';
import {realTeams} from './lib/fixtures';

const [count='128',rawSeed='90521',output,mode='demo']=process.argv.slice(2);
const n=Number(count), seed=Number(rawSeed);
if(!Number.isSafeInteger(n)||n<64||n%32!==0||!Number.isSafeInteger(seed)||!['demo','real'].includes(mode))throw Error('请使用至少 64 且为 32 倍数的样本数、整数种子及 demo/real');
const choices=['4-4-2','4-3-3','4-2-3-1','3-5-2'];
const params={...DEFAULT_PARAMS,homeAdv:0,homeShotK:0};
const roster=mode==='real'?realTeams(null):demoTeams(new RNG(5512026));
if(!roster||roster.length<2)throw Error('未找到可用于阵型实验的球队');
const results=await parallel(import.meta.url,n,i=>{
  const template=mode==='demo'?demoTeams(new RNG(seed*37+i))[i%2]:roster[i%roster.length];
  const side=(i>>1&1) as Side;
  const first=(i>>2&1) as Side;
  const rival=choices[i>>3&3];
  const mirror:Team={...structuredClone(template),name:'镜像队',short:'MIR'};
  function trial(shape:string){
    const s=createMatch([template,mirror],seed*7919+i,params,first);
    s.aiSides=[false,false];
    if((i>>5&1)===1)s.dir=[-1,1];
    for(const team of [0,1] as const) {
      if(!setFormation(s,team,team===side?shape:rival))throw Error('初始阵型失败');
    }
    startMatch(s);
    runToEnd(s);
    if(!s.done)throw Error('比赛未结束');
    const own=s.stats[side],against=s.stats[1-side];
    const shots=s.events.filter(e=>e.type==='shot'&&e.side===side);
    const byGroup=(...groups:string[])=>shots.reduce((n,e)=>n+(groups.includes(e.shotGroup??'')?e.xg:0),0);
    const phases={
      passes:own.passes,accuracy:own.passesOk/Math.max(1,own.passes),counters:own.counters,
      poss:s.possTicks[side]/Math.max(1,s.possTicks[0]+s.possTicks[1]),
      highWins:own.highWins,wide:own.widePasses,crosses:own.crosses,cutbacks:own.cutbacks,overlaps:own.overlapRuns,
      wideXg:byGroup('WIDE','WB','FB'),stXg:byGroup('ST'),centralXg:byGroup('CM','DM','AM'),
      header:shots.filter(e=>e.shotKind==='header').reduce((a,e)=>a+e.xg,0),
      one:shots.filter(e=>e.oneOnOne).length,
      perShot:own.xg/Math.max(1,own.shots),shots:own.shots,
    };
    return {phases,xg:own.xg,xga:against.xg,xgd:own.xg-against.xg,gd:own.goals-against.goals,shots:own.shots};
  }
  return {native:template.formation,rival,match:choices.map(trial)};
});
if(!results)process.exit(0);
function summarize(rows:NonNullable<typeof results>){
  return choices.map((name,j)=>{
    const sample=rows.map(r=>r.match[j]);
    const processes=Object.fromEntries((Object.keys(sample[0].phases) as (keyof typeof sample[0]['phases'])[]).map(k=>[k,round(mean(sample.map(m=>m.phases[k])))]));
    return {name,n:sample.length,processes,for:round(mean(sample.map(m=>m.xg))),against:round(mean(sample.map(m=>m.xga))),
      xgd:estimate(sample.map(m=>m.xgd)),gd:estimate(sample.map(m=>m.gd)),
      vs442:estimate(rows.map(r=>r.match[j].xgd-r.match[0].xgd))};
  });
}
const by=(key:'native'|'rival')=>Object.fromEntries([...new Set(results.map(r=>r[key]))].map(name=>[name,summarize(results.filter(r=>r[key]===name))]));
const report={seed,mode,n,teams:roster.slice(0,2).map(t=>t.name),matches:n*choices.length,ai:false,homeAdv:0,homeShotK:0,
  note:'xgd 为己方 xG 减对手 xG。vs442 为同一副阵容与对手下改阵后的净 xG 变化。按阵容配对，分组仅作探索。',
  overall:summarize(results),byNative:by('native'),byRival:by('rival')};
console.log(JSON.stringify(report.overall));
if(output)writeFileSync(output,JSON.stringify(report,null,2)+'\n');
