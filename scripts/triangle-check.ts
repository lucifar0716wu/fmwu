import assert from 'node:assert/strict';
import {createMatch,demoTeams,RNG,setFormation,startMatch} from '../src/engine/engine';
import {toWorld,toLocal} from '../src/engine/geom';
import {chooseSupport,formationTarget} from '../src/engine/movement';
import {tacMods} from '../src/engine/tactics';

let checks=0;
for(const side of [0,1] as const)for(const half of [1,2] as const)for(const sign of [-1,1]){
  const s=createMatch(demoTeams(new RNG(99)),128);
  setFormation(s,side,'4-3-3');startMatch(s);
  s.half=half;s.dir=half===1?[1,-1]:[-1,1];s.possSide=side;
  s.phase='play';s.restart=null;
  const mids=s.players.filter(q=>q.onPitch&&q.side===side&&q.roleGroup==='CM');
  const owner=s.players.find(q=>q.onPitch&&q.side===side&&q.roleGroup==='DM')!;
  const back=mids.find(q=>(q.slotW-34)*sign<0)!;
  const front=mids.find(q=>q!==back)!;
  for(const q of s.players){
    if(q.side!==side)continue;
    [q.x,q.y]=toWorld(s,side,10,34);
    q.intentKind='';q.intentUntil=0;q.stun=0;
  }
  [owner.x,owner.y]=toWorld(s,side,56,34);
  [back.x,back.y]=toWorld(s,side,47,34-10*sign);
  [front.x,front.y]=toWorld(s,side,63,34+11*sign);
  Object.assign(s.ball,{mode:'held',owner:owner.id,x:owner.x,y:owner.y});
  const pick=chooseSupport(s);
  assert.equal(pick.safe,back.id,'nearest return option should follow the geometry');
  assert.equal(pick.forward,front.id,'nearest advanced option should follow the geometry');
  const target=(q:typeof back,position:number)=>toLocal(s,side,...formationTarget(s,q,90,tacMods(s,side),position));
  const [bu,bw]=target(back,-sign),[fu,fw]=target(front,2*sign);
  assert.ok(bu<54&&fu>56&&sign*(fw-bw)>12,'separate lanes and stagger the depth');
  front.stun=s.t+1;
  assert.equal(chooseSupport(s).forward,-1,'injured or stunned player cannot be a passing option');
  front.stun=0;front.intentKind='third';front.intentUntil=s.t+2;
  assert.equal(chooseSupport(s).forward,-1,'do not interrupt a third-man run');
  checks++;
}
console.log('PASS',checks,'两侧接应点和纵深随实际位置选择');
