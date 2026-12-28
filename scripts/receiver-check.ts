/** Two feeds at equal distance, with one shooting lane screened. */
import assert from 'node:assert/strict';
import {createMatch,demoTeams,RNG,startMatch} from '../src/engine/engine';
import {bestPass} from '../src/engine/actions';
import {toWorld} from '../src/engine/geom';
import type {Player} from '../src/engine/types';

function feed(side:0|1,half:1|2,sign:number,screen:boolean,distance:number,seed:number) {
  const s=createMatch(demoTeams(new RNG(341)),seed);
  startMatch(s);
  s.half=half;s.dir=half===1?[1,-1]:[-1,1];
  s.phase='play';s.possSide=side;s.restart=null;
  const team=s.players.filter(q=>q.side===side&&q.onPitch);
  const c=team.find(q=>q.roleGroup==='CM')!;
  const m=team.find(q=>q.roleGroup==='ST')!;
  const rivals=s.players.filter(q=>q.side!==side&&q.onPitch);
  const mark=rivals.find(q=>q.roleGroup==='CB')!;
  const put=(q:Player,u:number,w:number)=>{[q.x,q.y]=toWorld(s,side,u,w);};
  for(const q of team)put(q,16,34);
  for(const q of rivals)put(q,58,60);
  put(rivals.find(q=>q.role==='GK')!,104,34);
  put(c,81,34+sign*6);put(m,95,34);
  put(mark,95+(screen?distance:.1),34+(screen?0:-sign*Math.sqrt(distance**2-.01)));
  Object.assign(s.ball,{mode:'held',owner:c.id,x:c.x,y:c.y});
  const choice=bestPass(s,c,10);
  assert.equal(choice?.m.id,m.id);
  assert.equal(choice!.off,false);
  return choice!;
}
let cases=0;
for(const side of [0,1] as const)for(const half of [1,2] as const)for(const sign of [-1,1]) {
  for(const seed of [12,47,982]){
    const clear=feed(side,half,sign,false,3.4,seed);
    const blocked=feed(side,half,sign,true,3.4,seed);
    const tight=feed(side,half,sign,false,1.9,seed);
    assert.ok(Math.abs(clear.prob-blocked.prob)<1e-9,'same delivery risk');
    assert.ok(clear.score>blocked.score+.018,'recognise a screened finish after the pass');
    assert.ok(clear.score>tight.score,'value space to control');
    cases++;
  }
}
console.log('PASS',cases,'传球成功率相同，优先给射门线路通畅的接球人');
