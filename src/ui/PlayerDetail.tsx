import { useEffect, useMemo, useState } from 'react';
import { rating } from '../engine/engine';
import { DUTY_LABEL, ROLE_LABEL as TACTIC_ROLE_LABEL } from '../engine/roles';
import { TRAIT_HINT, TRAIT_LABEL } from '../engine/traits';
import type { Attributes, MatchState, Player } from '../engine/types';
import { useGame } from '../game/store';
import { radarSourceLabel, ratingColor, ROLE_LABEL, staminaColor } from './format';
import { ATTR_KEYS, ATTR_LABEL } from './labels';
import { posColor, RadarChart } from './RadarChart';

interface StatLine {
  label: string;
  v: string;
}

function statLines(p: Player): StatLine[] {
  const st = p.st;
  const rows: [string, string][] = [
    ['进球', String(st.goals)],
    ['助攻', String(st.assists)],
    ['射门', `${st.shots}（射正 ${st.onTarget}）`],
    ['预期进球 xG', st.xg.toFixed(2)],
    ['关键传球', String(st.keyPasses)],
    ['传球', st.passes > 0 ? `${st.passesOk}/${st.passes}（${Math.round((st.passesOk / st.passes) * 100)}%）` : '0'],
    ['过人', String(st.dribbles)],
    ['抢断', String(st.tackles)],
    ['拦截', String(st.interceptions)],
    ['解围', String(st.clearances)],
    ['扑救', String(st.saves)],
    ['犯规', String(st.fouls)],
    ['被犯规', String(st.fouled)],
    ['黄牌 / 红牌', `${st.yellows} / ${st.reds}`],
    ['触球', String(st.touches)],
  ];
  return rows.map(([label, v]) => ({ label, v }));
}

export function AttrBars({ attr }: { attr: Attributes }) {
  return (
    <div className="attrs">
      {ATTR_KEYS.map((k) => {
        const v = attr[k];
        return (
          <div className="attr" key={k}>
            <span className="attr-l">{ATTR_LABEL[k]}</span>
            <span className="attr-bar">
              <i style={{ width: `${(v / 20) * 100}%`, background: v >= 15 ? '#4ade80' : v >= 10 ? '#58a6ff' : '#94a3b8' }} />
            </span>
            <span className="attr-v">{v}</span>
          </div>
        );
      })}
    </div>
  );
}

function Body({ s, p }: { s: MatchState; p: Player }) {
  const source = useGame((g) => g.source);
  const openGuide = useGame((g) => g.openGuide);
  const [rs, setRs] = useState(0);

  // RadarChart 只在属性变化时重画，窗口尺寸变了就换 key 让它重挂一次
  useEffect(() => {
    const on = (): void => setRs((n) => n + 1);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);

  const profile = useMemo(() => {
    const id = p.meta?.radarId;
    return id ? source?.byId(id) : undefined;
  }, [source, p.meta?.radarId]);

  const axes = useMemo(() => (profile ? profile.axes : null), [profile]);
  const rt = rating(p);
  const team = s.teams[p.side];

  return (
    <div className="detail-body">
      <div className="detail-head">
        <span className="detail-num" style={{ background: team.color, color: team.color === '#ffffff' ? '#10151f' : '#fff' }}>
          {p.number}
        </span>
        <div className="detail-id">
          <h2>{p.name}</h2>
          <p>
            {team.name} · {ROLE_LABEL[p.role]}
            {p.slotRole !== p.role ? `（当前打${ROLE_LABEL[p.slotRole]}）` : ''}
            {p.onPitch && p.tacticRole ? ` · ${TACTIC_ROLE_LABEL[p.tacticRole]}` : ''}
            {p.onPitch && p.duty ? `（${DUTY_LABEL[p.duty]}）` : ''}
            {p.onPitch
              ? p.injury === 'knock'
                ? ' · 轻伤坚持'
                : ' · 场上'
              : p.sentOff
                ? ' · 已罚下'
                : p.injury === 'out'
                  ? ' · 伤退'
                  : p.played
                    ? ' · 已换下'
                    : ' · 替补'}
          </p>
        </div>
      </div>

      {p.traits && p.traits.length > 0 && (
        <div className="trait-row">
          {p.traits.map((t) => (
            <span className="trait-chip" key={t} title={TRAIT_HINT[t]}>
              {TRAIT_LABEL[t]}
            </span>
          ))}
        </div>
      )}

      <div className="detail-kpi">
        <div className="kpi">
          <span className="kpi-l">评分</span>
          <b style={{ color: ratingColor(rt) }}>{rt.toFixed(1)}</b>
        </div>
        <div className="kpi">
          <span className="kpi-l">体能</span>
          <b style={{ color: staminaColor(p.stamina) }}>{Math.round(p.stamina * 100)}%</b>
        </div>
        <div className="kpi">
          <span className="kpi-l">出场时间</span>
          <b>{Math.max(0, Math.min(s.clock, s.halfEndClock) / 60).toFixed(0)}′</b>
        </div>
      </div>
      <div className="stam-bar">
        <i style={{ width: `${Math.max(2, p.stamina * 100)}%`, background: staminaColor(p.stamina) }} />
      </div>

      <h3 className="sec">
        能力
        <small>{profile ? `五维图 · ${radarSourceLabel(profile.source)}` : '五维图'}</small>
      </h3>
      {axes && axes.length >= 3 ? (
        <div className="radar-box">
          <RadarChart key={`${p.id}-${rs}`} axes={axes} color={posColor(profile?.pos)} size={300} />
        </div>
      ) : (
        <p className="note">这名球员没有五维数据，下面只显示引擎属性。</p>
      )}

      <h3 className="sec">
        引擎属性
        <small>1–20{profile ? ' · 部分由雷达/统计换算' : ''}</small>
        <button className="guide-inline-btn" onClick={openGuide}>
          属性说明
        </button>
      </h3>
      <AttrBars attr={p.attr} />

      <h3 className="sec">本场数据</h3>
      <div className="dstats">
        {statLines(p).map((r) => (
          <div className="dstat" key={r.label}>
            <span>{r.label}</span>
            <b>{r.v}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 球员详情弹层：点「详情」或球场上的球员时打开 */
export function PlayerDetail() {
  const s = useGame((g) => g.match);
  const id = useGame((g) => g.detailId);
  const close = useGame((g) => g.closeDetail);
  const guideOpen = useGame((g) => g.guideOpen);
  // 订阅 frame：比赛运行时刷新弹层内的实时数据（评分/体能/本场统计）
  useGame((g) => g.frame);

  useEffect(() => {
    if (id < 0 || guideOpen) return;
    const on = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [id, close, guideOpen]);

  if (!s || id < 0) return null;
  const p = s.players[id];
  if (!p) return null;

  return (
    <div className="modal" onClick={close}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${p.name} 详情`}>
        <button className="sheet-x" onClick={close} aria-label="关闭">
          ✕
        </button>
        <Body s={s} p={p} />
      </div>
    </div>
  );
}
