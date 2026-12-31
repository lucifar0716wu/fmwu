import { DatabaseSync } from 'node:sqlite';
import { randomInt } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { sourceFromBundle, type RadarProfile } from '../src/data/radar';
import {
  PACK_DEFS, PACK_TIERS, packAbility, rewardPacksForRound,
  type PackOption, type PackTypeId,
} from '../src/data/league8Packs';
import { standings } from './league8-db';

export const MAX_ACTIVE_SQUAD = 18;
export const SQUAD_VALUE_CAP_EUR = 1_800_000_000;

const profiles = new Map<string, RadarProfile>();
for (const file of ['public/data/radar.json', 'public/data/fc27-legends.json']) {
  if (!existsSync(file)) continue;
  const source = sourceFromBundle(JSON.parse(readFileSync(file, 'utf8')));
  for (const p of source.all()) profiles.set(p.id, p);
}
const market = new Map<string, number>();
if (existsSync('public/data/market-values.json')) {
  const file = JSON.parse(readFileSync('public/data/market-values.json', 'utf8')) as {
    entries: Array<{ id: string; marketValueEur: number }>;
  };
  for (const e of file.entries) market.set(e.id, e.marketValueEur);
}

type PackFixture = {
  id: number; matchday: number; home_id: string; away_id: string;
  home_goals: number; away_goals: number;
};

function tierOf(ability: number) {
  return PACK_TIERS.find((t) => ability >= t.min && ability <= t.max) ?? PACK_TIERS.at(-1)!;
}

function optionOf(p: RadarProfile): PackOption {
  const ability = packAbility(p);
  return {
    playerId: p.id, priceEur: market.get(p.id) ?? 5_000_000,
    ability, tier: tierOf(ability).id,
  };
}

function pendingIds(db: DatabaseSync): Set<string> {
  const out = new Set<string>();
  for (const row of db.prepare("SELECT options_json FROM packs WHERE status='pending'").all() as Array<{ options_json: string }>) {
    for (const o of JSON.parse(row.options_json || '[]') as PackOption[]) out.add(o.playerId);
  }
  return out;
}

function ownedIds(db: DatabaseSync): Set<string> {
  return new Set((db.prepare('SELECT player_id FROM team_cards').all() as Array<{ player_id: string }>).map((r) => r.player_id));
}

function reservedIds(db: DatabaseSync): Set<string> {
  return new Set((db.prepare('SELECT player_id FROM pack_reserved').all() as Array<{ player_id: string }>).map((r) => r.player_id));
}

function pickFromTier(pool: RadarProfile[], tierId: string, used: Set<string>): RadarProfile | undefined {
  const tier = PACK_TIERS.find((t) => t.id === tierId);
  if (!tier) return undefined;
  const choices = pool.filter((p) => {
    if (used.has(p.id)) return false;
    const ability = packAbility(p);
    return ability >= tier.min && ability <= tier.max;
  });
  if (!choices.length) return undefined;
  return choices[randomInt(choices.length)];
}

function availableTiers(pool: RadarProfile[], used: Set<string>) {
  return PACK_TIERS
    .map((tier) => ({
      tier,
      players: pool.filter((p) => {
        if (used.has(p.id)) return false;
        const ability = packAbility(p);
        return ability >= tier.min && ability <= tier.max;
      }),
    }))
    .filter((x) => x.players.length > 0);
}

function generateOptions(
  db: DatabaseSync, teamId: string, type: PackTypeId, forcedPlayerIds: string[] = [],
): PackOption[] {
  const def = PACK_DEFS[type];
  const forbidden = new Set([...ownedIds(db), ...pendingIds(db), ...reservedIds(db)]);
  for (const id of forcedPlayerIds) forbidden.delete(id);
  const pool = [...profiles.values()].filter((p) => {
    if (forbidden.has(p.id)) return false;
    return !def.league || p.league === def.league;
  });
  const options: PackOption[] = [];
  const used = new Set<string>();
  const add = (p: RadarProfile) => {
    options.push(optionOf(p));
    used.add(p.id);
  };
  for (const id of forcedPlayerIds) {
    const p = profiles.get(id);
    if (!p) continue;
    if (ownedIds(db).has(id) || pendingIds(db).has(id)) continue;
    add(p);
  }
  if (def.guaranteeMinAbility > 0 && !options.some((o) => o.ability >= def.guaranteeMinAbility)) {
    const guaranteePool = pool.filter((p) => !used.has(p.id) && packAbility(p) >= def.guaranteeMinAbility);
    if (!guaranteePool.length) throw Error('没有满足保证能力的未选球员');
    add(guaranteePool[randomInt(guaranteePool.length)]);
  }
  while (options.length < def.size) {
    const tiers = availableTiers(pool, used);
    if (!tiers.length) throw Error('未选球员池不足');
    const weightOf = (item: (typeof tiers)[number]) => def.weights?.[item.tier.id] ?? item.tier.weight;
    const totalWeight = tiers.reduce((sum, x) => sum + weightOf(x), 0);
    let roll = Math.random() * totalWeight;
    let chosen = tiers[tiers.length - 1];
    for (const item of tiers) {
      roll -= weightOf(item);
      if (roll <= 0) { chosen = item; break; }
    }
    const p = pickFromTier(pool, chosen.tier.id, used);
    if (!p) continue;
    add(p);
  }
  return options;
}

