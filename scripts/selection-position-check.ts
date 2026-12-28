import { buildSquad, toAttributes } from '../src/data/sofascore';
import type { RadarProfile } from '../src/data/radar';

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const profiles: RadarProfile[] = [];
const add = (id: string, pos: RadarProfile['pos'], value = 52, selectionPos?: RadarProfile['pos']) => {
  profiles.push({
    id,
    name: id,
    pos,
    selectionPos,
    selectionPosSource: selectionPos ? 'test fixture' : undefined,
    team: 'Test FC',
    league: 'EPL',
    axes: pos === 'G'
      ? [{ key: 'saves', label: 'Saves', value }, { key: 'aerial', label: 'Aerial', value }, { key: 'anticipation', label: 'Anticipation', value }, { key: 'ball_distribution', label: 'Distribution', value }, { key: 'tactical', label: 'Tactical', value }]
      : [{ key: 'attacking', label: 'Attacking', value }, { key: 'creativity', label: 'Creativity', value }, { key: 'defending', label: 'Defending', value }, { key: 'tactical', label: 'Tactical', value }, { key: 'technical', label: 'Technical', value }],
    source: 'test',
  });
};
add('keeper', 'G');
for (let i = 0; i < 4; i++) add(`defender-${i}`, 'D');
for (let i = 0; i < 4; i++) add(`midfielder-${i}`, 'M');
add('official-forward-from-midfield', 'M', 98, 'F');
for (let i = 0; i < 5; i++) add(`forward-${i}`, 'F');

const { team, warnings } = buildSquad(profiles, { name: 'Test FC', short: 'T', color: '#000', color2: '#fff', formation: '4-3-3' });
const hybrid = team.players.find((player) => player.meta?.radarId === 'official-forward-from-midfield');
assert(!!hybrid && hybrid.role === 'FWD', 'official selection position must make the player eligible for a forward slot');
assert(hybrid.attr.pace === toAttributes(profiles.find((player) => player.id === 'official-forward-from-midfield')!).pace, 'physical/skill mapping must continue to use the original source position');
assert(!warnings.some((warning) => warning.includes('位置无人')), 'position overlays must not create formation gaps');

const fallback = buildSquad(profiles.filter((player) => player.id !== 'official-forward-from-midfield'), {
  name: 'Fallback FC', short: 'F', color: '#000', color2: '#fff', formation: '4-3-3',
});
assert(fallback.team.players.filter((player) => player.role === 'FWD').length === 3, 'squad builder must retain all forward slots with regular source positions');
console.log('selection position checks: 4, source attributes retained, no formation position gaps');
