import type { RadarProfile } from '../data/radar';
import { FmPlayerCard } from './FmPlayerCard';

/** 卡包/阵容等场景的球员详细数据弹窗。 */
export function RadarPlayerDetail({ player, onClose }: { player: RadarProfile; onClose: () => void }) {
  return <FmPlayerCard profile={player} onClose={onClose} />;
}
