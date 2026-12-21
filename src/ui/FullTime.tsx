import { useMemo } from 'react';
import { HALF_SEC } from '../engine/consts';
import { possession } from '../engine/engine';
import type { MatchState } from '../engine/types';
import { useGame } from '../game/store';
import { fmtClock } from './format';
import { textOn } from './kit';

function minute(e: { clock: number; half: number }): string {
  const m = Math.floor(e.clock / 60);
  return `${e.half === 2 && m < 45 ? 45 + m : m}′`;
}

function Scorers({ s, side }: { s: MatchState; side: 0 | 1 }) {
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
              {minute(e)}
              {as ? ` · ${as.name} 助攻` : ''} · xG {e.xg.toFixed(2)}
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

  if (!s || !open || !s.done) return null;
  const [h, a] = s.teams;
  const [hs, as] = s.stats;
  const [hp, ap] = [possession(s, 0), possession(s, 1)];
  const winner: -1 | 0 | 1 = hs.goals === as.goals ? -1 : hs.goals > as.goals ? 0 : 1;
  const cards = s.events.filter((e) => e.type === 'card');
  const subs = s.events.filter((e) => e.type === 'sub');
  const injuries = s.events.filter((e) => e.type === 'injury');

  const rows: [string, string, string][] = [
    ['射门（射正）', `${hs.shots}（${hs.onTarget}）`, `${as.shots}（${as.onTarget}）`],
    ['预期进球 xG', hs.xg.toFixed(2), as.xg.toFixed(2)],
    ['控球率', `${Math.round(hp * 100)}%`, `${Math.round(ap * 100)}%`],
    ['传球', String(hs.passes), String(as.passes)],
    [
      '传球成功率',
      hs.passes > 0 ? `${Math.round((hs.passesOk / hs.passes) * 100)}%` : '—',
      as.passes > 0 ? `${Math.round((as.passesOk / as.passes) * 100)}%` : '—',
    ],
    ['角球', String(hs.corners), String(as.corners)],
    ['犯规', String(hs.fouls), String(as.fouls)],
    ['黄牌 / 红牌', `${hs.yellows} / ${hs.reds}`, `${as.yellows} / ${as.reds}`],
  ];

  return (
    <div className="modal">
      <div className="sheet ft" role="dialog" aria-modal="true" aria-label="全场结束">
        <p className="ft-title">
          全场结束 · {fmtClock(Math.min(s.clock, 2 * HALF_SEC))}
          {s.added[1] > 0 ? ` +${s.added[1]}′` : ''}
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

        <div className="ft-grid">
          <div>
            <h3 className="sec">进球</h3>
            <Scorers s={s} side={0} />
          </div>
          <div>
            <h3 className="sec">进球</h3>
            <Scorers s={s} side={1} />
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

        {(cards.length > 0 || subs.length > 0 || injuries.length > 0) && (
          <div className="ft-notes">
            {injuries.map((e) => (
              <p key={e.id}>
                <span className="pcard inj" /> {minute(e)} {e.detail}
              </p>
            ))}
            {cards.map((e) => (
              <p key={e.id}>
                <span className={`pcard ${e.card === 'red' ? 'r' : 'y'}`} /> {minute(e)} {e.detail}
              </p>
            ))}
            {subs.map((e) => (
              <p key={e.id}>
                <span className="pcard sub" /> {minute(e)} {e.detail}
              </p>
            ))}
          </div>
        )}

        <div className="ft-actions">
          <button className="btn ghost" onClick={closeFull}>
            查看球场
          </button>
          <button className="btn ghost" onClick={backToSetup}>
            重选球队
          </button>
          <button className="btn primary" onClick={again}>
            再来一场
          </button>
        </div>
      </div>
    </div>
  );
}
