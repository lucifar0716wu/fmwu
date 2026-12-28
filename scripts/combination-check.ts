import assert from 'node:assert/strict';
import { createMatch, setFormation, demoTeams, RNG, setTacticRole, startMatch, runToEnd } from '../src/engine/engine';
import { toLocal, toWorld } from '../src/engine/geom';
import { coordinateLayoff, isLinkedRunner, isOverlap } from '../src/engine/combination';
import { bestPass, launchPass } from '../src/engine/actions';
import { takeBall, setIntent } from '../src/engine/ball';
import { updateMovement } from '../src/engine/movement';
import { onArrive } from '../src/engine/resolve';
import type { Side, Player } from '../src/engine/types';

function play(side: Side, half: 1|2, scenario: 'clear'|'defend'|'blocked'|'limit'|'flagged'|'opponent') {
  const s=createMatch(demoTeams(new RNG(8377)),552);
  startMatch(s);
  s.dir=half===1?[1,-1]:[-1,1];
  s.half=half; s.phase='play'; s.restart=null; s.t=100; s.possSide=side;
  const team=s.players.filter(q=>q.side===side && q.onPitch);
  const pivot=team.find(q=>q.roleGroup==='ST')!;
  const passer=team.find(q=>q.roleGroup==='CB')!;
  const runner=team.find(q=>q.roleGroup==='CM')!;
  const rivals=s.players.filter(q=>q.side!==side&&q.onPitch);
  const place=(p:Player,u:number,w:number)=>{[p.x,p.y]=toWorld(s,side,u,w);p.vx=p.vy=0;};
  for(const p of team)place(p,14,8);
  for(const p of rivals)place(p,88,45);
  place(pivot,64,34); place(passer,50,32); place(runner,59,25);
  assert.ok(setTacticRole(s,pivot.id,'TM','support'));
  if(scenario==='defend')assert.ok(setTacticRole(s,runner.id,'CM','defend'));
  if(scenario==='blocked')place(rivals[1],73,26);
  if(scenario==='limit')for(const p of team.filter(q=>q.id!==runner.id&&q.id!==pivot.id).slice(0,4)){
    p.intentKind='run';p.intentUntil=s.t+2;
  }
  s.ball.x=pivot.x; s.ball.y=pivot.y;
  takeBall(s,pivot.id);
  const chance=s.rng.chance;
  try {
    s.rng.chance=()=>true;
    if(scenario==='flagged')s.offsidePending={side,playerId:pivot.id,x:pivot.x,y:pivot.y,at:s.t,expires:s.t+2};
    coordinateLayoff(s,pivot,scenario==='opponent'?rivals[1].id:passer.id);
  } finally {s.rng.chance=chance;}
  if(scenario!=='clear'){assert.equal(pivot.link,undefined,scenario);return;}
  assert.equal(pivot.link?.runner,runner.id);
  assert.equal(runner.intentKind,'third');
  assert.ok(toLocal(s,side,runner.intentX,runner.intentY)[0]>64);
  assert.ok(isLinkedRunner(s,pivot,runner));
  assert.ok(!isLinkedRunner(s,pivot,passer));
  place(runner,66,26);
  const choice=bestPass(s,pivot,9);
  assert.equal(choice?.m.id,runner.id);
  launchPass(s,pivot,choice!);
  const f=s.ball.flight!;
  assert.equal(f.route,'layoff');
  assert.equal(runner.intentKind,'receive');
  place(runner,...toLocal(s,side,f.x1,f.y1));
  s.ball.x=f.x1;s.ball.y=f.y1;s.t+=f.T;
  f.miscontrol=false;
  onArrive(s,f);
  assert.equal(s.ball.owner,runner.id);
  assert.equal(s.stats[side].layoffCompletions,1);
  assert.equal(s.stats[side].layoffAttempts,1);
  assert.equal(s.stats[side].thirdManRuns,1);
  assert.equal(s.stats[1-side].thirdManRuns,0);
  assert.ok(!isLinkedRunner(s,pivot,runner));
}
for(const side of [0,1] as const)for(const half of [1,2] as const)
  for(const scenario of ['clear','blocked','defend','limit','flagged','opponent'] as const)play(side,half,scenario);
function wideRun(side:Side,half:1|2,shape:'4-3-3'|'3-5-2',role:'WB'|'IWB'){
  const s=createMatch(demoTeams(new RNG(107)),567);
  assert.ok(setFormation(s,side,shape));
  startMatch(s);s.dir=half===1?[1,-1]:[-1,1];s.half=half;s.phase='play';s.restart=null;s.t=100;s.possSide=side;
  const team=s.players.filter(p=>p.side===side&&p.onPitch);
  const back=team.find(p=>p.roleGroup===(shape==='3-5-2'?'WB':'FB')&&p.slotW<34)!;
  assert.ok(setTacticRole(s,back.id,role,'support'));
  const holder=team.find(p=>p.roleGroup==='CM')!;
  for(const p of s.players){p.intentKind='';p.intentUntil=0;}
  [holder.x,holder.y]=toWorld(s,side,64,12);
  [back.x,back.y]=toWorld(s,side,53,10);
  for(const p of s.players)if(p.side!==side)[p.x,p.y]=toWorld(s,side,85,45);
  s.ball.x=holder.x;s.ball.y=holder.y;
  takeBall(s,holder.id);
  setIntent(s,back,'run',back.x,back.y,2);
  assert.ok(!isOverlap(s,back),'普通前插不能记为套边');
  back.intentKind='';back.intentUntil=0;
  s.p={...s.p,runWideRate:10};
  const before=s.stats[side].overlapRuns;
  updateMovement(s);
  assert.equal(isOverlap(s,back),role==='WB',shape+' '+role+' '+side+' '+half);
  assert.equal(s.stats[side].overlapRuns-before,Number(role==='WB'));
  s.t+=5;assert.ok(!isOverlap(s,back));
}
for(const side of [0,1] as const)for(const half of [1,2] as const)
  for(const shape of ['4-3-3','3-5-2'] as const)for(const role of ['WB','IWB'] as const)wideRun(side,half,shape,role);
for(let i=0;i<6;i++){
  const s=createMatch(demoTeams(new RNG(i+910)),i+4261);
  const pivot=s.players.find(p=>p.onPitch&&p.roleGroup==='ST')!;
  setTacticRole(s,pivot.id,'TM','support');startMatch(s);runToEnd(s);
  assert.ok(s.done);
  for(const a of s.stats) {
    assert.ok(a.overlapRuns>=a.overlapTargets&&a.overlapTargets>=a.overlapReceives&&a.overlapReceives>=a.overlapDeliveries);
    assert.ok(a.targetReceives>=a.thirdManRuns&&a.thirdManRuns>=a.layoffAttempts&&a.layoffAttempts>=a.layoffCompletions);
    assert.ok(a.farTargets>=a.farFinishes && a.crosses<=a.passes);
  }
}
console.log('PASS 16 个套边和 24 个支点与第三人场景，6 场真实动作链计数保持一致');
