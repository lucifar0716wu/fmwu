import type { RadarProfile } from '../data/radar';
import { marketValue } from '../data/market';
import { toAttributes } from '../data/sofascore';
import { useGame } from '../game/store';
import { ATTR_KEYS, ATTR_LABEL } from './labels';
import { RadarPortrait } from './PlayerEvidence';

const SOURCE_LABEL: Record<string, string> = {
  'fc27-icon': 'FC27 传奇',
  'fc27-hero': 'FC27 英雄',
  'league-estimate': '联赛估算',
  official: '官方名单',
  data_driven: '数据驱动',
  fictional: '虚构',
};

export function RadarPlayerDetail({ player, onClose }: { player: RadarProfile; onClose: () => void }) {
  const market = useGame((g) => g.market);
  const value = market?.get(player.id)?.marketValueEur;
  const attrs = toAttributes(player);
  const total = ATTR_KEYS.reduce((sum, key) => sum + attrs[key], 0);
  return (
    <div className="pack-detail-overlay" role="dialog" aria-modal="true" aria-label={`${player.name} 详细数据`} onClick={onClose}>
      <div className="pack-detail-modal" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="pack-detail-close" onClick={onClose} aria-label="关闭">×</button>
        <div className="pack-detail-head">
          <RadarPortrait player={player} />
          <div>
            <h2>{player.name}</h2>
            <p>{player.team} · {player.pos} · {SOURCE_LABEL[player.source] || player.source}</p>
            {(player.apps != null || player.rating != null) && (
              <p>{player.apps != null ? `出场 ${player.apps}` : ''}{player.rating != null ? ` · 场均评分 ${player.rating.toFixed(2)}` : ''}</p>
            )}
            <p className="pack-detail-total">总能力 <b>{total}</b>{value ? <span> · 身价 {marketValue(value)}</span> : null}</p>
          </div>
        </div>
        <div className="pack-detail-attrs">
          {ATTR_KEYS.map((key) => (
            <div key={key} className="pack-detail-attr">
              <span>{ATTR_LABEL[key]}</span>
              <b>{attrs[key]}</b>
              <i><em style={{ width: `${Math.max(0, Math.min(100, attrs[key] / 20 * 100))}%` }} /></i>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
