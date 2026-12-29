import type { RadarSource } from '../data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../data/sofascore';
import { demoTeams, RNG } from '../engine/engine';
import { assignSquad, formationFit, lineupStrength } from '../engine/roleFit';
import { FORMATIONS } from '../engine/formations';
import { defaultRoleFields, ROLE_GROUP_INFO, validRoleChoice } from '../engine/roles';
import type { Duty, PlayerDef, Role, RoleGroupId, RoleSelection, Team, TacticRoleId } from '../engine/types';
import { zoneCenter } from '../engine/zones';
import { LEGEND_INFO, LEGEND_KEY } from '../data/legends';
import { DEMO_KEY, REAL_TEAMS, type TeamInfo } from './teamCatalog';

const FALLBACK_COLORS = ['#d6453d', '#2f6fd6', '#3fb950', '#d29922', '#8b5cf6', '#0ea5e9', '#f97316', '#14b8a6', '#e11d48'];

/** 数据源里有哪些球队可选（按名单顺序；名单里没有的按原名兜底） */
export function teamInfos(source: RadarSource | null): TeamInfo[] {
  if (!source) return [];
  const present = new Set(source.teams());
  const out = REAL_TEAMS.filter((t) => present.has(t.key));
  if (source.legends?.all().length) out.push({ ...LEGEND_INFO });
  const known = new Set(REAL_TEAMS.map((t) => t.key));
  let i = 0;
  for (const name of source.teams()) {
    if (known.has(name)) continue;
    const short = name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || `T${i}`;
    out.push({
      key: name,
      name,
      short,
      color: FALLBACK_COLORS[i % FALLBACK_COLORS.length],
      color2: '#ffffff',
      formation: i % 2 === 0 ? '4-3-3' : '4-4-2',
      league: 'OTHER',
    });
    i++;
  }
  return out;
}

export interface BuiltTeams {
  teams: [Team, Team];
  warnings: string[];
}

/**
 * 按主客队 key 生成两支引擎能直接用的球队。
 * key 为 DEMO_KEY（或数据源没载入）的那一边用演示球队。
 */
export function buildTeams(source: RadarSource | null, homeKey: string, awayKey: string, seed: number): BuiltTeams {
  const demo = demoTeams(new RNG((seed ^ 0x5bd1e995) >>> 0));
  const warnings: string[] = [];
  const mk = (key: string, fallback: Team): Team => {
    const profiles = source
      ? (key === LEGEND_KEY ? (source.legends?.all() ?? []) : (key !== DEMO_KEY ? source.byTeam(key) : []))
      : [];
    if (!source || !profiles.length) return fallback;
    const info = teamInfos(source).find((t) => t.key === key);
    if (!info) return fallback;
    const extras: Record<string, ExtraAttr> = {};
    for (const p of profiles) {
      const e = extraFromSource(source, p.id);
      if (e) extras[p.id] = e;
    }
    const built = buildSquad(profiles, {
      name: info.name,
      short: info.short,
      color: info.color,
      color2: info.color2,
      formation: info.formation,
      extras,
    });
    warnings.push(...built.warnings);
    return built.team;
  };
  return { teams: [mk(homeKey, demo[0]), mk(awayKey, demo[1])], warnings };
}

/** 阵型位置键：赛前角色覆盖按这个键记住，换位/换人后仍然落在同一个位置上 */
export function roleSlotKey(p: { slotU: number; slotW: number }): string {
  return `${Math.round(p.slotU * 10)}:${Math.round(p.slotW * 10)}`;
}

/** 把赛前保存的角色覆盖应用到重建后的首发阵容 */
export function applyPreRoles(team: Team, overrides: Record<string, RoleSelection>): Team {
  if (!overrides || Object.keys(overrides).length === 0) return team;
  const players = team.players.map((p) => {
    const ov = overrides[roleSlotKey(p)];
    if (!ov || !p.roleGroup) return p;
    const g = ROLE_GROUP_INFO[p.roleGroup];
    if (!g.roles.includes(ov.role) || !g.duties.includes(ov.duty)) return p;
    return { ...p, tacticRole: ov.role, duty: ov.duty };
  });
  return { ...team, players, strength: lineupStrength(players) };
}

/**
 * 赛前换位：两名首发互换阵型槽位（不换人，也不动替补席）。
 * 角色属于槽位，所以角色的自定义设置跟着槽位一起交换；这里仍按旧规则不让门将和外场球员换位。
 * 不修改传入的 team，返回改好的新对象；失败返回 null。
 */
export function swapStarterSlots(team: Team, aIdx: number, bIdx: number): Team | null {
  const a = team.players[aIdx];
  const b = team.players[bIdx];
  if (!a || !b || aIdx === bIdx) return null;
  if (a.role === 'GK' || b.role === 'GK') return null;

  const players = team.players.slice();
  players[aIdx] = {
    ...a,
    slotU: b.slotU,
    slotW: b.slotW,
    homeU: b.homeU ?? b.slotU,
    homeW: b.homeW ?? b.slotW,
    slotRole: b.slotRole ?? b.role,
    roleGroup: b.roleGroup,
    tacticRole: b.tacticRole,
    duty: b.duty,
  };
  players[bIdx] = {
    ...b,
    slotU: a.slotU,
    slotW: a.slotW,
    homeU: a.homeU ?? a.slotU,
    homeW: a.homeW ?? a.slotW,
    slotRole: a.slotRole ?? a.role,
    roleGroup: a.roleGroup,
    tacticRole: a.tacticRole,
    duty: a.duty,
  };
  return { ...team, players, strength: lineupStrength(players) };
}

