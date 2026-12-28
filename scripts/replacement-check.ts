import assert from 'node:assert/strict';
import {createMatch, DEFAULT_PARAMS, demoTeams, RNG, setDualFormation, startMatch, substitute, lineupOf, benchOf} from '../src/engine/engine';
import {maybeInjure} from '../src/engine/injuries';
import {replacementOptions} from '../src/game/replacements';
import type {Side} from '../src/engine/types';

function scenario(side:Side,keeper:boolean,available:boolean) {
  const s=createMatch(demoTeams(new RNG(51)),470,{...DEFAULT_PARAMS,injuryRate:1,injurySevereRate:1});
  s.aiSides=[false,false];
  startMatch(s);
  assert.ok(setDualFormation(s,side,'4-2-3-1'));
  const victim=lineupOf(s,side).find(q=>(q.role==='GK')===keeper)!;
  const other=lineupOf(s,side===0?1:0)[1];
  const ok=benchOf(s,side).find(q=>(q.role==='GK')===keeper)!;
  const wrong=benchOf(s,side).find(q=>(q.role==='GK')!==keeper)!;
  const before=s.subsUsed[side]=available?0:s.maxSubs;
  const onSlot=s.onSlots[side][victim.id],offSlot=s.offSlots[side][victim.id];
  const chance=s.rng.chance;
  try{
    s.rng.chance=(p)=>p===1;
    assert.ok(maybeInjure(s,victim,other,false));
  }finally{s.rng.chance=chance;}
  assert.equal(victim.injury,'out');
  assert.equal(lineupOf(s,side).length,10);
  assert.equal(s.subsUsed[side],before);
  const pending=replacementOptions(s,side);
  assert.equal(pending.length,Number(available));
  assert.deepEqual(replacementOptions(s,side===0?1:0),[]);
  if(available) {
    assert.equal(pending[0].off.id,victim.id);
    assert.ok(pending[0].choices.some(q=>q.id===ok.id));
    assert.ok(!pending[0].choices.some(q=>q.id===wrong.id));
    assert.equal(substitute(s,victim.id,wrong.id),false);
    assert.equal(substitute(s,victim.id,ok.id),true);
    assert.equal(lineupOf(s,side).length,11);
    assert.equal(s.subsUsed[side],before+1);
    assert.deepEqual(s.onSlots[side][ok.id],onSlot);
    assert.deepEqual(s.offSlots[side][ok.id],offSlot);
    assert.equal(replacementOptions(s,side).length,0);
    assert.equal(substitute(s,victim.id,benchOf(s,side)[0].id),false);
    assert.equal(substitute(s,ok.id,victim.id),false);
    assert.equal(s.events.filter(e=>e.type==='sub').length,1);
  } else {
    assert.equal(substitute(s,victim.id,ok.id),false);
  }
}
for(const side of [0,1] as const)for(const gk of [false,true])for(const available of [true,false])scenario(side,gk,available);
console.log('PASS 八组手控伤退、换人名额、门将、双阵型继承和禁止重复补位');
