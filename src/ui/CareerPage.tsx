import { useEffect, useMemo, useRef, useState } from 'react';
import type { RadarProfile } from '../data/radar';
import { marketValue } from '../data/market';
import { toAttributes } from '../data/sofascore';
import { DEFAULT_PARAMS, FORMATIONS, createMatch, runToEnd, startMatch } from '../engine/engine';
import { useGame } from '../game/store';
import { setCareerMatchContext } from '../game/store';
import {
  addNews, advanceInjuries, ageOf, applyTraining, buildCareerFixtures,
  buildStandings, createCareer, deleteSave, isInjured, loadSaves, normalizeCareerSave,
  rollTrainingInjuries, sortedStandings, transferBudgetLabel, transferFee, upsertSave, wageDemand, wageOf,
  type CareerSave,
} from '../game/career';
import {
  careerLineupIssue, collectCareerOutcome, finalizeSeasonIfDone, recordCareerMatch,
  simulateAiRound,
} from '../game/careerMatch';
import { normalizeCareerLineup, autoLineupFor, buildInitialSquad } from '../game/careerLineup';
import {
  clearPendingCareerResult, loadPendingCareerResult, type PendingCareerResult,
} from '../game/careerPending';
import { buildCareerAiTeam, buildCareerUserTeam, clubColor } from '../game/careerTeam';
import { FmPlayerCard } from './FmPlayerCard';
import { RadarPortrait } from './PlayerEvidence';
import { CareerLineupEditor } from './CareerLineupEditor';

type Props = { onBack: () => void };
type Tab = 'hub' | 'squad' | 'lineup' | 'fixtures' | 'scout' | 'transfers' | 'training' | 'stats' | 'history';

const FOCUS_LABEL: Record<CareerSave['trainingFocus'], string> = {
  attack: '进攻终结', defense: '防守预判', fitness: '体能速度', technical: '传控技术',
};
const INTENSITY_LABEL: Record<CareerSave['trainingIntensity'], string> = {
  light: '轻量', normal: '标准', high: '高强度',
};

function abilityOfProfile(p: RadarProfile): number {
  return Object.values(toAttributes(p)).reduce((s, v) => s + v, 0);
}

