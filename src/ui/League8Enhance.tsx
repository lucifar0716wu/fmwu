import { useMemo, useState } from 'react';
import { PACK_DEFS, PACK_TIERS, type PackTypeId } from '../data/league8Packs';
import { marketValue } from '../data/market';
import { ratingsFromEvents } from './League8Ratings';

export type L8Team = {
  id: string; name: string; short: string; color: string;
  formation: string; formationOff?: string;
  aiTactics?: boolean; aiSubs?: boolean;
  tactics?: Record<string, number>;
  picks: Array<{ playerId: string; priceEur: number }>;
  packs?: Array<{ id: number; packType: string; options: Array<{ playerId: string; ability: number; tier: string }>; sourceResult?: string | null }>;
  openedPacks?: Array<{ id: number; packType: string; options: Array<{ playerId: string; ability: number; tier: string }>; pickIndex: number | null; openedAt: string | null }>;
  presets?: Array<{ id: number; name: string; active: boolean }>;
};
export type L8Fixture = {
  id: number; matchday: number; home_id: string; away_id: string; played: number;
  home_goals: number | null; away_goals: number | null;
  scheduled_at?: string | null; played_at?: string | null;
  scorers_json?: string; stats_json?: string; events_json?: string;
  live_started_at?: string | null; live_state_json?: string;
};
export type L8Standing = {
  teamId: string; played: number; won: number; drawn: number; lost: number;
  goalsFor: number; goalsAgainst: number; points: number;
};
type LiveState = {
  status: 'live'; minute?: string; homeGoals?: number; awayGoals?: number;
  lastEvent?: { text?: string; type?: string; side?: number } | null;
};

const WEEKDAY = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
function kickoffCn(iso?: string | null): string {
  if (!iso) return '待定';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '待定';
  return `${d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit', timeZone: 'Asia/Shanghai' })} ${WEEKDAY[d.getDay()]} ${d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' })}`;
}
function readJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
}
function liveOf(f: L8Fixture): LiveState | null {
  if (f.played || !f.live_started_at) return null;
  const s = readJson<LiveState>(f.live_state_json, { status: 'live' });
  return s.status === 'live' ? s : { status: 'live' };
}

