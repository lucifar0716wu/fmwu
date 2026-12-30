import { PlayerActivity } from './PlayerActivity';
import { PlayerPortrait } from './PlayerEvidence';
import { PlayerEvidence } from './PlayerEvidence';
import { RoleFit } from './RoleFit';
import { useEffect } from 'react';
import { rating } from '../engine/engine';
import { DUTY_LABEL, ROLE_LABEL as TACTIC_ROLE_LABEL } from '../engine/roles';
import { TRAIT_HINT, TRAIT_LABEL } from '../engine/traits';
import type { Attributes, MatchState, Player } from '../engine/types';
import { useGame } from '../game/store';
import { ratingColor, ROLE_LABEL, staminaColor } from './format';
import { ATTR_KEYS, ATTR_LABEL } from './labels';
import { abilityStars, bestPosition, starString } from './playerRating';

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
    ['平均传球距离', st.passes > 0 ? `${(st.passMetres / st.passes).toFixed(1)} 米` : '—'],
    ['推进传球（前进20米+）', String(st.progressivePasses)],
    ['过人', String(st.dribbles)],
    ['抢断', String(st.tackles)],
    ['线路拦截', String(st.interceptions)],
    ['落点争抢成功', String(st.receptionDuelsWon)],
    ['回收误传', String(st.recoveries)],
    ['在场进失球', `${st.goalsFor} / ${st.conceded}`],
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
  const openGuide = useGame((g) => g.openGuide);
  const market = useGame((g) => g.market);
  const marketEntry = p.meta?.radarId ? market?.get(p.meta.radarId) : undefined;
  const rt = s.done ? p.st.rating : p.played ? rating(p) : 0;
  const stars = abilityStars(p.attr, p.role);
  const best = bestPosition(p.attr);
  const team = s.teams[p.side];

  return (
    <div className="detail-body">
      <div className="detail-head">
        <span className="detail-num" style={{ background: team.color, color: team.color === '#ffffff' ? '#10151f' : '#fff' }}>
          {p.number}
        </span>
        <PlayerPortrait player={p} />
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
          <p className="best-position" title={`能力适配 ${best.score.toFixed(1)} / 20`}>
            最佳位置：{best.label}
          </p>
          {marketEntry?.overall != null && (
            <p className="best-position" title="联赛选人/排序使用的总评">
              总评：{marketEntry.overall}{marketEntry.overallSource === 'estimate' ? ' *' : ''}
              <span className="dim">（{marketEntry.overallSource === 'estimate' ? '未匹配 FC27，按现有属性估算' : 'FC27 基础卡'}）</span>
            </p>
          )}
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
          <b style={{ color: ratingColor(rt) }}>{rt ? rt.toFixed(1) : '—'}</b>
        </div>
        <div className="kpi">
          <span className="kpi-l">体能</span>
          <b style={{ color: staminaColor(p.stamina) }}>{Math.round(p.stamina * 100)}%</b>
        </div>
        <div className="kpi">
          <span className="kpi-l">出场时间</span>
          <b>{Math.round(p.st.seconds / 60)}′</b>
        </div>
      </div>
      <div className="stam-bar">
        <i style={{ width: `${Math.max(2, p.stamina * 100)}%`, background: staminaColor(p.stamina) }} />
      </div>

      {p.played&&<details key={p.id} className="player-activity-detail">
        <summary>活动区域与平均站位</summary>
        <PlayerActivity player={p} s={s}/>
      </details>}
      <RoleFit player={p} active={p.onPitch} />
      <PlayerEvidence player={p} />
      <h3 className="sec">
        综合评分
        <small>基于 {ATTR_KEYS.length} 项能力 · 按位置加权</small>
      </h3>
      <div className="ability-rating">
        <span className="ability-stars" title={`${stars.toFixed(1)} / 5.0`}>{starString(stars)}</span>
        <b className="ability-score">{stars.toFixed(1)}</b>
        <span className="ability-max">/ 5.0</span>
      </div>

      <h3 className="sec">
        引擎属性
        <small>1–20</small>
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
