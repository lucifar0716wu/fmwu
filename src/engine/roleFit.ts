import { ROLE_GROUP_INFO, fallbackRoleGroup, validRoleChoice } from './roles';
import type { Slot } from './formations';
import type { Attributes, Duty, PlayerDef, Role, RoleGroupId, TacticRoleId } from './types';

type Key = keyof Attributes;
type Weights = Partial<Record<Key, number>>;
type Candidate = Pick<PlayerDef, 'attr' | 'role' | 'roleGroup' | 'tacticRole' | 'duty' | 'slotRole'>;

// 权重只用于选人和解释，不直接给动作或比赛结果加成。
const skills: Record<TacticRoleId, Weights> = {
  GK: {keeping: 10, anticipation: 3, aerial: 3, composure: 2, passing: 1, firstTouch: 1},
  GKS: {keeping: 7, anticipation: 4, pace: 3, passing: 2, composure: 2, firstTouch: 1, aerial: 1},
  CB: {defending: 6, anticipation: 4, aerial: 3, strength: 3, pace: 2, composure: 2},
  CB_BALL: {defending: 5, passing: 4, anticipation: 3, vision: 2, composure: 2, firstTouch: 2, aerial: 2},
  WCB: {defending: 5, pace: 4, anticipation: 3, passing: 3, stamina: 2, dribbling: 2, aerial: 1},
  FB: {defending: 5, pace: 4, stamina: 3, anticipation: 3, crossing: 2, workRate: 2, passing: 1},
  WB: {crossing: 4, pace: 4, stamina: 4, workRate: 3, dribbling: 2, defending: 2, offBall: 1},
  IWB: {passing: 4, anticipation: 4, defending: 4, firstTouch: 3, vision: 2, stamina: 2, composure: 1},
  DM: {defending: 5, anticipation: 5, workRate: 3, strength: 2, passing: 2, composure: 2, stamina: 1},
  DLP: {passing: 5, vision: 5, composure: 3, firstTouch: 3, anticipation: 2, defending: 2},
  CM: {passing: 4, vision: 3, firstTouch: 3, workRate: 3, stamina: 2, anticipation: 2, defending: 2, offBall: 1},
  B2B: {stamina: 4, workRate: 4, offBall: 3, passing: 2, pace: 2, defending: 2, firstTouch: 2, finishing: 1},
  AM: {vision: 4, firstTouch: 4, passing: 3, offBall: 3, finishing: 3, dribbling: 2, composure: 1},
  AP: {vision: 5, passing: 5, firstTouch: 4, composure: 3, dribbling: 2, offBall: 1},
  W: {pace: 5, crossing: 5, dribbling: 4, offBall: 2, firstTouch: 2, passing: 1, stamina: 1},
  IF: {dribbling: 4, finishing: 4, offBall: 4, pace: 3, composure: 2, firstTouch: 2, vision: 1},
  ST: {finishing: 6, offBall: 4, composure: 3, pace: 3, firstTouch: 2, aerial: 1, anticipation: 1},
  TM: {strength: 5, aerial: 4, firstTouch: 4, passing: 3, offBall: 2, composure: 1, finishing: 1},
};
const duties: Record<Duty, Weights> = {
  attack: {offBall: 2, pace: 1, composure: 1},
  defend: {defending: 2, anticipation: 1, strength: 1},
  support: {passing: 2, firstTouch: 1, workRate: 1},
};
const profiles = new Map<string, [Key, number][]>();
export function roleWeights(role: TacticRoleId, duty: Duty): readonly [Key, number][] {
  const key = role + ':' + duty;
  const known = profiles.get(key);
  if (known) return known;
  const weights = { ...skills[role] };
  const extra: Weights = role === 'GK' || role === 'GKS'
    ? duty === 'support' ? {passing: 2, anticipation: 1, firstTouch: 1} : {keeping: 2, aerial: 1, anticipation: 1}
    : duties[duty];
  for (const k of Object.keys(extra) as Key[]) weights[k] = (weights[k] ?? 0) + extra[k]!;
  const rows = (Object.entries(weights) as [Key,number][]).sort((a,b) => b[1] - a[1]);
  profiles.set(key, rows);
  return rows;
}

export function roleAbility(attr: Attributes, role: TacticRoleId, duty: Duty): number {
  let sum = 0, total = 0;
  for (const [k,w] of roleWeights(role,duty)) {
    sum += attr[k] * w;
    total += w;
  }
  return sum / total;
}

export function currentAbility(p: Candidate): number {
  const group = ROLE_GROUP_INFO[p.roleGroup ?? fallbackRoleGroup(p.slotRole ?? p.role)];
  return roleAbility(p.attr, p.tacticRole ?? group.defaultRole, p.duty ?? group.defaultDuty);
}

