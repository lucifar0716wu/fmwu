import { CENTER_Y, PITCH_L } from './consts';
import { clamp, dist, nearestOpp, segDist, toLocal, toWorld } from './geom';
import { setIntent } from './ball';
import type { MatchState, Player } from './types';

/** 支点背身接球，寻找能从第二线斜插、又不会把后腰保护区带空的队友。 */
export function coordinateLayoff(s: MatchState, pivot: Player, from: number): void {
  if (pivot.tacticRole!=='TM' || pivot.roleGroup!=='ST' || s.phase!=='play' ||
      s.ball.owner!==pivot.id || s.offsidePending || from===pivot.id) return;
  const side=pivot.side;
  const [u,w]=toLocal(s,side,pivot.x,pivot.y);
  if (u<36 || u>86 || Math.abs(w-CENTER_Y)>20) return;
  const provider=s.players[from];
  if (!provider || provider.side!==side || toLocal(s,side,provider.x,provider.y)[0]>u-2) return;
  const st=s.stats[side];
  st.targetReceives++;
  let active=0, line=PITCH_L, first=-Infinity, second=-Infinity;
  for (const q of s.players) {
    if (!q.onPitch) continue;
    if (q.side===side) {
      if(q.intentUntil>s.t && ['run','overlap','far','third','drop'].includes(q.intentKind)) active++;
      continue;
    }
    const x=toLocal(s,side,q.x,q.y)[0];
    if(x>first){second=first;first=x;} else if(x>second)second=x;
  }
  line=Math.max(second,u,PITCH_L/2);
  if(active>=4 || line<u+3) return;
  let winner:Player|undefined, best=-Infinity, tx=0,ty=0;
  for(const q of s.players){
    if(q.side!==side || !q.onPitch || q.id===pivot.id || q.id===from ||
      q.stun>s.t || q.noBallUntil>s.t || q.duty==='defend' || q.stamina<.18 ||
      (q.intentKind!=='' && q.intentUntil>s.t) ||
      (q.roleGroup!=='CM' && q.roleGroup!=='AM' && q.roleGroup!=='WIDE')) continue;
    const [x,y]=toLocal(s,side,q.x,q.y);
    if(x<u-18 || x>u+1 || Math.abs(y-w)>23)continue;
    const cross=y<w?-1:1;
    const destU=Math.min(line-1,u+9,97);
    const destW=clamp(w+cross*8,10,58);
    const [ax,ay]=toWorld(s,side,destU,destW);
    const near=nearestOpp(s,side,ax,ay,true)?.d ?? 15;
    if(near<2 || dist(ax,ay,q.x,q.y)>24)continue;
    let lane=0;
    for(const o of s.players){
      if(o.side===side || !o.onPitch)continue;
      const cut=segDist(o.x,o.y,pivot.x,pivot.y,q.x,q.y);
      if(cut.t>.1 && cut.t<.9 && cut.d<1.3)lane+=3;
    }
    const score=Math.min(near,9) - .34*dist(q.x,q.y,pivot.x,pivot.y) - lane +
      .25*(q.attr.offBall+q.attr.anticipation) + q.roleMods.runThird*6 +
      (q.traits?.includes('lateRun')?1:0) + q.stamina;
    if(score>best){best=score; winner=q; tx=ax; ty=ay;}
  }
  if(!winner || best<2) return;
  const skill=.5*pivot.attr.firstTouch+.3*pivot.attr.strength+.2*pivot.attr.vision;
  const trust=clamp(.64+.025*(skill-10)+.02*(winner.attr.offBall-10),.28,.95);
  if(!s.rng.chance(trust))return;
  const release=clamp(1.15-.035*(skill-10),.72,1.45);
  setIntent(s,winner,'third',tx,ty,release+1.4);
  pivot.link={runner:winner.id,expires:s.t+release+.35,from};
  pivot.tx=pivot.x;
  pivot.ty=pivot.y;
  s.decideAt=Math.min(s.decideAt,s.t+release);
  st.thirdManRuns++;
}

export function isLinkedRunner(s: MatchState, c: Player, q: Player): boolean {
  return !!c.link && c.link.runner===q.id && c.link.from!==q.id && c.link.expires>=s.t &&
    c.tacticRole==='TM' && q.onPitch && q.intentKind==='third' && q.intentUntil>s.t && s.ball.owner===c.id;
}

export function isOverlap(s: MatchState, q: Player): boolean {
  return q.intentKind==='overlap' && q.intentUntil>s.t && q.onPitch;
}
