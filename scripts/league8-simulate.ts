/**
 * 8 队联赛赛程推进脚本：读取 league8.json，按双循环赛程模拟指定轮次并更新积分榜。
 *
 * 用法：npx tsx scripts/league8-simulate.ts [round] [statePath]
 * 说明：仅在球队已选满 18 人（后续选人规则确认后）才允许比赛；当前用于赛程/积分榜逻辑自检。
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createMatch, startMatch, runToEnd } from '../src/engine/engine';
import { MemoryRadarSource, sourceFromBundle, type RadarProfile } from '../src/data/radar';
import { buildTeams } from '../src/ui/squads';
import { LEGEND_KEY } from '../src/data/legends';
import type { League8State } from '../src/data/league8';

const round = Number(process.argv[2] ?? 1);
const file = process.argv[3] ?? 'public/data/league8.json';
const state = JSON.parse(readFileSync(file, 'utf8')) as League8State;
assert.ok(Number.isInteger(round) && round >= 1 && round <= 14);

const active = sourceFromBundle(JSON.parse(readFileSync('public/data/radar.json', 'utf8')));
const legends = sourceFromBundle(JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8')));
const source = new MemoryRadarSource(active.all(), active.name, active.extras, active.rosterReview, legends);

const Matches = state.fixtures.filter((f) => f.matchday === round && !f.played);
assert.ok(Matches.length === 4 || Matches.length === 0, 'round must have 4 unplayed matches');
if (Matches.length === 0) {
  console.log('round', round, 'already played');
  process.exit(0);
}

for (const f of Matches) {
  const home = state.teams.find((t) => t.id === f.homeId)!;
  const away = state.teams.find((t) => t.id === f.awayId)!;
  // 选人规则未定前：要求双方各自已选满 18 人，否则拒绝开赛，禁止自动补人。
  assert.ok(home.playerIds.length >= 18, `${home.name} 未选满 18 人`);
  assert.ok(away.playerIds.length >= 18, `${away.name} 未选满 18 人`);
  const homeKey = home.id === LEGEND_KEY ? LEGEND_KEY : home.name;
  const awayKey = away.id === LEGEND_KEY ? LEGEND_KEY : away.name;
  const built = buildTeams(source, homeKey, awayKey, f.seed);
  const m = createMatch([built.teams[0], built.teams[1]], f.seed);
  startMatch(m);
  runToEnd(m);
  f.played = true;
  f.homeGoals = m.stats[0].goals;
  f.awayGoals = m.stats[1].goals;
  const hs = state.standings.find((s) => s.teamId === home.id)!;
  const as = state.standings.find((s) => s.teamId === away.id)!;
  hs.played++; as.played++;
  hs.goalsFor += f.homeGoals; hs.goalsAgainst += f.awayGoals;
  as.goalsFor += f.awayGoals; as.goalsAgainst += f.homeGoals;
  if (f.homeGoals > f.awayGoals) { hs.won++; as.lost++; hs.points += 3; }
  else if (f.homeGoals < f.awayGoals) { as.won++; hs.lost++; as.points += 3; }
  else { hs.drawn++; as.drawn++; hs.points++; as.points++; }
  console.log(`R${round} ${home.short} ${f.homeGoals}-${f.awayGoals} ${away.short}`);
}
state.updatedAt = new Date().toISOString();
writeFileSync(file, JSON.stringify(state, null, 2));
console.log('saved', file, 'round', round);
