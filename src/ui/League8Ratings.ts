import type { FixtureStatsData, FixtureStatsEvent } from './League8Enhance';

export type PlayerRatingRow = {
  side: number;
  name: string;
  rating: number;
  minutes: number;
  goals: number;
  assists: number;
  shots: number;
  saves: number;
  cards: number;
  contribution: string;
};

/**
 * 从官方逐事件存档计算球员本场评分（历史比赛没有保存终场球员评分时的统一口径）。
 * 基准 6.4：进球 +0.9、助攻 +0.6、射正 +0.08、扑救 +0.10、抢断/拦截/解围小幅加分，
 * 犯规/黄牌/红牌扣分，并按球队净胜球 ±0.1×净胜球 调整；最终限制在 4.0–9.8。
 */
export function ratingsFromEvents(data: FixtureStatsData): PlayerRatingRow[] {
  const map = new Map<string, PlayerRatingRow>();
  const ensure = (side: number, name: string): PlayerRatingRow => {
    const key = `${side}:${name}`;
    let row = map.get(key);
    if (!row) {
      row = { side, name, rating: 6.4, minutes: 0, goals: 0, assists: 0, shots: 0, saves: 0, cards: 0, contribution: '' };
      map.set(key, row);
    }
    return row;
  };
  for (const e of data.events) {
    const side = e.side;
    if (e.type === 'goal') {
      const scorer = ensure(side, e.player || '');
      scorer.goals++;
      scorer.rating += 0.9;
      const assist = e.second || parseAssist(e.detail);
      if (assist) {
        const a = ensure(side, assist);
        a.assists++;
        a.rating += 0.6;
      }
    } else if (e.type === 'shot') {
      const p = ensure(side, e.player || '');
      p.shots++;
      if (e.result === 'onTarget') p.rating += 0.08;
      else if (e.result === 'off') p.rating -= 0.04;
    } else if (e.type === 'save') {
      const keeper = ensure(side, e.player || '');
      keeper.saves++;
      keeper.rating += 0.10;
    } else if (e.type === 'card') {
      const p = ensure(side, e.player || '');
      p.rating += e.card === 'red' ? -1.2 : -0.15;
      p.cards++;
    } else if (e.type === 'foul') {
      ensure(side, e.player || '').rating -= 0.04;
    } else if (e.type === 'interception') {
      ensure(side, e.player || '').rating += 0.03;
    } else if (e.type === 'clearance') {
      ensure(side, e.player || '').rating += 0.02;
    } else if (e.type === 'receptionDuel' && /赢下/.test(e.detail ?? '')) {
      ensure(side, e.player || '').rating += 0.025;
    } else if (e.type === 'sub' && e.player) {
      ensure(side, e.player).minutes = 25;
    }
  }
  const gd = data.homeGoals - data.awayGoals;
  const rows = [...map.values()].filter((r) => r.name);
  for (const r of rows) {
    r.rating += (r.side === 0 ? gd : -gd) * 0.08;
    r.rating = Math.round(Math.max(4, Math.min(9.8, r.rating)) * 10) / 10;
    const parts: string[] = [];
    if (r.goals) parts.push(`${r.goals}球`);
    if (r.assists) parts.push(`${r.assists}助`);
    if (r.saves) parts.push(`${r.saves}扑`);
    if (r.shots) parts.push(`${r.shots}射`);
    if (r.cards) parts.push(`${r.cards}牌`);
    r.contribution = parts.join(' · ') || '—';
  }
  return rows.sort((a, b) => b.rating - a.rating || b.goals - a.goals || b.assists - a.assists);
}

function parseAssist(detail?: string): string {
  if (!detail) return '';
  const m = detail.match(/（([^）]+) 助攻）/);
  return m ? m[1] : '';
}
