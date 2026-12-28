/** Same shooter and shot, only the availability of the square ball changes. */
import assert from 'node:assert/strict';
import {createMatch,demoTeams,RNG,startMatch} from '../src/engine/engine';
import {decide} from '../src/engine/actions';
import {toWorld} from '../src/engine/geom';
import type {Player} from '../src/engine/types';

type Setup = 'isolated'|'free'|'marked'|'offside'|'keeper'|'crowd'|'central';
function chance(side:0|1,half:1|2,wing:number,mode:Setup) {
  const s=createMatch(demoTeams(new RNG(731)),723);
  startMatch(s);
  s.half=half;s.dir=half===1?[1,-1]:[-1,1];s.phase='play';s.possSide=side;s.restart=null;
  const us=s.players.filter(q=>q.side===side&&q.onPitch);
  const them=s.players.filter(q=>q.side!==side&&q.onPitch);
  const c=us.find(q=>q.roleGroup==='ST')!,mate=us.find(q=>q.roleGroup==='WIDE')!;
  const gk=them.find(q=>q.role==='GK')!;
  const [back,other]=them.filter(q=>q.role!=='GK');
  const put=(q:Player,u:number,w:number)=>{[q.x,q.y]=toWorld(s,side,u,w);};
  for(const q of us)put(q,53,27);
  for(const q of them)put(q,72,39);
  put(c,94,mode==='central'||mode==='keeper'||mode==='crowd'?34:34+wing*6);
  put(gk,mode==='keeper'?96:104,34);
  put(back,mode==='offside'?95:101,34-wing*16);
  if(['free','marked','offside'].includes(mode))put(mate,98,34-wing*1.8);
  if(mode==='marked')put(other,98.5,34-wing*1.8);
  if(mode==='crowd')put(other,96,34);
  Object.assign(s.ball,{mode:'held',owner:c.id,x:c.x,y:c.y});
  // Sweep an identical set of decision draws, counting actual shot events.
  let shots=0,square=0;
  for(let k=0;k<100;k++){
    const copy=structuredClone({...s,rng:null});
    const rng=new RNG(3100+k);
    const first=rng.next.bind(rng);
    let initial=true;
    rng.next=()=>{if(initial){initial=false;return (k+.5)/100;}return first();};
    const trial={...copy,rng};
    const before=trial.events.length;
    decide(trial,trial.players[c.id]);
    if(trial.events.slice(before).some(e=>e.type==='shot'))shots++;
    else if(trial.ball.flight?.to===mate.id&&!trial.ball.flight.flagged)square++;
  }
  if(mode==='free')assert.ok(square>=.9*(100-shots),'free runner should receive the square pass '+square+' / '+(100-shots));
  if(mode==='offside')assert.equal(square,0,'offside passes must be flagged');
  return shots;
}
let cases=0;
for(const side of [0,1] as const)for(const half of [1,2] as const)for(const sign of [-1,1]){
  const get=(x:Setup)=>chance(side,half,sign,x);
  const alone=get('isolated'),open=get('free'),marked=get('marked'),offside=get('offside');
  const central=get('central'),keeper=get('keeper'),crowd=get('crowd');
  const snapshot={alone,open,marked,offside,central,keeper,crowd};
  if(!cases)console.log(snapshot);
  assert.ok(open+5<alone,'free square pass should change the shot decision');
  assert.ok(marked>open&&offside===alone,'read cover and the offside line');
  assert.ok(central>alone&&keeper>crowd&&central>crowd,'recognise a one-on-one and a defender blocking the lane');
  cases++;
}
console.log('PASS',cases,'方向、半场、空门横传、贴身防守、越位和门将出击');
