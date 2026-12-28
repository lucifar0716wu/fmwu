import type {MatchState,Player} from './types';
import {toLocal} from './geom';

export const PROGRESSION_WINDOW = 8;
export const SHOT_WINDOW = 15;

/** Watch the first controlled advance after a regain. Observation only, independent of tactical settings. */
export function startTransition(s:MatchState,p:Player){
  const [u]=toLocal(s,p.side,p.x,p.y);
  s.transition=undefined;
  if(s.phase!=='play'||p.role==='GK'||u>=60)return;
  s.stats[p.side].regainsInBuildUp++;
  s.transition={side:p.side,u,at:s.t,advanced:false,shot:false};
}

/** A clearance or an incomplete pass cannot count until an attacker controls it.
 * Reach the last third in eight seconds. Only a qualifying move earns
 * time to finish the attack, with a single shot counted per possession. */
export function observeTransition(s:MatchState,carrier?:Player,shooting=false){
  const v=s.transition;
  if(!v)return;
  const limit=v.advanced?SHOT_WINDOW:PROGRESSION_WINDOW;
  if(s.phase!=='play'||v.side!==s.possSide||s.t-v.at>limit+1e-7){s.transition=undefined;return;}
  const p=carrier??(s.ball.mode==='held'?s.players[s.ball.owner]:undefined);
  if(!p||p.side!==v.side||!p.onPitch||p.role==='GK'||s.offsidePending)return;
  const [u]=toLocal(s,v.side,p.x,p.y);
  const st=s.stats[v.side];
  if(!v.advanced&&u>=70&&u-v.u>=20){
    v.advanced=true;
    st.counters++;
  }
  if(shooting&&v.advanced&&!v.shot){v.shot=true;st.counterShots++;}
}
