import { useState } from 'react';
import type { Side } from '../engine/types';
import { FORMATION_NAMES } from '../engine/engine';
import { useGame } from '../game/store';
import { ROLE_LABEL } from './format';
import { textOn } from './kit';
import { LineupBoard } from './LineupEditor';

/** 流程第二步：阵型和首发编辑。没有独立的「首发」按钮，进入本页即可调。 */
export function PreMatchPrep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const preview = useGame((g) => g.preview);
  const preFormation = useGame((g) => g.preFormation);
  const preDualFormation = useGame((g) => g.preDualFormation);
  const [side, setSide] = useState<Side>(0);
  const [msg, setMsg] = useState('');

  if (!preview) return null;
  const team = preview.teams[side];

  return (
    <div className="prep">
      <div className="prep-sides" role="tablist" aria-label="选择要调整的球队">
        {([0, 1] as Side[]).map((sd) => {
          const t = preview.teams[sd];
          return (
            <button
              key={sd}
              role="tab"
              aria-selected={side === sd}
              className={`prep-tab ${side === sd ? 'on' : ''}`}
              onClick={() => {
                setSide(sd);
                setMsg('');
              }}
            >
              <span className="prep-side-tag">{sd === 0 ? '主队' : '客队'}</span>
              <span className="chip" style={{ background: t.color, color: textOn(t.color) }}>
                {t.short}
              </span>
              <span className="prep-team-name">{t.name}</span>
              <span className="prep-formation-tag">{t.formation}</span>
            </button>
          );
        })}
      </div>

      <section className="prep-card">
        <div className="prep-head">
          <div>
            <h2>{team.name}</h2>
            <p className="note">先在这里确认阵型，再调整首发、替补和位置角色。</p>
          </div>
        </div>

        <h3 className="sec">阵型</h3>
        <div className="forms">
          {FORMATION_NAMES.map((name) => (
            <button
              key={name}
              className={`form ${team.formation === name ? 'on' : ''}`}
              onClick={() => {
                if (name === team.formation) return;
                setMsg(preFormation(side, name) ? `已改为 ${name}，本队首发重新排位` : '换阵型失败');
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <p className="note prep-note">换阵型会保留这 18 人，按新阵型重排首发、替补、位置角色和负责区域。</p>

        <h3 className="sec">无球阵型（FM26 双阵型）</h3>
        <div className="forms">
          <button
            className={`form ${!team.formationOff ? 'on' : ''}`}
            onClick={() => {
              preDualFormation(side, '');
              setMsg('无球沿用持球阵型');
            }}
          >
            同持球
          </button>
          {FORMATION_NAMES.map((name) => (
            <button
              key={name}
              className={`form ${team.formationOff === name ? 'on' : ''}`}
              onClick={() => {
                preDualFormation(side, name);
                setMsg(`无球阵型设为 ${name}`);
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <p className="note prep-note">设置后，比赛里丢球会自动切到无球站位，夺回球权切回持球站位。</p>
        {msg && <p className="pre-msg">{msg}</p>}

        <LineupBoard key={`${side}-${team.formation}-${team.formationOff || ''}`} side={side} />
      </section>

      <div className="prep-actions">
        <button className="btn ghost" onClick={onBack}>
          上一步：选队
        </button>
        <button className="btn primary" onClick={onNext}>
          下一步：确认开赛
        </button>
      </div>
    </div>
  );
}

/** 流程第三步：最后确认并开球。 */
export function PreMatchReady({ onBack }: { onBack: () => void }) {
  const preview = useGame((g) => g.preview);
  const kickoff = useGame((g) => g.kickoff);

  if (!preview) return null;

  return (
    <div className="ready">
      <div className="ready-head">
        <h2>确认开赛</h2>
        <p className="note">确认双方阵型和首发后开球；如需修改，返回上一步。</p>
      </div>

      <div className="ready-grid">
        {preview.teams.map((t, sd) => (
          <section className="ready-card" key={sd}>
            <div className="ready-team">
              <span className="chip" style={{ background: t.color, color: textOn(t.color) }}>
                {t.short}
              </span>
              <h3>{t.name}</h3>
              <span className="ready-formation">{t.formation}</span>
            </div>
            <p className="ready-meta">首发 11 人 · 替补 {t.subs.length} 人</p>
            <ol className="ready-list">
              {t.players.map((p, i) => (
                <li key={`${sd}-${i}-${p.name}`}>
                  <span className="ready-num">{p.number}</span>
                  <span className="ready-name">{p.name}</span>
                  <em>{ROLE_LABEL[p.slotRole ?? p.role]}</em>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>

      {preview.warnings.length > 0 && (
        <ul className="prep-warnings">
          {preview.warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}

      <div className="prep-actions">
        <button className="btn ghost" onClick={onBack}>
          上一步：阵型与首发
        </button>
        <button className="btn primary big" onClick={kickoff}>
          开球
        </button>
      </div>
    </div>
  );
}
