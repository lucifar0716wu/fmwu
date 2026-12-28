import assert from 'node:assert/strict';
import {createMatch,demoTeams,RNG,setFormation,startMatch,setPlayerZone,setTacticRole} from '../src/engine/engine';
import {formationTarget} from '../src/engine/movement';
import {toLocal,toWorld} from '../src/engine/geom';
import {tacMods} from '../src/engine/tactics';
import type {Player} from '../src/engine/types';

let scenarios=0;
for(const side of [0,1] as const)for(const half of [1,2] as const)for(const sign of [-1,1]){
  const s=createMatch(demoTeams(new RNG(5332)),513);
  assert.ok(setFormation(s,side,'4-4-2'));
  startMatch(s);
  s.dir=half===1?[1,-1]:[-1,1];s.half=half;s.phase='play';s.t=100;s.restart=null;
  s.possSide=side===0?1:0;
  const own=s.players.filter(p=>p.side===side&&p.onPitch);
  const carrier=s.players.find(p=>p.side!==side&&p.onPitch&&p.roleGroup==='ST')!;
  const near=own.find(p=>p.roleGroup==='CM'&&sign*(p.slotW-34)>0)!;
  const far=own.find(p=>p.roleGroup==='CM'&&p.id!==near.id)!;
  const put=(p:Player,u:number,w:number)=>{[p.x,p.y]=toWorld(s,side,u,w);p.intentKind='';p.markId=-1;};
  const target=(p:Player)=>toLocal(s,side,...formationTarget(s,p,98,tacMods(s,side)));
  const serve=(u:number,w:number)=>{
    put(carrier,u,w);
    Object.assign(s.ball,{x:carrier.x,y:carrier.y,mode:'held',owner:carrier.id});
  };
  for(const p of own)put(p,p.slotRole==='DEF'?14:33,34+(p.slotW-34)*.65);
  s.presser=-1;s.cover=-1;
  serve(22,34+sign*16);
  const [u,w]=target(far),[nu,nw]=target(near);
  assert.ok(u<=25&&u>=17&&Math.abs(w-34)<5,'cover the unguarded cutback lane '+JSON.stringify({u,w}));
  assert.ok(nu>u+2&&sign*(nw-w)>6,'leave the near midfielder in his lane');
  s.presser=near.id;
  assert.ok(target(far)[0]<=25,'protect the space behind a pressing teammate');
  s.presser=-1;
  serve(67,34+sign*12);
  assert.ok(target(far)[0]>47,'no extra holding player in a high block');
  serve(22,34+sign*16);
  assert.ok(setPlayerZone(s,far.id,3,sign>0?1:3));
  assert.ok(target(far)[0]>u+12,'respect a custom advanced zone');
  assert.ok(setFormation(s,side,'4-3-3'));
  const pivot=own.find(p=>p.roleGroup==='DM')!;
  const cm=own.find(p=>p.roleGroup==='CM'&&sign*(p.slotW-34)<0)!;
  assert.ok(setTacticRole(s,pivot.id,'DM','defend'));
  put(pivot,21,34);
  assert.ok(target(cm)[0]>u+2,'an existing pivot already covers the area');
  scenarios++;
}
console.log('midfield cover scenarios',scenarios);
