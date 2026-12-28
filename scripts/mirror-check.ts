/** 关闭两种主场修正，让每副完全相同的阵容遍历身份、先开球、初始方向。 */
import { writeFileSync } from 'node:fs';
import { createMatch, DEFAULT_PARAMS, demoTeams, runToEnd, startMatch, RNG } from '../src/engine/engine';
import type { Team } from '../src/engine/types';
import { parallel } from './lib/parallel';
import { estimate, mean, round } from './lib/study';

const [count='100', output, rawSeed='71000', ai='off', rawSquad='91000'] = process.argv.slice(2);
const n=Number(count), seed=Number(rawSeed), squadBase=Number(rawSquad);
if (!Number.isInteger(n)||n<20||!Number.isSafeInteger(seed)||!Number.isSafeInteger(squadBase)||!['on','off'].includes(ai))
  throw Error('镜像检查需要至少 20 组，整数种子，可选 on/off');
const params={...DEFAULT_PARAMS,homeAdv:0,homeShotK:0};
function play(i:number) {
  const source=demoTeams(new RNG(squadBase+i))[i%2];
  const mirror:Team={...structuredClone(source),name:'镜像队',short:'MIR',color:'#2f6fd6'};
  const matches=[];
  for(const sourceSide of [0,1] as const) for(const firstKick of [0,1] as const) for(const reversed of [0,1] as const) {
    const pair:[Team,Team]=sourceSide===0?[source,mirror]:[mirror,source];
    // 每格独立随机流。相同球队改名并重用相同种子会令身份差机械归零。
    const matchSeed=seed+i*8+sourceSide*4+firstKick*2+reversed;
    const s=createMatch(pair,matchSeed,params,firstKick);
    s.aiSides=[ai==='on',ai==='on'];
    if(reversed) s.dir=[-1,1];
    startMatch(s);
    runToEnd(s);
    if(!s.done || s.dir[0] !== (reversed?1:-1))throw Error('未完场或换边错误 '+matchSeed);
    const restarts=s.events.filter(e=>e.type==='kickoff');
    if(restarts[0]?.side!==firstKick || restarts.find(e=>e.half===2)?.side!==1-firstKick)
      throw Error('半场先开球权未轮换 '+matchSeed);
    const openingGoals=[0,0], openingXg=[0,0], halfGoals=[0,0], halfXg=[0,0];
    for(const e of s.events){
      const h=e.half-1, sign=e.side===firstKick?1:-1;
      const early=e.clock-h*2700<300;
      if(e.type==='goal'){halfGoals[h]+=sign; if(early)openingGoals[h]+=sign;}
      if(e.type==='shot'){halfXg[h]+=sign*e.xg; if(early)openingXg[h]+=sign*e.xg;}
    }
    const [a,b]=s.stats;
    if(halfGoals[0]+halfGoals[1] !== (firstKick===0?1:-1)*(a.goals-b.goals))throw Error('分半场进球不一致 '+matchSeed);
    matches.push({sourceSide,firstKick,reversed,matchSeed,openingGoals,openingXg,halfGoals,halfXg,goals:a.goals-b.goals,shots:a.shots-b.shots,xg:a.xg-b.xg,
      possession:(s.possTicks[0]-s.possTicks[1])/Math.max(1,s.possTicks[0]+s.possTicks[1]),
      goalsPerTeam:(a.goals+b.goals)/2,shotsPerTeam:(a.shots+b.shots)/2});
  }
  return matches;
}
const rows=await parallel(import.meta.url,n,play);
if(rows){
  const factors=['side','sourceSide','firstKick','reversed'] as const;
  const effects=Object.fromEntries(factors.map(factor=>[factor,Object.fromEntries(
    (['goals','shots','xg','possession'] as const).map(k=>[k,estimate(rows.map(block=>
      mean(block.map(r=>r[k]*(factor==='side'||r[factor]===0?1:-1)))))])
  )]));
  const all=rows.flat(), goals=mean(all.map(r=>r.goalsPerTeam)),shots=mean(all.map(r=>r.shotsPerTeam));
  const means={sourceGoals:round(goals+effects.sourceSide.goals.delta/2),mirrorGoals:round(goals-effects.sourceSide.goals.delta/2),
    sourceShots:round(shots+effects.sourceSide.shots.delta/2),mirrorShots:round(shots-effects.sourceSide.shots.delta/2),
    side0Goals:round(goals+effects.side.goals.delta/2),side1Goals:round(goals-effects.side.goals.delta/2)};
  const firstKickerByHalf=Object.fromEntries((['halfGoals','halfXg','openingGoals','openingXg'] as const)
    .map(k=>[k,[0,1].map(h=>estimate(rows.map(block=>mean(block.map(r=>r[k][h])))))]));
  const report={pairs:n,matches:all.length,seed,squadBase,ai,homeAdv:params.homeAdv,homeShotK:params.homeShotK,
    firstKickerByHalf,openingWindowMinutes:5,
    contrasts:{side:'0 minus 1',sourceSide:'source minus clone',firstKick:'first kick minus second kick',
      reversed:'starts attacking +X minus -X'},independentSeeds:all.length,cluster:'squad',means,effects,
    sourceMinusMirrorGoals:effects.sourceSide.goals};
  const json=JSON.stringify(report,null,2)+'\n';
  console.log(JSON.stringify({means,effects}));
  if(output && output!=='-')writeFileSync(output,json);
  for(const f of factors){
    for(const [metric,limit] of Object.entries({goals:.18,xg:.18,shots:1.5,possession:.035})){
      const effect=effects[f][metric];
      if(Math.abs(effect.delta)>limit && effect.ci95[0]*effect.ci95[1]>0)throw Error(f+' '+metric+' 存在稳定的大幅偏差');
    }
  }
}
