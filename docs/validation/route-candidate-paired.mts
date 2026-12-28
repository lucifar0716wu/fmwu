/** Paired difference-in-differences for the last-third route preference candidate. */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as baseline from '../../src/engine/engine';
import { realTeams } from '../../scripts/lib/fixtures';
import { parallel } from '../../scripts/lib/parallel';

const candidateRoot=process.env.FM_ROUTE_CANDIDATE_ROOT??'.shots2/channel-final-pass-20261225';
const candidate=await import(pathToFileURL(resolve(candidateRoot,'src/engine/engine.ts')).href);

const [rawN='120',mode='real',rawSeed='826120',output]=process.argv.slice(2);
const n=Number(rawN),seed=Number(rawSeed);
if(!Number.isInteger(n)||n<20||n%4!==0||!Number.isSafeInteger(seed)||!['demo','real'].includes(mode))
  throw Error('usage: route-candidate-paired [pairs divisible by 4] [demo|real] [seed] [output]');
const teams=mode==='real'?realTeams(null)?.slice(0,2):baseline.demoTeams(new baseline.RNG(5512026));
if(!teams||teams.length!==2)throw Error('fixture setup failed');

type Row={widePasses:number;crosses:number;cutbacks:number;xg:number;shots:number;boxShots:number;shotQuality:number;netXg:number;wideXg:number};
function play(engine:typeof baseline,level:number,index:number):Row {
  const subject=index%2, firstKick=(Math.floor(index/2)%2) as 0|1;
  const pair=(subject===0?teams:[teams[1],teams[0]]) as [typeof teams[number],typeof teams[number]];
  const state=engine.createMatch(structuredClone(pair),seed*7919+index,engine.DEFAULT_PARAMS,firstKick);
  state.aiSides=[false,false];
  engine.setTactics(state,subject,{progChannel:level},'route candidate paired study');
  engine.startMatch(state);engine.runToEnd(state);
  if(!state.done)throw Error('match did not finish '+index);
  const own=state.stats[subject],opp=state.stats[1-subject];
  const shots=state.events.filter(e=>e.type==='shot'&&e.side===subject);
  const wide=shots.filter(e=>e.shotGroup==='WIDE'||e.shotGroup==='WB'||e.shotGroup==='FB');
  const box=shots.filter(e=>{
    const direction=e.attackDir??(e.half===state.half?state.dir[subject]:-state.dir[subject]);
    return (direction===1?105-e.x:e.x)<=16.5&&Math.abs(e.y-34)<=20.16;
  });
  return {widePasses:own.widePasses,crosses:own.crosses,cutbacks:own.cutbacks,xg:own.xg,shots:own.shots,
    boxShots:box.length,shotQuality:own.shots?own.xg/own.shots:0,netXg:own.xg-opp.xg,
    wideXg:wide.reduce((sum,e)=>sum+e.xg,0)};
}
const rows=await parallel(import.meta.url,n,index=>({
  baseLow:play(baseline,.35,index),baseHigh:play(baseline,.65,index),
  candidateLow:play(candidate,.35,index),candidateHigh:play(candidate,.65,index),
}));
if(!rows)process.exit(0);
const avg=(xs:number[])=>xs.reduce((a,b)=>a+b,0)/xs.length;
const metrics=(Object.keys(rows[0].baseLow) as (keyof Row)[]).map(metric=>{
  const base=rows.map(r=>r.baseHigh[metric]-r.baseLow[metric]);
  const test=rows.map(r=>r.candidateHigh[metric]-r.candidateLow[metric]);
  const change=test.map((value,i)=>value-base[i]);
  const estimate=(values:number[])=>{
    const mean=avg(values),sd=Math.sqrt(values.reduce((sum,value)=>sum+(value-mean)**2,0)/(values.length-1));
    const half=1.96*sd/Math.sqrt(values.length);
    return {mean:+mean.toFixed(4),ci95:[+(mean-half).toFixed(4),+(mean+half).toFixed(4)]};
  };
  return {metric,baseline:estimate(base),candidate:estimate(test),candidateMinusBaseline:estimate(change)};
});
const report={mode,seed,pairs:n,channelLevels:[.35,.65],teams:teams.map(t=>t.name),metrics};
const json=JSON.stringify(report,null,2)+'\n';console.log(json);if(output)writeFileSync(output,json);