function awardPack(
  db: DatabaseSync, teamId: string, type: PackTypeId,
  sourceKey: string, sourceFixtureId: number | null, sourceResult: string | null,
  forcedPlayerIds: string[] = [],
): number | null {
  const existing = db.prepare('SELECT id FROM packs WHERE team_id=? AND source_key=?').get(teamId, sourceKey) as { id: number } | undefined;
  if (existing) return existing.id;
  const def = PACK_DEFS[type];
  const options = generateOptions(db, teamId, type, forcedPlayerIds);
  const result = db.prepare(`INSERT INTO packs
    (team_id,pack_type,options_json,status,source_key,source_fixture_id,source_result,guarantee_min,created_at)
    VALUES (?,?,?,'pending',?,?,?,?,?)`).run(
    teamId, type, JSON.stringify(options), sourceKey, sourceFixtureId, sourceResult,
    def.guaranteeMinAbility, new Date().toISOString(),
  );
  return Number(result.lastInsertRowid);
}

export function awardFixturePacks(db: DatabaseSync, fixture: PackFixture): number {
  let awarded = 0;
  const resultFor = (gf: number, ga: number): 'win' | 'draw' | 'loss' => (gf > ga ? 'win' : gf === ga ? 'draw' : 'loss');
  const sides: Array<{ teamId: string; result: 'win' | 'draw' | 'loss' }> = [
    { teamId: fixture.home_id, result: resultFor(fixture.home_goals, fixture.away_goals) },
    { teamId: fixture.away_id, result: resultFor(fixture.away_goals, fixture.home_goals) },
  ];
  for (const side of sides) {
    for (const type of rewardPacksForRound(fixture.matchday, side.result)) {
      const key = `fixture:${fixture.id}:${side.teamId}:${type}`;
      awarded += awardPack(db, side.teamId, type, key, fixture.id, side.result) ? 1 : 0;
    }
  }
  return awarded;
}

export function backfillPacks(db: DatabaseSync): number {
  const rows = db.prepare('SELECT id,matchday,home_id,away_id,home_goals,away_goals FROM fixtures WHERE played=1 ORDER BY matchday,id').all() as unknown as PackFixture[];
  let awarded = 0;
  for (const f of rows) awarded += awardFixturePacks(db, f);
  return awarded;
}

export function grantPack(db: DatabaseSync, teamId: string, type: PackTypeId, sourceKey?: string): number {
  if (!PACK_DEFS[type]) throw Error('未知卡包类型');
  if (!db.prepare('SELECT 1 FROM teams WHERE id=?').get(teamId)) throw Error('球队不存在');
  return awardPack(db, teamId, type, sourceKey || `admin:${teamId}:${type}:${Date.now()}`, null, 'admin') || 0;
}

/** 旧的 18+12 仓库：把不在 18 人阵容里的卡转成待处理单卡包，不自动解雇。 */
export function migrateLegacyReserve(db: DatabaseSync): number {
  let migrated = 0;
  const rows = db.prepare(`SELECT c.team_id,c.player_id,c.price_eur FROM team_cards c
    LEFT JOIN picks p ON p.team_id=c.team_id AND p.player_id=c.player_id
    WHERE p.player_id IS NULL`).all() as Array<{ team_id: string; player_id: string; price_eur: number }>;
  for (const row of rows) {
    const key = `legacy:reserve:${row.team_id}:${row.player_id}`;
    const existing = db.prepare('SELECT 1 FROM packs WHERE team_id=? AND source_key=?').get(row.team_id, key);
    if (!existing) {
      const p = profiles.get(row.player_id);
      const ability = p ? packAbility(p) : 0;
      const option: PackOption = {
        playerId: row.player_id, priceEur: row.price_eur, ability, tier: tierOf(ability).id,
      };
      db.prepare(`INSERT INTO packs
        (team_id,pack_type,options_json,status,source_key,source_fixture_id,source_result,guarantee_min,created_at)
        VALUES (?,?,?,'pending',?,NULL,'reserve',0,?)`).run(
        row.team_id, 'single', JSON.stringify([option]), key, new Date().toISOString(),
      );
      migrated++;
    }
    db.prepare('DELETE FROM team_cards WHERE team_id=? AND player_id=?').run(row.team_id, row.player_id);
  }
  return migrated;
}

