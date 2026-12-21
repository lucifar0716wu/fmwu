/** AI 自动换人/变阵回归：AI 控制的球队应该有换人，玩家控制的球队不应被干预。 */
import { readFileSync } from 'node:fs';
import { createMatch, runToEnd, RNG, DEFAULT_PARAMS } from '../src/engine/engine';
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
let fail = 0;
const ok = (c:boolean,m:string,d='')=>{ console.log(`${c?'PASS':'FAIL'} ${m}${d?' — '+d:''}`); if(!c)fail++; };

const N = 30;
let aiSubs=0, humanSubs=0, shifts=0, humanStaminaSubs=0;
for (let i=0;i<N;i++) {
  const rng=new RNG(1*1000003+i);
  const h=teams[Math.floor(rng.next()*teams.length)];
  let aw=teams[Math.floor(rng.next()*teams.length)];
  if(aw===h)aw=teams[(teams.indexOf(h)+1)%teams.length];
  const s=createMatch([h,aw],1*7919+i,{...DEFAULT_PARAMS},(i%2) as 0|1);
  // side0 = 玩家手控, side1 = AI
  s.aiSides = [false, true];
  runToEnd(s);
  humanSubs += s.subsUsed[0];
  aiSubs += s.subsUsed[1];
  shifts += s.aiFormationShifted[1] ? 1 : 0;
  // 玩家队的换人应该只有伤退（reason='伤退'），不应有体能换人
  humanStaminaSubs += s.events.filter(e => e.type === 'sub' && e.side === 0 && /体能/.test(e.detail||'')).length;
}
console.log(`${N}场: AI队换人=${aiSubs}(场均${(aiSubs/N).toFixed(2)}) 玩家队换人=${humanSubs}(其中伤退) AI变阵=${shifts}次`);
ok(aiSubs > 0, 'AI 球队会自动换人', `总换人=${aiSubs}`);
ok(humanStaminaSubs === 0, '玩家手控球队无自动体能换人', `体能换人=${humanStaminaSubs}`);
console.log(fail===0?'\nALL PASS':`\n${fail} FAILED`);
if(fail>0) process.exit(1);
