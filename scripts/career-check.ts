/**
 * 单机生涯逻辑回归（非零退出）：
 * 1) 自动首发必须包含合法门将，且不出现伤员/重复/无效球员；
 * 2) 轮次推进顺序：用户本场结束前，下一轮 AI 比赛不得提前进入积分榜；
 * 3) 用户比赛后赛程、积分、射手、评分、出场、伤病同步更新，轮次 +1 一次；
 * 4) 赛季第 18 轮后归档、清空赛季统计并允许开启新赛季，首发仍合法；
 * 5) 旧存档（缺少 apps/objectiveTarget、首发含伤员/空位）可被自动修正。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sourceFromBundle } from '../src/data/radar';
import { ageOf, applyTraining, createCareer, normalizeCareerSave } from '../src/game/career';
import {
  autoStarters, buildInitialSquad, normalizeCareerLineup,
} from '../src/game/careerLineup';
import {
  careerLineupIssue, finalizeSeasonIfDone, recordCareerMatch, simulateAiRound,
} from '../src/game/careerMatch';
import type { RadarProfile } from '../src/data/radar';
import type { CareerSave } from '../src/game/career';
import type { CareerMatchOutcome } from '../src/game/careerMatch';
import { posToRole } from '../src/data/sofascore';
import { FORMATIONS, DEFAULT_PARAMS, createMatch, runToEnd, startMatch } from '../src/engine/engine';
import { buildCareerAiTeam, buildCareerUserTeam } from '../src/game/careerTeam';
import { collectCareerOutcome } from '../src/game/careerMatch';

const active = sourceFromBundle(JSON.parse(readFileSync('public/data/radar.json', 'utf8')));
const legends = sourceFromBundle(JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8')));
const profiles: RadarProfile[] = [...active.all(), ...legends.all()];
const byId = new Map(profiles.map((p) => [p.id, p]));
const market = new Map<string, { id: string; name: string; pos: string; team: string; source: string; marketValueEur: number; valueSource: 'tm' | 'formula' }>();
for (const e of JSON.parse(readFileSync('public/data/market-values.json', 'utf8')).entries as Array<{ id: string; name: string; pos: string; team: string; source: string; marketValueEur: number; valueSource: 'tm' | 'formula' }>) {
  market.set(e.id, e);
}

// 1. 自动首发：合法门将 + 位置覆盖 + 无伤员
{
  const save = createCareer({ teamKey: 'FC Barcelona', manager: '测试', name: '测试', profiles, market });
  const slots = FORMATIONS[save.formation] ?? FORMATIONS['4-3-3'];
  assert.equal(save.squad.length, 22, 'initial squad size');
  const positions = save.squad.map((id) => byId.get(id)!.pos);
  assert.ok(positions.filter((p) => p === 'G').length >= 2, 'squad has at least 2 goalkeepers');
  assert.ok(positions.filter((p) => p === 'D').length >= 6, 'squad has defenders');
  assert.equal(save.lineup.starters.length, slots.length, 'starter count matches formation');
  const gkSlot = slots.findIndex((s) => s.role === 'GK');
  assert.equal(byId.get(save.lineup.starters[gkSlot])?.pos, 'G', 'goalkeeper placed in GK slot');
  assert.equal(new Set(save.lineup.starters).size, slots.length, 'no duplicate starters');
  assert.ok(save.lineup.starters.every((id) => save.squad.includes(id)), 'starters are in squad');
  assert.equal(careerLineupIssue(save), null, 'fresh career lineup valid');
  console.log('1 自动首发：门将与位置合法');
}

// 2. 用户比赛之前，下一轮比赛不能提前结算
{
  const save = createCareer({ teamKey: 'FC Barcelona', manager: '测试', name: '测试', profiles, market });
  const fixture = save.fixtures.find((f) => f.round === save.round && (f.home === save.teamKey || f.away === save.teamKey))!;
  assert.ok(fixture, 'round 1 has user fixture');
  const home = fixture.home === save.teamKey ? buildCareerUserTeam(save, byId) : buildCareerAiTeam(fixture.home, save, byId, fixture.seed);
  const away = fixture.away === save.teamKey ? buildCareerUserTeam(save, byId) : buildCareerAiTeam(fixture.away, save, byId, fixture.seed + 7);
  assert.ok(home && away, 'match teams built');
  const m = createMatch([home, away], fixture.seed, DEFAULT_PARAMS, 0);
  startMatch(m);
  runToEnd(m);
  const outcome = collectCareerOutcome(m, fixture.home === save.teamKey ? 0 : 1);
  const next = recordCareerMatch(save, {
    home: fixture.home, away: fixture.away,
    homeGoals: m.stats[0].goals, awayGoals: m.stats[1].goals, outcome,
  }, profiles, byId);
  assert.equal(next.round, 2, 'round advances exactly once');
  const round1 = next.fixtures.filter((f) => f.round === 1);
  assert.ok(round1.every((f) => f.played), 'all round-1 matches played');
  const round2 = next.fixtures.filter((f) => f.round === 2);
  assert.ok(round2.every((f) => !f.played), 'no round-2 match settled early');
  const played = next.fixtures.filter((f) => f.played);
  const totalPlayed = next.standings.reduce((s, r) => s + r.played, 0);
  assert.equal(totalPlayed, played.length * 2, 'standings played count equals 2 × played fixtures');
  const totalGoals = next.standings.reduce((s, r) => s + r.gf, 0);
  const fixtureGoals = played.reduce((s, f) => s + (f.homeGoals ?? 0) + (f.awayGoals ?? 0), 0);
  assert.equal(totalGoals, fixtureGoals, 'standings goals equal match results');
  assert.ok(Object.values(next.goals).reduce((s, n) => s + n, 0) > 0, 'scorer records recorded');
  console.log(`2 轮次顺序：第 1 轮 4 场全结束、第 2 轮 0 场提前结算，积分榜一致 (${totalGoals} 球)`);
}

// 3. 用户比赛：评分、出场、伤病推进
{
  const save = createCareer({ teamKey: 'FC Barcelona', manager: '测试', name: '测试', profiles, market });
  const fixture = save.fixtures.find((f) => f.round === save.round && (f.home === save.teamKey || f.away === save.teamKey))!;
  const home = fixture.home === save.teamKey ? buildCareerUserTeam(save, byId) : buildCareerAiTeam(fixture.home, save, byId, fixture.seed);
  const away = fixture.away === save.teamKey ? buildCareerUserTeam(save, byId) : buildCareerAiTeam(fixture.away, save, byId, fixture.seed + 7);
  const m = createMatch([home!, away!], fixture.seed + 3, DEFAULT_PARAMS, 0);
  startMatch(m);
  runToEnd(m);
  const outcome = collectCareerOutcome(m, fixture.home === save.teamKey ? 0 : 1);
  const next = recordCareerMatch(save, {
    home: fixture.home, away: fixture.away,
    homeGoals: m.stats[0].goals, awayGoals: m.stats[1].goals, outcome,
  }, profiles, byId);
  assert.ok(Object.keys(next.ratings).length > 0, 'player ratings written');
  assert.ok(Object.keys(next.apps ?? {}).length > 0, 'appearances written');
  assert.equal((next.matchLog ?? []).length, 1, 'match log written');
  assert.equal(next.matchLog![0].round, save.round, 'match log round');
  assert.ok(next.lineup.starters.every((id) => id && save.squad.includes(id) || next.squad.includes(id)), 'lineup still complete');
  console.log(`3 比赛记录：${Object.keys(next.ratings).length} 人评分、${Object.keys(next.apps ?? {}).length} 人出场`);
}

// 4. 赛季结束归档 + 新赛季仍合法
{
  const save = createCareer({ teamKey: 'FC Barcelona', manager: '测试', name: '测试', profiles, market });
  const done: CareerSave = { ...save, round: save.totalRounds + 1 };
  finalizeSeasonIfDone(done, byId);
  assert.equal(done.history.length, 1, 'season history archived');
  assert.ok(done.history[0].position >= 1 && done.history[0].position <= 10, 'position valid');
  assert.equal(Object.keys(done.goals).length, 0, 'season goals cleared');
  assert.equal(Object.keys(done.ratings).length, 0, 'season ratings cleared');
  assert.equal((done.matchLog ?? []).length, 0, 'season match log cleared');
  const nextSeason: CareerSave = {
    ...done, season: done.season + 1, round: 1,
    standings: done.standings.map((s) => ({ ...s, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 })),
    lineup: normalizeCareerLineup(done, byId),
  };
  assert.equal(careerLineupIssue(nextSeason), null, 'new season lineup valid');
  console.log(`4 赛季归档：第 ${done.history[0].position} 名，数据清空，新赛季首发合法`);
}

// 5. 旧存档修正：伤员/空位/缺少字段
{
  const save = createCareer({ teamKey: 'FC Barcelona', manager: '测试', name: '测试', profiles, market });
  const injuredId = save.lineup.starters[1];
  const broken: CareerSave = normalizeCareerSave({
    ...save,
    apps: undefined as never,
    objectiveTarget: undefined as never,
    injuries: [{ playerId: injuredId, daysLeft: 10, type: '旧伤' }],
    lineup: { ...save.lineup, starters: save.lineup.starters.map((id, i) => (i === 1 ? '' : id)) },
  });
  const fixed = normalizeCareerLineup(broken, byId);
  assert.ok(!fixed.starters.includes(injuredId), 'injured player removed');
  assert.equal(fixed.starters.length, FORMATIONS[save.formation].length, 'empty slot filled');
  assert.ok(fixed.starters.every((id) => id && broken.squad.includes(id) && !broken.injuries.some((i) => i.playerId === id)), 'all starters healthy and owned');
  assert.equal(careerLineupIssue({ ...broken, lineup: fixed }), null, 'repaired lineup valid');
  const active = buildCareerUserTeam({ ...broken, lineup: fixed }, byId);
  assert.ok(active && active.players.length === 11, 'engine team builds from repaired lineup');
  console.log('5 旧存档修正：伤员移除、空位补齐、引擎可开赛');
}

// 6. 纯 AI 轮模拟不动用户本轮：轮次不变，AI 比赛完成
{
  const save = createCareer({ teamKey: 'FC Barcelona', manager: '测试', name: '测试', profiles, market });
  const next = simulateAiRound(save, profiles, byId);
  assert.equal(next.round, save.round, 'simulateAiRound does not advance round');
  const userFixture = next.fixtures.find((f) => f.round === save.round && (f.home === save.teamKey || f.away === save.teamKey))!;
  assert.equal(userFixture.played, false, 'user fixture untouched');
  const aiRound = next.fixtures.filter((f) => f.round === save.round && (f.home !== save.teamKey && f.away !== save.teamKey));
  assert.ok(aiRound.every((f) => f.played), 'AI fixtures simulated');
  console.log(`6 AI 轮模拟：${aiRound.length} 场 AI 比赛完成，用户本场未结算`);
}

// 7. 训练确定性 + 年龄
{
  const save = createCareer({ teamKey: 'FC Barcelona', manager: '测试', name: '测试', profiles, market });
  const a = { ...save, attrDeltas: { ...save.attrDeltas } };
  const b = { ...save, attrDeltas: { ...save.attrDeltas } };
  applyTraining(a, byId, market); applyTraining(b, byId, market);
  assert.deepEqual(a.attrDeltas, b.attrDeltas, 'training is deterministic');
  assert.ok(ageOf(save.squad[0], market) >= 15 && ageOf(save.squad[0], market) <= 42, 'age in valid range');
  assert.equal(ageOf(save.squad[0], market), ageOf(save.squad[0], market), 'age stable');
  console.log('7 训练确定性：同存档同状态结果一致，年龄可用');
}

void posToRole;
void autoStarters;
void buildInitialSquad;
void ({} as CareerMatchOutcome);
console.log('career-check: all passed');
