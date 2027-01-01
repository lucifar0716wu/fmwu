/**
 * 8 队联赛本地 SQLite 数据库层（Node 内置 node:sqlite，零额外依赖）。
 *
 * 用法：导入本模块，或 npx tsx scripts/league8-db.ts [dbPath] 初始化并打印状态。
 * 数据库文件默认 data/league8.db，加入 .gitignore，不进版本库。
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { LEAGUE8_CLUBS, LEAGUE8_IDS } from '../src/data/league8';

export const DEFAULT_DB = process.env.LEAGUE8_DB || 'data/league8.db';
export const DEFAULT_BUDGET_EUR = 500_000_000;
export const SALT = process.env.LEAGUE8_SALT || 'fm-league8-v1';

export function hashPass(passcode: string): string {
  return createHash('sha256').update(`${SALT}:${passcode}`).digest('hex');
}

export interface DbAccount {
  id: string; name: string; team_id: string; passcode_hash: string; must_change: number;
}
export interface DbTeam {
  id: string; name: string; short: string; color: string; color2: string;
  owner_account_id: string; budget_eur: number; formation: string; formation_off: string;
  roles_json: string; tactics_json: string; lineup_json: string;
  ai_tactics: number; ai_subs: number; updated_at: string;
}
export interface DbPick {
  team_id: string; player_id: string; price_eur: number; picked_at: string;
}
export interface DbFixture {
  id: number; matchday: number; home_id: string; away_id: string; seed: number;
  played: number; home_goals: number | null; away_goals: number | null;
  scheduled_at: string | null; played_at: string | null;
  scorers_json: string; stats_json: string; replay_json: string | null;
  events_json: string; live_json: string | null; live_state_json: string;
  live_started_at: string | null; frames_json: string; ratings_json: string;
}

export type LeaderRow = {
  playerId?: string;
  playerName: string;
  teamId: string;
  teamName: string;
  teamShort: string;
  teamColor: string;
  goals: number;
  assists: number;
};

type StoredScorer = {
  side?: number; minute?: string; player?: string; playerId?: string;
  assist?: string; assistId?: string; teamId?: string; xg?: number;
};

/** 从已结束比赛的 scorers_json 汇总射手/助攻；旧数据没有 teamId/playerId 时按场次和姓名兜底。 */
export function computeLeaders(fixtures: DbFixture[], teams: Array<{ id: string; name: string; short: string; color: string }>) {
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const rows = new Map<string, LeaderRow>();
  const ensure = (teamId: string, name: string, playerId?: string): LeaderRow | undefined => {
    const team = teamById.get(teamId);
    if (!team || !name) return undefined;
    const key = playerId ? `${teamId}|${playerId}` : `${teamId}|${name}`;
    let row = rows.get(key);
    if (!row) {
      row = {
        playerId, playerName: name, teamId, teamName: team.name, teamShort: team.short,
        teamColor: team.color, goals: 0, assists: 0,
      };
      rows.set(key, row);
    }
    return row;
  };
  for (const f of fixtures) {
    if (!f.played) continue;
    const entries = (() => {
      try { return JSON.parse(f.scorers_json || '[]') as StoredScorer[]; } catch { return []; }
    })();
    for (const entry of entries) {
      if (!entry || typeof entry.player !== 'string') continue;
      const scorerTeam = entry.teamId ?? (entry.side === 1 ? f.away_id : f.home_id);
      const scorer = ensure(scorerTeam, entry.player, entry.playerId);
      if (scorer) scorer.goals++;
      if (entry.assist && entry.assist.trim()) {
        const assistTeam = entry.teamId ?? scorerTeam;
        const assist = ensure(assistTeam, entry.assist, entry.assistId);
        if (assist) assist.assists++;
      }
    }
  }
  const all = [...rows.values()];
  return {
    topScorers: all.filter((r) => r.goals > 0).sort((a, b) => b.goals - a.goals || b.assists - a.assists ||
      a.playerName.localeCompare(b.playerName)).slice(0, 20),
    topAssists: all.filter((r) => r.assists > 0).sort((a, b) => b.assists - a.assists || b.goals - a.goals ||
      a.playerName.localeCompare(b.playerName)).slice(0, 20),
  };
}

