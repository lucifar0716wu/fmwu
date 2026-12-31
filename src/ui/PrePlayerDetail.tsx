import { PlayerEvidence } from './PlayerEvidence';
import { RoleFit } from './RoleFit';
import { DUTY_LABEL, ROLE_LABEL as TACTIC_ROLE_LABEL } from '../engine/roles';
import { TRAIT_HINT, TRAIT_LABEL } from '../engine/traits';
import type { PlayerDef, Team } from '../engine/types';
import { useGame } from '../game/store';
import { ROLE_LABEL } from './format';
import { FmPlayerCard } from './FmPlayerCard';

/** 8 队联赛里的球员详细数据：FM 风格球员卡 + 角色适配/属性证据。 */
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
  const radarId = player.meta?.radarId;
  const profile = radarId ? (source?.byId(radarId) ?? source?.legends?.byId(radarId)) : undefined;
  if (!profile) return null;
  const isStarter = team.players.includes(player);
  const roleLine = `${ROLE_LABEL[player.slotRole ?? player.role]}${isStarter && player.tacticRole ? ` · ${TACTIC_ROLE_LABEL[player.tacticRole]}` : ''}${isStarter && player.duty ? `（${DUTY_LABEL[player.duty]}）` : ''}`;

  return (
    <FmPlayerCard
      profile={profile}
      onClose={onClose}
      displayTeam={team.name}
      roleLine={roleLine}
      accent={team.color}
      number={player.number}
      traits={player.traits && player.traits.length > 0 ? (
        <div className="trait-row fm-profile-traits">
          {player.traits.map((t) => (
            <span className="trait-chip" key={t} title={TRAIT_HINT[t]}>{TRAIT_LABEL[t]}</span>
          ))}
        </div>
      ) : undefined}
      extra={(
        <>
          <RoleFit player={player} active={isStarter} />
          <PlayerEvidence player={player} />
        </>
      )}
    />
  );
}
