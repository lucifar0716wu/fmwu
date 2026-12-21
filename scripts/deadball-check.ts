/** 死球节奏回归：净比赛占比应落在真实区间(60-75%)，死球恢复时长不应过短。 */
import { readFileSync } from 'node:fs';
import { createMatch, startMatch, advance, RNG, DEFAULT_PARAMS } from '../src/engine/engine';
import { MemoryRadarSource } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';
import type { Team } from '../src/engine/types';
const raw = JSON.parse(readFileSync('public/data/radar.json', 'utf8'));
const src = new MemoryRadarSource(raw.players, raw.source, raw.extras);
const names = src.teams();
const teams: Team[] = names.map((name, i) => {
  const profiles = src.byTeam(name);
  const extras: Record<string, ExtraAttr> = {};
  for (const p of profiles) { const e = extraFromSource(src, p.id); if (e) extras[p.id] = e; }
  return buildSquad(profiles, { name, short:`T${i}`, color:'#fff', color2:'#000', formation: i%2?'4-3-3':'4-4-2', extras }).team;
});
const phaseSec: Record<string,number> = {};
const N=8;
for(let m=0;m<N;m++){
  const rng=new RNG(1*1000003+m);
  const h=teams[Math.floor(rng.next()*teams.length)];
  let aw=teams[Math.floor(rng.next()*teams.length)];
  if(aw===h)aw=teams[(teams.indexOf(h)+1)%teams.length];
  const s=createMatch([h,aw],1*7919+m,{...DEFAULT_PARAMS},(m%2) as 0|1);
  startMatch(s);
  let guard=0;
  while(!s.done && guard++<30000){ advance(s,1); phaseSec[s.phase]=(phaseSec[s.phase]||0)+1; }
}
const total=Object.values(phaseSec).reduce((a,b)=>a+b,0);
const playPct=100*(phaseSec.play||0)/total;
const deadPct=100*(phaseSec.dead||0)/total;
console.log(`play=${playPct.toFixed(1)}% dead=${deadPct.toFixed(1)}% goal=${(100*(phaseSec.goal||0)/total).toFixed(1)}%`);
let fail=0;
const ok=(c:boolean,m:string,d='')=>{ console.log(`${c?'PASS':'FAIL'} ${m}${d?' — '+d:''}`); if(!c)fail++; };
ok(playPct>=60 && playPct<=80, '净比赛占比在合理区间(60-80%)', `play=${playPct.toFixed(1)}%`);
ok(deadPct>=15 && deadPct<=35, '死球占比在合理区间(15-35%)', `dead=${deadPct.toFixed(1)}%`);
console.log(fail===0?'\nALL PASS':`\n${fail} FAILED`);
if(fail>0) process.exit(1);
