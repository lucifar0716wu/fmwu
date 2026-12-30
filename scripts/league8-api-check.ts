/** 非零退出：8 队 SQLite 服务 API 端到端校验（登录、改密、改队名、预算内选人、唯一归属）。 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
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
db.close();

const port = 4188;
const proc = spawn(process.execPath, ['--import', 'tsx', 'scripts/league8-server.ts', String(port)], {
  env: { ...process.env, LEAGUE8_DB: dbPath, LEAGUE8_HOST: '127.0.0.1', LEAGUE8_MARKET: 'dist/data/market-values.json' },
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
  // 未登录禁止写操作
  assert.equal((await post('/api/team', { name: 'X', short: 'X' })).status, 401);
  // 改队名
  assert.equal((await post('/api/team', { name: '我的球队', short: 'MY' }, token)).status, 200);
  assert.equal(((await (await fetch(base + '/api/state')).json()) as { teams: Array<{ name: string }> }).teams[0].name, '我的球队');
  // 改口令后旧口令失效、新口令生效
  assert.equal((await post('/api/password', { oldPasscode: passcodes.A1, newPasscode: 'new-secret-1' }, token)).status, 200);
  assert.equal((await post('/api/login', { accountId: 'A1', passcode: passcodes.A1 })).status, 401);
  assert.equal((await post('/api/login', { accountId: 'A1', passcode: 'new-secret-1' })).status, 200);
  // 预算内选人、唯一归属与超预算拒绝
  const mv = JSON.parse((await import('node:fs')).readFileSync('public/data/market-values.json', 'utf8')) as { entries: Array<{ id: string; marketValueEur: number }> };
  const sorted = mv.entries.slice().sort((a, b) => b.marketValueEur - a.marketValueEur);
  const p1 = sorted[0];
  const first = await post('/api/pick', { playerId: p1.id }, token);
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.equal((await post('/api/pick', { playerId: p1.id }, token)).status, 409);
  const login2 = await post('/api/login', { accountId: 'A2', passcode: passcodes.A2 });
  const token2 = String(login2.data.token);
  assert.equal((await post('/api/pick', { playerId: p1.id }, token2)).status, 409);
  // 连续签约直到超预算，验证预算不变式（p1 已在上面签下）
  let spent = p1.marketValueEur;
  let hitBudget = false;
  for (const e of sorted) {
    const r = await post('/api/pick', { playerId: e.id }, token);
    if (r.status === 200) spent += e.marketValueEur;
    else if (r.status === 409) continue; // 已被 A2 选中则跳过
    else { assert.equal(r.status, 400); assert.ok(String(r.data.error).includes('预算')); hitBudget = true; break; }
  }
  assert.ok(hitBudget, 'must hit budget limit');
  const st = await (await fetch(base + '/api/state')).json() as { teams: Array<{ budgetEur: number; picks: Array<{ playerId: string; priceEur: number }> }> };
  const team1 = st.teams[0];
  const total = team1.picks.reduce((s, p) => s + p.priceEur, 0);
  assert.equal(total, spent);
  assert.ok(total <= team1.budgetEur, 'budget invariant');
  // 改阵型与移除球员
  assert.equal((await post('/api/tactics', { formation: '4-2-3-1', formationOff: '4-4-2' }, token)).status, 200);
  assert.equal((await post('/api/tactics', { formation: '9-9-9' }, token)).status, 400);
  const removable = st.teams[0].picks[0]?.playerId;
  assert.ok(removable);
  assert.equal((await post('/api/pick', { playerId: removable, remove: true }, token)).status, 200);
  // 数据库口令确为哈希、非明文
  const raw = new DatabaseSync(dbPath);
  const acc = raw.prepare('SELECT passcode_hash FROM accounts WHERE id=?').get('A1') as { passcode_hash: string };
  assert.equal(acc.passcode_hash, hashPass('new-secret-1'));
  raw.close();
  console.log('league8-api-check: 登录/改密/改队名/预算内选人/唯一归属/阵型/持久化全部通过');
} finally {
  proc.kill();
  await new Promise((r) => setTimeout(r, 300));
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows 上子进程可能仍短暂占用临时目录 */ }
}
