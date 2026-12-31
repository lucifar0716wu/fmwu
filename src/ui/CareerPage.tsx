import { useEffect, useMemo, useState } from 'react';
import type { RadarProfile } from '../data/radar';
import type { Market } from '../data/market';
import { marketValue } from '../data/market';
import { FORMATION_NAMES } from '../engine/engine';
import { createMatch, DEFAULT_PARAMS, runToEnd, startMatch } from '../engine/engine';
import { useGame } from '../game/store';
import {
  addNews, advanceInjuries, applyResult, applyTraining, buildCareerFixtures,
  buildStandings, createCareer, deleteSave, isInjured, loadSaves, sortedStandings,
  transferBudgetLabel, transferFee, upsertSave, wageOf,
  type CareerSave,
} from '../game/career';
import { buildCareerAiTeam, buildCareerUserTeam, clubColor, clubShort } from '../game/careerTeam';
import { FmPlayerCard } from './FmPlayerCard';
import { RadarPortrait } from './PlayerEvidence';

type Props = { onBack: () => void };

/** 赛季结束后归档排名、目标与奖项，并把伤病/训练推进到新赛季。 */
function finalizeSeasonIfDone(s: CareerSave, byId: Map<string, RadarProfile>): void {
  if (s.round <= s.totalRounds) return;
  const table = sortedStandings(s.standings);
  const pos = table.findIndex((x) => x.team === s.teamKey) + 1;
  const my = table[pos - 1];
  const topScorerId = Object.entries(s.goals).sort((a, b) => b[1] - a[1])[0]?.[0];
  const topAssistId = Object.entries(s.assists).sort((a, b) => b[1] - a[1])[0]?.[0];
  const bestMine = Object.entries(s.goals).filter(([id]) => s.squad.includes(id))
    .sort((a, b) => b[1] - a[1])[0]?.[0];
  s.history = [{
    season: s.season, team: s.teamKey, position: pos, points: my?.points ?? 0,
    won: my?.won ?? 0, drawn: my?.drawn ?? 0, lost: my?.lost ?? 0,
    gf: my?.gf ?? 0, ga: my?.ga ?? 0, champion: table[0]?.team ?? '',
    topScorer: topScorerId ? (byId.get(topScorerId)?.name ?? '') : '',
    topAssists: topAssistId ? (byId.get(topAssistId)?.name ?? '') : '',
    playerOfSeason: bestMine ? (byId.get(bestMine)?.name ?? '') : '',
    objectiveMet: pos <= 4,
  }, ...s.history];
  addNews(s, `${s.season} 赛季总结`, `${s.teamKey} 最终排名第 ${pos} 名，冠军 ${table[0]?.team}。`);
  s.goals = {}; s.assists = {}; s.ratings = {};
  advanceInjuries(s, 21);
  s.updatedAt = new Date().toISOString();
}
type Tab = 'hub' | 'squad' | 'fixtures' | 'transfers' | 'training' | 'history';

const FOCUS_LABEL: Record<CareerSave['trainingFocus'], string> = {
  attack: '进攻终结', defense: '防守预判', fitness: '体能速度', technical: '传控技术',
};
const INTENSITY_LABEL: Record<CareerSave['trainingIntensity'], string> = {
  light: '轻量', normal: '标准', high: '高强度',
};

