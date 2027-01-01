/**
 * 8 队联赛本地服务：SQLite 持久化 + 静态托管 dist。
 *
 * 用法：npx tsx scripts/league8-server.ts [port]
 * 环境变量：LEAGUE8_DB（默认 data/league8.db）、LEAGUE8_HOST（默认 127.0.0.1）、
 *           LEAGUE8_TOKEN（公网隧道访问时必填，作为 Authorization: Bearer <token> 管理员令牌）。
 * 安全说明：口令只以 SHA-256 哈希入库；公网部署时必须设置 LEAGUE8_TOKEN，
 *           所有写操作需要有效令牌，避免匿名篡改他人球队。
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { hashPass, initDb, openDb, snapshot, type DbAccount } from './league8-db';
import { loadLeagueMatchProfiles } from './league8-runner';
import { applyLiveAction, applyMatchAction, liveFrameData, startDueLiveFixtures, tickLiveFixtures, type LiveAction } from './league8-live';
import { prepareFixtureMatch, storedEvents } from './league8-runner';
import { migrateLegacyReserve, openPack } from './league8-packs';
import { captureOfficialFrame, type OfficialFrame } from '../src/engine/official';
import { advance, DEFAULT_TACTICS, FORMATION_NAMES, FORMATIONS, clampTactics } from '../src/engine/engine';
import { ROLE_GROUP_INFO } from '../src/engine/roles';
import { roleGroupForZone } from '../src/engine/lineupGroups';
import { leagueOffSetupOf, type LeagueTeamForMatch } from '../src/data/league8Match';
import { fmtMatchMinute } from '../src/ui/format';
import type { Duty, MatchState, Side, TacticRoleId, Tactics, Team } from '../src/engine/types';

const port = Number(process.argv[2] ?? process.env.PORT ?? 4173);
const host = process.env.LEAGUE8_HOST || '127.0.0.1';
const adminToken = process.env.LEAGUE8_TOKEN || '';
const db = openDb();
const passcardsPath = 'docs/validation/league8-passcards.local.json';
if (existsSync(passcardsPath)) {
  const cards = JSON.parse(readFileSync(passcardsPath, 'utf8')) as { accounts: Record<string, string> };
  initDb(db, cards.accounts);
}
migrateLegacyReserve(db);
const matchProfiles = loadLeagueMatchProfiles();

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};
const market = new Map<string, number>();
const marketPath = process.env.LEAGUE8_MARKET || 'public/data/market-values.json';
if (existsSync(marketPath)) {
  const mv = JSON.parse(readFileSync(marketPath, 'utf8')) as { entries: Array<{ id: string; marketValueEur: number }> };
  for (const e of mv.entries) market.set(e.id, e.marketValueEur);
}

/**
 * 8 队梦幻选秀分组：每个账号只能从自己的组里选人，组与组互不重叠（球员全联赛唯一）。
 * 规则：最多 18 人；门将 2–3 人，其余位置各 5–8 人。
 */
type DraftGroupEntry = { id: string; pos: string; ability: number };
type DraftGroupsFile = {
  maxSquad: number;
  positionMin: Record<string, number>;
  positionMax: Record<string, number>;
  groups: Record<string, DraftGroupEntry[]>;
};
const groupOf = new Map<string, string>();
const posOf = new Map<string, string>();
let draftMaxSquad = 18;
let draftPositionMin: Record<string, number> = { G: 2, D: 0, M: 0, F: 0 };
let draftPositionMax: Record<string, number> = { G: 3, D: 18, M: 18, F: 18 };
{
  const groupsPath = [process.env.LEAGUE8_GROUPS, 'public/data/draft-groups.json', 'dist/data/draft-groups.json']
    .find((p) => p && existsSync(p));
  if (!groupsPath) throw new Error('找不到 draft-groups.json，请先运行 npx tsx scripts/build-draft-groups.ts');
  const file = JSON.parse(readFileSync(groupsPath, 'utf8')) as DraftGroupsFile;
  draftMaxSquad = file.maxSquad;
  if (file.positionMin) draftPositionMin = file.positionMin;
  if (file.positionMax) draftPositionMax = file.positionMax;
  for (const [account, entries] of Object.entries(file.groups)) {
    for (const e of entries) {
      groupOf.set(e.id, account);
      posOf.set(e.id, e.pos);
    }
  }
  console.log('draft groups loaded', Object.keys(file.groups).length, 'groups', groupOf.size, 'players');
}

type Session = { token: string; accountId: string; teamId: string; exp: number };
const sessions = new Map<string, Session>();
function newSession(a: DbAccount): string {
  const token = randomBytes(24).toString('hex');
  sessions.set(token, { token, accountId: a.id, teamId: a.team_id, exp: Date.now() + 7 * 86400_000 });
  return token;
}
function auth(req: import('node:http').IncomingMessage): Session | null {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  const s = sessions.get(token);
  if (!s || s.exp < Date.now()) return null;
  return s;
}
function adminOk(req: import('node:http').IncomingMessage): boolean {
  if (!adminToken) return true;
  return req.headers['x-admin-token'] === adminToken || req.headers.authorization === `Bearer ${adminToken}`;
}

