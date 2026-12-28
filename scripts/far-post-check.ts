import assert from 'node:assert/strict';
import {createMatch,demoTeams,RNG,setFormation,startMatch,setPlayerZone,resetPlayerZone} from '../src/engine/engine';
import {toWorld,toLocal} from '../src/engine/geom';
import {formationTarget} from '../src/engine/movement';
import {tacMods} from '../src/engine/tactics';
import {effectiveRoleMods} from '../src/engine/roles';
import type {Player} from '../src/engine/types';

let count=0;
for (const side of [0,1] as const) for (const half of [1,2] as const)
for (const wing of [-1,1]) for (const shape of ['4-4-2','4-2-3-1']) {
  const s=createMatch(demoTeams(new RNG(579)),116);
  assert.ok(setFormation(s,side,shape));
  startMatch(s);
  s.half=half; s.dir=half===1?[1,-1]:[-1,1];
  s.phase='play';s.restart=null;s.possSide=side;
  const mates=s.players.filter(p=>p.onPitch&&p.side===side);
  const runner=mates.find(p=>p.roleGroup==='WIDE'&&(p.slotW-34)*wing>0)!;
  const carrier=mates.find(p=>p.roleGroup==='WIDE'&&p.id!==runner.id)!;
  const striker=mates.find(p=>p.roleGroup==='ST')!;
  const set=(p:Player,u:number,w:number)=>{[p.x,p.y]=toWorld(s,side,u,w);p.intentKind='';p.intentUntil=0;};
  for(const p of mates)set(p,p.slotRole==='DEF'?49:66,p.slotW);
  set(striker,93,34-wing*2);
  set(runner,81,34+wing*19);
  const target=(u=91,w=34-wing*23,line=98)=>{
    set(carrier,u,w);
    Object.assign(s.ball,{mode:'held',owner:carrier.id,x:carrier.x,y:carrier.y});
    return toLocal(s,side,...formationTarget(s,runner,line,tacMods(s,side)));
  };
  const duty=(d:'support'|'attack',r:'W'|'IF'='W')=>{
    runner.duty=d;runner.tacticRole=r;runner.traits=[];
    runner.roleMods=effectiveRoleMods(runner.roleGroup,r,d,runner.slotRole);
  };
  duty('attack');
  const [u,w]=target();
  assert.ok(u>88.5 && u<=97,'weak side should reach the box '+shape+' '+u);
  assert.ok((w-34)*wing>4&&(w-34)*wing<13,'far post lane '+w);
  assert.ok(target(91,34-wing*23,85)[0]<85,'wait behind the line');
  const [near,nearW]=target(89,34+wing*19);
  assert.ok(near<88.5&&(nearW-34)*wing>14,'preserve the strong side outlet');
  assert.ok(target(60)[0]<86,'do not run before the attack develops');
  assert.ok(target(89,34)[0]<88.5,'central possession needs width');
  duty('support');
  assert.ok(target()[0]<=86,'support player holds the second line');
  duty('attack','IF');
  assert.ok(target()[0]>88.5);
  duty('attack');
  set(striker,u,w);
  const [occupiedU,occupiedW]=target();
  assert.ok(Math.hypot(occupiedU-u,occupiedW-w)>=4,'keep clear of teammate at far post');
  set(striker,93,34-wing*2);
  const cover=mates.filter(p=>p.slotRole==='DEF');
  for(const p of cover)set(p,93,p.slotW);
  assert.ok(target()[0]<=86,'no cover');
  for(const p of cover)set(p,49,p.slotW);
  const original = runner.slotU;
  assert.ok(setPlayerZone(s, runner.id, shape==='4-4-2'?1:2, wing<0?0:4));
  assert.equal(runner.slotU,original-21);
  assert.equal(runner.homeU,original);
  assert.ok(target()[0]<88.5,'respect a manually deeper starting area');
  assert.ok(resetPlayerZone(s,runner.id));
  assert.ok(target()[0]>88.5,'恢复原站位后允许再次插上');
  count++;
}
console.log('PASS',count,'弱侧斜插、占位让路、套边保护与自定义区域');