/** 单机生涯主界面：存档、赛程、阵容、转会、训练、赛季总结。 */
export function CareerPage({ onBack }: Props) {
  const source = useGame((g) => g.source);
  const market = useGame((g) => g.market);
  const startTestMatch = useGame((g) => g.startTestMatch);
  const [saves, setSaves] = useState<CareerSave[]>(() => loadSaves());
  const [activeId, setActiveId] = useState<string | null>(() => loadSaves()[0]?.id ?? null);
  const [tab, setTab] = useState<Tab>('hub');
  const [msg, setMsg] = useState('');
  const [detail, setDetail] = useState<RadarProfile | null>(null);
  const [newName, setNewName] = useState('我的生涯');
  const [newManager, setNewManager] = useState('主教练');
  const [newClub, setNewClub] = useState('FC Barcelona');
  const [transferSearch, setTransferSearch] = useState('');
  const [transferPos, setTransferPos] = useState('ALL');
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const profiles = useMemo(() => source ? [...source.all(), ...(source.legends?.all() ?? [])] : [], [source]);
  const byId = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const save = saves.find((s) => s.id === activeId) ?? null;

  const persist = (next: CareerSave) => {
    const updated = upsertSave(next);
    setSaves(updated);
    setActiveId(next.id);
  };

  useEffect(() => {
    if (!save) return;
    // 自动保存：变更后即时落盘
    persist(save);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save?.updatedAt, save?.id]);

  const clubOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of profiles) {
      if (!p.team || p.source === 'league-estimate') continue;
      counts.set(p.team, (counts.get(p.team) ?? 0) + 1);
    }
    const preferred = new Set(['FC Barcelona', 'Real Madrid', 'Manchester City', 'Liverpool FC', 'Arsenal', 'FC Bayern München', 'Juventus', 'Paris Saint-Germain', 'Inter', 'AC Milan', 'Atlético Madrid', 'Borussia Dortmund', 'Chelsea', 'Manchester United', 'Tottenham Hotspur', 'Napoli']);
    return [...counts.entries()]
      .filter(([, n]) => n >= 18)
      .sort((a, b) => Number(preferred.has(b[0])) - Number(preferred.has(a[0])) || b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name]) => name);
  }, [profiles]);

  const createNew = () => {
    if (!source) return;
    const s = createCareer({ teamKey: newClub, manager: newManager, name: newName, profiles, market });
    persist(s);
    setTab('hub');
    setMsg(`已创建生涯：${s.name}（${s.teamKey}，${s.clubs.length} 队双循环）`);
  };

  const currentFixture = save?.fixtures.find((f) => f.round === save.round) ?? null;
  const isUserMatch = !!currentFixture && (currentFixture.home === save?.teamKey || currentFixture.away === save?.teamKey);
  const standings = save ? sortedStandings(save.standings) : [];

  /** 模拟当前轮的其他 AI 比赛；返回本轮是否已全部结束 */
  const simulateAiRound = (s: CareerSave): CareerSave => {
    const next = { ...s, fixtures: s.fixtures.map((f) => ({ ...f })), standings: s.standings.map((x) => ({ ...x })) };
    const roundFixtures = next.fixtures.filter((f) => f.round === next.round && !f.played);
    const byTeam = new Map<string, RadarProfile[]>();
    for (const p of profiles) {
      if (!p.team || p.source === 'league-estimate') continue;
      const list = byTeam.get(p.team) ?? [];
      list.push(p);
      byTeam.set(p.team, list);
    }
    const teamCache = new Map<string, ReturnType<typeof buildCareerAiTeam>>();
    for (const f of roundFixtures) {
      if (f.home === next.teamKey || f.away === next.teamKey) continue;
      const home = teamCache.get(f.home) ?? buildCareerAiTeam(f.home, next, byId, f.seed);
      const away = teamCache.get(f.away) ?? buildCareerAiTeam(f.away, next, byId, f.seed + 7);
      if (home) teamCache.set(f.home, home);
      if (away) teamCache.set(f.away, away);
      if (!home || !away) continue;
      const m = createMatch([home, away], f.seed, DEFAULT_PARAMS, 0);
      startMatch(m);
      runToEnd(m);
      f.played = true;
      f.homeGoals = m.stats[0].goals;
      f.awayGoals = m.stats[1].goals;
      applyResult(next.standings, f.home, f.away, f.homeGoals, f.awayGoals);
      for (const e of m.events) {
        if (e.type !== 'goal') continue;
        const scorer = m.players[e.player];
        const assister = e.second >= 0 ? m.players[e.second] : null;
        const side = e.side === 0 ? f.home : f.away;
        const sid = scorer?.meta?.radarId;
        const aid = assister?.meta?.radarId;
        if (sid) next.goals[sid] = (next.goals[sid] ?? 0) + 1;
        if (aid) next.assists[aid] = (next.assists[aid] ?? 0) + 1;
        // 记录对方射手榜用名字占位（key 为 radarId）
        void side;
      }
    }
    return next;
  };

  /** 把刚刚踢完的用户比赛写入存档并推进轮次 */
  const recordUserMatch = (s: CareerSave, home: string, away: string, hg: number, ag: number, events: Array<{ type: string; player?: string; second?: string }>) => {
    const next: CareerSave = {
      ...s,
      standings: s.standings.map((x) => ({ ...x })),
      fixtures: s.fixtures.map((f) => ({ ...f })),
      goals: { ...s.goals }, assists: { ...s.assists },
      round: s.round + 1,
    };
    const f = next.fixtures.find((x) => x.round === s.round && x.home === home && x.away === away);
    if (f) { f.played = true; f.homeGoals = hg; f.awayGoals = ag; f.userMatch = true; }
    applyResult(next.standings, home, away, hg, ag);
    // 用 event 里 player 名字匹配我方球员（引擎事件只带显示名）
    const nameToId = new Map<string, string>();
    for (const id of next.squad) {
      const p = byId.get(id);
      if (p) nameToId.set(p.name, p.id);
    }
    for (const e of events) {
      if (e.type !== 'goal') continue;
      const sid = e.player ? nameToId.get(e.player) : undefined;
      const aid = e.second ? nameToId.get(e.second) : undefined;
      if (sid) next.goals[sid] = (next.goals[sid] ?? 0) + 1;
      if (aid) next.assists[aid] = (next.assists[aid] ?? 0) + 1;
    }
    return simulateAiRound(next);
  };

  const playUserMatch = () => {
    if (!save || !currentFixture || !isUserMatch) return;
    const homeTeam = currentFixture.home === save.teamKey
      ? buildCareerUserTeam(save, byId)
      : buildCareerAiTeam(currentFixture.home, save, byId, currentFixture.seed);
    const awayTeam = currentFixture.away === save.teamKey
      ? buildCareerUserTeam(save, byId)
      : buildCareerAiTeam(currentFixture.away, save, byId, currentFixture.seed + 7);
    if (!homeTeam || !awayTeam) { setMsg('球队阵容不足 11 人，无法开赛'); return; }
    const captured: { s: CareerSave; home: string; away: string } = { s: save, home: currentFixture.home, away: currentFixture.away };
    const userSide: 0 | 1 = currentFixture.home === save.teamKey ? 0 : 1;
    startTestMatch(homeTeam, awayTeam, userSide === 0 ? save.tactics : undefined, undefined, true, userSide);
    // 通过轮询在比赛结束时自动写回生涯
    let recorded = false;
    const watch = window.setInterval(() => {
      const st = useGame.getState();
      const m = st.match;
      if (m && m.done && !recorded) {
        recorded = true;
        window.clearInterval(watch);
        const updated = recordUserMatch(captured.s, captured.home, captured.away, m.stats[0].goals, m.stats[1].goals,
          m.events.map((e) => ({ type: e.type, player: m.players[e.player]?.name, second: e.second >= 0 ? m.players[e.second]?.name : undefined })));
        addNews(updated, '比赛结束', `${captured.home} ${m.stats[0].goals}-${m.stats[1].goals} ${captured.away}`);
        finalizeSeasonIfDone(updated, byId);
        persist(updated);
        setMsg(`第 ${captured.s.round} 轮结束：${captured.home} ${m.stats[0].goals}-${m.stats[1].goals} ${captured.away}`);
      } else if (!m) {
        window.clearInterval(watch);
      }
    }, 600);
  };

  const advanceRound = () => {
    if (!save) return;
    const next = simulateAiRound(save);
    next.round = Math.min(next.totalRounds + 1, next.round + 1);
    finalizeSeasonIfDone(next, byId);
    persist(next);
    setMsg(`已推进到第 ${next.round} 轮`);
  };

  const startNewSeason = () => {
    if (!save) return;
    const pos = sortedStandings(save.standings).findIndex((x) => x.team === save.teamKey) + 1;
    const nextSeason = save.season + 1;
    const fixtures = buildCareerFixtures(save.clubs, nextSeason);
    const next: CareerSave = {
      ...save, season: nextSeason, round: 1,
      fixtures, standings: buildStandings(save.clubs),
      injuries: [], goals: {}, assists: {}, ratings: {},
      news: [{ at: new Date().toISOString(), title: `${nextSeason} 赛季开始`, body: `上赛季排名第 ${pos}，新赛季阵容与预算延续。` }, ...save.news].slice(0, 60),
      updatedAt: new Date().toISOString(),
    };
    applyTraining(next, byId);
    persist(next);
    setMsg(`${nextSeason} 赛季已开始`);
  };

  const buyPlayer = (id: string) => {
    if (!save) return;
    const p = byId.get(id);
    if (!p) return;
    if (save.squad.includes(id)) { setMsg('该球员已在阵中'); return; }
    if (save.squad.length >= 25) { setMsg('阵容已满 25 人，请先出售球员'); return; }
    const fee = transferFee(p, market, 180);
    const val = market?.get(id)?.marketValueEur ?? fee;
    const price = val > 0 ? val : fee;
    if (save.budget < price) { setMsg('预算不足'); return; }
    const next: CareerSave = {
      ...save, budget: save.budget - price, squad: [...save.squad, id],
      transfers: [{ id: `tr-${Date.now()}`, at: new Date().toISOString(), playerId: id, playerName: p.name, from: p.team, to: save.teamKey, fee: price, kind: 'buy' }, ...save.transfers],
      wageBill: save.wageBill + wageOf(p, 180),
      updatedAt: new Date().toISOString(),
    };
    addNews(next, '转会完成', `${p.name} 加盟 ${save.teamKey}，转会费 ${transferBudgetLabel(price)}`);
    persist(next);
    setMsg(`已签下 ${p.name}（${transferBudgetLabel(price)}）`);
  };

  const sellPlayer = (id: string) => {
    if (!save) return;
    const p = byId.get(id);
    if (!p) return;
    if (save.squad.length <= 15) { setMsg('至少保留 15 名球员'); return; }
    const fee = Math.round((market?.get(id)?.marketValueEur ?? 2_000_000) * 0.85);
    const next: CareerSave = {
      ...save,
      budget: save.budget + fee,
      squad: save.squad.filter((x) => x !== id),
      lineup: {
        ...save.lineup,
        starters: save.lineup.starters.map((x) => (x === id ? '' : x)),
        offStarters: save.lineup.offStarters.map((x) => (x === id ? '' : x)),
      },
      injuries: save.injuries.filter((i) => i.playerId !== id),
      transfers: [{ id: `tr-${Date.now()}`, at: new Date().toISOString(), playerId: id, playerName: p.name, from: save.teamKey, to: '自由球员', fee, kind: 'sell' }, ...save.transfers],
      wageBill: Math.max(0, save.wageBill - wageOf(p, 180)),
      updatedAt: new Date().toISOString(),
    };
    addNews(next, '球员离队', `${p.name} 离开 ${save.teamKey}，转会费 ${transferBudgetLabel(fee)}`);
    persist(next);
    setMsg(`已出售 ${p.name}（${transferBudgetLabel(fee)}）`);
  };

  const setTraining = (focus: CareerSave['trainingFocus'], intensity: CareerSave['trainingIntensity']) => {
    if (!save) return;
    const next: CareerSave = { ...save, trainingFocus: focus, trainingIntensity: intensity, updatedAt: new Date().toISOString() };
    applyTraining(next, byId);
    advanceInjuries(next, intensity === 'light' ? 10 : 7);
    persist(next);
    setMsg(`训练已调整：${FOCUS_LABEL[focus]} · ${INTENSITY_LABEL[intensity]}`);
  };

  const buyList = useMemo(() => {
    const q = transferSearch.trim().toLowerCase();
    return save ? profiles.filter((p) => !save.squad.includes(p.id) && p.source !== 'league-estimate' && (market?.get(p.id)?.marketValueEur ?? 0) > 0)
      .filter((p) => (transferPos === 'ALL' || p.pos === transferPos) && (!q || p.name.toLowerCase().includes(q) || p.team.toLowerCase().includes(q)))
      .sort((a, b) => (market?.get(b.id)?.marketValueEur ?? 0) - (market?.get(a.id)?.marketValueEur ?? 0)).slice(0, 40) : [];
  }, [save, profiles, market, transferSearch, transferPos]);

  if (!save) {
    return (
      <div className="career-app">
        <header className="career-launch">
          <div className="career-launch-mark">FM</div>
          <div>
            <span className="career-kicker">SINGLE PLAYER CAREER</span>
            <h1>单机生涯</h1>
            <p>选择一支真实俱乐部，经营阵容、赛程、转会与训练，打完一整个赛季。</p>
          </div>
          <button type="button" className="btn ghost" onClick={onBack}>返回比赛日</button>
        </header>
        <main className="career-main">
          <section className="career-card career-create">
            <h2>创建生涯</h2>
            <label>存档名称<input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="我的生涯" /></label>
            <label>主教练姓名<input value={newManager} onChange={(e) => setNewManager(e.target.value)} placeholder="主教练" /></label>
            <label>执教球队
              <select value={newClub} onChange={(e) => setNewClub(e.target.value)}>
                {clubOptions.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <button type="button" className="btn primary" disabled={!source} onClick={createNew}>开始新生涯</button>
            {msg && <p className="career-msg">{msg}</p>}
          </section>
          {saves.length > 0 && (
            <section className="career-card">
              <h2>已保存生涯</h2>
              {saves.map((s) => (
                <div key={s.id} className="career-save-row">
                  <div>
                    <b>{s.name}</b>
                    <span className="note">{s.manager} · {s.teamKey} · {s.season} 赛季 第 {s.round}/{s.totalRounds} 轮</span>
                  </div>
                  <button type="button" className="btn primary" onClick={() => { setActiveId(s.id); setTab('hub'); }}>进入</button>
                  <button type="button" className="btn ghost" onClick={() => setConfirmDelete(s.id)}>删除</button>
                </div>
              ))}
            </section>
          )}
        </main>
        {confirmDelete && (
          <div className="career-modal" onClick={() => setConfirmDelete(null)}>
            <div className="career-modal-card" onClick={(e) => e.stopPropagation()}>
              <h3>确认删除这个存档？</h3>
              <p className="note">删除后不可恢复。</p>
              <div className="career-modal-actions">
                <button type="button" className="btn ghost" onClick={() => setConfirmDelete(null)}>取消</button>
                <button type="button" className="btn primary" onClick={() => { setSaves(deleteSave(confirmDelete)); setConfirmDelete(null); }}>确认删除</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const myRank = standings.findIndex((x) => x.team === save.teamKey) + 1;
  const myRow = standings[myRank - 1];
  const seasonDone = save.round > save.totalRounds;

  return (
    <div className="career-app">
      <header className="career-topbar">
        <div className="career-brand">
          <span className="career-mark">FM</span>
          <div>
            <span className="career-kicker">CAREER · {save.season} 赛季</span>
            <h1>{save.name}</h1>
            <p>{save.manager} · {save.teamKey} · 预算 {transferBudgetLabel(save.budget)}</p>
          </div>
        </div>
        <div className="career-top-actions">
          <button type="button" className="btn ghost" onClick={() => setActiveId(null)}>存档管理</button>
          <button type="button" className="btn ghost" onClick={onBack}>返回比赛日</button>
        </div>
      </header>

      <nav className="career-tabs">
        {([['hub', '总览'], ['squad', '阵容'], ['fixtures', '赛程积分'], ['transfers', '转会'], ['training', '训练'], ['history', '赛季记录']] as const).map(([k, label]) => (
          <button type="button" key={k} className={`btn ${tab === k ? 'primary' : 'ghost'}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </nav>

      {msg && <p className="career-msg global">{msg}</p>}

      <main className="career-main">
        {tab === 'hub' && (
          <>
            <section className="career-card career-hero">
              <div className="career-hero-left">
                <span className="career-kicker">下一场 · 第 {Math.min(save.round, save.totalRounds)} 轮</span>
                {seasonDone ? <h2>赛季结束</h2> : currentFixture ? (
                  <h2>{currentFixture.home} <span className="career-vs">VS</span> {currentFixture.away}</h2>
                ) : <h2>赛程已全部完成</h2>}
                <p className="note">当前排名 第 {myRank} 名 · {myRow?.points} 分 · 赛季目标：{save.objective}</p>
                <div className="career-hero-actions">
                  {!seasonDone && isUserMatch && <button type="button" className="btn primary" onClick={playUserMatch}>进入比赛</button>}
                  {!seasonDone && !isUserMatch && <button type="button" className="btn primary" onClick={advanceRound}>模拟本轮</button>}
                  {seasonDone && <button type="button" className="btn primary" onClick={startNewSeason}>开启 {save.season + 1} 赛季</button>}
                </div>
              </div>
              <div className="career-hero-stats">
                <div><span>战绩</span><b>{myRow?.won}胜 {myRow?.drawn}平 {myRow?.lost}负</b></div>
                <div><span>进/失球</span><b>{myRow?.gf} / {myRow?.ga}</b></div>
                <div><span>阵容</span><b>{save.squad.length} 人</b></div>
                <div><span>伤病</span><b>{save.injuries.length} 人</b></div>
              </div>
            </section>

            <div className="career-two-col">
              <section className="career-card">
                <h2>积分榜</h2>
                <div className="career-table">
                  <div className="career-tr head"><span>#</span><span>球队</span><span>赛</span><span>胜平负</span><span>净</span><span>分</span></div>
                  {standings.map((r, i) => (
                    <div key={r.team} className={`career-tr ${r.team === save.teamKey ? 'me' : ''}`}>
                      <span>{i + 1}</span>
                      <span><i className="dot" style={{ background: clubColor(r.team, save.clubs) }} />{r.team}</span>
                      <span>{r.played}</span>
                      <span>{r.won}-{r.drawn}-{r.lost}</span>
                      <span>{r.gf - r.ga >= 0 ? '+' : ''}{r.gf - r.ga}</span>
                      <b>{r.points}</b>
                    </div>
                  ))}
                </div>
              </section>
              <section className="career-card">
                <h2>俱乐部动态</h2>
                {save.news.slice(0, 8).map((n, i) => (
                  <div key={i} className="career-news">
                    <b>{n.title}</b>
                    <span className="note">{n.body}</span>
                  </div>
                ))}
              </section>
            </div>
          </>
        )}

        {tab === 'squad' && (
          <section className="career-card">
            <h2>一线队名单（{save.squad.length}）</h2>
            <div className="career-squad-grid">
              {save.squad.map((id) => {
                const p = byId.get(id);
                if (!p) return null;
                const inj = save.injuries.find((i) => i.playerId === id);
                const starter = save.lineup.starters.includes(id);
                return (
                  <button type="button" key={id} className={`career-player ${starter ? 'starter' : ''}`} onClick={() => setDetail(p)}>
                    <RadarPortrait player={p} />
                    <b>{p.name}</b>
                    <span>{p.pos} · {p.team}</span>
                    <span>身价 {marketValue(market?.get(id)?.marketValueEur ?? 0)}{inj ? ` · 伤 ${inj.daysLeft}天` : ''}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {tab === 'fixtures' && (
          <section className="career-card">
            <h2>赛程与结果</h2>
            <div className="career-rounds">
              {Array.from(new Set(save.fixtures.map((f) => f.round))).map((r) => (
                <div key={r} className={r === save.round ? 'career-round current' : 'career-round'}>
                  <h3>第 {r} 轮</h3>
                  {save.fixtures.filter((f) => f.round === r).map((f) => (
                    <div key={f.id} className={`career-fixture ${f.home === save.teamKey || f.away === save.teamKey ? 'mine' : ''}`}>
                      <span>{f.home}</span>
                      <b>{f.played ? `${f.homeGoals} - ${f.awayGoals}` : 'vs'}</b>
                      <span>{f.away}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'transfers' && (
          <>
            <section className="career-card">
              <h2>转会预算</h2>
              <div className="career-finance">
                <div><span>可用预算</span><b>{transferBudgetLabel(save.budget)}</b></div>
                <div><span>工资支出</span><b>{transferBudgetLabel(save.wageBill)} / {transferBudgetLabel(save.wageBudget)}</b></div>
                <div><span>已操作</span><b>{save.transfers.length} 笔</b></div>
              </div>
            </section>
            <section className="career-card">
              <h2>可引进球员</h2>
              <div className="career-actions">
                <input value={transferSearch} onChange={(e) => setTransferSearch(e.target.value)} placeholder="搜索球员/球队" />
                <select value={transferPos} onChange={(e) => setTransferPos(e.target.value)}>
                  {['ALL', 'G', 'D', 'M', 'F'].map((p) => <option key={p} value={p}>{p === 'ALL' ? '全部位置' : p}</option>)}
                </select>
              </div>
              <div className="career-transfer-list">
                {buyList.map((p) => {
                  const fee = market?.get(p.id)?.marketValueEur ?? 0;
                  return (
                    <div key={p.id} className="career-transfer-row">
                      <RadarPortrait player={p} />
                      <div className="career-transfer-info">
                        <button type="button" className="link" onClick={() => setDetail(p)}>{p.name}</button>
                        <span className="note">{p.pos} · {p.team} · {transferBudgetLabel(fee)}</span>
                      </div>
                      <button type="button" className="btn primary" disabled={save.budget < fee} onClick={() => buyPlayer(p.id)}>签约</button>
                    </div>
                  );
                })}
              </div>
            </section>
            <section className="career-card">
              <h2>出售球员</h2>
              <div className="career-transfer-list">
                {save.squad.map((id) => {
                  const p = byId.get(id);
                  if (!p) return null;
                  const fee = Math.round((market?.get(id)?.marketValueEur ?? 2_000_000) * 0.85);
                  return (
                    <div key={id} className="career-transfer-row">
                      <RadarPortrait player={p} />
                      <div className="career-transfer-info"><b>{p.name}</b><span className="note">{p.pos} · {p.team}</span></div>
                      <span className="note">{transferBudgetLabel(fee)}</span>
                      <button type="button" className="btn ghost" onClick={() => sellPlayer(id)}>出售</button>
                    </div>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {tab === 'training' && (
          <section className="career-card">
            <h2>训练与恢复</h2>
            <p className="note">每周训练会按位置与年龄小幅调整 16 项能力，同时推进伤病恢复；高强度成长更快但伤病风险更高。</p>
            <h3>训练重点</h3>
            <div className="career-pill-row">
              {(Object.keys(FOCUS_LABEL) as CareerSave['trainingFocus'][]).map((k) => (
                <button type="button" key={k} className={`btn ${save.trainingFocus === k ? 'primary' : 'ghost'}`} onClick={() => setTraining(k, save.trainingIntensity)}>{FOCUS_LABEL[k]}</button>
              ))}
            </div>
            <h3>强度</h3>
            <div className="career-pill-row">
              {(Object.keys(INTENSITY_LABEL) as CareerSave['trainingIntensity'][]).map((k) => (
                <button type="button" key={k} className={`btn ${save.trainingIntensity === k ? 'primary' : 'ghost'}`} onClick={() => setTraining(save.trainingFocus, k)}>{INTENSITY_LABEL[k]}</button>
              ))}
            </div>
            <h3>当前伤病</h3>
            {save.injuries.length === 0 ? <p className="note">无人受伤。</p> : save.injuries.map((i) => (
              <div key={i.playerId} className="career-injury">{byId.get(i.playerId)?.name ?? i.playerId} · {i.type} · 预计 {i.daysLeft} 天</div>
            ))}
          </section>
        )}

        {tab === 'history' && (
          <section className="career-card">
            <h2>赛季记录</h2>
            {save.history.length === 0 ? <p className="note">完成一个赛季后，将在这里归档最终排名、目标和奖项。</p> : save.history.map((h) => (
              <div key={h.season} className="career-history-row">
                <b>{h.season} 赛季 · 第 {h.position} 名</b>
                <span className="note">{h.won}胜 {h.drawn}平 {h.lost}负 · {h.gf}-{h.ga} · {h.points} 分 · 冠军 {h.champion}</span>
                <span className="note">目标达成：{h.objectiveMet ? '是' : '否'} · 赛季最佳：{h.playerOfSeason}</span>
              </div>
            ))}
          </section>
        )}
      </main>

      {detail && <FmPlayerCard profile={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}
