/**
 * 单机生涯的首发/阵型/角色/无球快照计算（纯逻辑，可被脚本直接验证）。
 * 目标：
 * - 建队时按位置配额补人大名单，避免“全队边锋没有门将”；
 * - 首发按阵型槽位适配度自动安排，绝不把中场放在门将槽位；
 * - 伤病球员自动排除，剩余空位从健康替补里补；
 * - 切阵型、买卖球员后自动修补，保证首发阵容始终完整合法。
 */
import type { RadarProfile } from '../data/radar';
import { FORMATIONS } from '../engine/formations';
import { ROLE_GROUP_INFO } from '../engine/roles';
import { slotFit } from '../engine/roleFit';
import { toAttributes, posToRole } from '../data/sofascore';
import { ATTR_KEYS } from '../ui/labels';
import type { Duty, TacticRoleId, Attributes } from '../engine/types';

type LeagueSlot = { role: string; group: string; u: number; w: number };

export type CareerLineup = {
  starters: string[];
  roles: Array<{ role: TacticRoleId; duty: Duty }>;
  zones: Array<{ col: number; row: number } | null>;
  offStarters: string[];
  offRoles: Array<{ role: TacticRoleId; duty: Duty }>;
  offZones: Array<{ col: number; row: number } | null>;
};

export type LineupSource = {
  squad: string[];
  injuries: Array<{ playerId: string }>;
  attrDeltas?: Record<string, Partial<Attributes>>;
};

function attributesOf(p: RadarProfile, source?: LineupSource): Attributes {
  const base = toAttributes(p);
  const delta = source?.attrDeltas?.[p.id];
  if (!delta) return base;
  for (const k of ATTR_KEYS) {
    if (delta[k] != null) base[k] = Math.max(1, Math.min(20, base[k] + delta[k]!));
  }
  return base;
}

export function lineupAbility(p: RadarProfile, source?: LineupSource): number {
  const a = attributesOf(p, source);
  return ATTR_KEYS.reduce((s, k) => s + a[k], 0);
}

function isHealthy(source: LineupSource, id: string): boolean {
  return !source.injuries.some((i) => i.playerId === id);
}

function slotsOf(formation: string): LeagueSlot[] | null {
  return (FORMATIONS[formation] as LeagueSlot[] | undefined) ?? null;
}

export function defaultRolesForFormation(formation: string): Array<{ role: TacticRoleId; duty: Duty }> {
  const slots = slotsOf(formation) ?? FORMATIONS['4-3-3'];
  return slots.map((slot) => {
    const info = ROLE_GROUP_INFO[slot.group as keyof typeof ROLE_GROUP_INFO];
    return { role: info.defaultRole, duty: info.defaultDuty };
  });
}

function candidateOf(p: RadarProfile, source: LineupSource) {
  return {
    attr: attributesOf(p, source),
    role: posToRole(p.pos),
    tick: 0,
    name: p.name,
    number: 0,
  };
}

/** 从给定球员池里按槽位适配度贪心排 11 人；不考虑伤病，由调用方先过滤。 */
export function assignSlotsFromPlayers(
  playerIds: string[], source: LineupSource, byId: Map<string, RadarProfile>, formation: string,
): string[] {
  const slots = slotsOf(formation) ?? FORMATIONS['4-3-3'];
  const pool = playerIds
    .map((id) => byId.get(id))
    .filter((p): p is RadarProfile => !!p);
  const used = new Set<string>();
  return slots.map((slot) => {
    let best: { id: string; fit: number } | null = null;
    for (const p of pool) {
      if (used.has(p.id)) continue;
      const fit = slotFit(candidateOf(p, source), slot as never, false);
      if (!best || fit > best.fit) best = { id: p.id, fit };
    }
    if (!best) return '';
    used.add(best.id);
    return best.id;
  });
}

