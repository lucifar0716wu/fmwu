/** Same-seed result equality across frame stepping and instant simulation. */
import assert from 'node:assert/strict';
import { advance, createMatch, demoTeams, RNG, runToEnd, startMatch } from '../src/engine/engine';
import { TICK } from '../src/engine/consts';
import type { MatchState } from '../src/engine/types';

function signature(s:MatchState) {
  return {
    scores:s.stats.map(t=>t.goals),
    stats:s.stats,
    events:s.events.map(e=>[e.type,e.side,e.player,e.second,e.clock,e.xg,e.result,e.card,e.detail]),
    timeline:s.timeline,
    players:s.players.map(p=>({side:p.side,onPitch:p.onPitch,sentOff:p.sentOff,st:p.st})),
    subs:s.subsUsed,formation:s.formation,tactics:s.tactics,coach:s.coach,
  };
}
function play(seed:number,step:number) {
  const s=createMatch(demoTeams(new RNG(48000)),seed);
  s.aiSides=[false,true];
  startMatch(s);
  if(step<0)runToEnd(s);
  else while(!s.done)advance(s,step);
  return s;
}

const schedules=[TICK,0.7,1.3,3,6,-1];
for(let i=0;i<6;i++) {
  const seed=20261222+i, baseline=play(seed,TICK);
  assert.equal(baseline.done,true,`baseline ${seed} 未完场`);
  for(const step of schedules.slice(1)) {
    const candidate=play(seed,step);
    assert.equal(candidate.done,true,`step ${step} ${seed} 未完场`);
    assert.deepEqual(signature(candidate),signature(baseline),`seed ${seed} 在 dt=${step} 与逐帧结果间不一致`);
  }
  console.log(`PASS seed ${seed} · 6 stepping schedules identical · ${baseline.stats[0].goals}:${baseline.stats[1].goals} · ${baseline.events.length} events`);
}
console.log('ALL PASS · 不同推进批次不改比赛随机流与终场数据');
