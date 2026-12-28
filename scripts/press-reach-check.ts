import assert from 'node:assert/strict';
import { createMatch, demoTeams, RNG, setTactics } from '../src/engine/engine';
import { updateMovement } from '../src/engine/movement';
import { updateBall } from '../src/engine/ball';
import { TICK } from '../src/engine/consts';
let count=0;
for(const trap of [0,.3,.45,.5,.65,.7,1]) for(const side of [0,1] as const) for(const y of [2,18,34,51,66]) {
  for(const mode of ['held','loose'] as const){
    const s=createMatch(demoTeams(new RNG(701)),901);
    setTactics(s,side,{pressingTrap:trap});
    const def=s.players.find(q=>q.side===side&&q.slotRole==='DEF')!;
    const c=s.players.find(q=>q.side!==side&&q.slotRole==='FWD')!;
    for(const q of s.players) q.onPitch=q===def||(q===c&&mode==='held');
    s.phase='play';
    s.possSide=c.side;
    Object.assign(s.ball,{mode,x:51,y,owner:mode==='held'?c.id:-1});
    Object.assign(def,{x:51+6*s.dir[c.side],y,ty:y});
    Object.assign(c,{x:51,y,tx:51,ty:y});
    for(let i=0;i<60;i++) {
      s.t+=TICK;
      updateMovement(s);
      if(mode==='loose')updateBall(s);
      if(s.ball.owner===def.id)break;
    }
    if(mode==='loose')assert.equal(s.ball.owner,def.id,'静止无主球未被拿到 '+trap+' '+side+' '+y);
    else assert.ok(Math.hypot(def.x-c.x,def.y-c.y)<s.p.tackleRange,'逼抢落在对抗半径外 '+trap+' '+side+' '+y);
    count++;
  }
}
console.log('PASS '+count+' 个方向、位置、压迫与球态组合');
