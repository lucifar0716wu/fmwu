/** Forced on-target shots test physical reach independently from chance creation. */
import assert from 'node:assert/strict';
import {createMatch,demoTeams,RNG,startMatch,advance} from '../src/engine/engine';
import {toWorld} from '../src/engine/geom';
import {kickBall} from '../src/engine/ball';
import {updateMovement} from '../src/engine/movement';
import {shoot} from '../src/engine/resolve';
import {TICK} from '../src/engine/consts';

let count=0;
for(const side of [0,1] as const)for(const half of [1,2] as const)for(const sign of [-1,1]){
  const trial=(depth:number,width:number,delay=false,marker=0)=>{
    const s=createMatch(demoTeams(new RNG(717)),55);
    startMatch(s);
    s.dir=half===1?[1,-1]:[-1,1];s.phase='play';s.possSide=side;s.half=half;s.restart=null;
    s.clock=half===1?600:3200;s.t=s.clock;
    const sh=s.players.find(q=>q.onPitch&&q.side===side&&q.roleGroup==='ST')!;
    const gk=s.players.find(q=>q.onPitch&&q.side!==side&&q.role==='GK')!;
    for(const q of s.players){
      [q.x,q.y]=toWorld(s,side,50,9);q.vx=q.vy=0;
      q.intentKind='';q.intentUntil=0;q.stun=0;q.noBallUntil=0;
    }
    [sh.x,sh.y]=toWorld(s,side,96,34+sign);
    [gk.x,gk.y]=toWorld(s,side,105-depth,34+sign*width);
    if(delay)gk.stun=s.t+2;
    if(marker){
      const q=s.players.find(p=>p.onPitch&&p.side!==side&&p.roleGroup==='CB')!;
      // Same pressure and no blocking line, defender at the shoulder or behind.
      [q.x,q.y]=toWorld(s,side,marker>0 ? 96 : 94.6,34+sign*(marker>0 ? 2.4 : 1));
    }
    Object.assign(s.ball,{mode:'held',owner:sh.id,x:sh.x,y:sh.y,z:0});
    // On target, then the hardest shot that a probabilistic save could claim.
    let calls=0;
    s.rng.chance=(p:number)=>{calls++;return p>=1||(calls===1&&p>0);};
    s.rng.range=(lo:number,hi:number)=>lo+(hi-lo)*(sign*s.dir[side]<0 ? .97 : .03);
    shoot(s,sh,'open');
    const flight=s.ball.flight!;
    const event=s.events.find(e=>e.type==='shot')!;
    assert.ok(flight.T>0 && (flight.x1-flight.x0)*s.dir[side]>=0,'shot went backwards');
    const result=flight.shot!.result;
    for(let j=0;j<20&&s.ball.flight===flight;j++)advance(s,TICK);
    const save=s.events.find(e=>e.type==='save');
    if(result==='saved'){
      assert.ok(save && Math.hypot(save.x-gk.x,save.y-gk.y)<2.7,'unreachable save');
      assert.equal(gk.st.saves,1);
    }
    return {result,xg:event.xg,probability:event.goalProbability!,base:event.positionXg!,exposure:event.keeperExposure!};
  };
  const centered=trial(2,0),beaten=trial(13,1),outside=trial(1,11),down=trial(2,0,true);
  assert.equal(centered.result,'saved');
  const shoulder=trial(2,0,false,1),behind=trial(2,0,false,-1);
  assert.ok(shoulder.xg < behind.xg && behind.xg < centered.xg,'contact direction changes the shot');
  assert.ok(Math.abs(centered.base-centered.xg)<1e-12);
  assert.ok(centered.exposure<1e-12);
  assert.equal(beaten.exposure,1);
  assert.equal(beaten.base,centered.base);
  for(const other of [beaten,outside,down]){
    assert.equal(other.result,'goal','a keeper out of the play cannot save');
    assert.ok(other.xg>centered.xg&&other.probability>centered.probability,'exposed goal must improve chance');
  }
  // A quick square pass at the penalty spot is different from a ball
  // the keeper can claim on the edge of the six-yard area.
  const meet=(depth:number,duration:number)=>{
    const s=createMatch(demoTeams(new RNG(735)),55);
    startMatch(s);
    s.dir=half===1?[1,-1]:[-1,1];s.phase='play';s.possSide=side;s.half=half;s.restart=null;
    const from=s.players.find(q=>q.onPitch&&q.side===side&&q.roleGroup==='WIDE')!;
    const att=s.players.find(q=>q.onPitch&&q.side===side&&q.roleGroup==='ST')!;
    const gk=s.players.find(q=>q.onPitch&&q.side!==side&&q.role==='GK')!;
    for(const q of s.players){
      [q.x,q.y]=toWorld(s,side,45,24);q.intentKind='';q.vx=q.vy=q.stun=q.noBallUntil=0;
    }
    [from.x,from.y]=toWorld(s,side,93,34+sign*17);
    [att.x,att.y]=toWorld(s,side,105-depth,34+sign*1.5);
    [gk.x,gk.y]=toWorld(s,side,103,34);
    Object.assign(s.ball,{mode:'held',owner:from.id,x:from.x,y:from.y,z:0});
    const pass=kickBall(s,att.x,att.y,.1,duration,{kind:'ground',from:from.id,to:att.id,actor:from.id,action:'control',passKind:''});
    updateMovement(s);
    return Math.hypot(gk.tx-pass.x1,gk.ty-pass.y1);
  };
  assert.ok(meet(12,.55)>4,'hold the angle when the striker gets there first');
  assert.ok(meet(4,1.4)<.05,'claim a cross within reach');
  count++;
}
console.log('PASS',count,'门将出击、失位、倒地和近距离扑救');
