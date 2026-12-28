import { clamp } from './geom';
import type { MatchState, Player } from './types';

/** 出场不足十五分钟只为决定性贡献或红牌评分。 */
export function eligible(p: Player): boolean {
  const a = p.st;
  return p.played && (a.seconds >= 900 - 1e-6 || a.goals + a.assists + a.reds > 0 || a.shotsFacedXg >= 0.65);
}

/** 本场发生的进球、红牌、扑救等直接按贡献计入。常规活动分按实际出场时间平滑。 */
export function rating(p: Player): number {
  const a = p.st, role = p.slotRole;
  const exposure = clamp(a.seconds / 5400, 0, 1);
  const defence = .055 * a.tackles + .036 * a.interceptions + .018 * a.clearances +
    .024 * a.receptionDuelsWon + .006 * a.recoveries;
  const finishing = .91 * a.goals + .61 * a.assists + .06 * a.keyPasses +
    .05 * a.onTarget - .12 * a.xg - .04 * (a.shots - a.onTarget);
  // 少量传球按常规成功率平滑，短时间替补的单次失误不应左右整场评分。
  const distribution = .55 * (a.passesOk - .8 * a.passes) / (a.passes + 12);
  const discipline = -.04 * a.fouls - .16 * a.yellows - 1.35 * a.reds;
  const technical = distribution - .09 * a.miscontrols;
  const gd = a.goalsFor - a.conceded;
  const team = .1 * gd * Math.sqrt(exposure);
  const roleValue = role === 'GK'
    ? .105 * a.saves + .37 * (a.shotsFacedXg - a.conceded) + .3 * team
    : role === 'DEF' ? .8 * defence + team
    : role === 'MID' ? .58 * defence + .025 * a.keyPasses + .75 * team
    : .22 * defence + .5 * team;
  const value = 6.4 + technical + discipline + finishing + roleValue;
  return Math.round(clamp(value,3,10) * 10) / 10;
}

export function finalizeRatings(s: MatchState): void {
  for (const side of [0,1] as const) {
    const t = s.stats[side];
    t.ratedPlayers = t.ratingSum = 0;
    for (const p of s.players) {
      if (p.side !== side) continue;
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
