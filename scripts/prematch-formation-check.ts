/**
 * 验证赛前换阵型：任意阵型切换都保留 18 人，首发 11/替补 7，位置和角色数量正确。
 * 用法：npx tsx scripts/prematch-formation-check.ts
 */
import { readFileSync } from 'node:fs';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { FORMATIONS } from '../src/engine/formations';
import { buildTeams, changeTeamFormation, teamInfos } from '../src/ui/squads';

const data = JSON.parse(readFileSync('public/data/radar.json', 'utf8')) as {
  source: string;
  players: RadarProfile[];
  extras: Record<string, Record<string, number>>;
};
const source = new MemoryRadarSource(data.players, data.source, data.extras);
const infos = teamInfos(source);
const names = ['4-3-3', '4-2-3-1', '3-5-2', '4-4-2'];
const problems: string[] = [];
let transitions = 0;

for (const info of infos) {
  let team = buildTeams(source, info.key, info.key, 1).teams[0];
  const original = new Set([...team.players, ...team.subs].map((p) => p.meta?.radarId ?? p.name));
  for (const name of names) {
    const next = changeTeamFormation(team, name);
    transitions++;
    if (!next) {
      problems.push(`${info.name}: 改 ${name} 失败`);
      continue;
    }
    team = next;
    const ids = [...team.players, ...team.subs].map((p) => p.meta?.radarId ?? p.name);
    const set = new Set(ids);
    if (team.players.length !== 11 || team.subs.length !== 7 || ids.length !== 18 || set.size !== 18) {
      problems.push(`${info.name}: 改 ${name} 后人数 ${team.players.length}+${team.subs.length}，唯一 ${set.size}`);
    }
    if ([...original].some((x) => !set.has(x))) problems.push(`${info.name}: 改 ${name} 丢了原来的 18 人`);
    const slots = FORMATIONS[name];
    const slotRole = new Map<string, number>();
    for (const sl of slots) slotRole.set(sl.role, (slotRole.get(sl.role) ?? 0) + 1);
    const startRole = new Map<string, number>();
    for (const p of team.players) {
      const run = p.slotRole ?? p.role;
      startRole.set(run, (startRole.get(run) ?? 0) + 1);
    }
    for (const [role, n] of slotRole) {
      if ((startRole.get(role) ?? 0) !== n) problems.push(`${info.name}: 改 ${name} ${role} 数量 ${startRole.get(role) ?? 0}/${n}`);
    }
    if (!team.subs.some((p) => p.role === 'GK')) problems.push(`${info.name}: 改 ${name} 替补席没有门将`);
    if (team.subs.some((p) => p.slotRole)) problems.push(`${info.name}: 改 ${name} 替补仍带首发位置`);
    if (team.formation !== name) problems.push(`${info.name}: 改了 ${name} 但 formation=${team.formation}`);
  }
}

console.log(JSON.stringify({ teams: infos.length, transitions, problems }, null, 2));
if (problems.length || transitions !== infos.length * names.length) process.exitCode = 1;
