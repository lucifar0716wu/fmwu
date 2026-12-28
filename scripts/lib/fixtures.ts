import { buildTeams, teamInfos } from '../../src/ui/squads';
import { existsSync, readFileSync } from 'node:fs';
import { createMatch, demoTeams, RNG, DEFAULT_PARAMS } from '../../src/engine/engine';
import type { Params, Team } from '../../src/engine/types';
import { sourceFromBundle, type RadarProfile } from '../../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../../src/data/sofascore';

export function realTeams(onlyLeagues: Set<string> | null, setup: 'legacy' | 'ui' = 'legacy'): Team[] | null {
  const path = process.env.RADAR_PATH || 'public/data/radar.json';
  if (!existsSync(path)) return null;
  const data = JSON.parse(readFileSync(path, 'utf8')) as {
    source: string;
    players: RadarProfile[];
    extras: Record<string, Record<string, number>>;
  };
  const source = sourceFromBundle(data);
  const colors = ['#d6453d', '#2f6fd6', '#3fb950', '#d29922', '#8b5cf6', '#f85149', '#0ea5e9', '#f97316', '#14b8a6', '#e11d48'];
  let names = source.teams();
  if (onlyLeagues) {
    const leagueOf = new Map<string, string>();
    for (const p of data.players) {
      if (p.league) leagueOf.set(p.team, p.league);
    }
    names = names.filter((n) => onlyLeagues.has(leagueOf.get(n) ?? ''));
    if (names.length < 2) return null;
  }
  if (setup === 'ui') {
    // Use exactly the same squad builder as the pre-match screen, retaining
    // the old alphabetical fixture order for paired comparisons.
    const catalog = new Map(teamInfos(source).map(info => [info.key, info]));
    return names.map((name, i) => {
      const info = catalog.get(name);
      if (!info || !source.byTeam(name).length) throw Error('无选队页记录 ' + name);
      const { teams, warnings } = buildTeams(source, name, names[(i + 1) % names.length], 2026);
      const team = teams[0];
      if (warnings.length || team.name !== info.name || team.formation !== info.formation)
        throw Error('选队页阵容不一致 ' + name + ' ' + warnings.join(','));
      return team;
    });
  }
  return names.map((name, i) => {
    const profiles = source.byTeam(name);
    const extras: Record<string, ExtraAttr> = {};
    for (const p of profiles) {
      const e = extraFromSource(source, p.id);
      if (e) extras[p.id] = e;
    }
    return buildSquad(profiles, {
      name,
      short: `T${i}`,
      color: colors[i % colors.length],
      color2: '#ffffff',
      formation: i % 2 === 0 ? '4-3-3' : '4-4-2',
      extras,
    }).team;
  });
}

export function fixture(i: number, seed: number, teams: Team[] | null, params: Params = DEFAULT_PARAMS) {
  // Keep each consecutive pair on the exact same squads, then reverse their
  // sides. This removes identity-strength drift from aggregate home/away KPIs.
  const pairIndex = Math.floor(i / 2);
  const rng = new RNG(seed * 1000003 + pairIndex);
  let pair: [Team, Team];
  if (teams && teams.length >= 2) {
    const h = teams[Math.floor(rng.next() * teams.length)];
    let aw = teams[Math.floor(rng.next() * teams.length)];
    if (aw === h) aw = teams[(teams.indexOf(h) + 1) % teams.length];
    pair = (i % 2 === 0 ? [h, aw] : [aw, h]) as [Team, Team];
  } else {
    const [h, aw] = demoTeams(rng);
    pair = i % 2 === 0 ? [h, aw] : [aw, h];
  }
  // First kick is independently balanced across fixture pairs.
  return createMatch(pair, seed * 7919 + i, params, (pairIndex % 2) as 0 | 1);
}
