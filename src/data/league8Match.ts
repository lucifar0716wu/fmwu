/** 8 队联赛：用 DB 里的已选球员/首发/阵型构造一场比赛用的引擎球队。 */
import type { RadarProfile } from './radar';
import { buildSquad, toAttributes, posToRole } from './sofascore';
import { FORMATION_NAMES, FORMATIONS } from '../engine/engine';
import { defaultRoleFieldsForLine, ROLE_GROUP_INFO } from '../engine/roles';
import { zoneCenter } from '../engine/zones';
import { roleGroupForZone } from '../engine/lineupGroups';
import { lineupStrength } from '../engine/roleFit';
import { deriveTraits } from '../engine/traits';
import type { Duty, PlayerDef, Role, Team, TacticRoleId } from '../engine/types';
import { ATTR_KEYS } from '../ui/labels';

export type LeagueTeamForMatch = {
  id: string;
  name: string;
  short: string;
  color: string;
  color2: string;
  formation: string;
  formationOff: string;
  aiTactics: boolean;
  aiSubs: boolean;
  tactics: Record<string, number>;
  lineup: {
    starters?: string[];
    roles?: Array<{ role: string; duty: string }>;
    zones?: Array<{ col: number; row: number } | null>;
    offStarters?: string[];
    offZones?: Array<{ col: number; row: number } | null>;
    offRoles?: Array<{ role: string; duty: string }>;
  };
  picks: Array<{ playerId: string; priceEur: number }>;
};

export function leagueOffSetupOf(team: LeagueTeamForMatch) {
  if (!team.formationOff || !team.lineup.offStarters?.length) return undefined;
  return {
    starters: team.lineup.offStarters,
    zones: team.lineup.offZones ?? [],
    roles: (team.lineup.offRoles ?? []) as Array<{ role: TacticRoleId; duty: Duty }>,
  };
}

function abilityOfProfile(p: RadarProfile): number {
  return ATTR_KEYS.reduce((s, k) => s + toAttributes(p)[k], 0);
}

export function buildLeagueMatchTeam(team: LeagueTeamForMatch, pickedProfiles: RadarProfile[]): Team | null {
  if (pickedProfiles.length < 11) return null;
  const formation = FORMATION_NAMES.includes(team.formation) ? team.formation : '4-3-3';
  const slots = FORMATIONS[formation];
  const byId = new Map(pickedProfiles.map((p) => [p.id, p]));
  const starterIds = (team.lineup.starters ?? []).filter(Boolean);
  const validLineup = starterIds.length === slots.length && new Set(starterIds).size === starterIds.length &&
    starterIds.every((id) => byId.has(id));
  if (!validLineup) {
    const fallback = buildSquad(pickedProfiles, {
      name: team.name, short: team.short, color: team.color, color2: team.color2, formation,
    });
    return fallback.team;
  }
  const players: PlayerDef[] = slots.map((slot, i) => {
    const p = byId.get(starterIds[i])!;
    const attr = toAttributes(p);
    const role = posToRole(p.pos);
    const z = team.lineup.zones?.[i];
    const group = roleGroupForZone(slot.role, slot.group, z);
    const info = ROLE_GROUP_INFO[group];
    const saved = team.lineup.roles?.[i];
    const tacticRole = saved?.role && info.roles.includes(saved.role as TacticRoleId)
      ? saved.role as TacticRoleId : info.defaultRole;
    const duty = saved?.duty && info.duties.includes(saved.duty as Duty)
      ? saved.duty as Duty : info.defaultDuty;
    const [u, w] = z ? zoneCenter(z.col, z.row) : [slot.u, slot.w];
    return {
      name: p.name, number: i + 1, role, slotRole: slot.role, roleGroup: group, tacticRole, duty,
      attr, slotU: u, slotW: w, homeU: slot.u, homeW: slot.w,
      traits: deriveTraits(attr, role), meta: { radarId: p.id, source: p.source },
    };
  });
  const starterSet = new Set(starterIds);
  const benchCol: Record<Role, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
  const bench = pickedProfiles
    .filter((p) => !starterSet.has(p.id))
    .sort((a, b) => abilityOfProfile(b) - abilityOfProfile(a) || a.name.localeCompare(b.name));
  const subs: PlayerDef[] = bench.map((p, i) => {
    const attr = toAttributes(p);
    const role = posToRole(p.pos);
    const [u, w] = zoneCenter(benchCol[role], 2);
    return {
      name: p.name, number: 12 + i, role, attr, slotU: u, slotW: w,
      ...defaultRoleFieldsForLine(role), traits: deriveTraits(attr, role),
      meta: { radarId: p.id, source: p.source },
    };
  });
  return {
    name: team.name, short: team.short, color: team.color, color2: team.color2,
    formation,
    formationOff: team.formationOff && FORMATION_NAMES.includes(team.formationOff) ? team.formationOff : undefined,
    strength: lineupStrength(players), players, subs, reserves: [],
  };
}
