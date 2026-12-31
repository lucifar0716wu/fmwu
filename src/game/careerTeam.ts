/** 把生涯存档的球队/阵容转成引擎可用的 Team。 */
import type { RadarProfile } from '../data/radar';
import { toAttributes, posToRole } from '../data/sofascore';
import { FORMATIONS } from '../engine/engine';
import { ROLE_GROUP_INFO } from '../engine/roles';
import { roleGroupForZone } from '../engine/lineupGroups';
import { zoneCenter } from '../engine/zones';
import { lineupStrength } from '../engine/roleFit';
import { deriveTraits } from '../engine/traits';
import type { Duty, PlayerDef, Role, Team, TacticRoleId } from '../engine/types';
import type { CareerSave } from './career';
import { trainedAttributes } from './career';

const COLORS = ['#c94c4c', '#2f6fd6', '#3fb950', '#d29922', '#8b5cf6', '#0ea5e9', '#f97316', '#14b8a6', '#e11d48', '#65d6a4', '#94a3b8', '#f4c95d'];
const FALLBACK_FORMATIONS = ['4-3-3', '4-2-3-1', '4-4-2', '3-5-2', '4-1-4-1', '3-4-3'];

export function clubColor(club: string, clubs: string[]): string {
  const i = clubs.indexOf(club);
  return COLORS[Math.max(0, i) % COLORS.length];
}

export function clubShort(club: string): string {
  const words = club.replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/);
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  const skip = new Set(['FC', 'CF', 'AC', 'AS', 'SS', 'RC', 'OGC', 'TSG', 'VfB', 'VfL', 'Club', 'de', 'del']);
  const main = words.filter((w) => !skip.has(w));
  return (main.length ? main[0] : words[0]).slice(0, 3).toUpperCase();
}

function buildTeamFromSquad(
  opts: {
    name: string; short: string; color: string; formation: string; formationOff?: string;
    starters: string[]; bench: string[];
    roles?: Array<{ role: TacticRoleId; duty: Duty }>;
    zones?: Array<{ col: number; row: number } | null>;
    offStarters?: string[]; offRoles?: Array<{ role: TacticRoleId; duty: Duty }>;
    offZones?: Array<{ col: number; row: number } | null>;
  },
  byId: Map<string, RadarProfile>,
  deltas?: Record<string, Partial<import('../engine/types').Attributes>>,
): Team | null {
  const formation = FORMATIONS[opts.formation] ? opts.formation : '4-3-3';
  const slots = FORMATIONS[formation];
  if (opts.starters.length < 11 || opts.starters.length !== slots.length) return null;
  const players: PlayerDef[] = slots.map((slot, i) => {
    const p = byId.get(opts.starters[i]);
    if (!p) return null as unknown as PlayerDef;
    const attr = trainedAttributes(p, deltas?.[p.id]);
    const role = posToRole(p.pos);
    const z = opts.zones?.[i];
    const group = roleGroupForZone(slot.role, slot.group, z);
    const info = ROLE_GROUP_INFO[group];
    const saved = opts.roles?.[i];
    const tacticRole = saved?.role && info.roles.includes(saved.role) ? saved.role : info.defaultRole;
    const duty = saved?.duty && info.duties.includes(saved.duty) ? saved.duty : info.defaultDuty;
    const [u, w] = z ? zoneCenter(z.col, z.row) : [slot.u, slot.w];
    return {
      name: p.name, number: i + 1, role, slotRole: slot.role, roleGroup: group, tacticRole, duty,
      attr, slotU: u, slotW: w, homeU: slot.u, homeW: slot.w,
      traits: deriveTraits(attr, role), meta: { radarId: p.id, source: p.source },
    };
  });
  if (players.some((p) => !p || !p.name)) return null;
  const starterSet = new Set(opts.starters);
  const benchCol: Record<Role, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
  const subGroup: Record<Role, 'GK' | 'FB' | 'CM' | 'ST'> = { GK: 'GK', DEF: 'FB', MID: 'CM', FWD: 'ST' };
  const subs: PlayerDef[] = opts.bench.slice(0, 7).map((id, i) => {
    const p = byId.get(id)!;
    const attr = trainedAttributes(p, deltas?.[p.id]);
    const role = posToRole(p.pos);
    const [u, w] = zoneCenter(benchCol[role], 2);
    const g = subGroup[role];
    const info = ROLE_GROUP_INFO[g];
    return {
      name: p.name, number: 12 + i, role, attr,
      slotRole: role, roleGroup: g, tacticRole: info.defaultRole, duty: info.defaultDuty,
      slotU: u, slotW: w, homeU: u, homeW: w,
      traits: deriveTraits(attr, role), meta: { radarId: p.id, source: p.source },
    };
  });
  return {
    name: opts.name, short: opts.short, color: opts.color, color2: '#ffffff',
    formation, formationOff: opts.formationOff,
    strength: lineupStrength(players), players, subs, reserves: [],
  };
}

/** 用户球队：使用存档里的自定义首发、战术设定和训练增量。 */
export function buildCareerUserTeam(save: CareerSave, byId: Map<string, RadarProfile>): Team | null {
  const starters = save.lineup.starters.filter((id) => save.squad.includes(id) && byId.has(id));
  const bench = save.squad.filter((id) => !starters.includes(id) && byId.has(id));
  return buildTeamFromSquad({
    name: save.teamKey, short: clubShort(save.teamKey), color: clubColor(save.teamKey, save.clubs),
    formation: save.formation, formationOff: save.formationOff || undefined,
    starters, bench, roles: save.lineup.roles, zones: save.lineup.zones,
    offStarters: save.lineup.offStarters?.length ? save.lineup.offStarters : starters,
    offRoles: save.lineup.offRoles, offZones: save.lineup.offZones,
  }, byId, save.attrDeltas);
}

/** AI 球队：按能力挑最强 11 人，阵型由固定种子从常见阵型里选。 */
export function buildCareerAiTeam(club: string, save: CareerSave, byId: Map<string, RadarProfile>, seed: number): Team | null {
  const pool = [...byId.values()]
    .filter((p) => p.team === club && p.source !== 'league-estimate')
    .sort((a, b) => abilityFor(b, save.attrDeltas) - abilityFor(a, save.attrDeltas));
  if (pool.length < 11) return null;
  const formation = FALLBACK_FORMATIONS[seed % FALLBACK_FORMATIONS.length];
  const slots = FORMATIONS[formation];
  const used = new Set<string>();
  const starters = slots.map((slot) => {
    const needRole = slot.role;
    let p = pool.find((q) => !used.has(q.id) && posToRole(q.pos) === needRole);
    if (!p) p = pool.find((q) => !used.has(q.id));
    if (p) used.add(p.id);
    return p?.id ?? '';
  });
  const bench = pool.filter((p) => !used.has(p.id)).map((p) => p.id);
  const roles = slots.map((slot) => {
    const info = ROLE_GROUP_INFO[slot.group];
    return { role: info.defaultRole, duty: info.defaultDuty };
  });
  return buildTeamFromSquad({
    name: club, short: clubShort(club), color: clubColor(club, save.clubs),
    formation, starters, bench, roles, zones: slots.map(() => null),
  }, byId, save.attrDeltas);
}

function abilityFor(p: RadarProfile, deltas?: Record<string, Partial<import('../engine/types').Attributes>>): number {
  const a = trainedAttributes(p, deltas?.[p.id]);
  return (Object.keys(a) as Array<keyof typeof a>).reduce((s, k) => s + a[k], 0);
}