export function openDb(path = DEFAULT_DB): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, team_id TEXT NOT NULL UNIQUE,
      passcode_hash TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, short TEXT NOT NULL,
      color TEXT NOT NULL, color2 TEXT NOT NULL, owner_account_id TEXT NOT NULL UNIQUE,
      budget_eur INTEGER NOT NULL CHECK (budget_eur >= 0),
      formation TEXT NOT NULL DEFAULT '4-3-3', formation_off TEXT NOT NULL DEFAULT '',
      roles_json TEXT NOT NULL DEFAULT '{}', tactics_json TEXT NOT NULL DEFAULT '{}',
      lineup_json TEXT NOT NULL DEFAULT '{}',
      ai_tactics INTEGER NOT NULL DEFAULT 0,
      ai_subs INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS picks (
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      player_id TEXT NOT NULL UNIQUE,
      price_eur INTEGER NOT NULL CHECK (price_eur >= 0),
      picked_at TEXT NOT NULL,
      PRIMARY KEY (team_id, player_id)
    );
    CREATE TABLE IF NOT EXISTS test_matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      home_name TEXT NOT NULL, away_name TEXT NOT NULL,
      home_short TEXT NOT NULL DEFAULT '', away_short TEXT NOT NULL DEFAULT '',
      home_color TEXT NOT NULL DEFAULT '', away_color TEXT NOT NULL DEFAULT '',
      home_goals INTEGER NOT NULL, away_goals INTEGER NOT NULL,
      scorers_json TEXT NOT NULL DEFAULT '[]',
      stats_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE TABLE IF NOT EXISTS fixtures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      matchday INTEGER NOT NULL, home_id TEXT NOT NULL, away_id TEXT NOT NULL,
      seed INTEGER NOT NULL, played INTEGER NOT NULL DEFAULT 0,
      home_goals INTEGER, away_goals INTEGER,
      scheduled_at TEXT, played_at TEXT,
      scorers_json TEXT NOT NULL DEFAULT '[]', stats_json TEXT NOT NULL DEFAULT '{}',
      replay_json TEXT,
      events_json TEXT NOT NULL DEFAULT '[]',
      live_json TEXT, live_state_json TEXT NOT NULL DEFAULT '{}', live_started_at TEXT,
      frames_json TEXT NOT NULL DEFAULT '[]',
      ratings_json TEXT NOT NULL DEFAULT '[]',
      UNIQUE (matchday, home_id, away_id)
    );
    CREATE TABLE IF NOT EXISTS transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL,
      player_id TEXT NOT NULL, from_team_id TEXT NOT NULL, to_team_id TEXT NOT NULL,
      fee_eur INTEGER NOT NULL CHECK (fee_eur >= 0)
    );
    CREATE TABLE IF NOT EXISTS lineup_presets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      formation TEXT NOT NULL,
      formation_off TEXT NOT NULL DEFAULT '',
      tactics_json TEXT NOT NULL DEFAULT '{}',
      lineup_json TEXT NOT NULL DEFAULT '{}',
      ai_tactics INTEGER NOT NULL DEFAULT 0,
      ai_subs INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (team_id, name)
    );
    CREATE TABLE IF NOT EXISTS team_cards (
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      player_id TEXT NOT NULL UNIQUE,
      price_eur INTEGER NOT NULL CHECK (price_eur >= 0),
      source TEXT NOT NULL DEFAULT 'draft',
      acquired_at TEXT NOT NULL,
      PRIMARY KEY (team_id, player_id)
    );
    CREATE TABLE IF NOT EXISTS pack_reserved (
      player_id TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
      team_id TEXT,
      reserved_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS packs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      pack_type TEXT NOT NULL,
      options_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      source_key TEXT NOT NULL,
      source_fixture_id INTEGER,
      source_result TEXT,
      guarantee_min INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      opened_at TEXT,
      pick_index INTEGER,
      UNIQUE (team_id, source_key)
    );
  `);
  // 旧库升级：补 lineup_json 列（赛前首发/角色配置）。
  const columns = db.prepare('PRAGMA table_info(teams)').all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === 'lineup_json')) {
    db.exec("ALTER TABLE teams ADD COLUMN lineup_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (!columns.some((c) => c.name === 'ai_tactics')) {
    db.exec('ALTER TABLE teams ADD COLUMN ai_tactics INTEGER NOT NULL DEFAULT 0');
  }
  if (!columns.some((c) => c.name === 'ai_subs')) {
    db.exec('ALTER TABLE teams ADD COLUMN ai_subs INTEGER NOT NULL DEFAULT 1');
  }
  const fixtureColumns = db.prepare('PRAGMA table_info(fixtures)').all() as Array<{ name: string }>;
  const fixtureAdds: Array<[string, string]> = [
    ['scheduled_at', 'TEXT'],
    ['played_at', 'TEXT'],
    ['scorers_json', "TEXT NOT NULL DEFAULT '[]'"],
    ['stats_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['replay_json', 'TEXT'],
    ['events_json', "TEXT NOT NULL DEFAULT '[]'"],
    ['live_json', 'TEXT'],
    ['live_state_json', "TEXT NOT NULL DEFAULT '{}'"],
    ['live_started_at', 'TEXT'],
    ['frames_json', "TEXT NOT NULL DEFAULT '[]'"],
    ['ratings_json', "TEXT NOT NULL DEFAULT '[]'"],
  ];
  for (const [name, ddl] of fixtureAdds) {
    if (!fixtureColumns.some((c) => c.name === name)) {
      db.exec(`ALTER TABLE fixtures ADD COLUMN ${name} ${ddl}`);
    }
  }
  return db;
}

export function initDb(db: DatabaseSync, passcodes: Record<string, string>): void {
  const now = new Date().toISOString();
  const insAcc = db.prepare('INSERT OR IGNORE INTO accounts (id,name,team_id,passcode_hash,must_change) VALUES (?,?,?,?,1)');
  const insTeam = db.prepare(`INSERT OR IGNORE INTO teams
    (id,name,short,color,color2,owner_account_id,budget_eur,formation,formation_off,roles_json,tactics_json,updated_at)
    VALUES (?,?,?,?,?,?,?,'4-3-3','','{}','{}',?)`);
  for (let i = 0; i < 8; i++) {
    const acc = LEAGUE8_IDS[i], club = LEAGUE8_CLUBS[i];
    insAcc.run(acc, `账号 ${acc}`, club.id, hashPass(passcodes[acc] ?? ''));
    insTeam.run(club.id, club.name, club.short, club.color, club.color2, acc, DEFAULT_BUDGET_EUR, now);
  }
  const count = (db.prepare('SELECT COUNT(*) AS n FROM fixtures').get() as { n: number }).n;
  if (count === 0) {
    const arr = LEAGUE8_CLUBS.map((c) => c.id);
    const insFix = db.prepare('INSERT INTO fixtures (matchday,home_id,away_id,seed,played) VALUES (?,?,?,?,0)');
    for (let round = 0; round < 14; round++) {
      const half = round % 7;
      const order = [arr[0], ...arr.slice(1).map((_, i) => arr[1 + ((i + half) % 7)])];
      for (let i = 0; i < 4; i++) {
        const a = order[i], b = order[7 - i];
        const swap = (round + i + 2026) % 2 === 0;
        insFix.run(round + 1, swap ? a : b, swap ? b : a, 2026 + round * 17 + i);
      }
    }
  }
  // 第一届：12-31 已踢 11:00/14:00 两轮；1-1 起连续三天 11:00/14:00/17:00/20:00 四轮/天，正好补完 3–14 轮。
  // 只补空值，不覆盖已经手动改过的开赛时间。
  const firstRoundAt = Date.parse('2026-12-31T03:00:00.000Z');
  const secondRoundAt = Date.parse('2026-12-31T06:00:00.000Z');
  const threeDayStart = Date.parse('2027-01-01T03:00:00.000Z');
  const setSchedule = db.prepare('UPDATE fixtures SET scheduled_at=? WHERE matchday=? AND scheduled_at IS NULL');
  for (let round = 1; round <= 14; round++) {
    const at = round === 1 ? firstRoundAt
      : round === 2 ? secondRoundAt
        : threeDayStart + Math.floor((round - 3) / 4) * 86400_000 + ((round - 3) % 4) * 3 * 3600_000;
    setSchedule.run(new Date(at).toISOString(), round);
  }
  // 抽卡系统：已有选秀球员先同步进卡片库，之后卡包/换人都在卡片库里管理。
  db.exec(`INSERT OR IGNORE INTO team_cards(team_id,player_id,price_eur,source,acquired_at)
    SELECT team_id,player_id,price_eur,'draft',picked_at FROM picks`);
  // 旧队伍第一次升级时，把当前首发/阵型/战术/有球无球保存为“默认阵容”。
  db.prepare(`INSERT INTO lineup_presets
    (team_id,name,formation,formation_off,tactics_json,lineup_json,ai_tactics,ai_subs,active,created_at,updated_at)
    SELECT t.id,'默认阵容',t.formation,t.formation_off,t.tactics_json,t.lineup_json,t.ai_tactics,t.ai_subs,1,?,?
    FROM teams t WHERE NOT EXISTS (SELECT 1 FROM lineup_presets p WHERE p.team_id=t.id)`).run(now, now);
}

export function standings(db: DatabaseSync) {
  const rows = db.prepare('SELECT * FROM teams ORDER BY id').all() as unknown as DbTeam[];
  const finished = db.prepare('SELECT home_id,away_id,home_goals,away_goals FROM fixtures WHERE played=1').all() as Array<{
    home_id: string; away_id: string; home_goals: number; away_goals: number;
  }>;
  const table = new Map(rows.map((t) => [t.id, { teamId: t.id, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0 }]));
  for (const f of finished) {
    const h = table.get(f.home_id)!, a = table.get(f.away_id)!;
    h.played++; a.played++;
    h.goalsFor += f.home_goals; h.goalsAgainst += f.away_goals;
    a.goalsFor += f.away_goals; a.goalsAgainst += f.home_goals;
    if (f.home_goals > f.away_goals) { h.won++; a.lost++; h.points += 3; }
    else if (f.home_goals < f.away_goals) { a.won++; h.lost++; a.points += 3; }
    else { h.drawn++; a.drawn++; h.points++; a.points++; }
  }
  return [...table.values()].sort((x, y) => y.points - x.points || (y.goalsFor - y.goalsAgainst) - (x.goalsFor - x.goalsAgainst) || x.teamId.localeCompare(y.teamId));
}

export function snapshot(db: DatabaseSync) {
  const fixtures = db.prepare(`SELECT id, matchday, home_id, away_id, seed, played, home_goals, away_goals,
    scheduled_at, played_at, scorers_json, stats_json, live_started_at, live_state_json
    FROM fixtures ORDER BY matchday,id`).all() as unknown as DbFixture[];
  const leaders = computeLeaders(
    fixtures,
    db.prepare('SELECT id,name,short,color FROM teams ORDER BY id').all() as Array<{ id: string; name: string; short: string; color: string }>,
  );
  return {
    schemaVersion: 1 as const,
    season: '2026/27',
    poolVersion: 'radar-2026-12-17+fc27-legends',
    updatedAt: new Date().toISOString(),
    accounts: (db.prepare('SELECT id,name,team_id FROM accounts ORDER BY id').all() as Array<{ id: string; name: string; team_id: string }>)
      .map((a) => ({ id: a.id, name: a.name, teamId: a.team_id })),
    teams: (db.prepare('SELECT * FROM teams ORDER BY id').all() as unknown as DbTeam[]).map((t) => ({
      id: t.id, name: t.name, short: t.short, color: t.color, color2: t.color2,
      ownerAccountId: t.owner_account_id, budgetEur: t.budget_eur,
      formation: t.formation, formationOff: t.formation_off,
      aiTactics: !!t.ai_tactics, aiSubs: !!t.ai_subs,
      roles: JSON.parse(t.roles_json) as Record<string, string>,
      tactics: JSON.parse(t.tactics_json) as Record<string, number>,
      lineup: JSON.parse(t.lineup_json || '{}') as { starters?: string[]; roles?: Array<{ role: string; duty: string }> },
      picks: (db.prepare('SELECT player_id,price_eur FROM picks WHERE team_id=? ORDER BY picked_at').all(t.id) as Array<{ player_id: string; price_eur: number }>)
        .map((p) => ({ playerId: p.player_id, priceEur: p.price_eur })),
      cards: (db.prepare('SELECT player_id,price_eur,source,acquired_at FROM team_cards WHERE team_id=? ORDER BY acquired_at,player_id').all(t.id) as Array<{
        player_id: string; price_eur: number; source: string; acquired_at: string;
      }>).map((p) => ({ playerId: p.player_id, priceEur: p.price_eur, source: p.source, acquiredAt: p.acquired_at })),
      presets: (db.prepare('SELECT id,name,formation,formation_off,active,updated_at FROM lineup_presets WHERE team_id=? ORDER BY id').all(t.id) as Array<{
        id: number; name: string; formation: string; formation_off: string; active: number; updated_at: string;
      }>).map((p) => ({ id: p.id, name: p.name, formation: p.formation, formationOff: p.formation_off, active: !!p.active, updatedAt: p.updated_at })),
      packs: (db.prepare("SELECT id,pack_type,options_json,source_fixture_id,source_result,created_at,opened_at,pick_index FROM packs WHERE team_id=? AND status='pending' ORDER BY id").all(t.id) as Array<{
        id: number; pack_type: string; options_json: string; source_fixture_id: number | null;
        source_result: string | null; created_at: string; opened_at: string | null; pick_index: number | null;
      }>).map((p) => ({
        id: p.id, packType: p.pack_type, options: JSON.parse(p.options_json) as unknown,
        sourceFixtureId: p.source_fixture_id, sourceResult: p.source_result,
        createdAt: p.created_at, openedAt: p.opened_at, pickIndex: p.pick_index,
      })),
      openedPacks: (db.prepare("SELECT id,pack_type,options_json,source_fixture_id,source_result,created_at,opened_at,pick_index FROM packs WHERE team_id=? AND status='opened' ORDER BY opened_at DESC, id DESC LIMIT 30").all(t.id) as Array<{
        id: number; pack_type: string; options_json: string; source_fixture_id: number | null;
        source_result: string | null; created_at: string; opened_at: string | null; pick_index: number | null;
      }>).map((p) => ({
        id: p.id, packType: p.pack_type, options: JSON.parse(p.options_json) as unknown,
        sourceFixtureId: p.source_fixture_id, sourceResult: p.source_result,
        openedAt: p.opened_at, pickIndex: p.pick_index,
      })),
    })),
    fixtures,
    transfers: db.prepare('SELECT * FROM transfers ORDER BY id').all(),
    standings: standings(db),
    topScorers: leaders.topScorers,
    topAssists: leaders.topAssists,
    testMatches: (db.prepare('SELECT * FROM test_matches ORDER BY id DESC LIMIT 12').all() as Array<{
      id: number; at: string; home_name: string; away_name: string;
      home_short: string; away_short: string; home_color: string; away_color: string;
      home_goals: number; away_goals: number; scorers_json: string; stats_json: string;
    }>).map((m) => ({
      id: m.id, at: m.at,
      homeName: m.home_name, awayName: m.away_name,
      homeShort: m.home_short, awayShort: m.away_short,
      homeColor: m.home_color, awayColor: m.away_color,
      homeGoals: m.home_goals, awayGoals: m.away_goals,
      scorers: JSON.parse(m.scorers_json) as Array<{ side: number; minute: string; player: string; assist?: string; xg?: number }>,
      stats: JSON.parse(m.stats_json) as Record<string, unknown>,
    })),
  };
}

if (process.argv[1]?.endsWith('league8-db.ts')) {
  const path = process.argv[2] ?? DEFAULT_DB;
  const passcards = JSON.parse((await import('node:fs')).readFileSync('docs/validation/league8-passcards.local.json', 'utf8')) as { accounts: Record<string, string> };
  const db = openDb(path);
  initDb(db, passcards.accounts);
  const s = snapshot(db);
  console.log('db', path, 'exists', existsSync(path), 'accounts', s.accounts.length, 'teams', s.teams.length, 'fixtures', s.fixtures.length);
  db.close();
}
