import { PlayerEvidence, PlayerPortrait } from './PlayerEvidence';
import { RoleFit } from './RoleFit';
import { DUTY_LABEL, ROLE_LABEL as TACTIC_ROLE_LABEL } from '../engine/roles';
import { TRAIT_HINT, TRAIT_LABEL } from '../engine/traits';
import type { PlayerDef, Team } from '../engine/types';
import { useGame } from '../game/store';
import { ROLE_LABEL } from './format';
import { textOn } from './kit';
import { ATTR_LABEL, ATTR_KEYS } from './labels';
import { AttrBars } from './PlayerDetail';
import { abilityStars, bestPosition, starString } from './playerRating';

/** 赛前阵容页的球员属性弹层（没有本场统计，只展示能力、特质和角色） */
export function PrePlayerDetail({
  team,
  player,
  onClose,
}: {
  team: Team;
  player: PlayerDef;
  onClose: () => void;
}) {
  const openGuide = useGame((g) => g.openGuide);
  const market = useGame((g) => g.market);
  const p = player;
  const marketEntry = p.meta?.radarId ? market?.get(p.meta.radarId) : undefined;
  const stars = abilityStars(p.attr, p.role);
  const best = bestPosition(p.attr);
  const isStarter = team.players.includes(p);

  return (
    <div className="modal" style={{ zIndex: 70 }} onClick={onClose}>
      <div
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`${p.name} 属性`}
      >
        <button className="sheet-x" onClick={onClose} aria-label="关闭">
          ✕
        </button>
        <div className="detail-body">
          <div className="detail-head">
            <span className="detail-num" style={{ background: team.color, color: textOn(team.color) }}>
              {p.number}
            </span>
            <PlayerPortrait player={p} />
            <div className="detail-id">
              <h2>{p.name}</h2>
              <p>
                {team.name} · {ROLE_LABEL[p.slotRole ?? p.role]}
                {isStarter && p.tacticRole ? ` · ${TACTIC_ROLE_LABEL[p.tacticRole]}` : ''}
                {isStarter && p.duty ? `（${DUTY_LABEL[p.duty]}）` : ''}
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

          <RoleFit player={p} active={isStarter} />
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
          <p className="note">
            {ATTR_KEYS.length} 项属性：{ATTR_KEYS.map((k) => ATTR_LABEL[k]).join('、')}
          </p>
        </div>
      </div>
    </div>
  );
}
