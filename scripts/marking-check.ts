import assert from 'node:assert/strict';
import {createMatch,demoTeams,RNG,startMatch,setFormation,advance} from '../src/engine/engine';
import {updateMovement} from '../src/engine/movement';
import {toWorld,toLocal} from '../src/engine/geom';
import type {Player,Side} from '../src/engine/types';
import {TICK} from '../src/engine/consts';
import {instructionForDefender} from '../src/engine/instructions';

let cases=0,marked=0,samples=0;
for(const side of [0,1] as const)for(const half of [1,2] as const)for(const shift of [-1,1]){
  const s=createMatch(demoTeams(new RNG(71)),91233);
  const opp=(1-side) as Side;
  setFormation(s,side,'4-4-2');setFormation(s,opp,'4-4-2');startMatch(s);
  s.half=half;s.dir=half===1?[1,-1]:[-1,1];
  s.phase='play';s.restart=null;s.possSide=opp;
  const put=(p:Player,u:number,w:number)=>{[p.x,p.y]=toWorld(s,side,u,w);p.vx=p.vy=0;p.intentKind='';p.intentUntil=0;};
  const forwards=s.players.filter(p=>p.onPitch&&p.side===opp&&p.roleGroup==='ST');
  const centre=s.players.filter(p=>p.onPitch&&p.side===side&&p.roleGroup==='CB');
  const carrier=s.players.find(p=>p.onPitch&&p.side===opp&&p.roleGroup==='WIDE')!;
  for(const p of s.players)if(p.onPitch)put(p,p.side===opp?87:45,p.slotW);
  put(carrier,35,34+shift*28);
  put(centre[0],21,29);put(centre[1],21,39);
  put(forwards[0],23,34);put(forwards[1],24,34+shift*10);
  s.ball.mode='held';s.ball.owner=carrier.id;
  s.ball.x=carrier.x;s.ball.y=carrier.y;
  updateMovement(s);
  const ids=centre.map(p=>p.markId).sort();
  assert.deepEqual(ids,forwards.map(p=>p.id).sort(),'two CB must share the runners, side='+side+' half='+half);
  const old=centre.map(p=>p.markId);
  for(const q of forwards)q.y+=.05;
  s.t+=TICK;updateMovement(s);
  assert.deepEqual(centre.map(p=>p.markId),old,'tiny movement should not switch players');
  const [u]=toLocal(s,side,centre[0].tx,centre[0].ty);
  assert.ok(u<32);
  put(forwards[0],16,33);
  s.t+=TICK;updateMovement(s);
  assert.ok(!s.players.some(p=>p.markId===forwards[0].id),'do not retreat to a player already beyond the line');
  // When the ball is nearer to goal the same attacker can receive legally.
  put(carrier,13,34+shift*25);
  s.ball.x=carrier.x;s.ball.y=carrier.y;
  s.t+=TICK;updateMovement(s);
  assert.ok(s.players.some(p=>p.markId===forwards[0].id),'cover legal cutback receiver');
  forwards[0].onPitch=false;
  s.t+=TICK;updateMovement(s);
  assert.ok(!s.players.some(p=>p.markId===forwards[0].id));
  s.phase='dead';s.t+=TICK;updateMovement(s);
  assert.ok(s.players.every(p=>p.markId===-1));
  cases++;
}
for(let i=0;i<4;i++){
  const s=createMatch(demoTeams(new RNG(279+i)),55072+i);
  for(const side of [0,1] as const)setFormation(s,side,['4-4-2','4-3-3','4-2-3-1','3-5-2'][(i+side)%4]);
  startMatch(s);
  while(!s.done){
    advance(s,TICK);
    if(s.phase!=='play')continue;
    const original=new Set<number>();
    for(const p of s.players){
      if(p.markId===undefined||p.markId<0)continue;
      const q=s.players[p.markId];
      // 显式贴身盯防指令可以覆盖 presser/cover；普通区域盯防必须遵守原有不变量
      const inst=p.side===s.possSide?undefined:instructionForDefender(s,p.side,p.id);
      const isTight=Boolean(inst?.tightMark&&inst.targetId===p.markId);
      assert.ok(p.onPitch&&p.side!==s.possSide&&p.role!=='GK'&&(isTight||(!p.isCover&&!p.isPresser)),
        `mark out of scope: id=${p.id} onPitch=${p.onPitch} side=${p.side} poss=${s.possSide} role=${p.role} mark=${p.markId} cover=${p.isCover} presser=${p.isPresser} tight=${isTight} inst=${JSON.stringify(inst)} phase=${s.phase} t=${s.t.toFixed(2)}`);
      assert.ok(q.onPitch&&q.side===s.possSide&&q.role!=='GK'&&(isTight||q.id!==s.ball.owner));
      assert.ok(!original.has(q.id),'uncoordinated double marking');
      original.add(q.id);marked++;
    }
    samples++;
  }
}
assert.ok(marked>samples);
console.log('PASS',cases,'防守交接场景，',samples,'活球步，',marked,'次对位。');
