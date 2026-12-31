import { replacementFit } from '../engine/roleFit';
import { benchOf } from '../engine/squad';
import type { MatchState, Side } from '../engine/types';

/** 只能补一位因伤退场、尚未被替换的球员。罚下、已经换下及名额用完均不能补位。 */
export function replacementOptions(s:MatchState, side:Side) {
  if(s.done || (s.aiSides[side] && s.aiSubs[side]) || s.subsUsed[side]>=s.maxSubs)return [];
  const bench=benchOf(s,side);
  return s.players.filter(p=>p.side===side && p.needsReplacement && !p.onPitch && !p.sentOff && p.injury==='out')
    .map(off=>({off,choices:bench.filter(q=>(q.role==='GK')===(off.role==='GK'))
      .sort((a,b)=>replacementFit(b,off)-replacementFit(a,off)||a.number-b.number)}))
    .filter(r=>r.choices.length>0);
}