/** 自动排首发：只使用健康球员，优先补满每个槽位。 */
export function autoStarters(
  source: LineupSource, byId: Map<string, RadarProfile>, formation: string,
): string[] {
  const healthy = source.squad.filter((id) => byId.has(id) && isHealthy(source, id));
  const slots = slotsOf(formation) ?? FORMATIONS['4-3-3'];
  const used = new Set<string>();
  const picked: Array<RadarProfile | null> = slots.map(() => null);
  // 先按位置分组精确匹配，再做全局最优补位，避免门将/中卫被边锋挤占。
  const needs = slots.map((slot, i) => ({ i, slot, role: slot.role }));
  for (const need of needs) {
    const same = healthy
      .filter((id) => !used.has(id))
      .map((id) => byId.get(id)!)
      .filter((p) => posToRole(p.pos) === need.slot.role)
      .sort((a, b) => slotFit(candidateOf(b, source), need.slot as never, false)
        - slotFit(candidateOf(a, source), need.slot as never, false) || lineupAbility(b, source) - lineupAbility(a, source));
    if (same[0]) {
      picked[need.i] = same[0];
      used.add(same[0].id);
    }
  }
  // 空位按“剩余球员里最合适的”补，门将槽位只接受门将，其他位置允许跨线。
  for (let i = 0; i < slots.length; i++) {
    if (picked[i]) continue;
    const slot = slots[i];
    const gkSlot = slot.role === 'GK';
    const candidates = healthy
      .filter((id) => !used.has(id))
      .map((id) => byId.get(id)!)
      .filter((p) => (gkSlot ? p.pos === 'G' : true))
      .sort((a, b) => slotFit(candidateOf(b, source), slot as never, false)
        - slotFit(candidateOf(a, source), slot as never, false) || lineupAbility(b, source) - lineupAbility(a, source));
    if (candidates[0]) {
      picked[i] = candidates[0];
      used.add(candidates[0].id);
    }
  }
  return picked.map((p) => p?.id ?? '');
}

/** 给一套首发安排默认角色/职责。 */
export function defaultRolesForLineup(formation: string, zones: Array<{ col: number; row: number } | null>): Array<{ role: TacticRoleId; duty: Duty }> {
  const slots = slotsOf(formation) ?? FORMATIONS['4-3-3'];
  return slots.map((slot, i) => {
    const group = zones[i] ? groupForZone(slot as never, zones[i]) : slot.group;
    const info = ROLE_GROUP_INFO[group as keyof typeof ROLE_GROUP_INFO] ?? ROLE_GROUP_INFO.CM;
    return { role: info.defaultRole, duty: info.defaultDuty };
  });
}

function groupForZone(slot: { role: string; group: string; u: number; w: number }, zone: { col: number; row: number }): string {
  // 无球/有球区域变化可能会改变角色组；与引擎的 roleGroupForZone 保持同一规则。
  // 这里延迟取，避免与 engine 的 zone 逻辑产生循环依赖问题。
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (roleGroupForZoneSafe(slot.role as never, slot.group as never, zone));
}

/** 与 src/engine/lineupGroups.ts 的 roleGroupForZone 等价的安全封装。 */
function roleGroupForZoneSafe(role: never, group: never, zone: { col: number; row: number }): string {
  // 动态 import 在纯同步场景不可用，直接内联最小规则：
  // GK 永远保持 GK；中后卫在顶到最前/最后时不换组；其余按 region 由引擎决定。
  // 为了完全一致，调用方在编辑器里还是用引擎导出的 roleGroupForZone 处理交互；
  // 这里只用于默认角色，保持原组即可。
  void role; void zone;
  return group as string;
}

/** 从当前阵容自动构建完整首发+无球快照。 */
export function autoLineupFor(
  source: LineupSource, byId: Map<string, RadarProfile>, formation: string, formationOff: string,
): CareerLineup {
  const f = slotsOf(formation) ? formation : '4-3-3';
  const starters = autoStarters(source, byId, f);
  const zones = starters.map(() => null);
  const roles = defaultRolesForLineup(f, zones);
  const offF = formationOff && slotsOf(formationOff) ? formationOff : '';
  let offStarters: string[] = [];
  let offRoles: Array<{ role: TacticRoleId; duty: Duty }> = [];
  let offZones: Array<{ col: number; row: number } | null> = [];
  if (offF) {
    const pool = starters.filter(Boolean);
    offStarters = assignSlotsFromPlayers(pool, source, byId, offF);
    offZones = offStarters.map(() => null);
    offRoles = defaultRolesForLineup(offF, offZones);
  }
  return { starters, roles, zones, offStarters, offRoles, offZones };
}

/** 建队大名单：按位置配额挑选，保证门将/后卫数量。 */
export function buildInitialSquad(players: RadarProfile[], size = 22): string[] {
  const source: LineupSource = { squad: [], injuries: [] };
  const quotas: Array<[string[], number]> = [
    [['G'], 2],
    [['D'], 7],
    [['M'], 8],
    [['F'], 5],
  ];
  const sorted = players.slice().sort((a, b) => lineupAbility(b, source) - lineupAbility(a, source) || a.name.localeCompare(b.name));
  const chosen: string[] = [];
  for (const [positions, quota] of quotas) {
    for (const p of sorted) {
      if (chosen.length >= size) break;
      if (positions.includes(p.pos) && !chosen.includes(p.id)) {
        chosen.push(p.id);
        if (chosen.filter((id) => positions.includes(sorted.find((q) => q.id === id)?.pos ?? '')).length >= quota) break;
      }
    }
  }
  for (const p of sorted) {
    if (chosen.length >= size) break;
    if (!chosen.includes(p.id)) chosen.push(p.id);
  }
  return chosen.slice(0, size);
}