/**
 * 赛季末保证包先保留：1-3 名传奇220+（3张）、第4名英超200+（1张）、5-8名英超185+（4张）。
 * 保留后普通包不能抽到这些牌，避免赛季末发不出来。
 */
export function reserveSeasonCards(db: DatabaseSync): number {
  const existing = (db.prepare('SELECT COUNT(*) AS n FROM pack_reserved').get() as { n: number }).n;
  if (existing > 0) return 0;
  const forbidden = new Set([...ownedIds(db), ...pendingIds(db), ...reservedIds(db)]);
  let reserved = 0;
  const reserve = (p: RadarProfile, reason: string) => {
    db.prepare('INSERT OR IGNORE INTO pack_reserved(player_id,reason,team_id,reserved_at) VALUES (?,?,NULL,?)')
      .run(p.id, reason, new Date().toISOString());
    forbidden.add(p.id);
    reserved++;
  };
  const select = (predicate: (p: RadarProfile) => boolean, count: number, reason: string) => {
    const candidates = [...profiles.values()]
      .filter((p) => !forbidden.has(p.id) && predicate(p))
      .sort((a, b) => packAbility(b) - packAbility(a) || a.id.localeCompare(b.id))
      .slice(0, count);
    for (const p of candidates) reserve(p, reason);
    return candidates.length;
  };
  if (select((p) => p.league === 'EPL' && packAbility(p) >= 200, 1, 'season:epl200') < 1) throw Error('英超200+保留牌不足');
  if (select((p) => p.league === 'EPL' && packAbility(p) >= 185, 4, 'season:epl185') < 4) throw Error('英超185+保留牌不足');
  if (select((p) => p.league === 'ICON' && packAbility(p) >= 220, 3, 'season:icon220') < 3) throw Error('传奇220+保留牌不足');
  return reserved;
}

/** 8 队统一启动包：各 1 个传奇英雄包、英超包、西甲包。 */
export function grantLaunchPacks(db: DatabaseSync): number {
  let awarded = 0;
  for (const row of db.prepare('SELECT id FROM teams ORDER BY id').all() as Array<{ id: string }>) {
    for (const type of ['icon', 'epl', 'laliga'] as PackTypeId[]) {
      const key = `launch:${row.id}:${type}`;
      awarded += awardPack(db, row.id, type, key, null, 'launch') ? 1 : 0;
    }
  }
  return awarded;
}

/** 收回当前尚未打开的启动包和第 1、2 轮结果包；已开的记录保留。 */
export function recallPendingRewardPacks(db: DatabaseSync): number {
  const result = db.prepare("DELETE FROM packs WHERE status='pending' AND source_result IN ('launch','win','draw','loss')").run();
  return Number(result.changes);
}

/**
 * 按“现在积分榜”立即发放：
 * 1-3 名：四大联赛185+ + 法甲175+ + 传奇220+三选一
 * 第4名：英超200+
 * 5-8 名：四大联赛185+ + 法甲175+
 */
