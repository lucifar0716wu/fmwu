import { useMemo } from 'react';
import { possession } from '../engine/engine';
import type { MatchState } from '../engine/types';
import { useGame } from '../game/store';
import { fmtPeriodClock, fmtMatchMinute } from './format';
import { textOn } from './kit';
import { ranked } from '../engine/ratings';
import { MatchAnalysis } from './MatchAnalysis';
import { shortName } from './format';

function Scorers({ s, side, replays, openMatchReplay, officialMode, seekOfficial }: {
  s: MatchState; side: 0 | 1; replays: ReturnType<typeof useGame.getState>['matchReplays'];
  openMatchReplay: (id: number) => void;
  officialMode: ReturnType<typeof useGame.getState>['officialMode'];
  seekOfficial: (clock: number) => void;
}) {
  const goals = useMemo(
    () => s.events.filter((e) => e.type === 'goal' && e.side === side),
    [s, side],
  );
  if (!goals.length) return <p className="ft-none">无进球</p>;
  return (
    <ul className="ft-scorers">
      {goals.map((e) => {
        const pl = s.players[e.player];
        const as = e.second >= 0 ? s.players[e.second] : undefined;
        return (
          <li key={e.id}>
            <b>{pl ? pl.name : '？'}</b>
            <span>
              {fmtMatchMinute(e.clock, e.half)}
              {as ? ` · ${shortName(as.name)} 助攻` : ''} · xG {e.xg.toFixed(2)}
              {officialMode === 'replay' ? (
                <button type="button" className="ft-replay" onClick={() => seekOfficial(e.clock)}>
                  看动画
                </button>
              ) : replays.some((r) => r.id === e.id) && (
                <button type="button" className="ft-replay" onClick={() => openMatchReplay(e.id)}>
                  看回放
                </button>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** 终场面板：比分、xG、关键数据、进球者，再来一场 */
export function FullTime() {
  const s = useGame((g) => g.match);
  const open = useGame((g) => g.fullOpen);
  const closeFull = useGame((g) => g.closeFull);
  const again = useGame((g) => g.again);
  const backToSetup = useGame((g) => g.backToSetup);
  const testMatch = useGame((g) => g.testMatch);
  const careerMatch = useGame((g) => g.careerMatch);
  const roomMatch = useGame((g) => g.roomMatch);
  const replays = useGame((g) => g.matchReplays);
  const openMatchReplay = useGame((g) => g.openMatchReplay);
  const officialMode = useGame((g) => g.officialMode);
  const seekOfficial = useGame((g) => g.seekOfficial);

  if (!s || !open || !s.done) return null;
  const [h, a] = s.teams;
  const [hs, as] = s.stats;
  const [hp, ap] = [possession(s, 0), possession(s, 1)];
  const winner: -1 | 0 | 1 = hs.goals === as.goals ? -1 : hs.goals > as.goals ? 0 : 1;
  const ratings = ranked(s).map(player => ({ player, score: player.st.rating }));
  const best = ratings[0];
  const teamRating = (side: 0 | 1) => {
    return hs.ratedPlayers && side === 0 ? (hs.ratingSum/hs.ratedPlayers).toFixed(1) :
      as.ratedPlayers && side === 1 ? (as.ratingSum/as.ratedPlayers).toFixed(1) : '—';
  };

  const rows: [string, string, string][] = [
    ['射门（射正）', `${hs.shots}（${hs.onTarget}）`, `${as.shots}（${as.onTarget}）`],
    ['射门被封堵', String(hs.blocked), String(as.blocked)],
    ['预期进球 xG', hs.xg.toFixed(2), as.xg.toFixed(2)],
    ['控球率', `${Math.round(hp * 100)}%`, `${Math.round(ap * 100)}%`],
    ['传球', String(hs.passes), String(as.passes)],
    [
      '传球成功率',
      hs.passes > 0 ? `${Math.round((hs.passesOk / hs.passes) * 100)}%` : '—',
      as.passes > 0 ? `${Math.round((as.passesOk / as.passes) * 100)}%` : '—',
    ],
    ['角球', String(hs.corners), String(as.corners)],
    ['点球', String(hs.penalties), String(as.penalties)],
    ['犯规', String(hs.fouls), String(as.fouls)],
    ['黄牌 / 红牌', `${hs.yellows} / ${hs.reds}`, `${as.yellows} / ${as.reds}`],
    ['扑救', String(hs.saves), String(as.saves)],
    ['抢断', String(hs.tackles), String(as.tackles)],
    ['线路拦截', String(hs.interceptions), String(as.interceptions)],
    ['落点争抢成功', String(hs.receptionDuelsWon), String(as.receptionDuelsWon)],
    ['回收误传', String(hs.recoveries), String(as.recoveries)],
    ['解围', String(hs.clearances), String(as.clearances)],
    ['越位', String(hs.offsides), String(as.offsides)],
  ];

  return (
    <div className="modal">
      <div className="sheet ft" role="dialog" aria-modal="true" aria-label="全场结束">
        <p className="ft-title" data-section="概览">
          全场结束 · {fmtPeriodClock(s.clock, s.half)}
        </p>
        <div className="ft-score">
          <div className={`ft-team ${winner === 0 ? 'win' : ''}`}>
            <span className="sb-kit" style={{ background: h.color, color: textOn(h.color) }}>
              {h.short}
            </span>
            <span className="ft-name">{h.name}</span>
          </div>
          <div className="ft-nums">
            <b>{hs.goals}</b>
            <i>:</i>
            <b>{as.goals}</b>
          </div>
          <div className={`ft-team right ${winner === 1 ? 'win' : ''}`}>
            <span className="ft-name">{a.name}</span>
            <span className="sb-kit" style={{ background: a.color, color: textOn(a.color) }}>
              {a.short}
            </span>
          </div>
        </div>
        <p className="ft-verdict">
          {winner === -1 ? '双方握手言和' : `${s.teams[winner].name} 获胜`}
        </p>
        <nav className="ft-links" aria-label="赛后报告导航">
          {['概览','走势','事件','射门','战术','评分'].map(section =>
            <button type="button" key={section} onClick={e=>{
              const sheet=e.currentTarget.closest('.ft');
              sheet?.querySelector('[data-section="'+section+'"]')?.scrollIntoView({block:'start'});
            }}>{section}</button>)}
        </nav>
        {best && <div className="ft-potm">
          <span>全场最佳</span>
          <b>{s.teams[best.player.side].name} · {best.player.name}</b>
          <strong>{best.score.toFixed(1)}</strong>
          <small>{[
            best.player.st.goals ? `${best.player.st.goals} 球` : '',
            best.player.st.assists ? `${best.player.st.assists} 助攻` : '',
            best.player.role === 'GK' ? `${best.player.st.saves} 扑救` : `${best.player.st.tackles} 抢断 · ${best.player.st.interceptions} 拦截`,
          ].filter(Boolean).join(' · ')}</small>
        </div>}

        <div className="ft-grid">
          <div>
            <h3 className="sec">进球</h3>
            <Scorers s={s} side={0} replays={replays} openMatchReplay={openMatchReplay} officialMode={officialMode} seekOfficial={seekOfficial} />
          </div>
          <div>
            <h3 className="sec">进球</h3>
            <Scorers s={s} side={1} replays={replays} openMatchReplay={openMatchReplay} officialMode={officialMode} seekOfficial={seekOfficial} />
          </div>
        </div>

        <h3 className="sec">关键数据</h3>
        <div className="ft-stats">
          {rows.map(([label, hv, av]) => (
            <div className="ft-row" key={label}>
              <span>{hv}</span>
              <span className="ft-l">{label}</span>
              <span>{av}</span>
            </div>
          ))}
        </div>

        <h3 className="sec">本场表现</h3>
        <div className="ft-notes">
          {([0, 1] as const).map((side) => (
            <p key={side}>
              <b>{s.teams[side].name} · 均分 {teamRating(side)}</b>{' '}
              {ratings.filter(({ player }) => player.side === side).slice(0, 3).map(({ player, score }) =>
                `${player.name} ${score.toFixed(1)}`,
              ).join(' · ') || '暂无评分'}
            </p>
          ))}
        </div>

        <MatchAnalysis s={s} />

        <h3 className="sec">比赛回放（{replays.length}）</h3>
        {replays.length === 0 ? (
          <p className="ft-none">本场没有录下回放镜头。</p>
        ) : (
          <ul className="ft-replays">
            {replays.map((r) => {
              const team = s.teams[r.side];
              const pl = s.players[r.scorer];
              return (
                <li key={r.id}>
                  <button type="button" className="btn ghost" onClick={() => openMatchReplay(r.id)}>
                    ▶ {fmtMatchMinute(r.clock, r.half)} · {r.kind === 'goal' ? '进球' : '关键镜头'} · {r.kind === 'goal' ? (pl ? shortName(pl.name) : '？') : (r.detail || '')} · {team.short}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <div className="ft-actions">
          <button className="btn ghost" onClick={closeFull}>
            查看球场
          </button>
          <button className="btn ghost" onClick={backToSetup}>
            {careerMatch ? '返回单机生涯' : testMatch || roomMatch ? '返回联赛' : '重选球队'}
          </button>
          {!roomMatch && !careerMatch && (
            <button className="btn primary" onClick={again}>
              再来一场
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
