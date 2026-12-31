/** 非零退出：8 队 SQLite 服务 API 端到端校验（登录、改密、改队名、分组选人、人数与位置上限、唯一归属）。 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPass, initDb, openDb, snapshot } from './league8-db';
import { LEAGUE8_IDS } from '../src/data/league8';

const dir = mkdtempSync(join(tmpdir(), 'fm-league8-api-'));
const dbPath = join(dir, 'test.db');
const passcodes = Object.fromEntries(LEAGUE8_IDS.map((id, i) => [id, `init-${i}-pass`]));
const db = openDb(dbPath);
initDb(db, passcodes);
assert.equal(snapshot(db).teams.length, 8);
assert.equal(snapshot(db).fixtures.length, 56);
const initSnap = snapshot(db);
assert.ok(initSnap.fixtures.every((f) => typeof f.scheduled_at === 'string'), 'every fixture must have a kickoff time');
assert.equal(initSnap.fixtures.find((f) => f.matchday === 1)?.scheduled_at, '2026-12-31T03:00:00.000Z', 'round 1 is 2026-12-31 11:00 Asia/Shanghai');
assert.equal(initSnap.fixtures.find((f) => f.matchday === 14)?.scheduled_at, '2027-01-03T12:00:00.000Z', 'round 14 is 2027-01-03 20:00 Asia/Shanghai');
db.close();

const port = 4188;
const proc = spawn(process.execPath, ['--import', 'tsx', 'scripts/league8-server.ts', String(port)], {
  env: { ...process.env, LEAGUE8_DB: dbPath, LEAGUE8_HOST: '127.0.0.1', LEAGUE8_MARKET: 'dist/data/market-values.json', LEAGUE8_DRAFT: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const base = `http://127.0.0.1:${port}`;
try {
  let ready = false;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(base + '/api/config')).ok) { ready = true; break; } } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(ready, 'server did not start');
  const post = async (path: string, body: unknown, token = '') => {
    const res = await fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: await res.json().catch(() => ({})) as Record<string, unknown> };
  };
  // 错口令拒绝
  assert.equal((await post('/api/login', { accountId: 'A1', passcode: 'wrong' })).status, 401);
  const login = await post('/api/login', { accountId: 'A1', passcode: passcodes.A1 });
  assert.equal(login.status, 200);
  const token = String(login.data.token);
  assert.ok(token);
  const sesRes = await fetch(base + '/api/session', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(sesRes.status, 200);
  const ses = await sesRes.json() as { accountId: string; teamId: string };
  assert.equal(ses.accountId, 'A1');
  assert.equal(ses.teamId, 'T1');
  assert.equal((await fetch(base + '/api/session')).status, 401);
  // 未登录禁止写操作
  assert.equal((await post('/api/team', { name: 'X', short: 'X' })).status, 401);
  // 改队名
  assert.equal((await post('/api/team', { name: '我的球队', short: 'MY' }, token)).status, 200);
  assert.equal(((await (await fetch(base + '/api/state')).json()) as { teams: Array<{ name: string }> }).teams[0].name, '我的球队');
  // 改口令后旧口令失效、新口令生效
  assert.equal((await post('/api/password', { oldPasscode: passcodes.A1, newPasscode: 'new-secret-1' }, token)).status, 200);
  assert.equal((await post('/api/login', { accountId: 'A1', passcode: passcodes.A1 })).status, 401);
  assert.equal((await post('/api/login', { accountId: 'A1', passcode: 'new-secret-1' })).status, 200);
  // 梦幻选秀分组：只能从自己组里选、最多 18 人、每位置有人数上限、全联赛不重复。
  const groups = JSON.parse(readFileSync('public/data/draft-groups.json', 'utf8')) as {
    maxSquad: number; groups: Record<string, Array<{ id: string; pos: string }>>;
  };
  const posOf = new Map<string, string>();
  for (const entries of Object.values(groups.groups)) for (const e of entries) posOf.set(e.id, e.pos);
  const a1 = groups.groups.A1.slice();
  const p1 = a1[0];
  const first = await post('/api/pick', { playerId: p1.id }, token);
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.equal((await post('/api/pick', { playerId: p1.id }, token)).status, 409);
  const login2 = await post('/api/login', { accountId: 'A2', passcode: passcodes.A2 });
  const token2 = String(login2.data.token);
  const cross = await post('/api/pick', { playerId: p1.id }, token2);
  assert.equal(cross.status, 400);
  assert.ok(String(cross.data.error).includes('选人池'));
  // A2 只能选 A2 组的人
  const p2 = groups.groups.A2[0];
  assert.equal((await post('/api/pick', { playerId: p2.id }, token2)).status, 200);
  // 非门将位置不再有 8 人上限：A2 选到 9 名后卫也应成功
  let a2Defenders = p2.pos === 'D' ? 1 : 0;
  const a2Picked = new Set<string>([p2.id]);
  for (const e of groups.groups.A2.filter((x) => x.pos === 'D' && x.id !== p2.id)) {
    if (a2Defenders >= 9) break;
    const r = await post('/api/pick', { playerId: e.id }, token2);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    a2Picked.add(e.id);
    a2Defenders++;
  }
  assert.ok(a2Defenders >= 9, 'should allow more than 8 defenders');
  for (const e of groups.groups.A2) {
    if (a2Picked.size >= 11) break;
    if (a2Picked.has(e.id)) continue;
    const r = await post('/api/pick', { playerId: e.id }, token2);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    a2Picked.add(e.id);
  }
  assert.equal(a2Picked.size, 11);
  // A1 按 3 门将 / 5 后卫 / 5 中场 / 5 前锋凑满 18 人，并验证门将上限 3。
  const targets: Record<string, number> = { G: 3, D: 5, M: 5, F: 5 };
  const counts: Record<string, number> = { G: 0, D: 0, M: 0, F: 0 };
  const picked = new Set<string>([p1.id]);
  counts[posOf.get(p1.id)!]++;
  const pickFrom = async (pos: string) => {
    const e = a1.find((x) => x.pos === pos && !picked.has(x.id));
    assert.ok(e, 'no player left for ' + pos);
    const r = await post('/api/pick', { playerId: e.id }, token);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    picked.add(e.id);
    counts[pos]++;
    return e;
  };
  while (counts.G < targets.G) await pickFrom('G');
  const extraGk = a1.find((x) => x.pos === 'G' && !picked.has(x.id));
  const gkOver = await post('/api/pick', { playerId: extraGk!.id }, token);
  assert.equal(gkOver.status, 400);
  assert.ok(String(gkOver.data.error).includes('位置'));
  for (const pos of ['D', 'M', 'F']) while (counts[pos] < targets[pos]) await pickFrom(pos);
  assert.equal(picked.size, 18, 'picked 18 players');
  const extra = a1.find((x) => !picked.has(x.id));
  const full = await post('/api/pick', { playerId: extra!.id }, token);
  assert.equal(full.status, 400);
  assert.ok(String(full.data.error).includes('最多选'));
  // 移出后可以重新选回
  const removable = [...picked][0];
  assert.equal((await post('/api/pick', { playerId: removable, remove: true }, token)).status, 200);
  assert.equal((await post('/api/pick', { playerId: removable }, token)).status, 200);
  const st = await (await fetch(base + '/api/state')).json() as { teams: Array<{ picks: Array<{ playerId: string; priceEur: number }> }> };
  const team1 = st.teams[0];
  assert.equal(team1.picks.length, 18, 'team must have 18 picks');
  // 阵型、首发、角色与全部战术参数保存
  const starters = team1.picks.slice(0, 11).map((p) => p.playerId);
  const starterZones = starters.map((_, i) => (i === 0 ? { col: 1, row: 2 } : null));
  const offStarters = [...starters].reverse();
  const offZones = starters.map((_, i) => (i === 1 ? { col: 2, row: 1 } : null));
  const offRoles = starters.map((_, i) => (i === 1 ? { role: 'CM', duty: 'support' } : {}));
  const saved = await post('/api/tactics', {
    formation: '4-2-3-1', formationOff: '4-4-2',
    tactics: { pressing: 0.8, tempo: 0.3, mentality: 1 },
    lineup: { starters, roles: [], zones: starterZones, offStarters, offZones, offRoles },
  }, token);
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  const st2 = await (await fetch(base + '/api/state')).json() as {
    teams: Array<{
      formation: string; formationOff: string; tactics: Record<string, number>;
      lineup: {
        starters: string[]; roles: Array<{ role: string; duty: string }>;
        zones: Array<{ col: number; row: number } | null>;
        offStarters: string[]; offZones: Array<{ col: number; row: number } | null>;
        offRoles: Array<{ role: string; duty: string }>;
      };
    }>;
  };
  const t1 = st2.teams[0];
  assert.equal(t1.formation, '4-2-3-1');
  assert.equal(t1.formationOff, '4-4-2');
  assert.equal(t1.tactics.pressing, 0.8);
  assert.equal(t1.tactics.tempo, 0.3);
  assert.deepEqual(t1.lineup.starters, starters);
  assert.equal(t1.lineup.roles.length, 11);
  assert.deepEqual(t1.lineup.zones[0], { col: 1, row: 2 });
  assert.equal(t1.lineup.zones.length, 11);
  assert.deepEqual(t1.lineup.offStarters, offStarters);
  assert.deepEqual(t1.lineup.offZones[1], { col: 2, row: 1 });
  assert.deepEqual(t1.lineup.offRoles[1], { role: 'CM', duty: 'support' });
  // 无球首发必须是同一批球员
  assert.equal((await post('/api/tactics', {
    formation: '4-2-3-1', formationOff: '4-4-2',
    lineup: { starters, roles: [], zones: starterZones, offStarters: [...starters.slice(0, 10), p2.id], offZones: [] },
  }, token)).status, 400);
  assert.equal((await post('/api/tactics', { formation: '9-9-9' }, token)).status, 400);
  // 首发必须是本队已选球员、不能重复、18 人时必须正好 11 人
  assert.equal((await post('/api/tactics', { formation: '4-2-3-1', lineup: { starters: [...starters.slice(0, 10), p2.id], roles: [] } }, token)).status, 400);
  assert.equal((await post('/api/tactics', { formation: '4-2-3-1', lineup: { starters: [starters[0], starters[0], ...starters.slice(2)], roles: [] } }, token)).status, 400);
  assert.equal((await post('/api/tactics', { formation: '4-2-3-1', lineup: { starters: starters.slice(0, 10), roles: [] } }, token)).status, 400);
  // 房间实时对战：创建/加入/状态/离开，房间结果不进入联赛赛程
  const created = await post('/api/room/create', {}, token);
  assert.equal(created.status, 200, JSON.stringify(created.data));
  const roomCode = String((created.data.room as { code: string }).code);
  assert.ok(/^[A-Z0-9]{4}$/.test(roomCode), 'room code format');
  assert.equal((await post('/api/room/join', { code: roomCode }, token)).status, 400, 'host cannot join own room');
  const joined = await post('/api/room/join', { code: roomCode }, token2);
  assert.equal(joined.status, 200, JSON.stringify(joined.data));
  const joinedRoom = joined.data.room as { status: string; seed: number; startedAt: number; homeTeam?: { name: string }; awayTeam?: { name: string } };
  assert.equal(joinedRoom.status, 'playing');
  assert.ok(Number.isInteger(joinedRoom.seed));
  assert.ok(joinedRoom.startedAt > Date.now() - 1000);
  assert.ok(joinedRoom.homeTeam?.name && joinedRoom.awayTeam?.name);
  const gotRoom = await (await fetch(`${base}/api/room?code=${roomCode}`, { headers: { Authorization: `Bearer ${token}` } })).json() as { room?: { status: string; guestAccountId?: string } };
  assert.equal(gotRoom.room?.status, 'playing');
  assert.equal(gotRoom.room?.guestAccountId, 'A2');
  assert.equal((await post('/api/room/leave', { code: roomCode }, token2)).status, 200);
  const gotWaiting = await (await fetch(`${base}/api/room?code=${roomCode}`, { headers: { Authorization: `Bearer ${token}` } })).json() as { room?: { status: string; guestAccountId?: string } };
  assert.equal(gotWaiting.room?.status, 'waiting');
  assert.equal(gotWaiting.room?.guestAccountId, undefined);
  assert.equal((await post('/api/room/join', { code: roomCode }, token2)).status, 200);
  assert.equal((await post('/api/room/leave', { code: roomCode }, token)).status, 200);
  assert.equal((await fetch(`${base}/api/room?code=${roomCode}`, { headers: { Authorization: `Bearer ${token}` } })).status, 404);
  // 试阵记录：不写联赛赛程，但能查询最近记录
  const result = await post('/api/test-result', {
    homeName: '我的球队', awayName: 'AI 队', homeShort: 'MY', awayShort: 'AI',
    homeColor: '#2f6fed', awayColor: '#d6453d', homeGoals: 2, awayGoals: 1,
    scorers: [{ side: 0, minute: '12′', player: '测试球员', assist: '队友', xg: 0.4 }],
    stats: { home: { shots: 9, onTarget: 4, xg: 1.5 }, away: { shots: 6, onTarget: 2, xg: 0.8 } },
  }, token);
  assert.equal(result.status, 200, JSON.stringify(result.data));
  const st3 = await (await fetch(base + '/api/state')).json() as {
    fixtures: Array<{ played: number }>;
    testMatches: Array<{ homeName: string; homeGoals: number; awayGoals: number; scorers: Array<{ player: string }> }>;
  };
  assert.equal(st3.testMatches[0].homeName, '我的球队');
  assert.equal(st3.testMatches[0].homeGoals, 2);
  assert.equal(st3.testMatches[0].awayGoals, 1);
  assert.equal(st3.testMatches[0].scorers[0].player, '测试球员');
  assert.equal(st3.fixtures.every((f) => f.played === 0), true, 'test result must not touch league fixtures');
  // 数据库口令确为哈希、非明文
  const raw = new DatabaseSync(dbPath);
  const acc = raw.prepare('SELECT passcode_hash FROM accounts WHERE id=?').get('A1') as { passcode_hash: string };
  assert.equal(acc.passcode_hash, hashPass('new-secret-1'));
  const fixture = raw.prepare('SELECT home_id, away_id FROM fixtures WHERE id=1').get() as { home_id: string; away_id: string };
  const scorer = {
    side: 0, minute: '10′', player: 'Event Scorer', playerId: 'event-scorer',
    assist: 'Event Assist', assistId: 'event-assist', teamId: fixture.home_id, xg: 0.4,
  };
  const events = [
    { id: 1, minute: '1′', type: 'kickoff', side: 0, teamId: fixture.home_id, teamName: 'H', teamShort: 'H', teamColor: '#fff', player: '', second: '', detail: '开球', xg: 0, card: '', score: [0, 0] },
    { id: 2, minute: '10′', type: 'goal', side: 0, teamId: fixture.home_id, teamName: 'H', teamShort: 'H', teamColor: '#fff', player: 'Event Scorer', second: 'Event Assist', detail: '进球', xg: 0.4, card: '', score: [2, 0] },
  ];
  raw.prepare(`UPDATE fixtures SET played=1, home_goals=2, away_goals=0, replay_json=?, scorers_json=?,
    stats_json=?, events_json=?, live_state_json='{}' WHERE id=1`).run(
    JSON.stringify({ version: 1, seed: 7, home: { name: 'H' }, away: { name: 'A' } }),
    JSON.stringify([scorer, { ...scorer, minute: '30′' }]), JSON.stringify({ home: { shots: 2, xg: 0.8 } }),
    JSON.stringify(events),
  );
  raw.close();
  const replayRes = await fetch(base + '/api/fixture/replay?id=1', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(replayRes.status, 200);
  const replay = await replayRes.json() as { version: number; seed: number };
  assert.equal(replay.version, 1);
  assert.equal(replay.seed, 7);
  assert.equal((await fetch(base + '/api/fixture/replay?id=2', { headers: { Authorization: `Bearer ${token}` } })).status, 404);
  const eventsRes = await fetch(base + '/api/fixture/events?id=1', { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(eventsRes.status, 200);
  const eventData = await eventsRes.json() as { events: Array<{ type: string }>; homeGoals: number };
  assert.equal(eventData.homeGoals, 2);
  assert.equal(eventData.events.length, 2);
  assert.equal(eventData.events[1].type, 'goal');
  const liveStateRes = await fetch(base + '/api/state');
  const liveState = await liveStateRes.json() as {
    topScorers: Array<{ playerName: string; goals: number }>;
    topAssists: Array<{ playerName: string; assists: number }>;
  };
  assert.equal(liveState.topScorers[0].playerName, 'Event Scorer');
  assert.equal(liveState.topScorers[0].goals, 2);
  assert.equal(liveState.topAssists[0].playerName, 'Event Assist');
  assert.equal(liveState.topAssists[0].assists, 2);
  console.log('league8-api-check: 登录/改密/改队名/分组选人(18人、门将3、位置上限)/唯一归属/阵型首发战术/持久化全部通过');
} finally {
  proc.kill();
  await new Promise((r) => setTimeout(r, 300));
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows 上子进程可能仍短暂占用临时目录 */ }
}