/** 赛前换阵型：保留当前 18 人，按新阵型重排首发/替补；换阵型不重建 18 人名单。 */
export function changeTeamFormation(team: Team, name: string): Team | null {
  const slots = FORMATIONS[name];
  if (!slots) return null;
  if (team.formation === name) return team;

  const all = [...team.players, ...team.subs];
  const starterSet = new Set(team.players);
  // 保留玩家的首发选择并优先延续兼容的自定义角色，能力决定其余槽位。
  const picks = assignSquad(all, slots, (p,sl) =>
    formationFit(p,sl) + (starterSet.has(p) ? 24 : 0));
  if (picks.some(p => !p)) return null;
  const assigned = new Set(picks);
  const players = slots.map((sl,i) => roleFieldsFor(picks[i]!,sl.group,sl.role,sl.u,sl.w));
  const remaining = all.filter((p) => !assigned.has(p));
  if (remaining.length !== 7) return null;
  const roleOrder: Record<Role, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
  // 换阵型后替补席不强行凑位置配额：保留当前 18 人的真实位置分布，避免前锋被标成中场
  const subs: PlayerDef[] = remaining
    .map((p) => {
      const role = p.role;
      return {
        ...p,
        role,
        slotRole: undefined,
        roleGroup: undefined,
        tacticRole: undefined,
        duty: undefined,
        slotU: zoneCenter({ GK: 0, DEF: 1, MID: 2, FWD: 3 }[role], 2)[0],
        slotW: zoneCenter({ GK: 0, DEF: 1, MID: 2, FWD: 3 }[role], 2)[1],
      };
    })
    .sort((a, b) => roleOrder[a.role] - roleOrder[b.role]);

  return {
    ...team,
    formation: name,
    players,
    subs,
    strength: lineupStrength(players),
  };
}

function roleFieldsFor(p: PlayerDef, group: RoleGroupId, slotRole: Role, slotU: number, slotW: number): PlayerDef {
  const keep = !!p.tacticRole && !!p.duty && validRoleChoice(group, p.tacticRole, p.duty);
  const role: Pick<PlayerDef, 'roleGroup' | 'tacticRole' | 'duty'> = keep
    ? { roleGroup: group, tacticRole: p.tacticRole as TacticRoleId, duty: p.duty as Duty }
    : defaultRoleFields(group);
  return { ...p, slotRole, slotU, slotW, homeU: slotU, homeW: slotW, ...role };
}

/**
 * 赛前换人：把替补席上的球员放进首发槽位，换下的球员回到替补席。
 * 不占比赛中的换人名额、不产生事件；门将只能和门将互换。
 * 不修改传入的 team，返回改好的新对象；失败返回 null。
 */
export function preSubstitute(team: Team, starterIdx: number, benchIdx: number): Team | null {
  const a = team.players[starterIdx];
  const b = team.subs[benchIdx];
  if (!a || !b) return null;
  if ((a.role === 'GK') !== (b.role === 'GK')) return null;

  const players = team.players.slice();
  const subs = team.subs.slice();
  players[starterIdx] = {
    ...b,
    slotU: a.slotU,
    slotW: a.slotW,
    homeU: a.homeU ?? a.slotU,
    homeW: a.homeW ?? a.slotW,
    slotRole: a.slotRole ?? a.role,
    roleGroup: a.roleGroup,
    tacticRole: a.tacticRole,
    duty: a.duty,
  };
  subs[benchIdx] = { ...a, slotRole: undefined, roleGroup: undefined, tacticRole: undefined, duty: undefined };
  return { ...team, players, subs, strength: lineupStrength(players) };
}

/** 赛前以同类球员替换首发或替补。名单编号属于球员，阵型职责属于位置。 */
export function selectReserve(team: Team, outsideId:string, outgoingId:string): Team|null {
  const reserves=team.reserves?.slice();
  if(!reserves || !outsideId || !outgoingId || outsideId===outgoingId)return null;
  const idx=reserves.findIndex(q=>q.meta?.radarId===outsideId);
  const starter=team.players.findIndex(q=>q.meta?.radarId===outgoingId);
  const bench=team.subs.findIndex(q=>q.meta?.radarId===outgoingId);
  const incoming=reserves[idx], outgoing=team.players[starter]??team.subs[bench];
  if(!incoming||!outgoing||(incoming.role==='GK')!==(outgoing.role==='GK'))return null;
  const subs=team.subs.slice();
  if(bench>=0) {
    subs[bench]=incoming;
    reserves[idx]=outgoing;
    return {...team,subs,reserves};
  }
  const count=subs.length;
  const result=preSubstitute({...team,subs:[...subs,incoming]},starter,count);
  if(!result)return null;
  reserves[idx]=result.subs[count];
  return {...result,subs,reserves};
}
