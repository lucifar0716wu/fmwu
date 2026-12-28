import { clamp } from './geom';
import type { MatchState, Player } from './types';

/** 出场不足十五分钟只为决定性贡献或红牌评分。 */
export function eligible(p: Player): boolean {
  const a = p.st;
  return p.played && (a.seconds >= 900 - 1e-6 || a.goals + a.assists + a.reds > 0 || a.shotsFacedXg >= 0.65);
}

/**
 * 本场评分公式。系数为工程经验标定值（非外部数据回归拟合），用于保持各位置均分约 6.6–6.9、满分率 <15%：
 * 基础分 6.4；出场曝光 exposure=seconds/5400 只缩放球队净胜球贡献 team=.1*gd*sqrt(exposure)；
 * 防守 defence=.055*抢断+.036*拦截+.018*解围+.024*争抢成功+.006*夺回，按位置权重计入（GK 走扑救项，DEF .8，MID .58，FWD .22）；
 * 终结 finishing=.91*进球+.61*助攻+.06*关键传球+.05*射正-.12*xG-.04*射偏（奖励高效终结、惩罚浪射）；
 * 传球 distribution=.55*(passesOk-.8*passes)/(passes+12)（拉普拉斯平滑，替补样本小不剧烈波动；界外球已不计入 passes）；
 * 纪律 discipline=-.04*犯规-.16*黄牌-1.35*红牌；技术失误另扣 .09*miscontrols。
 */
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
