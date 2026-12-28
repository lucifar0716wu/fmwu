/** Re-score a recently retrieved official squad snapshot without making more requests. */
import { readFileSync, writeFileSync } from 'node:fs';
import type { RadarProfile } from '../src/data/radar';
import { officialAliasMappings, playerMatchScore, teamKey } from './lib/official-roster-matching';

const [snapshotPath = 'docs/validation/official-squad-check-epl-2026-27.json', outputPath = 'docs/validation/official-squad-check-epl-2026-27-strict.json'] = process.argv.slice(2);
const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8')) as {
  retrievedAt: string;
  season: string;
  localRadarBuilt: string | null;
  league: string;
  teams: Array<{
    officialTeam: string;
    localTeam: string | null;
    officialSquadUrl: string;
    officialPageTitle: string;
    nameMatches: Array<{ official: { id: string; name: string; position: 'G' | 'D' | 'M' | 'F' } }>;
    missingOfficial: Array<{ id: string; name: string; position: 'G' | 'D' | 'M' | 'F' }>;
    ambiguousOfficial: Array<{ official: { id: string; name: string; position: 'G' | 'D' | 'M' | 'F' } }>;
  }>;
};
const radar = JSON.parse(readFileSync(process.env.RADAR_PATH ?? 'public/data/radar.json', 'utf8')) as { players: RadarProfile[] };

const teams = snapshot.teams.map((team) => {
  const local = radar.players.filter((player) => player.league === snapshot.league && teamKey(player.team) === teamKey(team.officialTeam));
  const official = [...team.nameMatches.map((match) => match.official), ...team.missingOfficial, ...team.ambiguousOfficial.map((entry) => entry.official)];
  const unused = new Set(local.map((_, index) => index));
  const nameMatches: Array<{ official: { id: string; name: string; position: 'G' | 'D' | 'M' | 'F' }; local: Pick<RadarProfile, 'id' | 'name' | 'pos' | 'selectionPos' | 'selectionPosSource' | 'source' | 'apps' | 'rating'>; score: number }> = [];
  const missingOfficial: typeof official = [];
  const ambiguousOfficial: Array<{ official: (typeof official)[number]; candidates: string[] }> = [];

  for (const player of official) {
    const ranked = [...unused].map((index) => ({ index, player: local[index], score: playerMatchScore(player.name, local[index].name) }))
      .filter((candidate) => candidate.score > 0)
      .sort((a, b) => b.score - a.score || a.player.name.localeCompare(b.player.name));
    if (!ranked.length) {
      missingOfficial.push(player);
      continue;
    }
    if (ranked.length > 1 && ranked[0].score === ranked[1].score) {
      ambiguousOfficial.push({ official: player, candidates: ranked.filter((candidate) => candidate.score === ranked[0].score).map((candidate) => candidate.player.name) });
      continue;
    }
    const selected = ranked[0];
    unused.delete(selected.index);
    nameMatches.push({
      official: player,
      local: { id: selected.player.id, name: selected.player.name, pos: selected.player.pos, selectionPos: selected.player.selectionPos, selectionPosSource: selected.player.selectionPosSource, source: selected.player.source, apps: selected.player.apps, rating: selected.player.rating },
      score: selected.score,
    });
  }

  return {
    officialTeam: team.officialTeam,
    localTeam: local[0]?.team ?? null,
    officialSquadUrl: team.officialSquadUrl,
    officialPageTitle: team.officialPageTitle,
    officialPlayers: official.length,
    localProfiles: local.length,
    matched: nameMatches.length,
    missingOfficial,
    ambiguousOfficial,
    positionMismatches: nameMatches.filter(({ official: p, local: q }) => p.position !== q.pos)
      .map(({ official: p, local: q }) => ({ officialName: p.name, officialPosition: p.position, localName: q.name, localPosition: q.pos, source: q.source })),
    selectionPositionMismatches: nameMatches.filter(({ official: p, local: q }) => p.position !== (q.selectionPos ?? q.pos))
      .map(({ official: p, local: q }) => ({ officialName: p.name, officialPosition: p.position, localName: q.name, localSelectionPosition: q.selectionPos ?? q.pos, source: q.selectionPosSource ?? 'player source' })),
    localNotOnOfficialPage: [...unused].map((index) => ({ id: local[index].id, name: local[index].name, pos: local[index].pos, apps: local[index].apps ?? null, rating: local[index].rating ?? null, source: local[index].source })),
    nameMatches,
  };
});

const matched = teams.reduce((sum, team) => sum + team.matched, 0);
const totalOfficial = teams.reduce((sum, team) => sum + team.officialPlayers, 0);
const matchedProfiles = teams.flatMap((team) => team.nameMatches.map((match) => match.local));
const report = {
  structurallyValid: teams.length === 20 && teams.every((team) => team.localTeam),
  retrievedAt: snapshot.retrievedAt,
  reprocessedAt: new Date().toISOString(),
  season: snapshot.season,
  localRadarBuilt: snapshot.localRadarBuilt,
  league: snapshot.league,
  method: 'Official squad snapshot retained from the source report. The name matcher was re-run conservatively. Single-token surname matches are rejected, and documented aliases are explicit.',
  totals: {
    officialCurrentSquadProfiles: totalOfficial,
    localProfiles: teams.reduce((sum, team) => sum + team.localProfiles, 0),
    matched,
    missingOfficial: teams.reduce((sum, team) => sum + team.missingOfficial.length, 0),
    ambiguousOfficial: teams.reduce((sum, team) => sum + team.ambiguousOfficial.length, 0),
    localOutsideOfficialPages: teams.reduce((sum, team) => sum + team.localNotOnOfficialPage.length, 0),
    matchedShareOfOfficial: +(matched / Math.max(1, totalOfficial)).toFixed(5),
    matchedWithAppearances: matchedProfiles.filter((profile) => profile.apps != null && profile.apps > 0).length,
    matchedWithRatings: matchedProfiles.filter((profile) => profile.rating != null).length,
    matchedSources: Object.fromEntries([...new Set(matchedProfiles.map((profile) => profile.source))].sort()
      .map((source) => [source, matchedProfiles.filter((profile) => profile.source === source).length])),
    matchedPositionDifferences: teams.reduce((sum, team) => sum + team.positionMismatches.length, 0),
    matchedSelectionPositionDifferences: teams.reduce((sum, team) => sum + team.selectionPositionMismatches.length, 0),
  },
  officialAliasMappings,
  teams,
};
writeFileSync(outputPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ retrievedAt: report.retrievedAt, totals: report.totals, aliasCount: officialAliasMappings.length, output: outputPath }, null, 2));
