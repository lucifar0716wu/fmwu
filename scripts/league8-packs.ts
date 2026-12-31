import { DatabaseSync } from 'node:sqlite';
import { randomInt } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { sourceFromBundle, type RadarProfile } from '../src/data/radar';
import {
  PACK_DEFS, PACK_TIERS, REWARD_PACKS, packAbility,
  type PackOption, type PackTypeId,
} from '../src/data/league8Packs';

export const MAX_ACTIVE_SQUAD = 18;
export const MAX_RESERVE_CARDS = 12;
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

type PackFixture = { id: number; home_id: string; away_id: string; home_goals: number; away_goals: number };

function pendingReservedIds(db: DatabaseSync): Set<string> {
  const reserved = new Set<string>();
  const rows = db.prepare("SELECT options_json FROM packs WHERE status='pending'").all() as Array<{ options_json: string }>;
  for (const row of rows) {
    for (const o of JSON.parse(row.options_json || '[]') as PackOption[]) reserved.add(o.playerId);
  }
  return reserved;
}

function ownedIds(db: DatabaseSync): Set<string> {
  return new Set((db.prepare('SELECT player_id FROM team_cards').all() as Array<{ player_id: string }>).map((r) => r.player_id));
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

function generateOptions(db: DatabaseSync, teamId: string, type: PackTypeId): PackOption[] {
  const def = PACK_DEFS[type];
  const exclusive = new Set([...ownedIds(db), ...pendingReservedIds(db)]);
  // 同一个队自己的高价值球员也不能再抽到。
  const pool = [...profiles.values()].filter((p) => !exclusive.has(p.id));
  const options: PackOption[] = [];
  const used = new Set<string>();
  const add = (p: RadarProfile) => {
    const ability = packAbility(p);
    const tier = PACK_TIERS.find((t) => ability >= t.min && ability <= t.max) ?? PACK_TIERS.at(-1)!;
    options.push({ playerId: p.id, priceEur: market.get(p.id) ?? 5_000_000, ability, tier: tier.id });
    used.add(p.id);
  };
  if (def.guaranteeMinAbility > 0) {
    const guaranteePool = pool.filter((p) => packAbility(p) >= def.guaranteeMinAbility && !used.has(p.id));
    if (!guaranteePool.length) throw Error('没有满足保证能力的未选球员');
    add(guaranteePool[randomInt(guaranteePool.length)]);
  }
  while (options.length < def.size) {
    const tiers = availableTiers(pool, used);
    if (!tiers.length) throw Error('未选球员池不足');
    const totalWeight = tiers.reduce((sum, x) => sum + x.tier.weight, 0);
    let roll = Math.random() * totalWeight;
    let chosen = tiers[tiers.length - 1];
    for (const item of tiers) {
      roll -= item.tier.weight;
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
): number | null {
  const existing = db.prepare('SELECT id FROM packs WHERE team_id=? AND source_key=?').get(teamId, sourceKey) as { id: number } | undefined;
  if (existing) return existing.id;
  const def = PACK_DEFS[type];
  const options = generateOptions(db, teamId, type);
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
    for (const type of REWARD_PACKS[side.result]) {
      const key = `fixture:${fixture.id}:${side.teamId}:${type}`;
      const id = awardPack(db, side.teamId, type, key, fixture.id, side.result);
      if (id) awarded++;
    }
  }
  return awarded;
}

export function backfillPacks(db: DatabaseSync): number {
  const rows = db.prepare('SELECT id,home_id,away_id,home_goals,away_goals FROM fixtures WHERE played=1 ORDER BY matchday,id').all() as unknown as PackFixture[];
  let awarded = 0;
  for (const f of rows) awarded += awardFixturePacks(db, f);
  return awarded;
}

export function grantPack(db: DatabaseSync, teamId: string, type: PackTypeId, sourceKey?: string): number {
  if (!PACK_DEFS[type]) throw Error('未知卡包类型');
  if (!db.prepare('SELECT 1 FROM teams WHERE id=?').get(teamId)) throw Error('球队不存在');
  return awardPack(db, teamId, type, sourceKey || `admin:${teamId}:${type}:${Date.now()}`, null, 'admin') || 0;
}

function activePlayerIds(db: DatabaseSync, teamId: string): Set<string> {
  return new Set((db.prepare('SELECT player_id FROM picks WHERE team_id=?').all(teamId) as Array<{ player_id: string }>).map((r) => r.player_id));
}

function reserveCount(db: DatabaseSync, teamId: string, active: Set<string>): number {
  const all = db.prepare('SELECT player_id FROM team_cards WHERE team_id=?').all(teamId) as Array<{ player_id: string }>;
  return all.filter((r) => !active.has(r.player_id)).length;
}

export function openPack(
  db: DatabaseSync, teamId: string, packId: number, pickIndex: number | undefined,
): { ok: boolean; error?: string; cards?: PackOption[] } {
  const pack = db.prepare("SELECT id,team_id,pack_type,options_json,status FROM packs WHERE id=? AND team_id=? AND status='pending'").get(packId, teamId) as
    { id: number; team_id: string; pack_type: string; options_json: string; status: string } | undefined;
  if (!pack) return { ok: false, error: '卡包不存在或已经打开' };
  const type = pack.pack_type as PackTypeId;
  const def = PACK_DEFS[type];
  if (!def) return { ok: false, error: '未知卡包类型' };
  const options = JSON.parse(pack.options_json) as PackOption[];
  const active = activePlayerIds(db, teamId);
  const reserve = reserveCount(db, teamId, active);
  const take = def.take;
  if (reserve + take > MAX_RESERVE_CARDS) return { ok: false, error: `仓库已满（${MAX_RESERVE_CARDS} 人），请先调整或丢弃` };
  let chosen: PackOption[];
  if (take < def.size) {
    if (!Number.isInteger(pickIndex) || pickIndex === undefined || pickIndex < 0 || pickIndex >= options.length) {
      return { ok: false, error: '请选择要拿走的球员' };
    }
    chosen = [options[pickIndex]];
  } else {
    chosen = options;
  }
  for (const c of chosen) {
    const owned = db.prepare('SELECT 1 FROM team_cards WHERE player_id=?').get(c.playerId);
    if (owned) return { ok: false, error: '该球员已经被其他球队选走' };
  }
  const now = new Date().toISOString();
  const insert = db.prepare('INSERT INTO team_cards(team_id,player_id,price_eur,source,acquired_at) VALUES (?,?,?,?,?)');
  for (const c of chosen) insert.run(teamId, c.playerId, c.priceEur, `pack:${packId}`, now);
  db.prepare("UPDATE packs SET status='opened', opened_at=?, pick_index=? WHERE id=? AND status='pending'")
    .run(now, take < def.size ? pickIndex! : null, packId);
  return { ok: true, cards: chosen };
}

export function activateCard(
  db: DatabaseSync, teamId: string, playerId: string, replacePlayerId?: string,
): { ok: boolean; error?: string } {
  const card = db.prepare('SELECT price_eur FROM team_cards WHERE team_id=? AND player_id=?').get(teamId, playerId) as { price_eur: number } | undefined;
  if (!card) return { ok: false, error: '该球员不在你的卡片库' };
  const active = activePlayerIds(db, teamId);
  if (active.has(playerId)) return { ok: false, error: '该球员已经在阵容中' };
  const team = db.prepare('SELECT lineup_json FROM teams WHERE id=?').get(teamId) as { lineup_json: string } | undefined;
  if (!team) return { ok: false, error: '球队不存在' };
  if (!replacePlayerId) {
    if (active.size >= MAX_ACTIVE_SQUAD) return { ok: false, error: '阵容已满 18 人，请选择要替换的球员' };
    db.prepare('INSERT INTO picks(team_id,player_id,price_eur,picked_at) VALUES (?,?,?,?)')
      .run(teamId, playerId, card.price_eur, new Date().toISOString());
    return { ok: true };
  }
  if (!active.has(replacePlayerId)) return { ok: false, error: '要替换的球员不在当前阵容中' };
  const outgoing = db.prepare('SELECT price_eur FROM picks WHERE team_id=? AND player_id=?').get(teamId, replacePlayerId) as { price_eur: number } | undefined;
  if (!outgoing) return { ok: false, error: '要替换的球员不存在' };
  const total = db.prepare('SELECT COALESCE(SUM(price_eur),0) AS total FROM picks WHERE team_id=?').get(teamId) as { total: number };
  if (total.total - outgoing.price_eur + card.price_eur > SQUAD_VALUE_CAP_EUR) {
    return { ok: false, error: '超过球队总身价上限 1.8B' };
  }
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM picks WHERE team_id=? AND player_id=?').run(teamId, replacePlayerId);
    db.prepare('INSERT INTO picks(team_id,player_id,price_eur,picked_at) VALUES (?,?,?,?)')
      .run(teamId, playerId, card.price_eur, new Date().toISOString());
    const lineup = JSON.parse(team.lineup_json || '{}') as {
      starters?: string[]; offStarters?: string[]; roles?: unknown; offRoles?: unknown; zones?: unknown; offZones?: unknown;
    };
    let changed = false;
    for (const key of ['starters', 'offStarters'] as const) {
      if (!Array.isArray(lineup[key])) continue;
      lineup[key] = lineup[key]!.map((id) => {
        if (id === replacePlayerId) { changed = true; return playerId; }
        return id;
      });
    }
    if (changed) {
      db.prepare('UPDATE teams SET lineup_json=?, updated_at=? WHERE id=?')
        .run(JSON.stringify(lineup), new Date().toISOString(), teamId);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    return { ok: false, error: (e as Error).message };
  }
  return { ok: true };
}

export function discardCard(db: DatabaseSync, teamId: string, playerId: string): { ok: boolean; error?: string } {
  if (activePlayerIds(db, teamId).has(playerId)) return { ok: false, error: '在阵容中的球员不能丢弃，请先替换' };
  const result = db.prepare('DELETE FROM team_cards WHERE team_id=? AND player_id=?').run(teamId, playerId);
  if (!result.changes) return { ok: false, error: '该球员不在你的卡片库' };
  return { ok: true };
}
