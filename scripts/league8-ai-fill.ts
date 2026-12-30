/**
 * 给未完成选人的联赛球队做 AI 补位：
 * - 只从该账号自己的选秀组里挑人；
 * - 保留已有选择，补到 18 人（目标 2 门将 / 6 后卫 / 6 中场 / 4 前锋）；
 * - 用 buildSquad 生成 4-3-3 首发并写入阵型、无球阵型、战术；
 * - 不改其他球队、不改已开赛赛果。
 *
 * 用法：npx tsx scripts/league8-ai-fill.ts A6 A7
 */
import { readFileSync } from 'node:fs';
import { sourceFromBundle } from '../src/data/radar';
import { buildSquad } from '../src/data/sofascore';
import { openDb } from './league8-db';
import { DEFAULT_TACTICS } from '../src/engine/engine';

const db = openDb();
const args = process.argv.slice(2);
const accounts = args.length ? args : ['A6', 'A7'];
const groups = JSON.parse(readFileSync('public/data/draft-groups.json', 'utf8')) as {
  groups: Record<string, Array<{ id: string; pos: string; ability: number }>>;
};
const market = JSON.parse(readFileSync('public/data/market-values.json', 'utf8')) as {
  entries: Array<{ id: string; marketValueEur: number }>;
};
const marketPrice = new Map(market.entries.map((e) => [e.id, e.marketValueEur]));
const active = sourceFromBundle(JSON.parse(readFileSync('public/data/radar.json', 'utf8')));
const legends = sourceFromBundle(JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8')));
const byId = new Map([...active.all(), ...legends.all()].map((p) => [p.id, p]));

const TARGET: Record<string, number> = { G: 2, D: 6, M: 6, F: 4 };
const AI_TACTICS = {
  ...DEFAULT_TACTICS,
  mentality: 0,
  pressing: 0.65,
  tempo: 0.55,
  width: 0.55,
  line: 0.55,
  directness: 0.5,
  attackTransition: 0.55,
  defTransition: 0.5,
  crossStyle: 0.5,
  longShots: 0.4,
  dribbleStyle: 0.55,
  gkDistribution: 0.5,
  pressingTrap: 0.5,
  defLineBehavior: 0.5,
  passStyle: 0.5,
  progChannel: 0.5,
  patience: 0.5,
  overlap: 0.55,
};

for (const account of accounts) {
  const acc = db.prepare('SELECT * FROM accounts WHERE id=?').get(account) as { id: string; team_id: string } | undefined;
  if (!acc) throw Error('account not found ' + account);
  const team = db.prepare('SELECT * FROM teams WHERE id=?').get(acc.team_id) as any;
  if (!team) throw Error('team not found ' + acc.team_id);
  const existing = db.prepare('SELECT player_id, price_eur FROM picks WHERE team_id=?').all(team.id) as Array<{ player_id: string; price_eur: number }>;
  const owned = new Set(existing.map((p) => p.player_id));
  const allPicked = new Set((db.prepare('SELECT player_id FROM picks').all() as Array<{ player_id: string }>).map((p) => p.player_id));
  const counts: Record<string, number> = { G: 0, D: 0, M: 0, F: 0 };
  for (const id of owned) {
    const p = byId.get(id);
    if (p) counts[p.pos] = (counts[p.pos] ?? 0) + 1;
  }
  const group = groups.groups[account] ?? [];
  const additions: Array<{ id: string; pos: string; ability: number }> = [];
  for (const pos of ['G', 'D', 'M', 'F']) {
    const need = Math.max(0, (TARGET[pos] ?? 0) - (counts[pos] ?? 0));
    const candidates = group
      .filter((e) => e.pos === pos && !owned.has(e.id) && !allPicked.has(e.id))
      .sort((a, b) => b.ability - a.ability || a.id.localeCompare(b.id));
    for (const e of candidates.slice(0, need)) {
      additions.push(e);
      owned.add(e.id);
      allPicked.add(e.id);
    }
  }
  if (owned.size < 11) throw Error(`${account} still has fewer than 11 picks after AI fill (${owned.size})`);
  const now = Date.now();
  const insert = db.prepare('INSERT OR IGNORE INTO picks (team_id,player_id,price_eur,picked_at) VALUES (?,?,?,?)');
  additions.forEach((e, i) => {
    insert.run(team.id, e.id, marketPrice.get(e.id) ?? 0, new Date(now + i * 1000).toISOString());
  });
  const ids = [...owned];
  const profiles = ids.map((id) => byId.get(id)).filter(Boolean);
  if (profiles.length !== ids.length) throw Error('profile missing for ' + account);
  const built = buildSquad(profiles as any, {
    name: team.name, short: team.short, color: team.color, color2: team.color2,
    formation: '4-3-3',
  });
  const starters = built.team.players.map((p) => p.meta?.radarId).filter(Boolean);
  if (starters.length !== 11) throw Error('AI lineup incomplete for ' + account);
  const roles = built.team.players.map((p) => ({ role: p.tacticRole, duty: p.duty }));
  const lineup = {
    starters, roles, zones: starters.map(() => null),
    offStarters: starters, offZones: starters.map(() => null), offRoles: roles,
  };
  db.prepare('UPDATE teams SET formation=?, formation_off=?, tactics_json=?, lineup_json=?, updated_at=? WHERE id=?')
    .run('4-3-3', '4-3-3', JSON.stringify(AI_TACTICS), JSON.stringify(lineup), new Date().toISOString(), team.id);
  console.log(`${account} ${team.name}: +${additions.length} picks -> ${owned.size}, 4-3-3, ${starters.length} starters`);
}
db.close();
