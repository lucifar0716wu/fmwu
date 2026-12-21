import { useMemo } from 'react';
import { DUTY_LABEL, ROLE_LABEL as TACTIC_ROLE_LABEL } from '../engine/roles';
import { TRAIT_HINT, TRAIT_LABEL } from '../engine/traits';
import type { PlayerDef, Team } from '../engine/types';
import { useGame } from '../game/store';
import { radarSourceLabel, ROLE_LABEL } from './format';
import { textOn } from './kit';
import { ATTR_LABEL, ATTR_KEYS } from './labels';
import { AttrBars } from './PlayerDetail';
import { posColor, RadarChart } from './RadarChart';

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
  const source = useGame((g) => g.source);
  const openGuide = useGame((g) => g.openGuide);
  const profile = useMemo(() => {
    const id = player.meta?.radarId;
    return id ? source?.byId(id) : undefined;
  }, [source, player.meta?.radarId]);
  const axes = profile?.axes ?? null;
  const p = player;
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
            <div className="detail-id">
              <h2>{p.name}</h2>
              <p>
                {team.name} · {ROLE_LABEL[p.slotRole ?? p.role]}
                {isStarter && p.tacticRole ? ` · ${TACTIC_ROLE_LABEL[p.tacticRole]}` : ''}
                {isStarter && p.duty ? `（${DUTY_LABEL[p.duty]}）` : ''}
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

          <h3 className="sec">
            能力
            <small>{profile ? `五维图 · ${radarSourceLabel(profile.source)}` : '五维图'}</small>
          </h3>
          {axes && axes.length >= 3 ? (
            <div className="radar-box">
              <RadarChart axes={axes} color={posColor(profile?.pos)} size={300} />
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
          <p className="note">
            {ATTR_KEYS.length} 项属性：{ATTR_KEYS.map((k) => ATTR_LABEL[k]).join('、')}
          </p>
        </div>
      </div>
    </div>
  );
}