/** 1. 比赛日总览：当前轮 4 场同屏，实时比分/进球提示，一键进直播或动画。 */
export function MatchdayOverview({
  fixtures, teams, round, onEnterLive, onWatchReplay,
}: {
  fixtures: L8Fixture[]; teams: L8Team[]; round: number;
  onEnterLive: (id: number) => void; onWatchReplay: (id: number) => void;
}) {
  const roundFixtures = fixtures.filter((f) => f.matchday === round);
  const at = roundFixtures[0]?.scheduled_at;
  const teamOf = (id: string) => teams.find((t) => t.id === id);
  return (
    <section className="l8-panel matchday">
      <div className="matchday-head">
        <div>
          <span className="l8-kicker">MATCHDAY</span>
          <h2>第 {round} 轮比赛日</h2>
        </div>
        <span className="matchday-time">{kickoffCn(at)} 北京时间</span>
      </div>
      <div className="matchday-grid">
        {roundFixtures.map((f) => {
          const home = teamOf(f.home_id), away = teamOf(f.away_id);
          const live = liveOf(f);
          const scorers = readJson<Array<{ side: number; minute: string; player: string }>>(f.scorers_json, []);
          const goalsLive = live && !f.played;
          return (
            <div key={f.id} className={`matchday-card ${f.played ? 'done' : goalsLive ? 'live' : ''}`}>
              <div className="matchday-teams">
                <span className="matchday-team home"><i style={{ background: home?.color }} />{home?.name ?? f.home_id}</span>
                <strong className="matchday-score">
                  {f.played ? `${f.home_goals} : ${f.away_goals}` : goalsLive ? `${live.homeGoals ?? 0} : ${live.awayGoals ?? 0}` : 'VS'}
                </strong>
                <span className="matchday-team away"><i style={{ background: away?.color }} />{away?.name ?? f.away_id}</span>
              </div>
              <div className="matchday-foot">
                {f.played ? (
                  <>
                    <span className="matchday-goals">{scorers.length ? scorers.map((s) => `${s.minute} ${s.player}`).join(' · ') : '无进球'}</span>
                    <button type="button" className="btn ghost" onClick={() => onWatchReplay(f.id)}>看动画</button>
                  </>
                ) : goalsLive ? (
                  <>
                    <span className="matchday-live">● 直播中 {live.minute ?? ''} {live.lastEvent?.text ? `· ${live.lastEvent.text}` : ''}</span>
                    <button type="button" className="btn primary" onClick={() => onEnterLive(f.id)}>进入直播</button>
                  </>
                ) : (
                  <span className="matchday-wait">待开球 · {kickoffCn(f.scheduled_at)}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** 2. 赛前对手情报：下轮对手近况、核心球员、交锋记录、推荐方案。 */
export function OpponentScout({
  fixtures, teams, standings, myTeamId, round, onActivatePreset, playerName,
}: {
  fixtures: L8Fixture[]; teams: L8Team[]; standings: L8Standing[];
  myTeamId: string; round: number; onActivatePreset?: (id: number) => void;
  playerName?: (id: string) => string;
}) {
  const next = fixtures.find((f) => f.matchday === round && !f.played && (f.home_id === myTeamId || f.away_id === myTeamId));
  const me = teams.find((t) => t.id === myTeamId);
  const oppId = next ? (next.home_id === myTeamId ? next.away_id : next.home_id) : null;
  const opp = teams.find((t) => t.id === oppId);
  const oppRow = standings.find((s) => s.teamId === oppId);
  const recent = useMemo(() => fixtures
    .filter((f) => f.played && (f.home_id === oppId || f.away_id === oppId))
    .slice(-3)
    .map((f) => {
      const mine = f.home_id === oppId ? f.home_goals! : f.away_goals!;
      const theirs = f.home_id === oppId ? f.away_goals! : f.home_goals!;
      const other = teams.find((t) => t.id === (f.home_id === oppId ? f.away_id : f.home_id));
      return { round: f.matchday, opponent: other?.short ?? '', score: `${mine}-${theirs}`, win: mine > theirs };
    }), [fixtures, oppId, teams]);
  const h2h = useMemo(() => fixtures
    .filter((f) => f.played && ((f.home_id === myTeamId && f.away_id === oppId) || (f.away_id === myTeamId && f.home_id === oppId)))
    .map((f) => ({ round: f.matchday, score: `${f.home_goals}-${f.away_goals}`, atHome: f.home_id === myTeamId })),
  [fixtures, myTeamId, oppId]);

  if (!next || !opp || !me) return null;
  const topPlayers = (opp.picks ?? []).slice().sort((a, b) => b.priceEur - a.priceEur).slice(0, 4);
  const lowBlock = me.presets?.find((p) => p.name.includes('破低位'));
  const current = me.presets?.find((p) => p.active);
  return (
    <section className="l8-panel scout">
      <div className="matchday-head">
        <div><span className="l8-kicker">OPPOSITION REPORT</span><h2>下轮对手 · {opp.name}</h2></div>
        <span className="matchday-time">第 {round} 轮 · {next.home_id === myTeamId ? '主场' : '客场'}</span>
      </div>
      <div className="scout-grid">
        <div className="scout-box">
          <h3>联赛排名</h3>
          <p>第 {standings.findIndex((s) => s.teamId === oppId) + 1} 名 · {oppRow?.points ?? 0} 分 · {oppRow?.won}胜{oppRow?.drawn}平{oppRow?.lost}负</p>
          <p>进 {oppRow?.goalsFor ?? 0} / 失 {oppRow?.goalsAgainst ?? 0} · 净胜 {(oppRow?.goalsFor ?? 0) - (oppRow?.goalsAgainst ?? 0) >= 0 ? '+' : ''}{(oppRow?.goalsFor ?? 0) - (oppRow?.goalsAgainst ?? 0)}</p>
          <p>常用阵型 {opp.formation}{opp.formationOff ? ` / 无球 ${opp.formationOff}` : ''} · AI 战术 {opp.aiTactics ? '开' : '关'}</p>
          <p>核心球员：{topPlayers.map((p) => playerName?.(p.playerId) ?? p.playerId).join('、') || '—'}</p>
        </div>
        <div className="scout-box">
          <h3>近 3 场</h3>
          {recent.length ? recent.map((r, i) => (
            <p key={i}>R{r.round} vs {r.opponent} <b className={r.win ? 'up' : 'down'}>{r.score}</b></p>
          )) : <p className="dim">暂无比赛</p>}
          <h3>历史交锋</h3>
          {h2h.length ? h2h.map((r, i) => <p key={i}>R{r.round} {r.atHome ? '主' : '客'} <b>{r.score}</b></p>) : <p className="dim">本届尚未交手</p>}
        </div>
        <div className="scout-box">
          <h3>重点球员</h3>
          {topPlayers.map((p, i) => <p key={i}>{i + 1}. {playerName?.(p.playerId) ?? p.playerId} · {marketValue(p.priceEur)}</p>)}
          <h3>战术建议</h3>
          {lowBlock && current?.id !== lowBlock.id && onActivatePreset && (
            <button type="button" className="btn primary" onClick={() => onActivatePreset(lowBlock.id)}>切换「{lowBlock.name}」方案</button>
          )}
          <p className="dim">当前方案：{current?.name ?? '默认阵容'}</p>
        </div>
      </div>
    </section>
  );
}

/** 3. 每轮战报卡片：可复制发群的紧凑战报 + 逐场亮点与针对性调整建议。 */
export function RoundDigest({
  fixtures, teams, standings, round, onCopy, playerName,
}: {
  fixtures: L8Fixture[]; teams: L8Team[]; standings: L8Standing[]; round: number; onCopy?: (text: string) => void;
  playerName?: (id: string) => string;
}) {
  const [copied, setCopied] = useState(false);
  const rf = fixtures.filter((f) => f.matchday === round && f.played);
  const teamOf = (id: string) => teams.find((t) => t.id === id);
  const top = standings.slice().sort((a, b) => b.points - a.points || (b.goalsFor - b.goalsAgainst) - (a.goalsFor - a.goalsAgainst));
  const detailOf = (f: L8Fixture) => {
    const scorers = readJson<Array<{ side: number; minute: string; player: string; assist?: string }>>(f.scorers_json, []);
    const events = readJson<Array<{ type: string; card?: string }>>(f.events_json, []);
    const stats = readJson<{ home?: { shots?: number; onTarget?: number; xg?: number }; away?: { shots?: number; onTarget?: number; xg?: number } }>(f.stats_json, {});
    const home = teamOf(f.home_id), away = teamOf(f.away_id);
    const hg = f.home_goals ?? 0, ag = f.away_goals ?? 0;
    const winner = hg > ag ? home : ag > hg ? away : null;
    const bestTeam = winner ?? ((stats.home?.xg ?? 0) >= (stats.away?.xg ?? 0) ? home : away);
    const hx = stats.home?.xg ?? 0, ax = stats.away?.xg ?? 0;
    const dominant = Math.abs(hx - ax) >= 0.5;
    const xgWin = (hx > ax ? home : away)?.short;
    const bestNote = dominant
      ? (winner && winner.short === xgWin
          ? `${winner.name} 占优且赢下比赛（xG ${hx.toFixed(2)} : ${ax.toFixed(2)}）`
          : `${xgWin} 创造更多机会（xG ${hx.toFixed(2)} : ${ax.toFixed(2)}），但 ${winner?.name ?? '对手'} 拿下结果`)
      : '双方 xG 接近，胜负在终结与门将之间';
    return { scorers, events, stats, home, away, hg, ag, bestTeam, bestNote, hx, ax };
  };
  const highlights = rf.map((f) => {
    const d = detailOf(f);
    const goals = d.scorers.length
      ? d.scorers.map((s) => `${s.minute} ${playerName?.(s.player) ?? s.player}`).join('、')
      : '无进球';
    return { f, ...d, goals };
  });

  /** 基于本轮及此前全部已赛场次的事实生成逐队建议，不套用同一段模板。 */
  const tips = useMemo(() => {
    const rankOf = (id: string) => top.findIndex((s) => s.teamId === id) + 1;
    const played = fixtures.filter((f) => f.played);
    const rows = top.slice(-4).map((s) => {
      const t = teamOf(s.teamId);
      const mine = played.filter((f) => f.home_id === s.teamId || f.away_id === s.teamId);
      const last3 = mine.slice(-3);
      let shots = 0, onTarget = 0, xg = 0, againstXg = 0, goalsFor = 0, goalsAgainst = 0, cards = 0;
      for (const f of mine) {
        const st = readJson<{ home?: { shots?: number; onTarget?: number; xg?: number }; away?: { shots?: number; onTarget?: number; xg?: number } }>(f.stats_json, {});
        const home = f.home_id === s.teamId;
        const my = home ? st.home : st.away;
        const op = home ? st.away : st.home;
        shots += my?.shots ?? 0; onTarget += my?.onTarget ?? 0; xg += my?.xg ?? 0; againstXg += op?.xg ?? 0;
        goalsFor += home ? (f.home_goals ?? 0) : (f.away_goals ?? 0);
        goalsAgainst += home ? (f.away_goals ?? 0) : (f.home_goals ?? 0);
        cards += readJson<Array<{ type: string; card?: string }>>(f.events_json, []).filter((e) => e.type === 'card').length;
      }
      const n = Math.max(1, mine.length);
      const problems: string[] = [];
      if (goalsFor === 0 && mine.length >= 2) problems.push('连续多场 0 进球，5-4-1 收缩过度导致反击出口不足，建议至少留两名前锋压上');
      else if (onTarget / n < 2.5) problems.push(`场均仅 ${(onTarget / n).toFixed(1)} 次射正，建议提高门前最后一传质量、减少禁区外远射`);
      else if (xg - goalsFor > 3.5) problems.push(`累计 xG ${xg.toFixed(1)} 只进 ${goalsFor} 球，终结偏低，把射门机会集中到禁区内更好`);
      if (againstXg - goalsAgainst > 5) problems.push(`实际失球 ${goalsAgainst} 远低于对手 xG ${againstXg.toFixed(1)}，门将高扑但防线承压，建议防线回收一档`);
      else if (againstXg / n > 1.7) problems.push(`场均被对手打出 ${(againstXg / n).toFixed(2)} xG，防守站位需要更紧凑`);
      if (cards / n > 3.5) problems.push(`场均 ${(cards / n).toFixed(1)} 张牌，回追犯规过多，建议降低逼抢强度`);
      const thisRound = mine.find((f) => f.matchday === round);
      if (thisRound) {
        const st = readJson<{ home?: { xg?: number }; away?: { xg?: number } }>(thisRound.stats_json, {});
        const home = thisRound.home_id === s.teamId;
        const myXg = (home ? st.home : st.away)?.xg ?? 0;
        const opXg = (home ? st.away : st.home)?.xg ?? 0;
        const myG = home ? (thisRound.home_goals ?? 0) : (thisRound.away_goals ?? 0);
        const opG = home ? (thisRound.away_goals ?? 0) : (thisRound.home_goals ?? 0);
        if (myXg >= opXg + 0.5 && myG <= opG) problems.push(`本轮 xG ${myXg.toFixed(2)} 高于对手 ${opXg.toFixed(2)} 却没赢，属于终结/门将波动，不必推翻体系`);
      }
      if (problems.length === 0) {
        problems.push(last3.length && last3.every((f) => (f.home_goals === 0 && f.home_id === s.teamId) || (f.away_goals === 0 && f.away_id === s.teamId))
          ? '近期进攻端有起伏，保持当前阵型，优先把射正率稳定下来'
          : `场均 ${(xg / n).toFixed(2)} xG、${(onTarget / n).toFixed(1)} 射正，数据不差，重点在保持纪律与轮换体能`);
      }
      return {
        id: s.teamId, name: t?.name ?? s.teamId, rank: rankOf(s.teamId), points: s.points,
        formation: t?.formation ?? '', text: problems.slice(0, 2).join('；'),
      };
    });
    return rows;
  }, [fixtures, standings, teams, top, round]);
  const lines = useMemo(() => {
    const out = [`【8队联赛 第 ${round} 轮战报】`];
    for (const f of rf) {
      out.push(`${teamOf(f.home_id)?.short ?? f.home_id} ${f.home_goals}-${f.away_goals} ${teamOf(f.away_id)?.short ?? f.away_id}`);
    }
    out.push('积分榜：' + top.slice(0, 4).map((s, i) => `${i + 1}.${teamOf(s.teamId)?.short ?? s.teamId}(${s.points})`).join(' '));
    return out.join('\n');
  }, [rf, round, teams, top]);
  if (!rf.length) return null;
  return (
    <section className="l8-panel digest">
      <div className="matchday-head">
        <div><span className="l8-kicker">ROUND REPORT</span><h2>第 {round} 轮战报</h2></div>
        <button type="button" className="btn ghost" onClick={() => {
          navigator.clipboard?.writeText(lines).catch(() => {});
          onCopy?.(lines); setCopied(true); window.setTimeout(() => setCopied(false), 1800);
        }}>{copied ? '已复制' : '复制发群'}</button>
      </div>
      <pre className="digest-text">{lines}</pre>
      <h3 className="sec">逐场亮点</h3>
      <div className="digest-highlights">
        {highlights.map(({ f, home, away, hg, ag, goals, stats, bestNote }) => (
          <div key={f.id} className="digest-card">
            <b>{home?.short} {hg}-{ag} {away?.short}</b>
            <span>进球：{goals}</span>
            <span>射门 {stats.home?.shots ?? '—'}({stats.home?.onTarget ?? '—'}) xG {stats.home?.xg ?? '—'} vs {stats.away?.shots ?? '—'}({stats.away?.onTarget ?? '—'}) xG {stats.away?.xg ?? '—'}</span>
            <span className="digest-best">本场看点：{bestNote}</span>
          </div>
        ))}
      </div>
      <h3 className="sec">调整建议</h3>
      <ul className="digest-tips">
        {tips.map((tip) => (
          <li key={tip.id}>
            <b>{tip.name}</b>（第 {tip.rank} 名，{tip.points} 分，{tip.formation}）：{tip.text}。
          </li>
        ))}
      </ul>
    </section>
  );
}

export type FixtureStatsEvent = {
  minute?: string;
  half?: number;
  type: string;
  side: number;
  player?: string;
  second?: string;
  detail?: string;
  xg?: number;
  card?: string;
  result?: string;
  shotKind?: string;
};
export type FixtureStatsData = {
  fixtureId: number;
  matchday: number;
  homeId: string;
  awayId: string;
  homeGoals: number;
  awayGoals: number;
  events: FixtureStatsEvent[];
  ratings?: Array<{ side: number; name: string; rating: number; goals?: number; assists?: number; saves?: number; shots?: number; minutes?: number; yellows?: number; reds?: number }>;
  stats: {
    home?: { goals?: number; shots?: number; onTarget?: number; xg?: number };
    away?: { goals?: number; shots?: number; onTarget?: number; xg?: number };
  };
};

const SHOT_TYPES = new Set(['goal', 'shot', 'miss', 'post', 'block']);
function shotLabel(e: FixtureStatsEvent): string {
  if (e.type === 'goal') return '进球';
  if (e.type === 'post') return '中框';
  if (e.type === 'block') return '被封堵';
  if (e.type === 'miss') return '偏出';
  if (e.result === 'saved' || /扑出/.test(e.detail ?? '')) return '被扑出';
  if (e.result === 'onTarget') return '射正';
  return '射门';
}

/** 5. 单场赛后数据面板：从官方逐事件存档统计，不重演比赛。 */
export function MatchStatsModal({
  data, homeName, awayName, onClose,
}: {
  data: FixtureStatsData;
  homeName: string;
  awayName: string;
  onClose: () => void;
}) {
  const ev = data.events ?? [];
  const stat = (side: 0 | 1) => side === 0 ? data.stats.home : data.stats.away;
  const count = (side: 0 | 1, pred: (e: FixtureStatsEvent) => boolean) => ev.filter((e) => e.side === side && pred(e)).length;
  const halfGoals = (side: 0 | 1, half: number) => count(side, (e) => e.type === 'goal' && e.half === half);
  const halfXg = (side: 0 | 1, half: number) => ev
    .filter((e) => e.side === side && e.half === half && SHOT_TYPES.has(e.type))
    .reduce((s, e) => s + (e.xg ?? 0), 0);
  const shots = (side: 0 | 1) => ev.filter((e) => e.side === side && SHOT_TYPES.has(e.type));
  const h = stat(0), a = stat(1);
  const rows: Array<[string, string | number, string | number]> = [
    ['进球', data.homeGoals, data.awayGoals],
    ['射门', h?.shots ?? '—', a?.shots ?? '—'],
    ['射正', h?.onTarget ?? '—', a?.onTarget ?? '—'],
    ['预期进球 xG', h?.xg?.toFixed(2) ?? '—', a?.xg?.toFixed(2) ?? '—'],
    ['射正转化', h?.onTarget ? `${Math.round((data.homeGoals / h.onTarget) * 100)}%` : '—', a?.onTarget ? `${Math.round((data.awayGoals / a.onTarget) * 100)}%` : '—'],
    ['角球', count(0, (e) => e.type === 'corner'), count(1, (e) => e.type === 'corner')],
    ['扑救', count(0, (e) => e.type === 'save'), count(1, (e) => e.type === 'save')],
    ['犯规', count(0, (e) => e.type === 'foul'), count(1, (e) => e.type === 'foul')],
    ['黄牌', count(0, (e) => e.type === 'card' && e.card === 'yellow'), count(1, (e) => e.type === 'card' && e.card === 'yellow')],
    ['红牌', count(0, (e) => e.type === 'card' && e.card === 'red'), count(1, (e) => e.type === 'card' && e.card === 'red')],
    ['越位', count(0, (e) => e.type === 'offside'), count(1, (e) => e.type === 'offside')],
    ['换人', count(0, (e) => e.type === 'sub'), count(1, (e) => e.type === 'sub')],
  ];
  const xgDiff = (h?.xg ?? 0) - (a?.xg ?? 0);
  const insight = Math.abs(xgDiff) < 0.2
    ? '双方 xG 基本持平，胜负更多取决于终结与门将发挥。'
    : `${xgDiff > 0 ? homeName : awayName} 的 xG 明显更高，创造了更多高质量机会。`;
  const keyEvents = ev.filter((e) => ['goal', 'card', 'sub', 'tactic'].includes(e.type));
  const allRatings = data.ratings?.length
    ? data.ratings.map((r) => ({
        side: r.side, name: r.name, rating: r.rating, minutes: r.minutes ?? 90,
        goals: r.goals ?? 0, assists: r.assists ?? 0, shots: r.shots ?? 0, saves: r.saves ?? 0,
        cards: (r.yellows ?? 0) + (r.reds ?? 0), contribution: '',
      })).sort((a, b) => b.rating - a.rating)
    : ratingsFromEvents(data);
  const bestPlayer = allRatings[0];
  const ratingColor = (v: number) => v >= 8 ? '#7df0b0' : v >= 7 ? '#b4e36a' : v >= 6.3 ? '#70b9ff' : '#c2ccda';

  return (
    <div className="career-modal" role="dialog" aria-modal="true" aria-label="赛后数据" onClick={onClose}>
      <div className="league8-card league8-modal-card l8-stat-card" onClick={(e) => e.stopPropagation()}>
        <div className="league8-modal-head">
          <div>
            <span className="l8-kicker">FULL TIME STATS</span>
            <h2>赛后数据 · 第 {data.matchday} 轮</h2>
            <p className="note">来自官方逐事件存档；半场 xG 为事件累计值。</p>
          </div>
          <button type="button" className="btn ghost" onClick={onClose}>关闭</button>
        </div>
        <div className="l8-stat-score">
          <div className="l8-stat-side home"><i style={{ background: '#3a3e44' }} /><span>{homeName}</span></div>
          <strong>{data.homeGoals} <em>:</em> {data.awayGoals}</strong>
          <div className="l8-stat-side away"><span>{awayName}</span><i style={{ background: '#3a3e44' }} /></div>
        </div>
        {bestPlayer && (
          <div className="l8-stat-motm">
            <span className="l8-kicker">MAN OF THE MATCH</span>
            <b>{bestPlayer.name}</b>
            <em>{bestPlayer.rating.toFixed(1)}</em>
          </div>
        )}
        <div className="l8-stat-half">
          <span>半场比分 {halfGoals(0, 1)} : {halfGoals(1, 1)}</span>
          <span>下半场 {halfGoals(0, 2)} : {halfGoals(1, 2)}</span>
          <span>半场 xG {halfXg(0, 1).toFixed(2)} : {halfXg(1, 1).toFixed(2)}</span>
          <span>下半场 xG {halfXg(0, 2).toFixed(2)} : {halfXg(1, 2).toFixed(2)}</span>
        </div>
        <div className="l8-stat-table">
          {rows.map(([label, hv, av]) => (
            <div key={String(label)} className={`l8-stat-row ${hv === av ? '' : 'diff'}`}>
              <b>{hv}</b><span>{label}</span><b>{av}</b>
            </div>
          ))}
        </div>
        <p className="l8-stat-insight">{insight}</p>

        <h3 className="sec">球员评分 · {homeName}</h3>
        <div className="l8-rating-list">
          {allRatings.filter((r) => r.side === 0).map((r, i) => (
            <div key={i} className="l8-rating-row">
              <span className="l8-rating-score" style={{ color: ratingColor(r.rating), borderColor: ratingColor(r.rating) }}>{r.rating.toFixed(1)}</span>
              <b>{r.name}</b>
              <span className="l8-rating-contrib">{r.contribution || [r.goals ? `${r.goals}球` : '', r.assists ? `${r.assists}助` : '', r.saves ? `${r.saves}扑` : '', r.shots ? `${r.shots}射` : '', r.cards ? `${r.cards}牌` : ''].filter(Boolean).join(' · ') || '—'}</span>
            </div>
          ))}
        </div>
        <h3 className="sec">球员评分 · {awayName}</h3>
        <div className="l8-rating-list">
          {allRatings.filter((r) => r.side === 1).map((r, i) => (
            <div key={i} className="l8-rating-row">
              <span className="l8-rating-score" style={{ color: ratingColor(r.rating), borderColor: ratingColor(r.rating) }}>{r.rating.toFixed(1)}</span>
              <b>{r.name}</b>
              <span className="l8-rating-contrib">{r.contribution || [r.goals ? `${r.goals}球` : '', r.assists ? `${r.assists}助` : '', r.saves ? `${r.saves}扑` : '', r.shots ? `${r.shots}射` : '', r.cards ? `${r.cards}牌` : ''].filter(Boolean).join(' · ') || '—'}</span>
            </div>
          ))}
        </div>

        <h3 className="sec">射门明细 · {homeName}</h3>
        <div className="l8-stat-shots">
          {shots(0).length ? shots(0).map((e, i) => (
            <div key={i} className={`l8-stat-shot ${e.type === 'goal' ? 'goal' : ''}`}>
              <span>{e.minute ?? ''}</span><b>{e.player || '—'}</b>
              <span>{shotLabel(e)}</span><span>xG {e.xg?.toFixed(2) ?? '0.00'}</span>
            </div>
          )) : <p className="note">无射门记录</p>}
        </div>
        <h3 className="sec">射门明细 · {awayName}</h3>
        <div className="l8-stat-shots">
          {shots(1).length ? shots(1).map((e, i) => (
            <div key={i} className={`l8-stat-shot ${e.type === 'goal' ? 'goal' : ''}`}>
              <span>{e.minute ?? ''}</span><b>{e.player || '—'}</b>
              <span>{shotLabel(e)}</span><span>xG {e.xg?.toFixed(2) ?? '0.00'}</span>
            </div>
          )) : <p className="note">无射门记录</p>}
        </div>

        <h3 className="sec">关键事件</h3>
        <div className="l8-stat-events">
          {keyEvents.length ? keyEvents.map((e, i) => (
            <div key={i} className="l8-stat-event">
              <span>{e.minute ?? ''}</span>
              <span className="chip" style={{ background: (e.side === 0 ? homeName : awayName) ? '#3a3e44' : '#3a3e44' }}>{e.side === 0 ? homeName.slice(0, 3) : awayName.slice(0, 3)}</span>
              <span>{e.detail || e.type}</span>
            </div>
          )) : <p className="note">无关键事件</p>}
        </div>
      </div>
    </div>
  );
}

/** 4. 卡池概率公示：各包型池子、档位权重与保证线。 */
export function PackOdds() {
  const [type, setType] = useState<PackTypeId>('choice5');
  const def = PACK_DEFS[type];
  const pool = def.league === 'ICON' ? '传奇英雄池（ICON）'
    : def.league ? `${def.league} 联赛池` : def.id === 'single' ? '单卡（旧仓库卡）' : '全卡池';
  const weights = def.weights ?? Object.fromEntries(PACK_TIERS.map((t) => [t.id, t.weight]));
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  return (
    <section className="l8-panel odds">
      <div className="matchday-head">
        <div><span className="l8-kicker">PACK ODDS</span><h2>卡池与概率公示</h2></div>
      </div>
      <p className="note">卡包内容在发放时就锁定并排除所有已选、待开候选和保留牌；开包时只做选择。单张卡档位按下面权重抽取，保证包至少一张达到保证线。</p>
      <div className="odds-pills">
        {(Object.keys(PACK_DEFS) as PackTypeId[]).map((id) => (
          <button type="button" key={id} className={`btn ${type === id ? 'primary' : 'ghost'}`} onClick={() => setType(id)}>{PACK_DEFS[id].name}</button>
        ))}
      </div>
      <div className="odds-card">
        <b>{def.name}</b>
        <span>卡池：{pool} · {def.size} 张候选 / {def.take < def.size ? `选 ${def.take} 张` : '全拿'}{def.guaranteeMinAbility ? ` · 至少 1 张 ${def.guaranteeMinAbility}+` : ''}</span>
        <div className="odds-table">
          {PACK_TIERS.map((t) => {
            const w = weights[t.id] ?? 0;
            return <div key={t.id} className="odds-row">
              <span className={`pack-tier-${t.id.toLowerCase()}`}>{t.label}</span>
              <i><em style={{ width: `${(w / total * 100).toFixed(1)}%` }} /></i>
              <b>{(w / total * 100).toFixed(1)}%</b>
            </div>;
          })}
        </div>
      </div>
    </section>
  );
}
