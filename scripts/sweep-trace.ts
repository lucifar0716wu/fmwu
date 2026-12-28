import {writeFileSync} from 'node:fs';
import {advance, createMatch, demoTeams, RNG, setTacticRole, startMatch} from '../src/engine/engine';
import {TICK} from '../src/engine/consts';
import {dist,toLocal} from '../src/engine/geom';
import {timeToBall} from '../src/engine/movement';
import type {Side,Flight} from '../src/engine/types';
import {realTeams} from './lib/fixtures';
import {parallel} from './lib/parallel';

const [n='64',mode='demo',out,rawSeed='20261225']=process.argv.slice(2);
const seed=Number(rawSeed);
const team=(mode==='real'?realTeams(null):demoTeams(new RNG(seed^0x4d3a21)))![0];
function observe(index:number){
  const side=(index%2) as Side;
  const s=createMatch([structuredClone(team),structuredClone(team)],seed*7919+index,undefined,Math.floor(index/2)%2 as Side);
  s.aiSides=[false,false];
  const g=s.players.find(q=>q.onPitch&&q.side===side&&q.role==='GK')!;
  setTacticRole(s,g.id,'GKS','defend');
  startMatch(s);
  const rnd=(v:number)=>+v.toFixed(3);
  function sample(f:Flight){
    const valid=s.players.filter(p=>p.onPitch&&p.side!==side);
    const arrival=(p:typeof g)=>timeToBall(s,p,f.x1,f.y1,s.p.controlRadius+(p.id===f.to?s.p.recvStretch:.6));
    const rival=valid.sort((a,b)=>arrival(a)-arrival(b))[0];
    return {t:rnd(s.t),timeLeft:rnd(f.t0+f.T-s.t),keeperDistance:rnd(dist(g.x,g.y,f.x1,f.y1)),keeperTime:rnd(timeToBall(s,g,f.x1,f.y1,s.p.controlRadius+.6)),
      rival:rival.id,rivalTime:rnd(arrival(rival)),rivalDistance:rnd(dist(rival.x,rival.y,f.x1,f.y1)),targeted:dist(g.tx,g.ty,f.x1,f.y1)<.05};
  }
  const rows: {index:number;from:number;to:number;depth:number;flight:number;frames:ReturnType<typeof sample>[];outcome:string}[]=[];
  let chase:Flight|null=null,awaitUntil=0;
  while(!s.done && s.t<7500){
    advance(s,TICK);
    const f=s.ball.flight;
    if(chase && f!==chase){rows.at(-1)!.frames.push(sample(chase));if(chase.sweep?.result==='clear'){rows.at(-1)!.outcome='clear';awaitUntil=0;}else awaitUntil=s.t+1.5;chase=null;}
    if(awaitUntil && (s.ball.mode==='held'||s.phase!=='play'||s.t>awaitUntil)){
      rows.at(-1)!.outcome=s.ball.mode==='held'?s.ball.owner===g.id?'won':s.players[s.ball.owner].side===side?'teammate':'opponent':'unclaimed';
      awaitUntil=0;
    }
    if(!f||f.shot||f.action!=='control'||s.players[f.from]?.side===side||!g.onPitch||s.phase!=='play')continue;
    const [u,w]=toLocal(s,side,f.x1,f.y1);
    if(u<=16.5||u>34||Math.abs(w-34)>14)continue;
    if(!chase && dist(g.tx,g.ty,f.x1,f.y1)<.05){
      rows.push({index,from:f.from,to:f.to,depth:rnd(u),flight:rnd(f.T),frames:[],outcome:'pending'});
      chase=f;
    }
    if(chase===f)rows.at(-1)!.frames.push(sample(f));
  }
  if(!s.done)throw Error('match exceeded time limit');
  return rows;
}
const batch=await parallel(import.meta.url,+n,observe);
if(batch){
  const rows=batch.flat();
  console.table(rows.slice(0,25).map(r=>({i:r.index,depth:r.depth,start:r.frames[0].timeLeft,eta:r.frames[0].keeperTime,rival:r.frames[0].rivalTime,
    chase:r.frames.filter(f=>f.targeted).length,ticks:r.frames.length-1,gap:r.frames.at(-1)!.keeperDistance,opp:r.frames.at(-1)!.rivalDistance,result:r.outcome})));
  if(out)writeFileSync(out,JSON.stringify({mode,seed,n:+n,rows},null,2)+'\n');
}
