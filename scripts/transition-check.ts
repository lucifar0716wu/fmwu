import assert from 'node:assert/strict';
import {createMatch,demoTeams,RNG,startMatch,runToEnd} from '../src/engine/engine';
import {toWorld} from '../src/engine/geom';
import {startTransition,observeTransition} from '../src/engine/transitions';
import {processWindow} from '../src/engine/process';
import type {Player} from '../src/engine/types';
import {TICK} from '../src/engine/consts';

let checks=0;
for(const side of [0,1] as const)for(const half of [1,2] as const)for(const tactic of [0,1]){
  const s=createMatch(demoTeams(new RNG(667)),661);
  startMatch(s);
  s.phase='play';s.restart=null;s.possSide=side;s.half=half;
  if(half===2)s.dir=[-1,1];
  s.tactics[side].attackTransition=tactic;
  const [p,q]=s.players.filter(p=>p.onPitch&&p.side===side&&p.role!=='GK');
  const keeper=s.players.find(p=>p.onPitch&&p.side===side&&p.role==='GK')!;
  const st=s.stats[side];
  const at=(who:Player,u:number)=>{[who.x,who.y]=toWorld(s,side,u,32);return who;};
  startTransition(s,at(keeper,10));assert.equal(s.transition,undefined);
  startTransition(s,at(p,61));assert.equal(s.transition,undefined);
  startTransition(s,at(p,55));
  s.t+=3;
  s.ball.mode='loose';s.ball.x=at(q,90).x;
  observeTransition(s);
  observeTransition(s,at(q,74));
  assert.equal(st.counters,0);
  s.t+=5;
  observeTransition(s,at(q,76));
  observeTransition(s,at(q,80),true);
  observeTransition(s,q,true);
  assert.equal(st.counters,1);assert.equal(st.counterShots,1);
  startTransition(s,at(p,35));s.t+=8.1;observeTransition(s,at(q,98),true);
  startTransition(s,at(p,37));s.phase='dead';observeTransition(s,at(q,98));
  s.phase='play';startTransition(s,at(p,36));s.possSide=side===1?0:1;observeTransition(s,at(q,90));
  assert.equal(st.regainsInBuildUp,4);assert.equal(st.counters,1);assert.equal(st.counterShots,1);
  // Only an advance inside the original eight seconds earns a finishing window.
  s.possSide=side;
  for(const [delay,expectedShots] of [[15,2],[15.1,2]] as const){
    startTransition(s,at(p,45));s.t+=7.9;observeTransition(s,at(q,76));
    s.t+=delay-7.9;observeTransition(s,at(q,92),true);observeTransition(s,q,true);
    assert.equal(st.counterShots,expectedShots,'late shot or rebound double counted');
  }
  for(const reason of ['offside','restart','turnover']){
    startTransition(s,at(p,41));s.t+=6;observeTransition(s,at(q,74));s.t+=4;
    if(reason==='offside')s.offsidePending={side,playerId:q.id,x:q.x,y:q.y,at:s.t,expires:s.t+1};
    if(reason==='restart')s.phase='dead';
    if(reason==='turnover')s.possSide=side===1?0:1;
    observeTransition(s,at(q,92),true);
    s.phase='play';s.possSide=side;s.offsidePending=null;
    assert.equal(st.counterShots,2,reason);
  }
  assert.equal(st.counters,6);
  checks++;
}
for(let i=0;i<6;i++){
  const s=createMatch(demoTeams(new RNG(4000+i)),4001+i);
  startMatch(s);runToEnd(s);
  for(const team of [0,1] as const){
    const a=s.stats[team],w=processWindow(s,team,0,s.matchTicks*TICK)!;
    assert.equal(w.counters,a.counters);assert.equal(w.regainsInBuildUp,a.regainsInBuildUp);
    assert.ok(a.regainsInBuildUp>=a.counters&&a.counters>=a.counterShots&&a.shots>=a.counterShots);
    assert.ok(a.counters<a.regainsInBuildUp);
  }
}
console.log('PASS',checks,'方向、半场和转换策略组合，6 场比赛统计守恒');
