/** Default-tactic equivalence between the current engine and route candidate. */
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as baseline from '../../src/engine/engine';
import { realTeams } from '../../scripts/lib/fixtures';
import { parallel } from '../../scripts/lib/parallel';

const candidateRoot=process.env.FM_ROUTE_CANDIDATE_ROOT??'.shots2/channel-final-pass-20261225';
const candidate=await import(pathToFileURL(resolve(candidateRoot,'src/engine/engine.ts')).href);

const [rawN='24',rawSeed='927401',output]=process.argv.slice(2);
const n=Number(rawN),seed=Number(rawSeed);
if(!Number.isInteger(n)||n<12||!Number.isSafeInteger(seed))throw Error('usage: route-neutral-equivalence [matches per mode] [seed] [output]');
const demo=baseline.demoTeams(new baseline.RNG(5512026));
const real=realTeams(null)?.slice(0,2);
const ui=realTeams(null,'ui')?.slice(0,2);
if(!real||!ui)throw Error('real or UI fixtures unavailable');
const modes=[['demo',demo],['real',real],['ui',ui]] as const;
function play(engine:typeof baseline,teams:typeof demo,index:number){
  const pair=(index%2===0?teams:[teams[1],teams[0]]) as [typeof teams[number],typeof teams[number]];
  const state=engine.createMatch(structuredClone(pair),seed*7919+index,engine.DEFAULT_PARAMS,(Math.floor(index/2)%2) as 0|1);
  state.aiSides=[true,true];engine.startMatch(state);engine.runToEnd(state);
  if(!state.done)throw Error('match did not finish '+index);
  const rng=state.rng as unknown as {a:number};
  const signature=JSON.stringify({stats:state.stats,events:state.events,timeline:state.timeline,activity:state.activity,
    possessionRuns:state.possessionRuns,players:state.players.map(p=>p.st),subsUsed:state.subsUsed,
    tactics:state.tactics,formation:state.formation,coach:state.coach,rng:rng.a,matchTicks:state.matchTicks,clock:state.clock});
  return createHash('sha256').update(signature).digest('hex');
}
const results=[];
for(const [mode,teams] of modes){
  const rows=await parallel(import.meta.url,n,index=>{
    const base=play(baseline,teams,index),test=play(candidate,teams,index);
    return {index,equal:base===test,...(base===test?{}:{baselineHash:base,candidateHash:test})};
  });
  // Worker shards send their assigned rows and must stop after the first mode.
  if(!rows)process.exit(0);
  const mismatches=rows.filter(row=>!row.equal);
  results.push({mode,matches:n,matchesCompared:2*n,mismatches:mismatches.length,samples:mismatches.slice(0,3)});
  if(mismatches.length)throw Error(mode+' default-tactic divergence '+JSON.stringify(mismatches.slice(0,3)));
}
const report={seed,channelDefault:.5,channelBiasDefault:0,ai:true,results};
const json=JSON.stringify(report,null,2)+'\n';console.log(json);if(output)writeFileSync(output,json);
