import type { Duty, PlayerDef, Role, RoleGroupId, RoleMods, TacticRoleId } from './types';

/**
 * 位置角色与职责。
 *
 * 重要约定：角色/职责表是「绝对修正」，但玩家默认角色/职责要全部归零。
 * 所以引擎里用的是 effectiveRoleMods：选中的 role+duty 减去该组默认 role+duty。
 * 这样默认阵容的行为与没有角色系统时完全一致，改角色/职责只产生相对变化。
 */

export const ROLE_GROUP_INFO: Record<
  RoleGroupId,
  {
    label: string;
    roles: TacticRoleId[];
    defaultRole: TacticRoleId;
    defaultDuty: Duty;
    duties: Duty[];
  }
> = {
  GK: { label: '门将', roles: ['GK', 'GKS'], defaultRole: 'GK', defaultDuty: 'defend', duties: ['defend', 'support'] },
  CB: { label: '中卫', roles: ['CB', 'CB_BALL', 'WCB'], defaultRole: 'CB', defaultDuty: 'defend', duties: ['defend', 'support'] },
  FB: { label: '边卫', roles: ['FB', 'WB', 'IWB'], defaultRole: 'FB', defaultDuty: 'support', duties: ['defend', 'support', 'attack'] },
  DM: { label: '后腰', roles: ['DM', 'DLP'], defaultRole: 'DM', defaultDuty: 'defend', duties: ['defend', 'support'] },
  CM: { label: '中场', roles: ['CM', 'B2B'], defaultRole: 'CM', defaultDuty: 'support', duties: ['defend', 'support', 'attack'] },
  AM: { label: '前腰', roles: ['AM', 'AP'], defaultRole: 'AM', defaultDuty: 'attack', duties: ['support', 'attack'] },
  WIDE: { label: '边路', roles: ['W', 'IF'], defaultRole: 'W', defaultDuty: 'attack', duties: ['support', 'attack'] },
  WB: { label: '翼卫', roles: ['WB', 'FB', 'W', 'IF', 'IWB'], defaultRole: 'WB', defaultDuty: 'support', duties: ['support', 'attack'] },
  ST: { label: '中锋', roles: ['ST', 'TM'], defaultRole: 'ST', defaultDuty: 'attack', duties: ['support', 'attack'] },
};

export const ROLE_LABEL: Record<TacticRoleId, string> = {
  GK: '门将',
  GKS: '清道夫门将',
  CB: '中卫',
  CB_BALL: '出球中卫',
  WCB: '宽中卫',
  FB: '边后卫',
  WB: '翼卫',
  IWB: '内收边后卫',
  DM: '后腰',
  DLP: '组织后腰',
  CM: '中场',
  B2B: '前插中场',
  AM: '前腰',
  AP: '组织核心',
  W: '边锋',
  IF: '内切边锋',
  ST: '抢点中锋',
  TM: '支点中锋',
};

export const ROLE_HINT: Record<TacticRoleId, string> = {
  GK: '标准门将，主要留在门前处理射门',
  GKS: '更积极出击、扫荡身后球',
  CB: '标准中卫，守住防线',
  CB_BALL: '拿到球后更愿意向前传球组织',
  WCB: '持球时拉开到边路参与出球，三中卫阵型中站得更宽',
  FB: '标准边后卫，攻守均衡',
  WB: '更靠前、更贴边路的翼卫',
  IWB: '持球时进入中场肋部接应，无球时回到边后卫防区',
  DM: '后防线前的屏障，主要负责保护',
  DLP: '更靠后组织，愿意向前传球',
  CM: '标准中场，连接攻守',
  B2B: '更多前插到禁区前和禁区里',
  AM: '在前锋身后活动，寻找射门和最后一传',
  AP: '更多回撤拿球、组织，减少自己冲禁区',
  W: '贴边路活动，保持宽度',
  IF: '从边路向内切，更多进入禁区',
  ST: '标准中锋，优先抢点和射门',
  TM: '回撤接应、做球，为队友创造空间',
};

export const DUTY_LABEL: Record<Duty, string> = {
  defend: '防守',
  support: '策应',
  attack: '进攻',
};

const ZERO: RoleMods = {
  width: 0,
  push: 0,
  drop: 0,
  runForward: 0,
  runWide: 0,
  runBox: 0,
  runThird: 0,
  runFar: 0,
  dropRun: 0,
  press: 0,
  defend: 0,
  sweep: 0,
  crossBias: 0,
  progBias: 0,
  dribbleBias: 0,
  shootThresh: 0,
};

const mods = (x: Partial<RoleMods>): RoleMods => ({ ...ZERO, ...x });