// 四大位置仅描述资料来源的主要位置。翼卫、边路和前腰可跨线担任。
export function positionCost(role: Role, line: Role, group: RoleGroupId): number {
  if (role === line) return 0;
  if (role === 'GK' || line === 'GK') return Infinity;
  if (group === 'WB' && role === 'DEF') return 0.35;
  if (group === 'WIDE' && (role === 'FWD' || role === 'MID')) return 0.55;
  if (group === 'AM' && role === 'FWD' || group === 'DM' && role === 'DEF') return 1.4;
  return line === 'MID' || role === 'MID' ? 3 : 6;
}

export function replacementFit(on: Candidate, off: Candidate): number {
  const line = off.slotRole ?? off.role;
  const group = off.roleGroup ?? fallbackRoleGroup(line);
  const def = ROLE_GROUP_INFO[group];
  return roleAbility(on.attr, off.tacticRole ?? def.defaultRole, off.duty ?? def.defaultDuty)
    - positionCost(on.role, line, group);
}

export function slotFit(p: Candidate, sl: Pick<Slot,'role'|'group'>, preserve = false): number {
  const group = ROLE_GROUP_INFO[sl.group];
  const compatible = preserve && p.tacticRole && p.duty && validRoleChoice(sl.group,p.tacticRole,p.duty);
  const role = compatible ? p.tacticRole! : group.defaultRole;
  const duty = compatible ? p.duty! : group.defaultDuty;
  return roleAbility(p.attr,role,duty) - positionCost(p.role,sl.role,sl.group);
}

export function lineupStrength(players: PlayerDef[]): number {
  const avg = players.reduce((s,p) => s + currentAbility(p),0) / Math.max(1,players.length);
  return Math.max(0.1,Math.min(0.95,(avg - 8) / 8));
}

/**
 * 最大权二分匹配。每个位置有独立的空缺列，禁配的门将和外场永不互换。
 * 优先填满席位，再优化全队适配。按稳定输入顺序消解完全相同的评分。
 */
export function assignSquad<T, S>(players: readonly T[], slots: readonly S[],
  value: (p: T, slot: S) => number): (T | undefined)[] {
  const n = slots.length, m = players.length + n;
  const scores = slots.map(sl => players.map(p => value(p, sl)));
  const bound = 1 + Math.max(0,...scores.flat().filter(Number.isFinite).map(Math.abs));
  const missing = bound * (2 * n + 1);
  const u = new Float64Array(n+1), v = new Float64Array(m+1);
  const row = new Int32Array(m+1), prev = new Int32Array(m+1);
  for (let i = 1; i <= n; i++) {
    row[0] = i;
    let col = 0;
    const min = new Float64Array(m+1).fill(Infinity);
    const seen = new Uint8Array(m+1);
    do {
      seen[col] = 1;
      const r = row[col];
      let delta = Infinity, next = 0;
      for (let j = 1; j <= m; j++) {
        if (seen[j]) continue;
        const score = scores[r-1][j-1];
        const cost = j > players.length ? missing : Number.isFinite(score) ? -score : missing * 2;
        const cur = cost - u[r] - v[j];
        if (cur < min[j]) { min[j] = cur; prev[j] = col; }
        if (min[j] < delta) { delta = min[j]; next = j; }
      }
      for (let j = 0; j <= m; j++) {
        if (seen[j]) { u[row[j]] += delta; v[j] -= delta; }
        else min[j] -= delta;
      }
      col = next;
    } while (row[col]);
    do {
      const before = prev[col];
      row[col] = row[before];
      col = before;
    } while (col);
  }
  const result: (T | undefined)[] = Array(n).fill(undefined);
  for (let j = 1; j <= players.length; j++) if (row[j]) result[row[j]-1] = players[j-1];
  return result;
}

/** 以原槽位为参考排阵，避免比赛中瞬时跑动或换边改变分工。 */
export function formationFit(p: PlayerDef, sl: Slot): number {
  const prev = p.roleGroup && ROLE_GROUP_INFO[p.roleGroup];
  const custom = prev && p.tacticRole && p.duty &&
    (p.tacticRole !== prev.defaultRole || p.duty !== prev.defaultDuty) &&
    validRoleChoice(sl.group,p.tacticRole,p.duty);
  const distance = Math.hypot((p.homeU ?? p.slotU)-sl.u, (p.homeW ?? p.slotW)-sl.w);
  return slotFit(p,sl,true) + (custom ? 16 : 0) + (p.roleGroup === sl.group ? 2 : 0) - 0.035*distance;
}
