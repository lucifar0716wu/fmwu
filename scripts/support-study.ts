/** Observe the pass and the attack before the shot. No changes to the match. */
import { writeFileSync } from 'node:fs';
import { advance,startMatch } from '../src/engine/engine';
import { toLocal,dist,inBox,attackX } from '../src/engine/geom';
import { offsideLineU } from '../src/engine/actions';
import { TICK } from '../src/engine/consts';
import { fixture,realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';
import { mean,round } from './lib/study';

const [raw='64',rawSeed='721314',out]=process.argv.slice(2);
const n=Number(raw),seed=Number(rawSeed);
if(!Number.isSafeInteger(seed)||!Number.isInteger(n)||n<4||n%4)throw Error('配对样本无效');
const teams=process.env.FM_SHARD===undefined?null:realTeams(null,'ui');
if(process.env.FM_SHARD!==undefined&&!teams)throw Error('需选队页阵容');
const rows=await parallel(import.meta.url,n,i=>{
 const s=fixture(i,seed,teams);
 const sides=([0,1] as const).map(side=>({shape:s.teams[side].formation,phase:0,box:0,inside:0,free:0,tooEarly:0,
   gap:0,am:0,amBox:0,stInBox:0,stTargets:0,stOff:0,wideTargets:0,oppShots:0,shots:0,xg:0,stXg:0,amXg:0,wideXg:0,close:0,headers:0,open:0}));
 startMatch(s);
 let last=s.ball.flight;
 while(!s.done){
   advance(s,TICK);
   const side=s.possSide,b=s.ball,row=sides[side];
   if(s.phase!=='play')continue;
   if(b.flight&&last!==b.flight&&b.flight.to>=0&&!b.flight.shot){
      const q=s.players[b.flight.to];
      if(q.roleGroup==='ST'){row.stTargets++;if(b.flight.flagged)row.stOff++;}
      if(q.roleGroup==='WIDE')row.wideTargets++;
   }
   last=b.flight;
   if(b.mode!=='held'||s.matchTicks%5||toLocal(s,side,b.x,b.y)[0]<70)continue;
   const team=s.players.filter(q=>q.side===side&&q.onPitch);
   const st=team.find(p=>p.roleGroup==='ST'),am=team.find(p=>p.roleGroup==='AM');
   const goal=attackX(s,side);
   const box=team.filter(q=>inBox(q.x,q.y,goal));
   row.phase++;row.box+=box.length;
   if(st&&am){row.am++;row.gap+=dist(st.x,st.y,am.x,am.y);if(box.includes(am))row.amBox++;}
   const line=offsideLineU(s,side);
   for(const p of team){
     const [u]=toLocal(s,side,p.x,p.y);
     if(p.roleGroup==='ST'){
       if(box.includes(p))row.stInBox++;
       if(u>line+.12)row.tooEarly++;
     }
     if(box.includes(p)&&p.id!==b.owner&&u<=line+.12){
       row.inside++;
       if(!s.players.some(o=>o.side!==side&&o.onPitch&&dist(p.x,p.y,o.x,o.y)<2.5))row.free++;
     }
   }
 }
 for(const e of s.events)if(e.type==='shot'){
   const row=sides[e.side];sides[1-e.side].oppShots++;
   row.shots++;row.xg+=e.xg;
   if(e.shotGroup==='ST')row.stXg+=e.xg;
   if(e.shotGroup==='AM')row.amXg+=e.xg;
   if(e.shotGroup==='WIDE'||e.shotGroup==='WB')row.wideXg+=e.xg;
   if(dist(e.x,e.y,e.attackDir===1?105:0,34)<13)row.close++;
   if(e.shotKind==='header')row.headers++;
   if(e.shotKind==='open')row.open++;
 }
 return sides;
});
if(rows){
 const all=rows.flat();
 const byShape=[...new Set(all.map(o=>o.shape))].map(shape=>{
   const group=all.filter(r=>r.shape===shape);
   const avg=(key:Exclude<keyof typeof group[number],'shape'>)=>round(mean(group.map(r=>r[key])));
   const ratio=(key:Exclude<keyof typeof group[number],'shape'>,den:'phase'|'am'='phase')=>avg(den)>0?round(avg(key)/avg(den)):null;
   return {shape,n:group.length,phase:avg('phase'),box:ratio('box'),inside:ratio('inside'),free:ratio('free'),tooEarly:ratio('tooEarly'),gap:ratio('gap','am'),
     amBox:ratio('amBox','am'),stInBox:ratio('stInBox'),stTargets:avg('stTargets'),stOff:avg('stOff'),wide:avg('wideTargets'),shots:avg('shots'),xg:avg('xg'),stXg:avg('stXg'),
     amXg:avg('amXg'),wideXg:avg('wideXg'),close:avg('close'),headers:avg('headers'),open:avg('open'),oppShots:avg('oppShots')};
 });
 console.log(JSON.stringify(byShape));
 if(out)writeFileSync(out,JSON.stringify({n,seed,byShape},null,2)+'\n');
}
