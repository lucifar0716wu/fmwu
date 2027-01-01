import { useMemo, useState } from 'react';
import { PACK_DEFS, PACK_TIERS, type PackTypeId } from '../data/league8Packs';
import { marketValue } from '../data/market';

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
  scorers_json?: string; stats_json?: string; live_started_at?: string | null; live_state_json?: string;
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

/** 3. 每轮战报卡片：可复制发群的紧凑战报。 */
export function RoundDigest({
  fixtures, teams, standings, round, onCopy,
}: {
  fixtures: L8Fixture[]; teams: L8Team[]; standings: L8Standing[]; round: number; onCopy?: (text: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const rf = fixtures.filter((f) => f.matchday === round && f.played);
  const teamOf = (id: string) => teams.find((t) => t.id === id);
  const top = standings.slice().sort((a, b) => b.points - a.points || (b.goalsFor - b.goalsAgainst) - (a.goalsFor - a.goalsAgainst));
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
    </section>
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