function send(res: import('node:http').ServerResponse, code: number, body: unknown, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

async function body(req: import('node:http').IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) as Record<string, unknown> : {};
}

function teamOf(db: DatabaseSync, session: Session) {
  return db.prepare('SELECT * FROM teams WHERE id=?').get(session.teamId) as unknown as {
    id: string; name: string; short: string; color: string; color2: string;
    owner_account_id: string; budget_eur: number; formation: string; formation_off: string;
    roles_json: string; tactics_json: string; lineup_json: string;
    ai_tactics: number; ai_subs: number; updated_at: string;
  } | undefined;
}
type TeamSnapshot = ReturnType<typeof snapshot>['teams'][number];
type Room = {
  code: string;
  createdAt: number;
  status: 'waiting' | 'playing' | 'finished';
  hostAccountId: string;
  guestAccountId?: string;
  hostTeamId: string;
  guestTeamId?: string;
  homeTeam?: TeamSnapshot;
  awayTeam?: TeamSnapshot;
  seed?: number;
  startedAt?: number;
};
const rooms = new Map<string, Room>();
type RoomMatch = {
  s: MatchState;
  homeBuilt: Team;
  awayBuilt: Team;
  frames: OfficialFrame[];
  lastWall: number;
  lastFrameT: number;
};
const roomMatches = new Map<string, RoomMatch>();

function buildRoomMatch(room: Room): boolean {
  if (!room.homeTeam || !room.awayTeam || !room.seed) return false;
  const home = room.homeTeam as unknown as LeagueTeamForMatch;
  const away = room.awayTeam as unknown as LeagueTeamForMatch;
  const homeProfiles = home.picks.map((p) => matchProfiles.get(p.playerId)).filter((p) => !!p);
  const awayProfiles = away.picks.map((p) => matchProfiles.get(p.playerId)).filter((p) => !!p);
  if (homeProfiles.length < 11 || awayProfiles.length < 11) return false;
  const { s, homeTeam, awayTeam } = prepareFixtureMatch(home, away, homeProfiles as never, awayProfiles as never, room.seed);
  roomMatches.set(room.code, {
    s, homeBuilt: homeTeam, awayBuilt: awayTeam,
    frames: [captureOfficialFrame(s, true)], lastWall: 0, lastFrameT: s.t,
  });
  return true;
}

function roomSnapshot(room: Room, m: RoomMatch) {
  return {
    version: 1, seed: room.seed,
    home: m.homeBuilt, away: m.awayBuilt,
    homeTactics: room.homeTeam?.tactics, awayTactics: room.awayTeam?.tactics,
    homeOff: room.homeTeam ? leagueOffSetupOf(room.homeTeam as unknown as LeagueTeamForMatch) : undefined,
    awayOff: room.awayTeam ? leagueOffSetupOf(room.awayTeam as unknown as LeagueTeamForMatch) : undefined,
  };
}

