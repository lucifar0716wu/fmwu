/**
 * 从传奇/英雄名单中移除女足球员（gender===2），同步名单 JSON、头像、身价、图集。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const raw = JSON.parse(readFileSync('docs/validation/fc27-legends-raw.json', 'utf8')) as {
  cards: Array<{ eaId: number; commonName: string; gender: number }>;
};
const womenEa = new Set(raw.cards.filter((c) => c.gender === 2).map((c) => c.eaId));
const womenIds = new Set([...womenEa].map((id) => `fc27-legend:${id}`));
console.log('women to remove', womenIds.size);

const legends = JSON.parse(readFileSync('public/data/fc27-legends.json', 'utf8')) as {
  source: string; season: string; built: string; label: Record<string, string>; players: Array<{ id: string; name: string }>;
  legends?: { season: string; built: string; players: Array<{ id: string; name: string }> };
};
const removed = legends.players.filter((p) => womenIds.has(p.id));
legends.players = legends.players.filter((p) => !womenIds.has(p.id));
if (legends.legends) legends.legends.players = legends.legends.players.filter((p) => !womenIds.has(p.id));
writeFileSync('public/data/fc27-legends.json', JSON.stringify(legends));
console.log('removed players', removed.length, 'left', legends.players.length, 'samples', removed.slice(0, 5).map((p) => p.name));

const market = JSON.parse(readFileSync('public/data/market-values.json', 'utf8')) as {
  count: number; entries: Array<{ id: string }>;
};
market.entries = market.entries.filter((e) => !womenIds.has(e.id));
market.count = market.entries.length;
writeFileSync('public/data/market-values.json', JSON.stringify(market));
console.log('market left', market.count);

const legManifest = JSON.parse(readFileSync('public/data/portraits/legends/manifest.json', 'utf8')) as {
  count: number; items: Array<{ id: string; file: string }>;
};
legManifest.items = legManifest.items.filter((x) => !womenIds.has(x.id));
legManifest.count = legManifest.items.length;
writeFileSync('public/data/portraits/legends/manifest.json', JSON.stringify(legManifest));
console.log('legend portraits left', legManifest.count);

for (const id of womenEa) {
  for (const p of [`public/data/portraits/legends/${id}.png`, `public/data/portraits/legends-webp/${id}.webp`]) {
    if (existsSync(p)) (await import('node:fs')).unlinkSync(p);
  }
}