/** 单机生涯主界面：存档、赛程、阵容、首发战术、转会、训练、赛季总结。 */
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
  const [editingLineup, setEditingLineup] = useState(false);
  const [pendingResult, setPendingResult] = useState<PendingCareerResult | null>(() => loadPendingCareerResult());
  const [squadSort, setSquadSort] = useState<'ability' | 'value' | 'pos'>('ability');
  const migrated = useRef('');

  const profiles = useMemo(
    () => (source ? [...source.all(), ...(source.legends?.all() ?? [])] : []),
    [source],
  );
  const byId = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const save = saves.find((s) => s.id === activeId) ?? null;

  const persist = (next: CareerSave) => {
    const updated = upsertSave(normalizeCareerSave(next));
    setSaves(updated);
    setActiveId(next.id);
  };

  /** 修正旧存档：无效首发/伤员/无球阵容自动补齐。每份存档每赛季只跑一次。 */
  useEffect(() => {
    if (!save || !byId.size) return;
    const key = `${save.id}:${save.season}`;
    if (migrated.current === key) return;
    migrated.current = key;
    const normalized = normalizeCareerLineup(save, byId);
    const before = JSON.stringify(save.lineup);
    if (JSON.stringify(normalized) !== before) {
      const next: CareerSave = { ...save, lineup: normalized };
      addNews(next, '阵容自动修正', '原存档的首发不完整或存在伤员/位置不合法的球员，已自动补齐健康首发。');
      persist(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save?.id, save?.season, byId]);

  /** 处理从比赛画面带回的待结算结果（只结算一次）。 */
  useEffect(() => {
    if (!pendingResult || !byId.size) return;
    const target = loadSaves().find((s) => s.id === pendingResult.saveId);
    if (!target) { clearPendingCareerResult(); setPendingResult(null); return; }
    const outcome = recordCareerMatch(
      target,
      {
        home: pendingResult.home, away: pendingResult.away,
        homeGoals: pendingResult.homeGoals, awayGoals: pendingResult.awayGoals,
        outcome: pendingResult.outcome, stats: pendingResult.stats,
      },
      profiles, byId,
    );
    addNews(outcome, '比赛结束',
      `${pendingResult.home} ${pendingResult.homeGoals}-${pendingResult.awayGoals} ${pendingResult.away}`);
    addNews(outcome, '轮次推进', `第 ${target.round} 轮结束，下一场进入第 ${Math.min(outcome.round, outcome.totalRounds)} 轮。`);
    outcome.lineup = normalizeCareerLineup(outcome, byId);
    persist(outcome);
    clearPendingCareerResult();
    setPendingResult(null);
    setMsg(`第 ${target.round} 轮结束：${pendingResult.home} ${pendingResult.homeGoals}-${pendingResult.awayGoals} ${pendingResult.away}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingResult, byId]);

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
    const normalized: CareerSave = { ...s, lineup: normalizeCareerLineup(s, byId) };
    persist(normalized);
    setTab('hub');
    setMsg(`已创建生涯：${s.name}（${s.teamKey}，${s.clubs.length} 队双循环）`);
  };

  const standings = save ? sortedStandings(save.standings) : [];
  const currentFixture = save?.fixtures.find((f) => f.round === save.round) ?? null;
  const isUserMatch = !!currentFixture && (currentFixture.home === save?.teamKey || currentFixture.away === save?.teamKey);

  /** 快速模拟玩家本轮的比赛（不进入比赛画面）。 */
  const quickSimUserMatch = () => {
    if (!save || !currentFixture || !isUserMatch) return;
    const issue = careerLineupIssue(save);
    if (issue) { setMsg(issue); return; }
    const homeTeam = currentFixture.home === save.teamKey
      ? buildCareerUserTeam(save, byId)
      : buildCareerAiTeam(currentFixture.home, save, byId, currentFixture.seed);
    const awayTeam = currentFixture.away === save.teamKey
      ? buildCareerUserTeam(save, byId)
      : buildCareerAiTeam(currentFixture.away, save, byId, currentFixture.seed + 7);
    if (!homeTeam || !awayTeam) { setMsg('球队阵容不足 11 人，无法开赛'); return; }
    const s = createMatch([homeTeam, awayTeam], currentFixture.seed, DEFAULT_PARAMS, 0);
    startMatch(s);
    runToEnd(s);
    const userSide: 0 | 1 = currentFixture.home === save.teamKey ? 0 : 1;
    const outcome = collectCareerOutcome(s, userSide);
    const next = recordCareerMatch(
      save,
      {
        home: currentFixture.home, away: currentFixture.away,
        homeGoals: s.stats[0].goals, awayGoals: s.stats[1].goals, outcome,
      },
      profiles, byId,
    );
    addNews(next, '比赛结束', `${currentFixture.home} ${s.stats[0].goals}-${s.stats[1].goals} ${currentFixture.away}（快速模拟）`);
    persist(next);
    setMsg(`第 ${save.round} 轮结束：${currentFixture.home} ${s.stats[0].goals}-${s.stats[1].goals} ${currentFixture.away}`);
  };

  const playUserMatch = () => {
    if (!save || !currentFixture || !isUserMatch) return;
    const issue = careerLineupIssue(save);
    if (issue) { setMsg(issue); return; }
    const homeTeam = currentFixture.home === save.teamKey
      ? buildCareerUserTeam(save, byId)
      : buildCareerAiTeam(currentFixture.home, save, byId, currentFixture.seed);
    const awayTeam = currentFixture.away === save.teamKey
      ? buildCareerUserTeam(save, byId)
      : buildCareerAiTeam(currentFixture.away, save, byId, currentFixture.seed + 7);
    if (!homeTeam || !awayTeam) { setMsg('球队阵容不足 11 人，无法开赛'); return; }
    const userSide: 0 | 1 = currentFixture.home === save.teamKey ? 0 : 1;
    const off = save.formationOff && save.lineup.offStarters?.length
      ? {
        starters: save.lineup.offStarters,
        zones: save.lineup.offZones ?? [],
        roles: (save.lineup.offRoles ?? []) as Array<{ role: never; duty: never }>,
      }
      : undefined;
    setCareerMatchContext(save.id);
    // 玩家可能是主队或客队：把存档战术同时应用到玩家控制的那一侧。
    startTestMatch(
      homeTeam, awayTeam,
      userSide === 0 ? save.tactics : undefined,
      userSide === 0 ? off : undefined,
      true, userSide,
      userSide === 1 ? save.tactics : undefined,
      userSide === 1 ? off : undefined,
    );
  };

  const advanceRound = () => {
    if (!save) return;
    const next = simulateAiRound(save, profiles, byId);
    next.round = Math.min(next.totalRounds + 1, next.round + 1);
    // 轮次推进时也做一次伤病恢复（一周）与随机训练伤病。
    advanceInjuries(next, 7);
    finalizeSeasonIfDone(next, byId);
    persist(next);
    setMsg(`已推进到第 ${Math.min(next.round, next.totalRounds)} 轮`);
  };

  const startNewSeason = () => {
    if (!save) return;
    const table = sortedStandings(save.standings);
    const pos = table.findIndex((x) => x.team === save.teamKey) + 1;
    const nextSeason = save.season + 1;
    const fixtures = buildCareerFixtures(save.clubs, nextSeason);
    const rankPrize = Math.round((1 - (pos - 1) / Math.max(1, save.clubs.length)) * 150_000_000);
    const sponsor = 60_000_000;
    const squadValue = save.squad.reduce((s, id) => s + (market?.get(id)?.marketValueEur ?? 0), 0);
    const next: CareerSave = {
      ...save, season: nextSeason, round: 1,
      fixtures, standings: buildStandings(save.clubs),
      injuries: [], goals: {}, assists: {}, ratings: {}, apps: {},
      budget: save.budget + sponsor + rankPrize,
      wageBudget: Math.max(save.wageBudget, Math.round(squadValue * 0.18 / 100_000) * 100_000),
      attrDeltas: save.attrDeltas,
      news: [{
        at: new Date().toISOString(), title: `${nextSeason} 赛季开始`,
        body: `上赛季排名第 ${pos}，获得转播与赞助 €${Math.round((sponsor + rankPrize) / 1e6)}M；阵容、训练成果与伤病恢复延续。`,
      }, ...save.news].slice(0, 60),
      updatedAt: new Date().toISOString(),
    };
    next.lineup = autoLineupFor({ squad: next.squad, injuries: next.injuries, attrDeltas: next.attrDeltas }, byId, next.formation, next.formationOff);
    applyTraining(next, byId, market);
    persist(next);
    setMsg(`${nextSeason} 赛季已开始`);
  };

  const buyPlayer = (id: string) => {
    if (!save) return;
    const p = byId.get(id);
    if (!p) return;
    if (save.squad.includes(id)) { setMsg('该球员已在阵中'); return; }
    if (save.squad.length >= 25) { setMsg('阵容已满 25 人，请先出售球员'); return; }
    const fee = transferFee(p, market, abilityOfSafe(p));
    const price = market?.get(id)?.marketValueEur ?? fee;
    if (save.budget < price) { setMsg('预算不足'); return; }
    const wage = wageDemand(p, price);
    if (save.wageBill + wage > save.wageBudget) { setMsg('工资预算不足，无法承担该球员的薪资'); return; }
    const next: CareerSave = {
      ...save, budget: save.budget - price, squad: [...save.squad, id],
      transfers: [{ id: `tr-${Date.now()}`, at: new Date().toISOString(), playerId: id, playerName: p.name, from: p.team, to: save.teamKey, fee: price, kind: 'buy' }, ...save.transfers],
      wageBill: save.wageBill + wage,
      updatedAt: new Date().toISOString(),
    };
    next.lineup = normalizeCareerLineup(next, byId);
    addNews(next, '转会完成', `${p.name} 加盟 ${save.teamKey}，转会费 ${transferBudgetLabel(price)}，周薪 ${transferBudgetLabel(wage)}。`);
    persist(next);
    setMsg(`已签下 ${p.name}（${transferBudgetLabel(price)}）`);
  };

  const sellPlayer = (id: string) => {
    if (!save) return;
    const p = byId.get(id);
    if (!p) return;
    if (save.squad.length <= 15) { setMsg('至少保留 15 名球员'); return; }
    if (save.squad.filter((x) => !isInjured(save, x)).length <= 11) { setMsg('健康球员不足 12 人，无法出售'); return; }
    const fee = Math.round((market?.get(id)?.marketValueEur ?? 2_000_000) * 0.85);
    const wage = wageDemand(p, market?.get(id)?.marketValueEur);
    const next: CareerSave = {
      ...save,
      budget: save.budget + fee,
      squad: save.squad.filter((x) => x !== id),
      injuries: save.injuries.filter((i) => i.playerId !== id),
      transfers: [{ id: `tr-${Date.now()}`, at: new Date().toISOString(), playerId: id, playerName: p.name, from: save.teamKey, to: '自由球员', fee, kind: 'sell' }, ...save.transfers],
      wageBill: Math.max(0, save.wageBill - wage),
      updatedAt: new Date().toISOString(),
    };
    next.lineup = normalizeCareerLineup(next, byId);
    addNews(next, '球员离队', `${p.name} 离开 ${save.teamKey}，转会费 ${transferBudgetLabel(fee)}。`);
    persist(next);
    setMsg(`已出售 ${p.name}（${transferBudgetLabel(fee)}）`);
  };

  const setTraining = (focus: CareerSave['trainingFocus'], intensity: CareerSave['trainingIntensity']) => {
    if (!save) return;
    const next: CareerSave = { ...save, trainingFocus: focus, trainingIntensity: intensity, updatedAt: new Date().toISOString() };
    applyTraining(next, byId, market);
    const injured = rollTrainingInjuries(next, intensity);
    advanceInjuries(next, intensity === 'light' ? 10 : 7);
    next.lineup = normalizeCareerLineup(next, byId);
    for (const inj of injured) {
      addNews(next, '训练伤病', `${byId.get(inj.playerId)?.name ?? inj.playerId} 在${FOCUS_LABEL[focus]}训练中${inj.type}，预计缺阵 ${inj.daysLeft} 天。`);
    }
    persist(next);
    setMsg(`训练已调整：${FOCUS_LABEL[focus]} · ${INTENSITY_LABEL[intensity]}`);
  };

  const saveLineup = (patch: Pick<CareerSave, 'formation' | 'formationOff' | 'tactics' | 'lineup'>) => {
    if (!save) return;
    const next: CareerSave = {
      ...save, ...patch,
      lineup: normalizeCareerLineup({ ...save, ...patch }, byId),
      updatedAt: new Date().toISOString(),
    };
    persist(next);
    setEditingLineup(false);
    setMsg('首发、阵型与战术已保存');
  };

  const testLineup = () => {
    if (!save) return;
    const normalized: CareerSave = { ...save, lineup: normalizeCareerLineup(save, byId) };
    const home = buildCareerUserTeam(normalized, byId);
    if (!home) { setMsg('首发未满 11 人'); return; }
    const other = save.clubs.find((c) => c !== save.teamKey) ?? 'FC Barcelona';
    const away = buildCareerAiTeam(other, save, byId, 2027);
    if (!away) { setMsg('找不到可用的 AI 对手'); return; }
    setCareerMatchContext(null);
    startTestMatch(home, away, save.tactics, undefined, false, 0, undefined, undefined);
  };

  const buyList = useMemo(() => {
    const q = transferSearch.trim().toLowerCase();
    if (!save) return [];
    return profiles
      .filter((p) => !save.squad.includes(p.id) && p.source !== 'league-estimate' && (market?.get(p.id)?.marketValueEur ?? 0) > 0)
      .filter((p) => (transferPos === 'ALL' || p.pos === transferPos)
        && (!q || p.name.toLowerCase().includes(q) || p.team.toLowerCase().includes(q) || p.pos.toLowerCase() === q))
      .sort((a, b) => (market?.get(b.id)?.marketValueEur ?? 0) - (market?.get(a.id)?.marketValueEur ?? 0))
      .slice(0, 60);
  }, [save, profiles, market, transferSearch, transferPos]);

  const squadPlayers = useMemo(() => {
    if (!save) return [];
    const list = save.squad
      .map((id) => ({ id, p: byId.get(id) }))
      .filter((x): x is { id: string; p: RadarProfile } => !!x.p);
    list.sort((a, b) => {
      if (squadSort === 'value') return (market?.get(b.id)?.marketValueEur ?? 0) - (market?.get(a.id)?.marketValueEur ?? 0);
      if (squadSort === 'pos') return a.p.pos.localeCompare(b.p.pos) || abilityOfSafe(b.p) - abilityOfSafe(a.p);
      return abilityOfSafe(b.p) - abilityOfSafe(a.p);
    });
    return list;
  }, [save, byId, market, squadSort]);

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
                    <span className="note">{s.manager} · {s.teamKey} · {s.season} 赛季 第 {Math.min(s.round, s.totalRounds)}/{s.totalRounds} 轮</span>
                  </div>
                  <button type="button" className="btn primary" onClick={() => { setActiveId(s.id); setTab('hub'); }}>进入</button>
                  <button type="button" className="btn ghost" onClick={() => setConfirmDelete(s.id)}>删除</button>
                </div>
              ))}
            </section>
          )}
          <section className="career-card">
            <h2>存档导入 / 导出</h2>
            <p className="note">可把生涯存档导出为 JSON 备份，或在其他设备/浏览器导入继续。导入会覆盖同名 ID 的存档。</p>
            <div className="career-pill-row">
              <button type="button" className="btn ghost" onClick={() => {
                const blob = new Blob([JSON.stringify(saves, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url; a.download = `fm-career-${new Date().toISOString().slice(0, 10)}.json`;
                a.click(); URL.revokeObjectURL(url);
                setMsg(`已导出 ${saves.length} 个生涯存档`);
              }}>导出全部存档</button>
              <label className="btn ghost career-import">
                导入存档
                <input type="file" accept="application/json,.json" onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    const parsed = JSON.parse(await file.text());
                    const incoming: CareerSave[] = (Array.isArray(parsed) ? parsed : [parsed])
                      .filter((x) => x && x.version === 1 && x.teamKey && Array.isArray(x.squad))
                      .map(normalizeCareerSave);
                    if (!incoming.length) { setMsg('文件里没有有效的生涯存档'); return; }
                    const all = loadSaves();
                    for (const s of incoming) {
                      const i = all.findIndex((x) => x.id === s.id);
                      if (i >= 0) all[i] = s; else all.unshift(s);
                    }
                    setSaves(all);
                    setActiveId(incoming[0].id);
                    setMsg(`已导入 ${incoming.length} 个生涯存档`);
                  } catch { setMsg('导入失败：不是有效的存档 JSON'); }
                }} />
              </label>
            </div>
          </section>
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
  const lineupIssue = careerLineupIssue(save);
  const humanCount = save.squad.filter((id) => !isInjured(save, id)).length;
  const squadValue = save.squad.reduce((s, id) => s + (market?.get(id)?.marketValueEur ?? 0), 0);

  // 只在已加载球员数据时渲染编辑器，避免地图为空。
  if (tab === 'lineup' && byId.size) {
    return (
      <div className="career-app">
        <header className="career-topbar">
          <div className="career-brand">
            <span className="career-mark">FM</span>
            <div>
              <span className="career-kicker">CAREER · {save.season} 赛季</span>
              <h1>阵容与战术</h1>
              <p>{save.manager} · {save.teamKey}</p>
            </div>
          </div>
          <div className="career-top-actions">
            <button type="button" className="btn ghost" onClick={() => setTab('hub')}>返回总览</button>
          </div>
        </header>
        <main className="career-main">
          <section className="career-card">
            <CareerLineupEditor
              save={save}
              byId={byId}
              onSave={saveLineup}
              onCancel={() => setEditingLineup(false)}
              onTest={testLineup}
            />
          </section>
        </main>
        {detail && <FmPlayerCard profile={detail} onClose={() => setDetail(null)} />}
      </div>
    );
  }
  void editingLineup;
  void setEditingLineup;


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
        {([['hub', '总览'], ['squad', '阵容'], ['lineup', '首发战术'], ['fixtures', '赛程积分'], ['scout', '对手情报'], ['transfers', '转会'], ['training', '训练'], ['stats', '数据榜'], ['history', '赛季记录']] as const).map(([k, label]) => (
          <button type="button" key={k} className={`btn ${tab === k ? 'primary' : 'ghost'}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </nav>

      {msg && <p className="career-msg global">{msg}</p>}
      {pendingResult && <p className="career-msg global">正在结算上一场比赛…</p>}

      <main className="career-main">
        {tab === 'hub' && (
          <>
            <section className="career-card career-hero">
              <div className="career-hero-left">
                <span className="career-kicker">
                  {seasonDone ? '赛季结束' : `下一场 · 第 ${save.round} 轮${isUserMatch ? '' : '（本轮轮空）'}`}
                </span>
                {seasonDone ? <h2>赛季结束</h2> : currentFixture ? (
                  <h2>{currentFixture.home} <span className="career-vs">VS</span> {currentFixture.away}</h2>
                ) : <h2>赛程已全部完成</h2>}
                <p className="note">当前排名 第 {myRank} 名 · {myRow?.points} 分 · 赛季目标：{save.objective}（目标名次 ≤ {save.objectiveTarget ?? 4}）</p>
                <div className="career-pill-row objective-pills">
                  {([['争冠', 1], ['争四', 4], ['保级', Math.max(6, save.clubs.length - 2)]] as const).map(([label, target]) => (
                    <button type="button" key={label} className={`btn ${(save.objectiveTarget ?? 4) === target ? 'primary' : 'ghost'}`}
                      onClick={() => { const next = { ...save, objectiveTarget: target, objective: label === '争冠' ? '夺得联赛冠军' : label === '争四' ? '进入联赛前四' : '避免降级', updatedAt: new Date().toISOString() }; addNews(next, '董事会目标调整', `新赛季目标设定为：${next.objective}`); persist(next); setMsg(`董事会目标已改为：${next.objective}`); }}>
                      {label}
                    </button>
                  ))}
                </div>
                {lineupIssue && !seasonDone && <p className="latest-note">{lineupIssue}</p>}
                <div className="career-hero-actions">
                  {!seasonDone && isUserMatch && (
                    <>
                      <button type="button" className="btn primary" disabled={!!lineupIssue} onClick={playUserMatch}>进入比赛</button>
                      <button type="button" className="btn ghost" disabled={!!lineupIssue} onClick={quickSimUserMatch}>快速模拟本场</button>
                    </>
                  )}
                  {!seasonDone && !isUserMatch && <button type="button" className="btn primary" onClick={advanceRound}>模拟本轮</button>}
                  {seasonDone && <button type="button" className="btn primary" onClick={startNewSeason}>开启 {save.season + 1} 赛季</button>}
                  <button type="button" className="btn ghost" onClick={() => setTab('lineup')}>调整首发与战术</button>
                  <button type="button" className="btn ghost" onClick={() => setTab('scout')}>对手情报与数据</button>
                </div>
              </div>
              <div className="career-hero-stats">
                <div><span>战绩</span><b>{myRow?.won}胜 {myRow?.drawn}平 {myRow?.lost}负</b></div>
                <div><span>进/失球</span><b>{myRow?.gf} / {myRow?.ga}</b></div>
                <div><span>阵容</span><b>{save.squad.length} 人 · 健康 {humanCount}</b></div>
                <div><span>伤病</span><b>{save.injuries.length} 人</b></div>
                <div><span>阵容身价</span><b>{transferBudgetLabel(squadValue)}</b></div>
                <div><span>周薪</span><b>{transferBudgetLabel(save.wageBill)} / {transferBudgetLabel(save.wageBudget)}</b></div>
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
            <div className="career-card-head">
              <h2>一线队名单（{save.squad.length}）</h2>
              <div className="career-pill-row">
                {([['ability', '按能力'], ['value', '按身价'], ['pos', '按位置']] as const).map(([k, label]) => (
                  <button type="button" key={k} className={`btn ${squadSort === k ? 'primary' : 'ghost'}`} onClick={() => setSquadSort(k)}>{label}</button>
                ))}
              </div>
            </div>
            <div className="career-squad-grid">
              {squadPlayers.map(({ id, p }) => {
                const inj = save.injuries.find((i) => i.playerId === id);
                const starter = save.lineup.starters.includes(id);
                return (
                  <button type="button" key={id} className={`career-player ${starter ? 'starter' : ''} ${inj ? 'injured' : ''}`} onClick={() => setDetail(p)}>
                    <RadarPortrait player={p} />
                    <b>{p.name}</b>
                    <span>{p.pos} · {p.team} · {ageOf(id, market)} 岁</span>
                    <span>身价 {marketValue(market?.get(id)?.marketValueEur ?? 0)}{inj ? ` · 伤 ${inj.daysLeft}天` : starter ? ' · 首发' : ''}</span>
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
                <div><span>阵容身价</span><b>{transferBudgetLabel(squadValue)}</b></div>
              </div>
            </section>
            <section className="career-card">
              <h2>可引进球员</h2>
              <div className="career-actions">
                <input value={transferSearch} onChange={(e) => setTransferSearch(e.target.value)} placeholder="搜索球员/球队/位置" />
                <select value={transferPos} onChange={(e) => setTransferPos(e.target.value)}>
                  {['ALL', 'G', 'D', 'M', 'F'].map((p) => <option key={p} value={p}>{p === 'ALL' ? '全部位置' : p}</option>)}
                </select>
              </div>
              <div className="career-transfer-list">
                {buyList.map((p) => {
                  const fee = market?.get(p.id)?.marketValueEur ?? 0;
                  const wage = wageDemand(p, fee);
                  return (
                    <div key={p.id} className="career-transfer-row">
                      <RadarPortrait player={p} />
                      <div className="career-transfer-info">
                        <button type="button" className="link" onClick={() => setDetail(p)}>{p.name}</button>
                        <span className="note">{p.pos} · {ageOf(p.id, market)} 岁 · {p.team} · 身价 {transferBudgetLabel(fee)} · 周薪 {transferBudgetLabel(wage)}</span>
                      </div>
                      <button type="button" className="btn primary" disabled={save.budget < fee || save.wageBill + wage > save.wageBudget || save.squad.length >= 25} onClick={() => buyPlayer(p.id)}>签约</button>
                    </div>
                  );
                })}
              </div>
            </section>
            <section className="career-card">
              <h2>出售球员</h2>
              <div className="career-transfer-list">
                {squadPlayers.map(({ id, p }) => {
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
            <p className="note">每周训练会按位置与年龄小幅调整 16 项能力，同时推进伤病恢复；高强度成长更快但伤病风险更高。训练/推进轮次时可能产生新伤员。</p>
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
            <h3>训练进度</h3>
            <p className="note">累计训练进度 {Math.round((save.trainingTicks ?? 0) * 100)}%；每达到 100% 触发一次 16 项属性成长。</p>
            <h3>当前伤病</h3>
            {save.injuries.length === 0 ? <p className="note">无人受伤。</p> : save.injuries.map((i) => (
              <div key={i.playerId} className="career-injury">{byId.get(i.playerId)?.name ?? i.playerId} · {i.type} · 预计 {i.daysLeft} 天</div>
            ))}
          </section>
        )}

        {tab === 'scout' && (() => {
          const opp = currentFixture
            ? (currentFixture.home === save.teamKey ? currentFixture.away : currentFixture.home)
            : '';
          const oppRow = standings.find((s) => s.team === opp);
          const oppRank = standings.findIndex((s) => s.team === opp) + 1;
          const oppPlayers = profiles
            .filter((p) => p.team === opp && p.source !== 'league-estimate')
            .sort((a, b) => abilityOfSafe(b) - abilityOfSafe(a));
          const oppFixtures = save.fixtures.filter((f) => f.played && (f.home === opp || f.away === opp)).slice(-3);
          const h2h = save.fixtures.filter((f) => f.played
            && ((f.home === save.teamKey && f.away === opp) || (f.away === save.teamKey && f.home === opp)));
          const myRecent = save.fixtures.filter((f) => f.played
            && (f.home === save.teamKey || f.away === save.teamKey)).slice(-5);
          const myGoals = Object.entries(save.goals).filter(([id]) => save.squad.includes(id))
            .sort((a, b) => b[1] - a[1]).slice(0, 8);
          const myAssists = Object.entries(save.assists).filter(([id]) => save.squad.includes(id))
            .sort((a, b) => b[1] - a[1]).slice(0, 8);
          return (
            <>
              <section className="career-card">
                <h2>下轮对手情报{opp ? ` · ${opp}` : ''}</h2>
                {!opp ? <p className="note">赛季已结束，无下一场对手。</p> : (
                  <div className="career-two-col">
                    <div>
                      <p>联赛第 {oppRank} 名 · {oppRow?.points ?? 0} 分 · {oppRow?.won}胜{oppRow?.drawn}平{oppRow?.lost}负 · 进 {oppRow?.gf ?? 0} 失 {oppRow?.ga ?? 0}</p>
                      <h3>核心球员</h3>
                      <div className="career-scout-list">
                        {oppPlayers.slice(0, 6).map((p) => (
                          <button type="button" key={p.id} className="career-scout-row" onClick={() => setDetail(p)}>
                            <RadarPortrait player={p} />
                            <b>{p.name}</b>
                            <span>{p.pos} · 能力 {abilityOfSafe(p)} · {ageOf(p.id, market)} 岁 · {marketValue(market?.get(p.id)?.marketValueEur ?? 0)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <h3>近 3 场</h3>
                      {oppFixtures.length ? oppFixtures.map((f) => (
                        <div key={f.id} className="career-injury">
                          R{f.round} {f.home === opp ? '主' : '客'} vs {f.home === opp ? f.away : f.home}：
                          <b>{f.homeGoals} - {f.awayGoals}</b>
                        </div>
                      )) : <p className="note">暂无已赛记录</p>}
                      <h3>历史交锋</h3>
                      {h2h.length ? h2h.map((f) => (
                        <div key={f.id} className="career-injury">
                          R{f.round} {f.home === save.teamKey ? '主' : '客'} <b>{f.homeGoals} - {f.awayGoals}</b>
                        </div>
                      )) : <p className="note">本届尚未交手</p>}
                    </div>
                  </div>
                )}
              </section>
              <section className="career-card">
                <h2>本队近 5 场</h2>
                {myRecent.length ? myRecent.map((f) => {
                  const log = (save.matchLog ?? []).find((x) => x.round === f.round && x.home === f.home && x.away === f.away);
                  const mySide: 0 | 1 = f.home === save.teamKey ? 0 : 1;
                  const myG = mySide === 0 ? (f.homeGoals ?? 0) : (f.awayGoals ?? 0);
                  const opG = mySide === 0 ? (f.awayGoals ?? 0) : (f.homeGoals ?? 0);
                  const mySt = log?.stats ? (mySide === 0 ? log.stats.home : log.stats.away) : null;
                  const opSt = log?.stats ? (mySide === 0 ? log.stats.away : log.stats.home) : null;
                  const scorers = (log?.scoredBy ?? []).map((id) => byId.get(id)?.name ?? id);
                  return (
                    <div key={f.id} className="career-matchlog">
                      <b>R{f.round} {f.home === save.teamKey ? '主' : '客'} vs {f.home === save.teamKey ? f.away : f.home}
                        <span className={myG > opG ? 'up' : myG < opG ? 'down' : ''}> {myG}-{opG}</span>
                      </b>
                      {mySt && opSt && <span className="note">射门 {mySt.shots}({mySt.onTarget}) xG {mySt.xg} vs {opSt.shots}({opSt.onTarget}) xG {opSt.xg}</span>}
                      {scorers.length > 0 && <span className="note">进球：{scorers.join('、')}</span>}
                    </div>
                  );
                }) : <p className="note">暂无比赛记录</p>}
              </section>
              <section className="career-card">
                <h2>队内射手 / 助攻 / 评分</h2>
                <div className="career-three-col">
                  <div>
                    <h3>射手榜</h3>
                    {myGoals.length ? myGoals.map(([id, n]) => (
                      <div key={id} className="career-injury">{byId.get(id)?.name ?? id} · <b>{n} 球</b></div>
                    )) : <p className="note">暂无进球</p>}
                  </div>
                  <div>
                    <h3>助攻榜</h3>
                    {myAssists.length ? myAssists.map(([id, n]) => (
                      <div key={id} className="career-injury">{byId.get(id)?.name ?? id} · <b>{n} 助</b></div>
                    )) : <p className="note">暂无助攻</p>}
                  </div>
                  <div>
                    <h3>场均评分（≥2 场）</h3>
                    {Object.entries(save.ratings)
                      .filter(([id]) => save.squad.includes(id) && (save.apps?.[id] ?? 0) >= 2)
                      .sort((a, b) => b[1] - a[1]).slice(0, 8)
                      .map(([id, r]) => (
                        <div key={id} className="career-injury">{byId.get(id)?.name ?? id} · <b>{r.toFixed(1)}</b>（{save.apps?.[id]} 场）</div>
                      ))}
                  </div>
                </div>
              </section>
            </>
          );
        })()}

        {tab === 'stats' && (
          <section className="career-card">
            <h2>赛季数据榜（全联赛）</h2>
            <div className="career-three-col">
              <div>
                <h3>射手榜</h3>
                {Object.entries(save.goals).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, n], i) => (
                  <div key={id} className="career-injury">{i + 1}. {byId.get(id)?.name ?? id} · <b>{n} 球</b></div>
                ))}
              </div>
              <div>
                <h3>助攻榜</h3>
                {Object.entries(save.assists).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, n], i) => (
                  <div key={id} className="career-injury">{i + 1}. {byId.get(id)?.name ?? id} · <b>{n} 助</b></div>
                ))}
              </div>
              <div>
                <h3>转会记录</h3>
                {save.transfers.length ? save.transfers.slice(0, 12).map((t) => (
                  <div key={t.id} className="career-injury">
                    {t.kind === 'buy' ? '签入' : '出售'} {t.playerName} · {transferBudgetLabel(t.fee)}
                  </div>
                )) : <p className="note">暂无转会</p>}
              </div>
            </div>
          </section>
        )}

        {tab === 'history' && (
          <section className="career-card">
            <h2>赛季记录</h2>
            {save.history.length === 0 ? <p className="note">完成一个赛季后，将在这里归档最终排名、目标和奖项。</p> : save.history.map((h) => (
              <div key={h.season} className="career-history-row">
                <b>{h.season} 赛季 · 第 {h.position} 名</b>
                <span className="note">{h.won}胜 {h.drawn}平 {h.lost}负 · {h.gf}-{h.ga} · {h.points} 分 · 冠军 {h.champion}</span>
                <span className="note">目标达成：{h.objectiveMet ? '是' : '否'} · 射手王 {h.topScorer} · 助攻王 {h.topAssists} · 赛季最佳 {h.playerOfSeason}</span>
              </div>
            ))}
          </section>
        )}
      </main>

      {detail && <FmPlayerCard profile={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}

function abilityOfSafe(p: RadarProfile): number {
  return Object.values(toAttributes(p)).reduce((s, v) => s + v, 0);
}

void abilityOfProfile;
void FORMATIONS;
