import assert from 'node:assert/strict';
import {createMatch, demoTeams, RNG, startMatch, setFormation} from '../src/engine/engine';
import {formationTarget} from '../src/engine/movement';
import {effectiveRoleMods} from '../src/engine/roles';
import {toLocal,toWorld} from '../src/engine/geom';
import {tacMods} from '../src/engine/tactics';
import type {Player} from '../src/engine/types';

let n=0;
for(const side of [0,1] as const)for(const half of [1,2] as const)for(const sign of [-1,1]){
  const s=createMatch(demoTeams(new RNG(145)),155);
  assert.ok(setFormation(s,side,'4-2-3-1'));startMatch(s);
  s.dir=half===1?[1,-1]:[-1,1];s.half=half;s.phase='play';s.possSide=side;s.restart=null;
  const team=s.players.filter(q=>q.side===side&&q.onPitch);
  const st=team.find(q=>q.roleGroup==='ST')!,am=team.find(q=>q.roleGroup==='AM')!;
  const winger=team.find(q=>q.roleGroup==='WIDE'&&sign*(q.slotW-34)>0)!;
  const put=(q:Player,u:number,w:number)=>{[q.x,q.y]=toWorld(s,side,u,w);};
  const role=(r:'AM'|'AP',d:'attack'|'support')=>{
    am.tacticRole=r;am.duty=d;am.roleMods=effectiveRoleMods('AM',r,d,'MID');
  };
  const target=(q:Player,line=98)=>toLocal(s,side,...formationTarget(s,q,line,tacMods(s,side)));
  put(st,94,34+sign*4);put(am,79,34);put(winger,91,34+sign*22);
  Object.assign(s.ball,{x:winger.x,y:winger.y,mode:'held',owner:winger.id});
  role('AM','attack');
  const [attack,w]=target(am);
  assert.ok(attack>88.5&&attack<95,'late run for the cutback '+attack);
  assert.ok(sign*(w-34)<-1.5,'occupy the lane opposite the striker');
  assert.ok(target(am,85)[0]<85,'do not run offside before release');
  role('AM','support');assert.ok(target(am)[0]<attack-3,'support should keep a second line');
  role('AP','attack');assert.ok(target(am)[0]<attack-4,'playmaker should stay available outside');
  role('AM','attack');
  // A striker in possession needs an option between the centre-backs.
  put(st,91,34+sign*4);
  for(const q of s.players)if(q.side!==side&&q.onPitch)put(q,65,34);
  Object.assign(s.ball,{x:st.x,y:st.y,owner:st.id});
  const [through,far]=target(am);
  assert.ok(through>90&&through<95&&sign*(far-34)<-2,'striker in possession needs a square option '+through);
  const marker=s.players.find(q=>q.onPitch&&q.side!==side&&q.roleGroup==='CB')!;
  put(marker,through,far);
  const [shifted,across]=target(am);
  assert.ok(Math.hypot(shifted-through,across-far)>2.25,'move out of the marker’s reach');
  assert.ok(Math.hypot(shifted-91,across-34-sign*4)>=5,'do not crowd the ball carrier');
  assert.ok(target(am,89)[0]<89,'do not break the line before a pass');
  // Join a central attack while the pass approaches the striker, without
  // waiting for a completed touch. Stay behind an offside line that steps up.
  put(st,91,34+sign*3.5);
  put(winger,83,34+sign*5);
  put(marker,74,54);
  Object.assign(s.ball,{mode:'flight',owner:-1,x:winger.x,y:winger.y,
    flight:{from:winger.id,to:st.id,x1:st.x,y1:st.y,action:'control',t0:s.t,T:.8}});
  const [arrive,lane]=target(am);
  assert.ok(arrive>90 && sign*(lane-34)<-2,'support the striker before first touch '+arrive);
  assert.ok(target(am,87)[0]<=86.4,'stay onside during the approach');
  s.ball.flight=null;
  Object.assign(s.ball,{mode:'held',owner:winger.id});
  assert.ok(target(am)[0]<arrive-2,'retain a pocket while the pass is undecided');
  role('AP','support');
  assert.ok(target(am)[0]<arrive-4,'keep playmaker outside the run');
  role('AM','attack');
  Object.assign(s.ball,{owner:winger.id});
  put(winger,52,34+sign*20);s.ball.x=winger.x;s.ball.y=winger.y;
  assert.ok(target(am)[0]<75,'do not abandon the midfield early');
  const motion=target(st,71)[0];assert.ok(motion<=69.8,'striker needs room to brake '+motion);
  n++;
}
console.log('PASS',n,'两侧倒三角分工、组织核心、回撤和越位缓冲');

