import {CENTER_Y} from './consts';
import {clamp,opp,toLocal} from './geom';
import type {MatchState,Player} from './types';
import {instructionForDefender,pruneOppositionInstructions} from './instructions';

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

/** Assign the most immediate scoring threats first, then layer manager
 * opposition instructions on top. Tight marking pairs an available defender
 * to one specific opponent (even above u=55 in that defender's half). */
export function assignMarks(s:MatchState,offsideLine:number):void{
  const side=opp(s.possSide);
  const live=s.phase==='play'&&s.p.markDist>0&&s.p.markPull>0;
  const prevMarks=new Map<number,number>();
  // 攻守换手时上一帧的进攻方也可能残留旧 markId，必须全量清理后再按当前 possSide 重建
  for(const p of s.players){prevMarks.set(p.id,p.markId);p.markId=-1;}
  pruneOppositionInstructions(s);
  if(!live)return;
  const targets:Candidate[]=[];
  const defenders:Marker[]=[];
  const [bu,bw]=toLocal(s,side,s.ball.x,s.ball.y);
  const tightTargets=new Set<number>();
  const tightAssigned=new Set<number>();
  for(const p of s.players){
    if(p.side!==side||!p.onPitch||p.sentOff||p.role==='GK'||s.t<p.stun)continue;
    const inst=instructionForDefender(s,side,p.id);
    if(!inst?.tightMark||p.id===s.presser||p.id===s.cover||p.intentKind)continue;
    const t=s.players[inst.targetId];
    if(!t||!t.onPitch||t.sentOff||t.side===side||tightTargets.has(t.id))continue;
    tightTargets.add(t.id);
    tightAssigned.add(p.id);
    p.markId=t.id;
  }
  for(const p of s.players){
    const prev=prevMarks.get(p.id)??-1;
    if(!p.onPitch||p.role==='GK'||s.t<p.stun||tightAssigned.has(p.id))continue;
    if(p.side===side){
      if(p.id===s.presser||p.id===s.cover||p.intentKind)continue;
      const [actualU,actualW]=toLocal(s,side,p.x,p.y);
      // Base the matching cost on the current defensive line as well as distance.
      const recovery=p.roleGroup==='WB'?wingBackRecovery(p,bu):0;
      const base=p.slotRole==='DEF'?31:p.slotRole==='MID'?46-14*recovery:62;
      const u=clamp(base+.44*(bu-52.5)+(p.slotU-(p.homeU??p.slotU)),4,85);
      const w=CENTER_Y+(p.slotW-CENTER_Y)*.73+(bw-CENTER_Y)*.18;
      defenders.push({player:p,u,w,prev,actualU,actualW});
    }else if(p.id!==s.ball.owner&&!tightTargets.has(p.id)){
      const [u,w]=toLocal(s,side,p.x,p.y);
      if(u<0||u>55)continue;
      // Hold the line while the carrier is deciding. Once a pass is struck,
      // runners can have come from onside, so defend the actual flight.
      if(s.ball.mode==='held'&&u<105-offsideLine-0.45)continue;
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
