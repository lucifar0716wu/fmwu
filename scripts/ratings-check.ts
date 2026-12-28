import assert from 'node:assert/strict';
import { advance, createMatch, demoTeams, RNG, startMatch } from '../src/engine/engine';
import { eligible, finalizeRatings, ranked, rating } from '../src/engine/ratings';
import { TICK } from '../src/engine/consts';
import { parallel } from './lib/parallel';

const sample=createMatch(demoTeams(new RNG(19)),991);
const p=sample.players[1];
p.st.seconds=180;
assert.equal(eligible(p),false);
p.st.goals=1;
assert.ok(eligible(p) && rating(p)>7, '替补第一次触球进球应有评分和进球加分');
p.st.goals=0;
p.st.reds=1;
assert.ok(eligible(p)&&rating(p)<5.5,'未触球就染红应有扣分');
p.st.reds=0;
p.st.seconds=899.9;
assert.equal(eligible(p),false);
p.st.seconds=900;
assert.equal(eligible(p),true);
const n=Number(process.argv[2]||40);
const rows=await parallel(import.meta.url,n,i=>{
  const s=createMatch(demoTeams(new RNG(4100+i)),13501+i);
  startMatch(s);
  const counts=s.players.map(()=>[0,0]);
  let events=0, goals=0;
  for(let tick=0;!s.done && tick<100000;tick++){
    const previousGoals=s.stats[0].goals+s.stats[1].goals;
    // 活球时才可能在本步发生进球，记录这一刻在场人员，不能把进球后换上的替补算进去。
    const taking=s.ball.flight?.shot?.result==='goal'?s.players.filter(q=>q.onPitch):[];
    advance(s,TICK);
    if(s.stats[0].goals+s.stats[1].goals===previousGoals)continue;
    const goal=s.events.slice(events).reverse().find(e=>e.type==='goal');
    events=s.events.length;
    assert.ok(goal&&taking.length>0);
    for (const q of taking) counts[q.id][q.side===goal.side?0:1]++;
    goals++;
  }
  assert.ok(s.done);
  assert.equal(goals,s.stats[0].goals+s.stats[1].goals);
  for(const q of s.players) {
    assert.deepEqual([q.st.goalsFor,q.st.conceded],counts[q.id]);
    assert.equal(q.st.rating>0,eligible(q));
  }
  const before=s.stats.map(t=>[t.ratedPlayers,t.ratingSum]);
  finalizeRatings(s);
  assert.deepEqual(s.stats.map(t=>[t.ratedPlayers,t.ratingSum]),before);
  const order=ranked(s);
  assert.equal(order.length,s.stats[0].ratedPlayers+s.stats[1].ratedPlayers);
  assert.ok(order.every((q,j)=>!j||q.st.rating<=order[j-1].st.rating));
  return {goals,tens:order.filter(q=>q.st.rating===10).length,subs:s.subsUsed[0]+s.subsUsed[1]};
});
if(rows) {
  const tens=rows.reduce((v,r)=>v+r.tens,0);
  const goals=rows.reduce((v,r)=>v+r.goals,0);
  const subs=rows.reduce((v,r)=>v+r.subs,0);
  console.log({matches:n,goals,subs,tens});
  assert.ok(goals>0 && subs>0 && tens/n<.15);
  console.log('PASS 评分资格、在场进失球、替补、排名和重复结算');
}
