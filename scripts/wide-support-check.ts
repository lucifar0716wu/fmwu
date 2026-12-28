import assert from 'node:assert/strict';
import {createMatch,demoTeams,RNG,setFormation,startMatch} from '../src/engine/engine';
import {toWorld,toLocal} from '../src/engine/geom';
import {formationTarget} from '../src/engine/movement';
import {tacMods} from '../src/engine/tactics';
import {effectiveRoleMods} from '../src/engine/roles';
import type {Player} from '../src/engine/types';

let count=0;
for (const side of [0,1] as const) for (const half of [1,2] as const)
for (const wing of [-1,1]) for (const shape of ['4-4-2','3-5-2']) {
  const s=createMatch(demoTeams(new RNG(712)),717);
  setFormation(s,side,shape);
  startMatch(s);
  s.half=half; s.dir=half===1?[1,-1]:[-1,1];
  s.phase='play'; s.restart=null; s.possSide=side;
  const mates=s.players.filter(p=>p.onPitch&&p.side===side);
  const runner=mates.find(p=>(p.roleGroup==='WIDE'||p.roleGroup==='WB')&&(p.slotW-34)*wing>0)!;
  const carrier=mates.find(p=>p.roleGroup==='CM')!;
  const set=(p:Player,u:number,w:number)=>{[p.x,p.y]=toWorld(s,side,u,w);p.intentKind='';p.intentUntil=0;};
  for(const p of mates)set(p,p.slotRole==='DEF'?42:54,p.slotW);
  const spot=(u:number,w:number,line=91)=>{
    set(carrier,u,w);
    Object.assign(s.ball,{mode:'held',owner:carrier.id,x:carrier.x,y:carrier.y});
    const [x,y]=formationTarget(s,runner,line,tacMods(s,side));
    return toLocal(s,side,x,y);
  };
  const duty=(d:'support'|'attack')=>{
    runner.duty=d;
    runner.roleMods=effectiveRoleMods(runner.roleGroup,runner.tacticRole,d,runner.slotRole);
  };
  // Compare the same player with and without a tendency to cut inside.
  runner.tacticRole=runner.roleGroup==='WB'?'WB':'W';
  runner.traits=[];
  duty('attack');
  const [deep]=spot(24,34+wing*10);
  const [advanced,wide]=spot(72,34+wing*10);
  assert.ok(deep<52,'do not desert a deep ball');
  assert.ok(advanced>70,'attacking wide player must offer an outlet near the final third '+shape+' '+advanced);
  assert.ok((wide-34)*wing>=17,'touchline lane');
  runner.traits=['cutInside'];
  const [,inside]=spot(72,34+wing*10);
  assert.ok((wide-inside)*wing>4,'cut-inside trait must vacate the touchline');
  runner.traits=[];
  const protection=mates.filter(p=>p.slotRole==='DEF'&&(p.slotW-34)*wing>4);
  for(const p of protection)set(p,78,p.slotW);
  const [alone]=spot(72,34+wing*10);
  assert.ok(advanced-alone>3,'without cover keep a path back');
  for(const p of protection)set(p,42,p.slotW);
  assert.ok(spot(74,34,65)[0]<=65,'hold offside line');
  const [far,farW]=spot(84,34-wing*23);
  assert.ok(far>70&&Math.abs(farW-34)<Math.abs(wide-34),'far-side arrival');
  duty('support');
  assert.ok(spot(72,34+wing*10)[0]<advanced-1,'a supporting player leaves more cover');
  const back=mates.find(q=>q.roleGroup==='FB'&&(q.slotW-34)*wing>0);
  if(back){
    duty('attack');
    set(back,74,34+wing*26);
    back.intentKind='overlap';back.intentUntil=s.t+3;
    const [inU,inW]=spot(72,34+wing*10);
    assert.ok((inW-34)*wing<(wide-34)*wing-4,'vacate lane when fullback overlaps');
    assert.ok(Math.hypot(inU-74,inW-34-wing*26)>=6,'overlapping pair separation');
  }
  count++;
}
console.log('PASS',count,'边路接应、后点、职责和套边错位');
