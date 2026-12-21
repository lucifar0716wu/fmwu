/**
 * 角色/职责基础检查：默认角色+默认职责必须产生全 0 修正（不改变现有校准）。
 * 用法：npx tsx scripts/role-check.ts
 */
import { FORMATIONS } from '../src/engine/formations';
import { demoTeams, RNG } from '../src/engine/engine';
import { effectiveRoleMods, ROLE_GROUP_INFO } from '../src/engine/roles';
import type { Duty, RoleGroupId, RoleSelection, TacticRoleId, Team } from '../src/engine/types';
import { applyPreRoles, preSubstitute, roleSlotKey, swapStarterSlots } from '../src/ui/squads';

const ZERO_FIELDS = [
  'width',
  'push',
  'drop',
  'runForward',
  'runWide',
  'runBox',
  'runThird',
  'runFar',
  'dropRun',
  'press',
  'sweep',
  'crossBias',
  'progBias',
  'dribbleBias',
  'shootThresh',
] as const;

let bad = 0;
for (const group of Object.keys(ROLE_GROUP_INFO) as RoleGroupId[]) {
  const g = ROLE_GROUP_INFO[group];
  const mods = effectiveRoleMods(group, g.defaultRole, g.defaultDuty, 'MID');
  const nonzero = ZERO_FIELDS.filter((k) => Math.abs(mods[k]) > 1e-12);
  if (nonzero.length) {
    console.log(`default not neutral: ${group} ${g.defaultRole}/${g.defaultDuty}`, nonzero.map((k) => `${k}=${mods[k]}`));
    bad++;
  }
  for (const role of g.roles) {
    if (!g.roles.includes(role)) bad++;
  }
  for (const duty of g.duties) {
    if (!g.duties.includes(duty)) bad++;
  }
}

for (const [name, slots] of Object.entries(FORMATIONS)) {
  for (const sl of slots) {
    const g = ROLE_GROUP_INFO[sl.group];
    if (!g) {
      console.log(`formation ${name}: unknown group ${sl.group}`);
      bad++;
    } else if (!g.roles.includes(g.defaultRole) || !g.duties.includes(g.defaultDuty)) {
      console.log(`formation ${name}: invalid defaults for ${sl.group}`);
      bad++;
    }
  }
}

// 所有允许的 role+duty 组合都应有可计算的修正
for (const group of Object.keys(ROLE_GROUP_INFO) as RoleGroupId[]) {
  const g = ROLE_GROUP_INFO[group];
  for (const role of g.roles) {
    for (const duty of g.duties as Duty[]) {
      const m = effectiveRoleMods(group, role as TacticRoleId, duty, 'MID');
      if (ZERO_FIELDS.some((k) => !Number.isFinite(m[k]))) {
        console.log(`non-finite mods: ${group} ${role}/${duty}`);
        bad++;
      }
    }
  }
}

// 赛前角色覆盖、换人、换位之后，重建出来的阵容要和增量修改一致
{
  const [base] = demoTeams(new RNG(41));
  const before = structuredClone(base) as Team;
  const inc = structuredClone(base) as Team;
  const starter = inc.players[1];
  if (!starter.roleGroup) {
    console.log('demo starter missing roleGroup');
    bad++;
  } else {
    starter.tacticRole = 'WB';
    starter.duty = 'attack';
    const overrides: Record<string, RoleSelection> = {
      [roleSlotKey(starter)]: { role: 'WB', duty: 'attack' },
    };
    const subbed = preSubstitute(inc, 1, 1);
    if (!subbed) {
      console.log('preSubstitute failed');
      bad++;
    } else {
      const swapped = swapStarterSlots(subbed, 1, 3);
      if (!swapped) {
        console.log('swapStarterSlots failed');
        bad++;
      } else {
        const rebuilt = applyPreRoles(
          swapStarterSlots(preSubstitute(before, 1, 1)!, 1, 3)!,
          overrides,
        );
        for (let i = 0; i < Math.min(swapped.players.length, rebuilt.players.length); i++) {
          const a = swapped.players[i];
          const b = rebuilt.players[i];
          if (a.roleGroup !== b.roleGroup || a.tacticRole !== b.tacticRole || a.duty !== b.duty) {
            console.log(`pre-role mismatch at index ${i}:`, {
              incremental: [a.roleGroup, a.tacticRole, a.duty],
              rebuilt: [b.roleGroup, b.tacticRole, b.duty],
            });
            bad++;
          }
        }
      }
    }
  }
}

console.log(`role groups: ${Object.keys(ROLE_GROUP_INFO).length}, formations: ${Object.keys(FORMATIONS).length}, bad: ${bad}`);
if (bad > 0) process.exitCode = 1;
