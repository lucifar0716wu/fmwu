import { clamp } from './geom';
import type { MatchState, Player } from './types';

/** 出场不足十五分钟只为决定性贡献或红牌评分。 */
export function eligible(p: Player): boolean {
  const a = p.st;
  return p.played && (a.seconds >= 900 - 1e-6 || a.goals + a.assists + a.reds > 0 || a.shotsFacedXg >= 0.65);
}

export function rating(p: Player): number {
  if (p.st.touches < 2) return 6.5;
  const a=p.st, share=Math.min(1,a.seconds/5400), role=p.slotRole;
  const defence=.055*a.tackles+.036*a.interceptions+.018*a.clearances;
  const attack=1.08*a.goals+.66*a.assists+.14*a.keyPasses+(role==='FWD'?.095:.045)*a.onTarget+.07*a.saves;
  const completion=a.passes?a.passesOk/a.passes:.8;
  const misc=.46*(completion-.8)-.13*a.miscontrols-.044*a.fouls-.19*a.yellows-1.4*a.reds;
  const gd=a.goalsFor-a.conceded, allowed=.24*gd-.10*(a.shots-a.onTarget)-.10*a.xg;
  const value=role==='GK'?.21*a.saves+.2*(a.shotsFacedXg-a.conceded)+.11*gd:
    role==='DEF'?.57*defence+allowed:role==='MID'?.64*defence+.22*attack+allowed:
    .7*attack+.17*defence+.65*allowed;
  return Math.round(clamp(6.34+(misc+value)*Math.max(.42,share),3,10)*10)/10;
}

export function finalizeRatings(s: MatchState): void {
  for (const side of [0,1] as const) {
    const t = s.stats[side];
    t.ratedPlayers = t.ratingSum = 0;
    for (const p of s.players) {
      if (p.side !== side || !p.played) continue;
      p.st.rating = eligible(p) ? rating(p) : 0;
      if (!p.st.rating) continue;
      t.ratedPlayers++;
      t.ratingSum += p.st.rating;
    }
  }
}

export function ranked(s: MatchState): Player[] {
  return s.players.filter(eligible).sort((a,b) =>
    b.st.rating - a.st.rating || b.st.goals - a.st.goals || b.st.assists - a.st.assists ||
    b.st.saves - a.st.saves || b.st.seconds - a.st.seconds || a.id - b.id);
}
