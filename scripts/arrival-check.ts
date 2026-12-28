/** 交换接球人编号，保持场上几何不变，结算必须选中同一个角色。 */
import assert from 'node:assert/strict';
import { DEFAULT_PARAMS, startMatch } from '../src/engine/engine';
import { onArrive } from '../src/engine/resolve';
import type { Flight, Side } from '../src/engine/types';
import { fixture } from './lib/fixtures';

function arrive(side: Side, earlier: boolean, intended: number, other: number, opponent = 20, flagged = false) {
  const s = fixture(0, 112, null, { ...DEFAULT_PARAMS, controlRadius: 0.9, recvStretch: 1.2, arrivalDistanceK: 0.1 });
  startMatch(s);
  const [passer, a, b] = s.players.filter(p => p.onPitch && p.side === side && p.role !== 'GK');
  const defender = s.players.find(p => p.onPitch && p.side !== side && p.role !== 'GK')!;
  const [target, alternative] = earlier ? [a,b] : [b,a];
  for (const p of s.players) Object.assign(p, {x: 10,y: 18,stun: 0,noBallUntil: 0});
  target.x = 50 + intended;
  alternative.x = 50 + other;
  defender.x = 50 - opponent;
  s.phase = 'play';
  const flight: Flight = {
    kind:'ground',t0:0,T:1,x0:35,y0:18,z0:0,x1:50,y1:18,z1:0,apex:0,
    action:'control',actor:target.id,passKind:'',from:passer.id,to:target.id,
    flagged,miscontrol:false,corner:false,shot:null,
  };
  Object.assign(s.ball,{x:50,y:18,mode:'flight',flight,owner:-1});
  let chance = -1;
  s.rng.chance = p => {if (chance < 0) chance = p;return true;};
  onArrive(s,flight);
  return {
    winner:s.ball.owner === target.id ? 'target' : s.ball.owner === alternative.id ? 'other' :
      s.ball.owner === defender.id ? 'opponent' : 'loose',
    flagged:s.offsidePending?.playerId === target.id, chance,
  };
}

for (const side of [0,1] as const) {
  for (const early of [true,false]) {
    assert.equal(arrive(side,early,1.2,0.9).winner,'target','预定接球人有伸脚优势，不能依赖遍历顺序');
    assert.equal(arrive(side,early,1.8,0.3).winner,'other','更近的队友应能接到球');
    assert.equal(arrive(side,early,1.95,1.6).winner,'target');
    assert.equal(arrive(side,early,2.15,1.6).winner,'loose');
    assert.equal(arrive(side,early,2.15,1.6,1).winner,'opponent');
    assert.equal(arrive(side,early,1.2,0.9,20,true).flagged,true);
    assert.equal(arrive(side,early,1.8,0.3,20,true).flagged,false);
    const near = arrive(side,early,0.3,3,1.3);
    const far = arrive(side,early,1.3,3,0.3);
    assert.ok(near.chance > far.chance && far.chance > 0,'谁更接近落点应影响争抢结果');
  }
}
console.log('PASS 双向接球、伸脚范围、越位与争抢距离 32 项');
