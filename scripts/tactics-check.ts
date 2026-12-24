/**
 * 战术/角色压力检查：把一队的角色、职责、宽度/防线/直传全部推到另一端，跑完整场。
 * 只检查运行稳定和角色修正确实生效，不做 KPI 校准。
 * 用法：npx tsx scripts/tactics-check.ts [场数=40]
 */
import {
  createMatch,
  DEFAULT_PARAMS,
  demoTeams,
  RNG,
  runToEnd,
  setTacticRole,
  startMatch,
} from '../src/engine/engine';
import { ROLE_GROUP_INFO } from '../src/engine/roles';

const N = Number(process.argv[2] ?? 40);
let failedRoleSets = 0;
let nonzeroMods = 0;
let goals = 0;
let shots = 0;
let defensiveAttempts = 0;
let attackingOnTarget = 0;

for (let i = 0; i < N; i++) {
  const teams = demoTeams(new RNG(3000 + i));
  const s = createMatch(teams, 5000 + i, DEFAULT_PARAMS, 0);
  s.tactics = [
    { ...s.tactics[0], width: 1, line: 1, directness: 1 },
    { ...s.tactics[1], width: 0, line: 0, directness: 0 },
  ];
  for (const p of s.players) {
    if (p.side !== 0 || !p.onPitch || !p.roleGroup) continue;
    const g = ROLE_GROUP_INFO[p.roleGroup];
    const role = g.roles[g.roles.length - 1];
    const duty = g.duties[g.duties.length - 1];
    if (!setTacticRole(s, p.id, role, duty)) failedRoleSets++;
    if (Object.values(p.roleMods).some((v) => Math.abs(v) > 1e-9)) nonzeroMods++;
    defensiveAttempts += Math.abs(p.roleMods.defend) + Math.abs(p.roleMods.press);
  }
  startMatch(s);
  runToEnd(s);
  goals += s.stats[0].goals + s.stats[1].goals;
  shots += s.stats[0].shots + s.stats[1].shots;
  attackingOnTarget += s.stats[0].onTarget;
}

console.log(
  JSON.stringify({
    matches: N,
    failedRoleSets,
    playersWithNonzeroRoleMods: nonzeroMods,
    avgGoals: (goals / N).toFixed(2),
    avgShots: (shots / N).toFixed(1),
    defensiveRoleSignal: defensiveAttempts > 0,
    attackingOnTarget,
  }),
);
if (failedRoleSets > 0 || nonzeroMods === 0 || defensiveAttempts === 0) process.exitCode = 1;
