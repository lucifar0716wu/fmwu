import assert from 'node:assert/strict';
import { createMatch,demoTeams,RNG,setTacticRole } from '../src/engine/engine';
import { toWorld } from '../src/engine/geom';
import { contestSweep,updateBall } from '../src/engine/ball';
import { onArrive } from '../src/engine/resolve';
import type {Flight,Side} from '../src/engine/types';

function exercise(side:Side,half:1|2,scenario:string) {
  const s=createMatch(demoTeams(new RNG(818)),211,undefined,0);
  s.dir=half===1?[1,-1]:[-1,1];
  s.phase='play';s.half=half;s.t=10;s.restart=null;s.possSide=side===0?1:0;
  const keeper=s.players.find(p=>p.onPitch&&p.side===side&&p.role==='GK')!;
  const [from,receiver]=s.players.filter(p=>p.onPitch&&p.side!==side&&p.role!=='GK');
  if(scenario!=='ordinary')assert.ok(setTacticRole(s,keeper.id,'GKS','defend'));
  for(const q of s.players) [q.x,q.y]=toWorld(s,side,45,20);
  const u=scenario==='inside'?13:18;
  const [x,y]=toWorld(s,side,u,34);
  [keeper.x,keeper.y]=toWorld(s,side,scenario==='far'?u-1.8:u,34);
  [from.x,from.y]=toWorld(s,side,u+20,34);
  [receiver.x,receiver.y]=toWorld(s,side,u+(scenario==='won'?6:.4),34);
  const flight:Flight={kind:'ground',action:'control',passKind:'ground',from:from.id,to:receiver.id,
    actor:from.id,x0:from.x,y0:from.y,z0:0,x1:x,y1:y,z1:0,apex:0,t0:8,T:2,shot:null,
    corner:false,flagged:scenario==='flagged',miscontrol:false,
    sweep:{keeper:keeper.id,started:8,arrived:9}};
  Object.assign(s.ball,{x,y,z:scenario==='high'?1.5:0,mode:'flight',owner:-1,flight});
  if(scenario==='stunned')keeper.stun=s.t+1;
  let rolls=0;
  const chance=s.rng.chance;
  s.rng.chance=(p)=>{assert.ok(p>0&&p<1);rolls++;return scenario!=='miss';};
  try {
    if(['ordinary','inside','high','far','flagged','stunned'].includes(scenario)) {
      assert.ok(!contestSweep(s,flight));assert.equal(rolls,0);assert.equal(s.ball.flight,flight);
    } else if (scenario==='miss') {
      s.t=9.9;
      updateBall(s);
      assert.equal(flight.sweep?.result,'miss');
      assert.equal(rolls,1);
      s.t=10;updateBall(s);
      assert.equal(s.ball.owner,receiver.id);
      assert.equal(rolls,1,'同一球飞行中和落点不得重掷');
    } else {
      if(scenario==='early'){s.t=9.9;updateBall(s);}else onArrive(s,flight);
      assert.equal(rolls,1);
      if(scenario==='won'){
        assert.equal(s.ball.owner,keeper.id);assert.equal(keeper.st.interceptions,1);
      }else{
        assert.equal(s.ball.flight?.passKind,'clear');assert.equal(s.ball.flight?.from,keeper.id);
        assert.equal(s.stats[side].clearances,1);
        assert.equal(keeper.st.clearances,1);
      }
    }
    assert.equal(keeper.st.saves,0);assert.equal(s.stats[side].saves,0);
  }finally{s.rng.chance=chance;}
}
for(const side of [0,1] as const)for(const half of [1,2] as const)
  for(const scenario of ['early','clear','won','miss','ordinary','inside','high','far','flagged','stunned'])exercise(side,half,scenario);
console.log('PASS 40 个门将出击场景，双向、上下半场、脚下争抢、解围、一次判定');
