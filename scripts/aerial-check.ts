/** Geometry and eligibility in high deliveries. Count actual ball outcomes under the same 100 draws. */
import assert from 'node:assert/strict';
import {createMatch,demoTeams,startMatch,RNG} from '../src/engine/engine';
import {launchPass} from '../src/engine/actions';
import {toWorld} from '../src/engine/geom';
import {aerialCue} from '../src/game/view';
import {updateMovement} from '../src/engine/movement';
import {onArrive} from '../src/engine/resolve';
import type {Player} from '../src/engine/types';

let checked=0;
for(const side of [0,1] as const)for(const half of [1,2] as const)for(const sign of [-1,1]){
  const s=createMatch(demoTeams(new RNG(100)),56);
  startMatch(s);
  s.phase='play';s.restart=null;s.possSide=side;s.half=half;s.dir=half===1?[1,-1]:[-1,1];
  const team=s.players.filter(p=>p.side===side&&p.onPitch);
  const rivals=s.players.filter(p=>p.side!==side&&p.onPitch);
  const from=team.find(p=>p.roleGroup==='WIDE')!,mate=team.find(p=>p.roleGroup==='ST')!;
  const def=rivals.find(p=>p.roleGroup==='CB')!,gk=rivals.find(p=>p.role==='GK')!;
  const put=(p:Player,u:number,w:number)=>{[p.x,p.y]=toWorld(s,side,u,w);};
  for(const q of s.players)put(q,52,30);
  put(from,84,34+sign*24);put(mate,95,34);
  Object.assign(s.ball,{mode:'held',x:from.x,y:from.y,z:0,owner:from.id});
  s.rng.chance=()=>false;
  launchPass(s,from,{m:mate,score:1,prob:1,cross:true,lofted:false,off:false});
  const flight=s.ball.flight!;
  assert.equal(flight.action,'header');
  assert.ok(flight.z1>=1.5&&flight.z1<2.5,'contact occurs in the air, got '+flight.z1);
  // Test the movement decision before testing the contact itself.
  const keeperTarget=(u:number,w:number,duration:number)=>{
    const temp={...structuredClone({...s,rng:null}),rng:new RNG(71)};
    const keeper=temp.players[gk.id];
    [keeper.x,keeper.y]=toWorld(temp,side,101,34);
    keeper.vx=keeper.vy=0;keeper.noBallUntil=keeper.stun=0;keeper.intentKind='';
    const [x1,y1]=toWorld(temp,side,u,w);
    Object.assign(temp.ball.flight!,{x1,y1,T:duration,t0:temp.t});
    updateMovement(temp);
    const gap=Math.hypot(keeper.tx-x1,keeper.ty-y1);
    if(duration>1.25){
      assert.equal(aerialCue(temp),undefined,'do not show a remote landing spot');
      temp.t+=duration-.7;
      const cue=aerialCue(temp)!;
      assert.ok(cue && Math.abs(cue.seconds-.7)<1e-6);
      assert.equal(cue.runner,mate.id);
      assert.equal(cue.keeper,gap<.01?keeper.id:-1);
      assert.equal(cue.x,x1);assert.equal(cue.y,y1);
      temp.ball.flight!.x1+=7;
      temp.ball.flight!.duel!.runner=-1;
      assert.equal(cue.x,x1,'playing on cannot change an earlier frame');
      assert.equal(cue.runner,mate.id);
      temp.ball.mode='dead';
      assert.equal(aerialCue(temp),undefined);
    }
    return gap;
  };
  assert.ok(keeperTarget(99,34+sign*4,2.5)<.01,'step across to claim a reachable high ball');
  assert.ok(keeperTarget(99,34+sign*4,.1)>1,'hold the line on an unreachable ball');
  assert.ok(keeperTarget(94,34+sign*3,2)>1,'avoid chasing high balls near the penalty spot');
  // Freeze a delivery and vary who arrived first. Compare actual bodies,
  // not only the probability used at the moment of contact.
  const race=(runnerGap:number,markerGap:number)=>{
    const temp={...structuredClone({...s,rng:null}),rng:new RNG(76)};
    const [x1,y1]=toWorld(temp,side,95,34);
    Object.assign(temp.ball.flight!,{x1,y1,T:2.3,t0:temp.t});
    const runner=temp.players[mate.id],marker=temp.players[def.id];
    [runner.x,runner.y]=toWorld(temp,side,95-runnerGap,34);
    [marker.x,marker.y]=toWorld(temp,side,95+markerGap,34);
    runner.intentX=x1;runner.intentY=y1;runner.intentUntil=temp.t+3;
    for(const q of [runner,marker]){
      q.vx=q.vy=q.stun=q.noBallUntil=0;
      q.attr.anticipation=q.attr.aerial=q.attr.strength=q.attr.pace=12;
    }
    for(let tick=0;tick<22;tick++){
      temp.t+=.1;
      updateMovement(temp);
    }
    return {runner:Math.hypot(runner.x-x1,runner.y-y1),marker:Math.hypot(marker.x-x1,marker.y-y1),
      gap:Math.hypot(runner.x-marker.x,runner.y-marker.y)};
  };
  const runnerFirst=race(.25,3.9),markerFirst=race(3.9,.25);
  assert.ok(runnerFirst.gap>.6&&runnerFirst.runner+.45<runnerFirst.marker,'a forward can hold a position');
  assert.ok(markerFirst.gap>.6&&markerFirst.marker+.45<markerFirst.runner,'a defender can shield a landing point');
  const trial=(ad:number,dd:number,options:{delay?:boolean;keeper?:number;corner?:boolean;flag?:boolean}={})=>{
    let shots=0,clears=0,claims=0,offsides=0;
    put(mate,95,34-ad*sign);put(def,95,34+dd*sign);put(gk,95+(options.keeper??9),34);
    mate.noBallUntil=options.delay?s.t+1:0;
    const [x1,y1]=toWorld(s,side,95,34);
    for(let j=0;j<100;j++){
      const rng=new RNG(72+j);
      rng.chance=p=>(j+.5)/100<p;
      // Only clone match data mutated by arrival, shooting or restarts.
      const state={...s,rng,ball:{...s.ball},players:s.players.map(q=>({...q,st:{...q.st}})),
        stats:structuredClone(s.stats),events:s.events.slice(),lostAt:structuredClone(s.lostAt),
        counterUntil:structuredClone(s.counterUntil),chains:structuredClone(s.chains)};
      const idx=state.events.length;
      Object.assign(state.ball,{x:x1,y:y1,z:flight.z1});
      onArrive(state,{...flight,x1,y1,corner:options.corner??false,flagged:options.flag??false});
      const events=state.events.slice(idx);
      shots+=Number(events.some(e=>e.type==='shot'));
      clears+=Number(events.some(e=>e.type==='clearance'));
      claims+=Number(state.ball.owner===gk.id);
      offsides+=Number(events.some(e=>e.type==='offside'));
      if(ad>=2.8&&dd>=2.8&&!options.keeper){
        assert.equal(state.ball.mode,'loose');
        assert.equal(state.ball.z,flight.z1);
        assert.ok(state.ball.vz<0&&Math.hypot(state.ball.vx,state.ball.vy)>0);
      }
      if(options.flag){
        assert.equal(events.some(e=>e.type==='shot'),false);
        assert.equal(state.stats[side].shots,0);
        assert.equal(state.ball.mode,'dead');
      }
      if(events.some(e=>e.type==='shot'))assert.ok(state.ball.flight!.z0>=1.4);
      assert.ok(state.stats[side].passesOk<=state.stats[side].passes);
    }
    return {shots,clears,claims,offsides};
  };
  const near=trial(.25,1.1),late=trial(1.1,.25),free=trial(.25,5),miss=trial(2.9,2.85);
  if(!checked)console.log({near,late,free,miss});
  assert.ok(free.shots>near.shots&&near.shots>late.shots+5,'distance to contact affects contested headers');
  assert.equal(miss.shots+miss.clears,0,'neither player can reach');
  assert.equal(trial(.25,1.1,{delay:true}).shots,0,'player still recovering');
  assert.ok(trial(.25,.2,{corner:true}).shots<trial(.2,1.2,{corner:true}).shots);
  assert.equal(trial(.2,1,{keeper:4.8}).claims,0,'no remote catch');
  assert.ok(trial(.2,1,{keeper:.9}).claims>0);
  assert.equal(trial(.2,1,{flag:true}).offsides,100,'offside involvement');
  checked++;
}
console.log('PASS',checked,'真实球高、落点优势、够球范围、恢复、角球、门将和越位');
