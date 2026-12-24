/** Paired mirror test balancing team identity, side and first kickoff. */
import { writeFileSync } from 'node:fs';
import { createMatch, demoTeams, runToEnd, startMatch, RNG } from '../src/engine/engine';
import type { Team } from '../src/engine/types';
import { parallel } from './lib/parallel';

const n = Number(process.argv[2] ?? 100);
const output=process.argv[3];
if (!Number.isInteger(n) || n < 20) throw Error('镜像配对至少 20 组');

type Metrics = { sourceGoals:number; mirrorGoals:number; sourceShots:number; mirrorShots:number; side0Goals:number; side1Goals:number };
function clone(source:Team):Team {
  return {...source,name:'镜像队',short:'MIR',color:'#2f6fd6',
    players:source.players.map(p=>({...p,attr:{...p.attr}})),
    subs:source.subs.map(p=>({...p,attr:{...p.attr}}))};
}
function play(i:number):Metrics {
  const source=demoTeams(new RNG(91000+i))[0];
  const baseSeed=71000+i;
  const m:Metrics={sourceGoals:0,mirrorGoals:0,sourceShots:0,mirrorShots:0,side0Goals:0,side1Goals:0};
  for(const sourceSide of [0,1] as const) for(const firstKick of [0,1] as const) {
    const mirror=clone(source);
    const sides:[Team,Team]=sourceSide===0?[source,mirror]:[mirror,source];
    const s=createMatch(sides,baseSeed,undefined,firstKick);
    s.aiSides=[false,false];
    startMatch(s);runToEnd(s);
    if(!s.done)throw Error(`未完场 ${i}`);
    const other=1-sourceSide;
    m.sourceGoals+=s.stats[sourceSide].goals;
    m.mirrorGoals+=s.stats[other].goals;
    m.sourceShots+=s.stats[sourceSide].shots;
    m.mirrorShots+=s.stats[other].shots;
    m.side0Goals+=s.stats[0].goals;
    m.side1Goals+=s.stats[1].goals;
  }
  return m;
}
const rows=await parallel(import.meta.url,n,play);
if(!rows)process.exit(0);
const means=Object.fromEntries(Object.keys(rows[0]).map(k=>[k,+((rows.reduce((sum,r)=>sum+r[k as keyof Metrics],0)/rows.length)/4).toFixed(3)]));
const diffs=rows.map(r=>(r.sourceGoals-r.mirrorGoals)/4);
const delta=diffs.reduce((a,b)=>a+b,0)/diffs.length;
const sd=Math.sqrt(diffs.reduce((a,b)=>a+(b-delta)**2,0)/Math.max(1,diffs.length-1));
const half=1.96*sd/Math.sqrt(diffs.length);
const json=JSON.stringify({pairs:n,matches:n*4,balanced:['team side','first kickoff'],means,sourceMinusMirrorGoals:{delta:+delta.toFixed(3),ci95:[+(delta-half).toFixed(3),+(delta+half).toFixed(3)]}},null,2)+'\n';
console.log(json);
if(output)writeFileSync(output,json);
