import {CENTER_Y} from './consts';
import {clamp,opp,toLocal} from './geom';
import type {MatchState,Player} from './types';

interface Candidate {player:Player;u:number;w:number;priority:number}
interface Marker {player:Player;u:number;w:number;prev:number;actualU:number;actualW:number}

/** An isolated wing-back defends the last line as play reaches the box.
 * A winger or a manually reassigned zone still follows the manager's shape. */
export function wingBackRecovery(p:Player,ballU:number):number{
  if(p.roleGroup!=='WB'||p.tacticRole==='W'||p.tacticRole==='IF'||
    Math.abs(p.slotW-CENTER_Y)<14||Math.abs(p.slotU-(p.homeU??p.slotU))>1||
    Math.abs(p.slotW-(p.homeW??p.slotW))>1)return 0;
  return clamp((58-ballU)/34,0,1)*(p.duty==='attack'?.81:1);
}

/** Assign the most immediate scoring threats first. Only one defender leaves
 * his zone for an off-ball opponent. Presser and cover already have a job. */
export function assignMarks(s:MatchState,offsideLine:number):void{
  const side=opp(s.possSide);
  const targets:Candidate[]=[];
  const defenders:Marker[]=[];
  const live=s.phase==='play'&&s.p.markDist>0&&s.p.markPull>0;
  const [bu,bw]=toLocal(s,side,s.ball.x,s.ball.y);
  for(const p of s.players){
    const prev=p.markId;
    p.markId=-1;
    if(!live||!p.onPitch||p.role==='GK'||s.t<p.stun)continue;
    if(p.side===side){
      if(p.id===s.presser||p.id===s.cover||p.intentKind)continue;
      const [actualU,actualW]=toLocal(s,side,p.x,p.y);
      // Base the matching cost on the current defensive line as well as distance.
      const recovery=p.roleGroup==='WB'?wingBackRecovery(p,bu):0;
      const base=p.slotRole==='DEF'?31:p.slotRole==='MID'?46-14*recovery:62;
      const u=clamp(base+.44*(bu-52.5)+(p.slotU-(p.homeU??p.slotU)),4,85);
      const w=CENTER_Y+(p.slotW-CENTER_Y)*.73+(bw-CENTER_Y)*.18;
      defenders.push({player:p,u,w,prev,actualU,actualW});
    }else if(p.id!==s.ball.owner){
      const [u,w]=toLocal(s,side,p.x,p.y);
      if(u<0||u>55)continue;
      // Hold the line while the carrier is deciding. Once a pass is struck,
      // runners can have come from onside, so defend the actual flight.
      if(s.ball.mode==='held' && u<105-offsideLine-0.45)continue;
      const priority=u+.39*Math.abs(w-CENTER_Y)-(p.id===s.ball.flight?.to?4:0);
      targets.push({player:p,u,w,priority});
    }
  }
  targets.sort((a,b)=>a.priority-b.priority||a.player.id-b.player.id);
  for(const target of targets){
    let best:Marker|undefined;
    let cost=Infinity;
    for(const m of defenders){
      const p=m.player;
      if(p.markId>=0)continue;
      const gap=Math.hypot(m.actualU-target.u,m.actualW-target.w);
      const zone=Math.hypot(m.u-target.u,m.w-target.w);
      const continuity=m.prev===target.player.id;
      if(gap>s.p.markDist+(continuity?4:2)||zone>s.p.markDist+(continuity?4:2))continue;
      const read=.5*p.attr.defending+.5*p.attr.anticipation;
      const score=gap*.58+zone*.42+.17*Math.max(0,m.actualU-target.u)-.1*(read-10)-(continuity?2.3:0);
      if(score<cost){best=m;cost=score;}
    }
    if(best)best.player.markId=target.player.id;
  }
}
