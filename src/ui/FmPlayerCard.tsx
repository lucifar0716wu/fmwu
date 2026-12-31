import type { CSSProperties, ReactNode } from 'react';
import type { RadarProfile } from '../data/radar';
import { marketValue } from '../data/market';
import { useGame } from '../game/store';
import { toAttributes } from '../data/sofascore';
import { ATTR_KEYS, ATTR_LABEL } from './labels';
import { RadarPortrait } from './PlayerEvidence';
import { bestPosition } from './playerRating';

type AttrKey = (typeof ATTR_KEYS)[number];

const FM_GROUPS: Array<{ title: string; keys: AttrKey[] }> = [
  { title: '技术', keys: ['passing', 'finishing', 'dribbling', 'firstTouch', 'crossing', 'defending', 'keeping'] },
  { title: '精神', keys: ['offBall', 'composure', 'vision', 'workRate', 'anticipation'] },
  { title: '身体', keys: ['pace', 'stamina', 'strength', 'aerial'] },
];

const SOURCE_LABEL: Record<string, string> = {
  'fc27-icon': 'FC27 传奇',
  'fc27-hero': 'FC27 英雄',
  'league-estimate': '联赛估算',
  'attr+rating': '现役球员',
  official: '官方名单',
  data_driven: '数据驱动',
  fictional: '虚构',
};

function attrColor(v: number): string {
  if (v >= 17) return '#7df0b0';
  if (v >= 14) return '#b4e36a';
  if (v >= 11) return '#70b9ff';
  if (v >= 8) return '#c2ccda';
  return '#7b8798';
}

export function FmPlayerCard({
  profile, onClose, displayTeam, roleLine, traits, extra, accent, number,
}: {
  profile: RadarProfile;
  onClose: () => void;
  displayTeam?: string;
  roleLine?: string;
  traits?: ReactNode;
  extra?: ReactNode;
  accent?: string;
  number?: number;
}) {
  const market = useGame((g) => g.market);
  const value = market?.get(profile.id)?.marketValueEur;
  const attrs = toAttributes(profile);
  const total = ATTR_KEYS.reduce((sum, key) => sum + attrs[key], 0);
  const best = bestPosition(attrs);
  return (
    <div className="fm-profile-overlay" role="dialog" aria-modal="true" aria-label={`${profile.name} 球员详细数据`} onClick={onClose}>
      <div className="fm-profile-card" style={{ '--fm-accent': accent || '#f0c35a' } as CSSProperties} onClick={(e) => e.stopPropagation()}>
        <button type="button" className="fm-profile-close" onClick={onClose} aria-label="关闭">×</button>
        <div className="fm-profile-top">
          <div className="fm-profile-photo">
            <RadarPortrait player={profile} />
            <span className="fm-profile-pos">{profile.pos}</span>
          </div>
          <div className="fm-profile-id">
            <span className="fm-profile-kicker">PLAYER PROFILE · {SOURCE_LABEL[profile.source] || profile.source}</span>
            <h2>{profile.name}</h2>
            <p>{displayTeam || profile.team}{roleLine ? ` · ${roleLine}` : ''}</p>
            <div className="fm-profile-tags">
              {profile.league && <span>{profile.league}</span>}
              {number != null && <span>#{number}</span>}
              <span>最佳位置 · {best.label}</span>
            </div>
          </div>
          <div className="fm-profile-overall">
            <span>综合能力</span>
            <b>{total}</b>
            <em>CA</em>
          </div>
        </div>

        <div className="fm-profile-kpis">
          <div><span>身价</span><b>{value ? marketValue(value) : '—'}</b></div>
          <div><span>出场</span><b>{profile.apps ?? '—'}</b></div>
          <div><span>场均评分</span><b>{profile.rating != null ? profile.rating.toFixed(2) : '—'}</b></div>
          <div><span>最佳位置</span><b>{best.label}</b></div>
        </div>

        {traits}

        <div className="fm-profile-attrs">
          {FM_GROUPS.map((group) => (
            <section key={group.title} className="fm-profile-group">
              <h3>{group.title}</h3>
              {group.keys.map((key) => {
                const v = attrs[key];
                return (
                  <div key={key} className="fm-attr-row">
                    <span>{ATTR_LABEL[key]}</span>
                    <div className="fm-attr-bar"><i style={{ width: `${Math.max(0, Math.min(100, v / 20 * 100))}%`, background: attrColor(v) }} /></div>
                    <b style={{ color: attrColor(v) }}>{v}</b>
                  </div>
                );
              })}
            </section>
          ))}
        </div>

        {extra && <div className="fm-profile-extra">{extra}</div>}
        <div className="fm-profile-foot">综合能力为 {ATTR_KEYS.length} 项属性之和；数据来自游戏内球员档案。</div>
      </div>
    </div>
  );
}