export function awardStandingsPacksNow(db: DatabaseSync): number {
  const needs: Array<{ type: PackTypeId; count: number; reason: string; allowed: (p: RadarProfile) => boolean }> = [
    { type: 'epl200', count: 1, reason: 'now:epl200', allowed: (p) => p.league === 'EPL' && packAbility(p) >= 200 },
    { type: 'epl185', count: 7, reason: 'now:epl185', allowed: (p) => p.league === 'EPL' && packAbility(p) >= 185 },
    { type: 'laliga185', count: 7, reason: 'now:laliga185', allowed: (p) => p.league === 'LALIGA' && packAbility(p) >= 185 },
    { type: 'seriea185', count: 7, reason: 'now:seriea185', allowed: (p) => p.league === 'SERIEA' && packAbility(p) >= 185 },
    { type: 'bundesliga185', count: 7, reason: 'now:bundesliga185', allowed: (p) => p.league === 'BUNDESLIGA' && packAbility(p) >= 185 },
    { type: 'ligue1_175', count: 7, reason: 'now:ligue1_175', allowed: (p) => p.league === 'LIGUE1' && packAbility(p) >= 175 },
    { type: 'icon220three', count: 3, reason: 'now:icon220three', allowed: (p) => p.league === 'ICON' && packAbility(p) >= 220 },
  ];
  const owned = ownedIds(db);
  const pending = pendingIds(db);
  const used = new Set<string>();
  const chosen = new Map<PackTypeId, string[]>();
  const reserved: Array<{ id: string; reason: string }> = [];
  for (const need of needs) {
    const cards = [...profiles.values()]
      .filter((p) => !owned.has(p.id) && !pending.has(p.id) && !used.has(p.id) && need.allowed(p))
      .sort((a, b) => packAbility(b) - packAbility(a) || a.id.localeCompare(b.id))
      .slice(0, need.count);
    if (cards.length < need.count) throw Error(`${need.type} 可用牌不足：需要 ${need.count}，只有 ${cards.length}`);
    for (const p of cards) {
      used.add(p.id);
      reserved.push({ id: p.id, reason: need.reason });
    }
    chosen.set(need.type, cards.map((p) => p.id));
  }
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM pack_reserved').run();
    const ins = db.prepare('INSERT INTO pack_reserved(player_id,reason,team_id,reserved_at) VALUES (?,?,NULL,?)');
    const now = new Date().toISOString();
    for (const r of reserved) ins.run(r.id, r.reason, now);
    const table = standings(db);
    const five = ['epl185', 'laliga185', 'seriea185', 'bundesliga185', 'ligue1_175'] as PackTypeId[];
    let awarded = 0;
    for (let i = 0; i < Math.min(8, table.length); i++) {
      const rank = i + 1;
      const teamId = table[i].teamId;
      const types = rank <= 3 ? [...five, 'icon220three' as PackTypeId] : rank === 4 ? ['epl200' as PackTypeId] : five;
      for (const type of types) {
        const cards = chosen.get(type);
        const playerId = cards?.shift();
        if (!playerId) throw Error(`${type} 分配牌不足`);
        const key = `standings:now:${rank}:${teamId}:${type}`;
        awarded += awardPack(db, teamId, type, key, null, 'standings', [playerId]) ? 1 : 0;
      }
    }
    db.prepare('DELETE FROM pack_reserved').run();
    db.exec('COMMIT');
    return awarded;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** 赛季结束后按最终排名发保证包。只应在 14 轮全部结束后执行。 */
export function awardSeasonPacks(db: DatabaseSync): number {
  const total = (db.prepare('SELECT COUNT(*) AS n FROM fixtures WHERE played=1').get() as { n: number }).n;
  if (total < 56) throw Error('赛季还没结束，不能发赛季保证包');
  const table = standings(db);
  let awarded = 0;
  for (let i = 0; i < Math.min(8, table.length); i++) {
    const rank = i + 1;
    const type: PackTypeId = rank <= 3 ? 'icon220' : rank === 4 ? 'epl200' : 'epl185';
    const reason = rank <= 3 ? 'season:icon220' : rank === 4 ? 'season:epl200' : 'season:epl185';
    const reserved = db.prepare('SELECT player_id FROM pack_reserved WHERE reason=? LIMIT 1').get(reason) as { player_id: string } | undefined;
    if (!reserved) continue;
    const key = `season:${table[i].teamId}:${type}`;
    const id = awardPack(db, table[i].teamId, type, key, null, 'season', [reserved.player_id]);
    if (id) {
      db.prepare('DELETE FROM pack_reserved WHERE player_id=?').run(reserved.player_id);
      awarded++;
    }
  }
  return awarded;
}

function activePlayerIds(db: DatabaseSync, teamId: string): Set<string> {
  return new Set((db.prepare('SELECT player_id FROM picks WHERE team_id=?').all(teamId) as Array<{ player_id: string }>).map((r) => r.player_id));
}

function setLineupReplacements(db: DatabaseSync, teamId: string, replacements: string[], incoming: string[]) {
  const team = db.prepare('SELECT lineup_json FROM teams WHERE id=?').get(teamId) as { lineup_json: string } | undefined;
  if (!team) return;
  const lineup = JSON.parse(team.lineup_json || '{}') as {
    starters?: string[]; offStarters?: string[];
  };
  const map = new Map<string, string>();
  for (let i = 0; i < replacements.length; i++) {
    if (incoming[i]) map.set(replacements[i], incoming[i]);
  }
  let changed = false;
  for (const key of ['starters', 'offStarters'] as const) {
    if (!Array.isArray(lineup[key])) continue;
    lineup[key] = lineup[key]!.map((id) => {
      const next = map.get(id);
      if (next) { changed = true; return next; }
      return id;
    });
  }
  if (changed) {
    const now = new Date().toISOString();
    const json = JSON.stringify(lineup);
    db.prepare('UPDATE teams SET lineup_json=?, updated_at=? WHERE id=?').run(json, now, teamId);
    db.prepare('UPDATE lineup_presets SET lineup_json=?, updated_at=? WHERE team_id=? AND active=1')
      .run(json, now, teamId);
  }
}

export function openPack(
  db: DatabaseSync, teamId: string, packId: number,
  pickIndex: number | undefined, replacePlayerIds: string[] = [],
  takeNone = false,
): { ok: boolean; error?: string; cards?: PackOption[] } {
  const pack = db.prepare("SELECT id,team_id,pack_type,options_json,status FROM packs WHERE id=? AND team_id=? AND status='pending'").get(packId, teamId) as
    { id: number; team_id: string; pack_type: string; options_json: string; status: string } | undefined;
  if (!pack) return { ok: false, error: '卡包不存在或已经打开' };
  const type = pack.pack_type as PackTypeId;
  const def = PACK_DEFS[type];
  if (!def) return { ok: false, error: '未知卡包类型' };
  const options = JSON.parse(pack.options_json) as PackOption[];
  if (takeNone) {
    if (replacePlayerIds.length) return { ok: false, error: '不要球员时不能同时解雇' };
    const now = new Date().toISOString();
    db.prepare("UPDATE packs SET status='opened', opened_at=?, pick_index=-1 WHERE id=? AND status='pending'").run(now, packId);
    return { ok: true, cards: [] };
  }
  const active = activePlayerIds(db, teamId);
  let chosen: PackOption[];
  if (def.take < def.size) {
    if (!Number.isInteger(pickIndex) || pickIndex === undefined || pickIndex < 0 || pickIndex >= options.length) {
      return { ok: false, error: '请选择要拿走的球员' };
    }
    chosen = [options[pickIndex]];
  } else {
    chosen = options;
  }
  const needed = Math.max(0, active.size + chosen.length - MAX_ACTIVE_SQUAD);
  if (replacePlayerIds.length !== needed) {
    return { ok: false, error: needed > 0 ? `18 人上限，需要先解雇 ${needed} 名球员` : '当前不需要解雇球员' };
  }
  if (new Set(replacePlayerIds).size !== replacePlayerIds.length) return { ok: false, error: '解雇名单重复' };
  for (const id of replacePlayerIds) {
    if (!active.has(id)) return { ok: false, error: '只能解雇当前阵容里的球员' };
  }
  for (const c of chosen) {
    const owned = db.prepare('SELECT 1 FROM team_cards WHERE player_id=?').get(c.playerId);
    if (owned) return { ok: false, error: '该球员已经被其他球队选走' };
  }
  const total = (db.prepare('SELECT COALESCE(SUM(price_eur),0) AS total FROM picks WHERE team_id=?').get(teamId) as { total: number }).total;
  const outgoing = (db.prepare(`SELECT COALESCE(SUM(price_eur),0) AS total FROM picks WHERE team_id=? AND player_id IN (${replacePlayerIds.map(() => '?').join(',') || "''"})`).get(teamId, ...replacePlayerIds) as { total: number }).total;
  const incoming = chosen.reduce((sum, c) => sum + c.priceEur, 0);
  if (total - outgoing + incoming > SQUAD_VALUE_CAP_EUR) return { ok: false, error: '超过球队总身价上限 1.8B' };
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    const delPick = db.prepare('DELETE FROM picks WHERE team_id=? AND player_id=?');
    const delCard = db.prepare('DELETE FROM team_cards WHERE team_id=? AND player_id=?');
    for (const id of replacePlayerIds) {
      delPick.run(teamId, id);
      delCard.run(teamId, id);
    }
    const insPick = db.prepare('INSERT INTO picks(team_id,player_id,price_eur,picked_at) VALUES (?,?,?,?)');
    const insCard = db.prepare('INSERT INTO team_cards(team_id,player_id,price_eur,source,acquired_at) VALUES (?,?,?,?,?)');
    for (const c of chosen) {
      insPick.run(teamId, c.playerId, c.priceEur, now);
      insCard.run(teamId, c.playerId, c.priceEur, `pack:${packId}`, now);
    }
    setLineupReplacements(db, teamId, replacePlayerIds, chosen.map((c) => c.playerId));
    db.prepare("UPDATE packs SET status='opened', opened_at=?, pick_index=? WHERE id=? AND status='pending'")
      .run(now, def.take < def.size ? pickIndex! : null, packId);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    return { ok: false, error: (e as Error).message };
  }
  return { ok: true, cards: chosen };
}