function pruneRooms(): void {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const end = room.startedAt ?? room.createdAt;
    if (now - end > 30 * 60_000) rooms.delete(code);
  }
}
function newRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (const b of randomBytes(4)) code += chars[b % chars.length];
    if (!rooms.has(code)) return code;
  }
  throw Error('无法生成房间号');
}
function teamSnapshotFor(accountId: string): TeamSnapshot | undefined {
  const state = snapshot(db);
  const account = state.accounts.find((a) => a.id === accountId);
  return account ? state.teams.find((t) => t.id === account.teamId) : undefined;
}
function roomView(room: Room) {
  return { ...room, now: Date.now() };
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${host}:${port}`);
    const path = url.pathname;
    if (path === '/api/config' && req.method === 'GET') {
      return send(res, 200, {
        adminRequired: !!adminToken, db: 'sqlite', draftMode: 'groups', maxSquad: draftMaxSquad,
        positionMin: draftPositionMin, positionMax: draftPositionMax,
      });
    }
    if (path.startsWith('/api/')) {
      if (path === '/api/state' && req.method === 'GET') return send(res, 200, snapshot(db));
      if (path === '/api/login' && req.method === 'POST') {
        const b = await body(req);
        const acc = db.prepare('SELECT * FROM accounts WHERE id=?').get(String(b.accountId || '')) as unknown as DbAccount | undefined;
        if (!acc || acc.passcode_hash !== hashPass(String(b.passcode || ''))) return send(res, 401, { error: '账号或口令错误' });
        return send(res, 200, { token: newSession(acc), accountId: acc.id, teamId: acc.team_id, mustChange: !!acc.must_change, state: snapshot(db), adminRequired: !!adminToken });
      }
      if (path === '/api/test-result' && req.method === 'POST') {
        if (!adminOk(req)) return send(res, 401, { error: '需要管理员令牌' });
        const b = await body(req);
        const homeName = String(b.homeName || '').slice(0, 40);
        const awayName = String(b.awayName || '').slice(0, 40);
        if (!homeName || !awayName) return send(res, 400, { error: '缺少球队名' });
        const goals = (v: unknown) => Math.max(0, Math.min(99, Math.trunc(Number(v) || 0)));
        const scorers = Array.isArray(b.scorers) ? b.scorers.slice(0, 40) : [];
        const stats = b.stats && typeof b.stats === 'object' ? b.stats : {};
        db.prepare(`INSERT INTO test_matches
          (at,home_name,away_name,home_short,away_short,home_color,away_color,home_goals,away_goals,scorers_json,stats_json)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
          new Date().toISOString(), homeName, awayName,
          String(b.homeShort || '').slice(0, 8), String(b.awayShort || '').slice(0, 8),
          String(b.homeColor || '').slice(0, 16), String(b.awayColor || '').slice(0, 16),
          goals(b.homeGoals), goals(b.awayGoals), JSON.stringify(scorers), JSON.stringify(stats),
        );
        return send(res, 200, { ok: true, state: snapshot(db) });
      }
      if (!adminOk(req)) return send(res, 401, { error: '需要管理员令牌' });
      const s = auth(req);
      if (!s) return send(res, 401, { error: '未登录或会话已过期' });
      if (path === '/api/session' && req.method === 'GET') {
        const acc = db.prepare('SELECT must_change FROM accounts WHERE id=?').get(s.accountId) as { must_change: number } | undefined;
        return send(res, 200, { accountId: s.accountId, teamId: s.teamId, mustChange: !!acc?.must_change });
      }
      if (path === '/api/logout' && req.method === 'POST') { sessions.delete(s.token); return send(res, 200, { ok: true }); }
      if (path === '/api/password' && req.method === 'POST') {
        const b = await body(req);
        const oldHash = hashPass(String(b.oldPasscode || ''));
        const next = String(b.newPasscode || '');
        if (next.length < 6) return send(res, 400, { error: '新口令至少 6 位' });
        const acc = db.prepare('SELECT * FROM accounts WHERE id=?').get(s.accountId) as unknown as DbAccount;
        if (acc.passcode_hash !== oldHash) return send(res, 400, { error: '原口令错误' });
        db.prepare('UPDATE accounts SET passcode_hash=?, must_change=0 WHERE id=?').run(hashPass(next), s.accountId);
        return send(res, 200, { ok: true, state: snapshot(db) });
      }
      if (path === '/api/team' && req.method === 'POST') {
        const b = await body(req);
        const name = String(b.name || '').trim();
        const short = String(b.short || '').trim().toUpperCase();
        if (!name || name.length > 24) return send(res, 400, { error: '队名须为 1–24 字' });
        if (!short || short.length > 5) return send(res, 400, { error: '简称须为 1–5 字符' });
        const color = /^#[0-9a-f]{6}$/i.test(String(b.color || '')) ? String(b.color) : undefined;
        const t = teamOf(db, s)!;
        db.prepare('UPDATE teams SET name=?, short=?, color=?, updated_at=? WHERE id=?')
          .run(name, short, color || t.color, new Date().toISOString(), s.teamId);
        return send(res, 200, { ok: true, state: snapshot(db) });
      }
      if (path === '/api/pick' && req.method === 'POST') {
        if (process.env.LEAGUE8_DRAFT !== '1') {
          return send(res, 403, { error: '选球员已关闭；球员现在只通过卡包获得' });
        }
        const b = await body(req);
        const playerId = String(b.playerId || '');
        const price = market.get(playerId);
        if (price == null) return send(res, 400, { error: '球员不在身价表中' });
        const group = groupOf.get(playerId);
        if (!group) return send(res, 400, { error: '球员不在分组池中' });
        if (group !== s.accountId) return send(res, 400, { error: `该球员属于 ${group} 组，不在你的选人池` });
        const now = new Date().toISOString();
        if (b.remove) {
          const del = db.prepare('DELETE FROM picks WHERE team_id=? AND player_id=?').run(s.teamId, playerId);
          if (!del.changes) return send(res, 400, { error: '该球员不属于本队' });
          db.prepare('DELETE FROM team_cards WHERE team_id=? AND player_id=?').run(s.teamId, playerId);
        } else {
          const reserved = db.prepare("SELECT options_json FROM packs WHERE status='pending'").all() as Array<{ options_json: string }>;
          if (reserved.some((r) => (JSON.parse(r.options_json || '[]') as Array<{ playerId: string }>).some((o) => o.playerId === playerId))) {
            return send(res, 409, { error: '该球员正在某个待开卡包中，先开包后再选' });
          }
          const exists = db.prepare('SELECT team_id FROM picks WHERE player_id=?').get(playerId) as { team_id: string } | undefined;
          if (exists) return send(res, 409, { error: exists.team_id === s.teamId ? '已在本队名单中' : '该球员已被其他球队选走' });
          const cardExists = db.prepare('SELECT team_id FROM team_cards WHERE player_id=?').get(playerId) as { team_id: string } | undefined;
          if (cardExists) return send(res, 409, { error: cardExists.team_id === s.teamId ? '已在你的卡片库中' : '该球员已被其他球队选走' });
          const picked = db.prepare('SELECT player_id FROM picks WHERE team_id=?').all(s.teamId) as Array<{ player_id: string }>;
          if (picked.length >= draftMaxSquad) return send(res, 400, { error: `最多选 ${draftMaxSquad} 人` });
          const counts: Record<string, number> = { G: 0, D: 0, M: 0, F: 0 };
          for (const p of picked) {
            const pos = posOf.get(p.player_id);
            if (pos) counts[pos] = (counts[pos] ?? 0) + 1;
          }
          const pos = posOf.get(playerId) ?? 'M';
          const cap = draftPositionMax[pos] ?? 8;
          if ((counts[pos] ?? 0) >= cap) return send(res, 400, { error: `该位置最多 ${cap} 人` });
          // 保证剩余名额仍能补齐各位置最低人数，避免选到无法成队。
          const nextCounts: Record<string, number> = { ...counts, [pos]: (counts[pos] ?? 0) + 1 };
          const remainingSlots = draftMaxSquad - (picked.length + 1);
          const need = Object.entries(draftPositionMin).reduce((sum, [k, min]) => sum + Math.max(0, min - (nextCounts[k] ?? 0)), 0);
          if (need > remainingSlots) {
            return send(res, 400, { error: `位置不均衡：剩余 ${remainingSlots} 个名额不足以补齐最低人数` });
          }
          db.prepare('INSERT INTO picks (team_id,player_id,price_eur,picked_at) VALUES (?,?,?,?)').run(s.teamId, playerId, price, now);
          db.prepare('INSERT OR IGNORE INTO team_cards(team_id,player_id,price_eur,source,acquired_at) VALUES (?,?,?,?,?)')
            .run(s.teamId, playerId, price, 'draft', now);
        }
        db.prepare('UPDATE teams SET updated_at=? WHERE id=?').run(now, s.teamId);
        return send(res, 200, { ok: true, state: snapshot(db) });
      }
      if (path === '/api/tactics' && req.method === 'POST') {
        const b = await body(req);
        const formation = String(b.formation || '4-3-3');
        const formationOff = String(b.formationOff || '');
        if (!FORMATION_NAMES.includes(formation) || (formationOff && !FORMATION_NAMES.includes(formationOff))) {
          return send(res, 400, { error: '阵型无效' });
        }
        const t = teamOf(db, s)!;
        const aiTactics = b.aiTactics === undefined ? !!t.ai_tactics : !!b.aiTactics;
        const aiSubs = b.aiSubs === undefined ? !!t.ai_subs : !!b.aiSubs;
        const prevTactics = JSON.parse(t.tactics_json || '{}') as Partial<Tactics>;
        const sentTactics = (b.tactics && typeof b.tactics === 'object' ? b.tactics : {}) as Partial<Tactics>;
        const tactics = clampTactics(sentTactics, { ...DEFAULT_TACTICS, ...prevTactics });
        let lineup = JSON.parse(t.lineup_json || '{}') as unknown;
        if (b.lineup && typeof b.lineup === 'object') {
          const raw = b.lineup as {
            starters?: unknown; roles?: unknown; zones?: unknown; offStarters?: unknown; offZones?: unknown; offRoles?: unknown;
          };
          const starters = Array.isArray(raw.starters) ? raw.starters.map(String) : [];
          const roleRows = Array.isArray(raw.roles) ? raw.roles : [];
          const zoneRows = Array.isArray(raw.zones) ? raw.zones : [];
          const offRows = Array.isArray(raw.offStarters) ? raw.offStarters.map(String) : [];
          const offZoneRows = Array.isArray(raw.offZones) ? raw.offZones : [];
          const offRoleRows = Array.isArray(raw.offRoles) ? raw.offRoles : [];
          const picked = db.prepare('SELECT player_id FROM picks WHERE team_id=?').all(s.teamId) as Array<{ player_id: string }>;
          const pickedIds = new Set(picked.map((p) => p.player_id));
          const slots = FORMATIONS[formation];
          if (starters.length > slots.length) return send(res, 400, { error: '首发人数超过阵型槽位' });
          if (starters.length !== new Set(starters).size) return send(res, 400, { error: '首发有重复球员' });
          if (starters.some((id) => !pickedIds.has(id))) return send(res, 400, { error: '首发必须是本队已选球员' });
          if (pickedIds.size >= slots.length && starters.length !== slots.length) {
            return send(res, 400, { error: `需要选出 ${slots.length} 名首发` });
          }
          const zones = starters.map((_, i) => {
            const z = zoneRows[i] as { col?: unknown; row?: unknown } | null | undefined;
            const col = Number(z?.col), row = Number(z?.row);
            return z && Number.isInteger(col) && Number.isInteger(row) && col >= 0 && col < 5 && row >= 0 && row < 5
              ? { col, row } : null;
          });
          const roles = starters.map((_, i) => {
            const slot = slots[i];
            const info = ROLE_GROUP_INFO[roleGroupForZone(slot.role, slot.group, zones[i])];
            const r = roleRows[i] as { role?: string; duty?: string } | undefined;
            const role = r?.role && info.roles.includes(r.role as TacticRoleId) ? r.role as TacticRoleId : info.defaultRole;
            const duty = r?.duty && info.duties.includes(r.duty as Duty) ? r.duty as Duty : info.defaultDuty;
            return { role, duty };
          });
          let offStarters: string[] = [];
          let offZones: Array<{ col: number; row: number } | null> = [];
          let offRoles: Array<{ role: TacticRoleId; duty: Duty }> = [];
          if (formationOff && starters.length === slots.length) {
            const offSlots = FORMATIONS[formationOff];
            if (offRows.length !== offSlots.length) return send(res, 400, { error: `无球首发需要 ${offSlots.length} 人` });
            if (new Set(offRows).size !== offRows.length) return send(res, 400, { error: '无球首发有重复球员' });
            const starterSet = new Set(starters);
            if (offRows.some((id) => !starterSet.has(id))) {
              return send(res, 400, { error: '无球首发必须和持球首发是同一批球员' });
            }
            offStarters = offRows;
            offZones = offRows.map((_, i) => {
              const z = offZoneRows[i] as { col?: unknown; row?: unknown } | null | undefined;
              const col = Number(z?.col), row = Number(z?.row);
              return z && Number.isInteger(col) && Number.isInteger(row) && col >= 0 && col < 5 && row >= 0 && row < 5
                ? { col, row } : null;
            });
            offRoles = offRows.map((_, i) => {
              const slot = offSlots[i];
              const info = ROLE_GROUP_INFO[roleGroupForZone(slot.role, slot.group, offZones[i])];
              const r = offRoleRows[i] as { role?: string; duty?: string } | undefined;
              const role = r?.role && info.roles.includes(r.role as TacticRoleId) ? r.role as TacticRoleId : info.defaultRole;
              const duty = r?.duty && info.duties.includes(r.duty as Duty) ? r.duty as Duty : info.defaultDuty;
              return { role, duty };
            });
          }
          lineup = { starters, roles, zones, offStarters, offZones, offRoles };
        }
        const nowIso = new Date().toISOString();
        db.prepare('UPDATE teams SET formation=?, formation_off=?, tactics_json=?, lineup_json=?, ai_tactics=?, ai_subs=?, updated_at=? WHERE id=?')
          .run(formation, formationOff, JSON.stringify(tactics), JSON.stringify(lineup), aiTactics ? 1 : 0, aiSubs ? 1 : 0, nowIso, s.teamId);
        db.prepare(`UPDATE lineup_presets SET formation=?, formation_off=?, tactics_json=?, lineup_json=?,
          ai_tactics=?, ai_subs=?, updated_at=? WHERE team_id=? AND active=1`)
          .run(formation, formationOff, JSON.stringify(tactics), JSON.stringify(lineup), aiTactics ? 1 : 0, aiSubs ? 1 : 0, nowIso, s.teamId);
        return send(res, 200, { ok: true, state: snapshot(db) });
      }
      if (path === '/api/presets/save' && req.method === 'POST') {
        const b = await body(req);
        const name = String(b.name || '').trim();
        if (!name || name.length > 30) return send(res, 400, { error: '方案名需为 1–30 字' });
        const dup = db.prepare('SELECT 1 FROM lineup_presets WHERE team_id=? AND name=?').get(s.teamId, name);
        if (dup) return send(res, 409, { error: '已有同名方案' });
        const t = teamOf(db, s)!;
        const nowIso = new Date().toISOString();
        const r = db.prepare(`INSERT INTO lineup_presets
          (team_id,name,formation,formation_off,tactics_json,lineup_json,ai_tactics,ai_subs,active,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,1,?,?)`).run(
          s.teamId, name, t.formation, t.formation_off, t.tactics_json, t.lineup_json,
          t.ai_tactics, t.ai_subs, nowIso, nowIso,
        );
        db.prepare('UPDATE lineup_presets SET active=0 WHERE team_id=? AND id<>?').run(s.teamId, Number(r.lastInsertRowid));
        return send(res, 200, { ok: true, state: snapshot(db) });
      }
      if (path === '/api/presets/activate' && req.method === 'POST') {
        const b = await body(req);
        const id = Number(b.id || 0);
        const preset = db.prepare('SELECT * FROM lineup_presets WHERE id=? AND team_id=?').get(id, s.teamId) as
          { id: number; formation: string; formation_off: string; tactics_json: string; lineup_json: string; ai_tactics: number; ai_subs: number } | undefined;
        if (!preset) return send(res, 404, { error: '阵容方案不存在' });
        const nowIso = new Date().toISOString();
        db.prepare(`UPDATE teams SET formation=?, formation_off=?, tactics_json=?, lineup_json=?,
          ai_tactics=?, ai_subs=?, updated_at=? WHERE id=?`).run(
          preset.formation, preset.formation_off, preset.tactics_json, preset.lineup_json,
          preset.ai_tactics, preset.ai_subs, nowIso, s.teamId,
        );
        db.prepare('UPDATE lineup_presets SET active=CASE WHEN id=? THEN 1 ELSE 0 END WHERE team_id=?').run(id, s.teamId);
        return send(res, 200, { ok: true, state: snapshot(db) });
      }
      if (path === '/api/presets/delete' && req.method === 'POST') {
        const b = await body(req);
        const id = Number(b.id || 0);
        const preset = db.prepare('SELECT id,active FROM lineup_presets WHERE id=? AND team_id=?').get(id, s.teamId) as
          { id: number; active: number } | undefined;
        if (!preset) return send(res, 404, { error: '阵容方案不存在' });
        if (preset.active) {
          const total = (db.prepare('SELECT COUNT(*) AS n FROM lineup_presets WHERE team_id=?').get(s.teamId) as { n: number }).n;
          if (total <= 1) return send(res, 400, { error: '至少保留一套阵容方案' });
          const other = db.prepare('SELECT * FROM lineup_presets WHERE team_id=? AND id<>? ORDER BY id LIMIT 1').get(s.teamId, id) as
            { id: number; formation: string; formation_off: string; tactics_json: string; lineup_json: string; ai_tactics: number; ai_subs: number } | undefined;
          if (!other) return send(res, 400, { error: '没有可切换的方案' });
          const nowIso = new Date().toISOString();
          db.prepare(`UPDATE teams SET formation=?, formation_off=?, tactics_json=?, lineup_json=?,
            ai_tactics=?, ai_subs=?, updated_at=? WHERE id=?`).run(
            other.formation, other.formation_off, other.tactics_json, other.lineup_json,
            other.ai_tactics, other.ai_subs, nowIso, s.teamId,
          );
          db.prepare('UPDATE lineup_presets SET active=CASE WHEN id=? THEN 1 ELSE 0 END WHERE team_id=?').run(other.id, s.teamId);
        }
        db.prepare('DELETE FROM lineup_presets WHERE id=? AND team_id=?').run(id, s.teamId);
        return send(res, 200, { ok: true, state: snapshot(db) });
      }
      if (path === '/api/room/create' && req.method === 'POST') {
        pruneRooms();
        const picked = db.prepare('SELECT COUNT(*) AS n FROM picks WHERE team_id=?').get(s.teamId) as { n: number };
        if (picked.n < 11) return send(res, 400, { error: '请先选满 11 人并保存阵型后再开房间' });
        for (const [code, room] of rooms) {
          if (room.hostAccountId === s.accountId && room.status === 'waiting') rooms.delete(code);
        }
        const room: Room = {
          code: newRoomCode(), createdAt: Date.now(), status: 'waiting',
          hostAccountId: s.accountId, hostTeamId: s.teamId,
          homeTeam: teamSnapshotFor(s.accountId),
        };
        rooms.set(room.code, room);
        return send(res, 200, { room: roomView(room) });
      }
      if (path === '/api/room/join' && req.method === 'POST') {
        pruneRooms();
        const b = await body(req);
        const code = String(b.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) return send(res, 400, { error: '房间不存在或已过期' });
        if (room.hostAccountId === s.accountId) return send(res, 400, { error: '不能加入自己创建的房间' });
        if (room.status !== 'waiting' || room.guestAccountId) return send(res, 409, { error: '房间已满或已开始' });
        const picked = db.prepare('SELECT COUNT(*) AS n FROM picks WHERE team_id=?').get(s.teamId) as { n: number };
        if (picked.n < 11) return send(res, 400, { error: '请先选满 11 人并保存阵型后再加入房间' });
        const homeTeam = teamSnapshotFor(room.hostAccountId);
        const awayTeam = teamSnapshotFor(s.accountId);
        if (!homeTeam || !awayTeam) return send(res, 400, { error: '双方球队数据不完整' });
        room.guestAccountId = s.accountId;
        room.guestTeamId = s.teamId;
        room.homeTeam = homeTeam;
        room.awayTeam = awayTeam;
        room.seed = Math.floor(Math.random() * 0x7fffffff) || 1;
        room.startedAt = Date.now() + 3000;
        room.status = 'playing';
        if (!buildRoomMatch(room)) {
          rooms.delete(code);
          return send(res, 400, { error: '无法建立服务器权威房间比赛' });
        }
        return send(res, 200, { room: roomView(room) });
      }
      if (path === '/api/room' && req.method === 'GET') {
        pruneRooms();
        const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) return send(res, 404, { error: '房间不存在或已过期' });
        return send(res, 200, { room: roomView(room) });
      }
      if (path === '/api/room/leave' && req.method === 'POST') {
        const b = await body(req);
        const code = String(b.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) return send(res, 200, { ok: true });
        if (room.hostAccountId === s.accountId) {
          rooms.delete(code);
          roomMatches.delete(code);
        } else if (room.guestAccountId === s.accountId) {
          room.guestAccountId = undefined;
          room.guestTeamId = undefined;
          room.awayTeam = undefined;
          room.seed = undefined;
          room.startedAt = undefined;
          room.status = 'waiting';
          roomMatches.delete(code);
        }
        return send(res, 200, { ok: true });
      }
      if (path === '/api/packs/open' && req.method === 'POST') {
        const b = await body(req);
        const replaces = Array.isArray(b.replacePlayerIds) ? b.replacePlayerIds.map(String) : [];
        const r = openPack(db, s.teamId, Number(b.packId || 0), b.pickIndex === undefined ? undefined : Number(b.pickIndex), replaces, b.takeNone === true);
        if (!r.ok) return send(res, 400, { error: r.error || '无法打开卡包' });
        return send(res, 200, { ok: true, cards: r.cards, state: snapshot(db) });
      }
      if (path === '/api/room/frames' && req.method === 'GET') {
        const code = String(url.searchParams.get('code') || '').trim().toUpperCase();
        const from = Math.max(0, Math.trunc(Number(url.searchParams.get('from') || 0)));
        const room = rooms.get(code);
        const m = roomMatches.get(code);
        if (!room || !m || !room.startedAt) return send(res, 404, { error: '房间比赛不存在' });
        return send(res, 200, {
          code, snapshot: roomSnapshot(room, m),
          frames: m.frames.slice(from), totalFrames: m.frames.length,
          events: storedEvents(m.s, { home_id: room.hostTeamId, away_id: room.guestTeamId! },
            m.homeBuilt, m.awayBuilt),
          live: m.s.done ? null : {
            status: 'live', t: m.s.t, clock: m.s.clock, half: m.s.half, phase: m.s.phase,
            minute: fmtMatchMinute(m.s.clock, m.s.half),
            homeGoals: m.s.stats[0].goals, awayGoals: m.s.stats[1].goals,
            lastEvent: null,
          },
        });
      }
      if (path === '/api/room/action' && req.method === 'POST') {
        const b = await body(req);
        const code = String(b.code || '').trim().toUpperCase();
        const room = rooms.get(code);
        const m = roomMatches.get(code);
        if (!room || !m) return send(res, 404, { error: '房间比赛不存在' });
        const side: Side | -1 = room.hostAccountId === s.accountId ? 0
          : room.guestAccountId === s.accountId ? 1 : -1;
        if (side < 0) return send(res, 403, { error: '只能调整自己的球队' });
        const result = applyMatchAction(m.s, side as Side, b.action as LiveAction);
        if (!result.ok) return send(res, 400, { error: result.error || '动作未被接受' });
        return send(res, 200, { ok: true });
      }
      if (path === '/api/fixture/frames' && req.method === 'GET') {
        const id = Number(url.searchParams.get('id') || 0);
        const from = Math.max(0, Math.trunc(Number(url.searchParams.get('from') || 0)));
        const row = db.prepare('SELECT live_json, replay_json, frames_json, events_json, played FROM fixtures WHERE id=?').get(id) as
          { live_json: string | null; replay_json: string | null; frames_json: string; events_json: string; played: number } | undefined;
        if (!row) return send(res, 404, { error: '比赛不存在' });
        const live = liveFrameData(id, from);
        if (live) {
          return send(res, 200, {
            fixtureId: id, snapshot: row.live_json ? JSON.parse(row.live_json) : null,
            frames: live.frames, totalFrames: live.totalFrames, events: live.events, live: live.live,
          });
        }
        const allFrames = JSON.parse(row.frames_json || '[]') as unknown[];
        return send(res, 200, {
          fixtureId: id, snapshot: row.replay_json ? JSON.parse(row.replay_json) : null,
          frames: allFrames.slice(from), totalFrames: allFrames.length,
          events: JSON.parse(row.events_json || '[]'), live: null,
        });
      }
      if (path === '/api/fixture/action' && req.method === 'POST') {
        const b = await body(req);
        const id = Number(b.fixtureId || 0);
        const row = db.prepare('SELECT home_id, away_id, played FROM fixtures WHERE id=?').get(id) as
          { home_id: string; away_id: string; played: number } | undefined;
        if (!row) return send(res, 404, { error: '比赛不存在' });
        const side = row.home_id === s.teamId ? 0 : row.away_id === s.teamId ? 1 : -1;
        if (side < 0) return send(res, 403, { error: '只能调整自己的球队' });
        const result = applyLiveAction(id, side as 0 | 1, b.action as LiveAction);
        if (!result.ok) return send(res, 400, { error: result.error || '动作未被接受' });
        return send(res, 200, { ok: true });
      }
      if (path === '/api/fixture/replay' && req.method === 'GET') {
        const id = Number(url.searchParams.get('id') || 0);
        const row = db.prepare('SELECT replay_json FROM fixtures WHERE id=? AND played=1').get(id) as { replay_json: string | null } | undefined;
        if (!row?.replay_json) return send(res, 404, { error: '录像不存在' });
        return send(res, 200, JSON.parse(row.replay_json));
      }
      if (path === '/api/fixture/live' && req.method === 'GET') {
        const id = Number(url.searchParams.get('id') || 0);
        const row = db.prepare(`SELECT live_json, live_state_json, played FROM fixtures WHERE id=?`).get(id) as
          { live_json: string | null; live_state_json: string | null; played: number } | undefined;
        if (!row?.live_json) return send(res, 404, { error: '直播不存在' });
        if (row.played) return send(res, 409, { error: '直播已经结束，请刷新赛程看录像' });
        return send(res, 200, {
          ...JSON.parse(row.live_json),
          fixtureId: id,
          live: row.live_state_json ? JSON.parse(row.live_state_json) : {},
        });
      }
      if (path === '/api/fixture/events' && req.method === 'GET') {
        const id = Number(url.searchParams.get('id') || 0);
        const row = db.prepare(`SELECT id, matchday, home_id, away_id, home_goals, away_goals, played, played_at,
          scorers_json, stats_json, events_json, ratings_json FROM fixtures WHERE id=?`).get(id) as {
            id: number; matchday: number; home_id: string; away_id: string;
            home_goals: number | null; away_goals: number | null; played: number; played_at: string | null;
            scorers_json: string; stats_json: string; events_json: string; ratings_json?: string;
          } | undefined;
        if (!row) return send(res, 404, { error: '比赛不存在' });
        if (!row.played) return send(res, 409, { error: '比赛还没结束' });
        return send(res, 200, {
          fixtureId: row.id, matchday: row.matchday, homeId: row.home_id, awayId: row.away_id,
          homeGoals: row.home_goals, awayGoals: row.away_goals, playedAt: row.played_at,
          events: JSON.parse(row.events_json || '[]'),
          scorers: JSON.parse(row.scorers_json || '[]'),
          stats: JSON.parse(row.stats_json || '{}'),
          ratings: JSON.parse(row.ratings_json || '[]'),
        });
      }
      return send(res, 404, { error: 'no api route' });
    }
    const rel = normalize(path).replace(/^([/\\])+/, '').replace(/^(\.\.[/\\])+/, '') || 'index.html';
    const root = join(process.cwd(), 'dist');
    const full = join(root, rel);
    if (!full.startsWith(root + sep) && full !== root) return send(res, 403, 'Forbidden', 'text/plain');
    if (!existsSync(full) || !statSync(full).isFile()) {
      console.log('STATIC MISS', path, 'rel', rel, 'full', full);
      return send(res, 404, 'Not found', 'text/plain');
    }
    const data = readFileSync(full);
    const cache = path.startsWith('/assets/') || path.startsWith('/data/portrait-atlas/')
      ? 'public, max-age=31536000, immutable'
      : 'no-store';
    res.writeHead(200, {
      'Content-Type': MIME[extname(full)] || 'application/octet-stream',
      'Cache-Control': cache,
    });
    res.end(data);
  } catch (e) {
    send(res, 500, { error: (e as Error).message });
  }
});
server.listen(port, host, () => console.log(`league8-server listening http://${host}:${port} (db=${process.env.LEAGUE8_DB || 'data/league8.db'}, adminToken=${!!adminToken})`));