/**
 * 修正存档里的首发/无球阵容：失效球员移除、空位自动补健康替补、
 * 位置角色失效回退默认、无球阵容与有球首发保持同一批人。
 */
export function normalizeCareerLineup(save: {
  squad: string[];
  injuries: Array<{ playerId: string }>;
  attrDeltas?: Record<string, Partial<Attributes>>;
  formation: string;
  formationOff: string;
  lineup: CareerLineup;
}, byId: Map<string, RadarProfile>): CareerLineup {
  const f = slotsOf(save.formation) ? save.formation : '4-3-3';
  const slots = slotsOf(f)!;
  const source: LineupSource = { squad: save.squad, injuries: save.injuries, attrDeltas: save.attrDeltas };
  const existing = (save.lineup.starters ?? []).filter((id) => !!id && save.squad.includes(id) && byId.has(id) && isHealthy(source, id));
  const starters: string[] = [];
  const used = new Set<string>();
  slots.forEach((slot, i) => {
    const want = existing[i];
    const valid = want && !used.has(want) && byId.has(want) && isHealthy(source, want)
      && (slot.role !== 'GK' || byId.get(want)!.pos === 'G');
    if (valid) {
      starters.push(want);
      used.add(want);
    } else {
      starters.push('');
    }
  });
  // 空位：优先同位置健康球员，其次任意健康球员。
  const healthy = save.squad.filter((id) => byId.has(id) && isHealthy(source, id));
  for (let i = 0; i < slots.length; i++) {
    if (starters[i]) continue;
    const slot = slots[i];
    const gkSlot = slot.role === 'GK';
    const pool = healthy.filter((id) => !used.has(id) && (gkSlot ? byId.get(id)!.pos === 'G' : true));
    const best = pool
      .map((id) => byId.get(id)!)
      .sort((a, b) => slotFit(candidateOf(b, source), slot as never, false)
        - slotFit(candidateOf(a, source), slot as never, false) || lineupAbility(b, source) - lineupAbility(a, source))[0];
    if (best) {
      starters[i] = best.id;
      used.add(best.id);
    }
  }
  const zones = slots.map((_, i) => validZone(save.lineup.zones?.[i]) ?? null);
  const validGroups = slots.map((slot, i) => slot.group);
  const roles = slots.map((slot, i) => {
    const info = ROLE_GROUP_INFO[validGroups[i] as keyof typeof ROLE_GROUP_INFO];
    const r = save.lineup.roles?.[i];
    if (r && info.roles.includes(r.role) && info.duties.includes(r.duty)) return r;
    return { role: info.defaultRole, duty: info.defaultDuty };
  });
  const offF = save.formationOff && slotsOf(save.formationOff) ? save.formationOff : '';
  let offStarters: string[] = [];
  let offRoles: Array<{ role: TacticRoleId; duty: Duty }> = [];
  let offZones: Array<{ col: number; row: number } | null> = [];
  if (offF) {
    const offSlots = slotsOf(offF)!;
    const starterSet = new Set(starters.filter(Boolean));
    const stored = (save.lineup.offStarters ?? []).filter((id) => starterSet.has(id));
    const sameSet = stored.length === offSlots.length && new Set(stored).size === stored.length
      && starters.filter(Boolean).every((id) => stored.includes(id));
    offStarters = sameSet ? stored : assignSlotsFromPlayers(starters.filter(Boolean), source, byId, offF);
    offZones = offSlots.map((_, i) => validZone(save.lineup.offZones?.[i]) ?? null);
    offRoles = offSlots.map((slot, i) => {
      const info = ROLE_GROUP_INFO[slot.group as keyof typeof ROLE_GROUP_INFO];
      const r = save.lineup.offRoles?.[i];
      if (r && info.roles.includes(r.role) && info.duties.includes(r.duty)) return r;
      return { role: info.defaultRole, duty: info.defaultDuty };
    });
  }
  return { starters, roles, zones, offStarters, offRoles, offZones };
}

function validZone(z: { col: number; row: number } | null | undefined): { col: number; row: number } | null {
  if (!z) return null;
  if (!Number.isInteger(z.col) || !Number.isInteger(z.row)) return null;
  if (z.col < 0 || z.col > 4 || z.row < 0 || z.row > 4) return null;
  return { col: z.col, row: z.row };
}