/** 角色本身的修正。默认角色留空（全 0）。 */
const ROLE_SPEC: Partial<Record<TacticRoleId, RoleMods>> = {
  GKS: mods({ sweep: 0.35, push: 0.5 }),
  CB_BALL: mods({ progBias: 0.2, dribbleBias: 0.03 }),
  WCB: mods({ width: 0.08, push: 0.6, runWide: 0.06, progBias: 0.14, dribbleBias: 0.02 }),
  WB: mods({ width: 0.2, push: 1.8, runWide: 0.25, crossBias: 0.25, progBias: 0.05 }),
  IWB: mods({ push: 0.25, runWide: -0.35, crossBias: -0.08, progBias: 0.1, dribbleBias: -0.04 }),
  DLP: mods({ progBias: 0.22, push: -1.2, width: 0.02, runThird: -0.08, runBox: -0.08, press: -0.03, shootThresh: 0.04 }),
  B2B: mods({ runThird: 0.22, runBox: 0.16, press: 0.06, dropRun: 0.05, push: 0.5, width: 0.015 }),
  AP: mods({ progBias: 0.2, crossBias: 0.06, dribbleBias: 0.03, runBox: -0.08, dropRun: 0.18, shootThresh: 0.04, push: -1.0, width: 0.015 }),
  IF: mods({ width: -0.12, crossBias: -0.15, runBox: 0.2, runFar: 0.08, dribbleBias: 0.08, shootThresh: -0.05, push: 0.6 }),
  TM: mods({ dropRun: 0.22, push: -1.0, runBox: -0.05, progBias: -0.04, shootThresh: 0.02 }),
};

const DUTY_SPEC: Record<Duty, RoleMods> = {
  defend: mods({
    defend: 0.22,
    width: -0.02,
    push: -1.5,
    drop: 1.2,
    runForward: -0.15,
    runWide: -0.08,
    runBox: -0.12,
    runThird: -0.2,
    runFar: -0.1,
    dropRun: -0.05,
    press: 0.04,
    crossBias: -0.02,
    progBias: -0.05,
    dribbleBias: -0.05,
    shootThresh: 0.08,
  }),
  support: mods({}),
  attack: mods({
    defend: -0.12,
    width: 0.03,
    push: 2.0,
    drop: -1.4,
    runForward: 0.18,
    runWide: 0.14,
    runBox: 0.25,
    runThird: 0.3,
    runFar: 0.12,
    dropRun: -0.1,
    press: -0.04,
    crossBias: 0.05,
    progBias: 0.06,
    dribbleBias: 0.06,
    shootThresh: -0.08,
  }),
};

const FIELDS = Object.keys(ZERO) as (keyof RoleMods)[];

function add(a: RoleMods, b: RoleMods): RoleMods {
  const out = { ...ZERO };
  for (const k of FIELDS) out[k] = a[k] + b[k];
  return out;
}

function minus(a: RoleMods, b: RoleMods): RoleMods {
  const out = { ...ZERO };
  for (const k of FIELDS) out[k] = a[k] - b[k];
  return out;
}

export function fallbackRoleGroup(role: Role): RoleGroupId {
  return role === 'GK' ? 'GK' : role === 'DEF' ? 'CB' : role === 'MID' ? 'CM' : 'ST';
}

export function defaultRoleFields(group: RoleGroupId): { roleGroup: RoleGroupId; tacticRole: TacticRoleId; duty: Duty } {
  const g = ROLE_GROUP_INFO[group];
  return { roleGroup: group, tacticRole: g.defaultRole, duty: g.defaultDuty };
}

export function defaultRoleFieldsForLine(role: Role): { roleGroup: RoleGroupId; tacticRole: TacticRoleId; duty: Duty } {
  return defaultRoleFields(fallbackRoleGroup(role));
}

function resolve(group: RoleGroupId | undefined, role: Role | undefined, tacticRole: TacticRoleId | undefined, duty: Duty | undefined) {
  const gid = group ?? fallbackRoleGroup(role ?? 'MID');
  const g = ROLE_GROUP_INFO[gid];
  const selectedRole = tacticRole && g.roles.includes(tacticRole) ? tacticRole : g.defaultRole;
  const selectedDuty = duty && g.duties.includes(duty) ? duty : g.defaultDuty;
  return { g, gid, selectedRole, selectedDuty };
}

/** 给引擎用的最终修正：选中角色+职责 减去 该组默认角色+职责 */
export function effectiveRoleMods(
  group: RoleGroupId | undefined,
  role: TacticRoleId | undefined,
  duty: Duty | undefined,
  lineRole: Role = 'MID',
): RoleMods {
  const { g, selectedRole, selectedDuty } = resolve(group, lineRole, role, duty);
  const selected = add(ROLE_SPEC[selectedRole] ?? ZERO, DUTY_SPEC[selectedDuty]);
  const base = add(ROLE_SPEC[g.defaultRole] ?? ZERO, DUTY_SPEC[g.defaultDuty]);
  return minus(selected, base);
}

/** 从 PlayerDef/Player 上读取当前生效的角色修正 */
export function roleModsOfPlayer(
  pl: Pick<PlayerDef, 'roleGroup' | 'tacticRole' | 'duty' | 'role' | 'slotRole'>,
): RoleMods {
  return effectiveRoleMods(pl.roleGroup, pl.tacticRole, pl.duty, pl.slotRole ?? pl.role);
}

export function validRoleChoice(group: RoleGroupId | undefined, role: TacticRoleId, duty: Duty): boolean {
  if (!group) return false;
  const g = ROLE_GROUP_INFO[group];
  return g.roles.includes(role) && g.duties.includes(duty);
}