function logLeague(msg: string): void {
  console.log('[league8]', msg);
}
function startDue(): void {
  try {
    const started = startDueLiveFixtures(db, matchProfiles, new Date(), logLeague);
    if (started) console.log(`[league8] started ${started} live fixtures`);
  } catch (e) {
    console.error('[league8] start due error', e);
  }
}
function tickLive(): void {
  try {
    tickLiveFixtures(db, Date.now(), logLeague);
  } catch (e) {
    console.error('[league8] live tick error', e);
  }
}
function tickRooms(): void {
  const now = Date.now();
  for (const [code, m] of roomMatches) {
    const room = rooms.get(code);
    if (!room) { roomMatches.delete(code); continue; }
    if (!room.startedAt || now < room.startedAt) { m.lastWall = now; continue; }
    if (!m.lastWall) m.lastWall = now;
    const dt = Math.min(0.2, Math.max(0, (now - m.lastWall) / 1000));
    m.lastWall = now;
    if (dt > 0) advance(m.s, dt * (m.s.phase === 'goal' ? 1 : 16));
    if (m.s.t - m.lastFrameT >= 1.6 || m.s.done) {
      m.frames.push(captureOfficialFrame(m.s, m.frames.length % 10 === 0));
      m.lastFrameT = m.s.t;
    }
    if (m.s.done && room.status !== 'finished') room.status = 'finished';
  }
}
setInterval(tickLive, 100).unref?.();
setInterval(tickRooms, 100).unref?.();
setInterval(startDue, 2_000).unref?.();
setTimeout(startDue, 1_500).unref?.();