// CM slots on the normal five-by-five grid sit 13.6 m from the centre.
// Test both flanks after changing ends, including when a runner must hold.
let midfieldChecks=0;
for(const shape of ['4-4-2','4-3-3','3-5-2'])for(const side of [0,1] as const)
  for(const half of [1,2] as const)for(const sign of [-1,1]){
    const s=createMatch(demoTeams(new RNG(245)),255);
    assert.ok(setFormation(s,side,shape));
    startMatch(s);
    s.dir=half===1?[1,-1]:[-1,1];
    s.half=half; s.phase='play'; s.possSide=side; s.restart=null;
    const team=s.players.filter(q=>q.side===side&&q.onPitch);
    const runner=team.find(q=>q.roleGroup==='CM'&&sign*(q.slotW-34)>10)!;
    const mate=team.find(q=>q.roleGroup==='CM'&&q.id!==runner.id)!;
    const winger=team.find(q=>(q.roleGroup==='WIDE'||q.roleGroup==='WB')&&sign*(q.slotW-34)<0)!;
    const put=(p:Player,u:number,w:number)=>{[p.x,p.y]=toWorld(s,side,u,w);};
    for(const p of s.players) {
      if(!p.onPitch)continue;
      put(p,p.side!==side?48:p.slotRole==='DEF'?43:60,34+sign*18);
      p.intentKind='';
    }
    put(mate,62,34);
    put(runner,73,34+sign*10);
    put(winger,92,34-sign*24);
    Object.assign(s.ball,{x:winger.x,y:winger.y,mode:'held',owner:winger.id});
    const target=(line=98,support=0)=>toLocal(s,side,...formationTarget(s,runner,line,tacMods(s,side),support));
    const role=(r:'CM'|'B2B',d:'support'|'attack'|'defend')=>{
      runner.tacticRole=r;runner.duty=d;runner.roleMods=effectiveRoleMods('CM',r,d,'MID');
    };
    role('CM','support');const plain=target();
    role('B2B','support');const arrival=target();
    assert.ok(arrival[0]>88.5&&arrival[0]>plain[0]+6,'free half-space must allow late arrival '+shape+' '+arrival[0]);
    assert.ok((arrival[1]-34)*sign>2 && Math.abs(arrival[1]-34)<13,'stay on own side of the striker');
    assert.ok(target(85)[0]<=84.4,'remain onside before release');
    assert.ok(target(98,1)[0]<arrival[0]-5,'keep the return lane available');
    const blocker=s.players.find(q=>q.onPitch&&q.side!==side&&q.roleGroup==='CB')!;
    put(blocker,arrival[0],arrival[1]);
    const avoiding=target();
    assert.ok(Math.hypot(avoiding[0]-arrival[0],avoiding[1]-arrival[1])>2.4,'evade tightly occupied space');
    put(blocker,48,34);
    role('B2B','defend');
    assert.ok(target()[0]<arrival[0]-5,'defend duty stays deeper');
    role('B2B','support');
    put(mate,87,34);
    assert.ok(target()[0]<arrival[0]-5,'stay when nobody protects central space');
    put(mate,62,34);
    runner.slotW=34+sign*27.2;
    assert.ok(target()[0]<arrival[0]-5,'respect custom wide zone');
    runner.slotW=34+sign*13.6;
    put(winger,50,34-sign*24);
    Object.assign(s.ball,{x:winger.x,y:winger.y});
    assert.ok(target()[0]<70,'retain midfield while building up');
    midfieldChecks++;
  }
console.log('PASS',midfieldChecks,'中前卫两侧肋部、换边、留守、接应、避开盯防、自定义区域');
