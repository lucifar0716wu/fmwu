/** Compare local EPL profiles against the Premier League's current 2026/27 club squad pages. */
import { writeFileSync, readFileSync } from 'node:fs';
import type { RadarProfile } from '../src/data/radar';
import { officialAliasMappings, playerMatchScore, teamKey } from './lib/official-roster-matching';

const directoryUrl = 'https://www.premierleague.com/en/news/4706139';
const radarPath = process.env.RADAR_PATH ?? 'public/data/radar.json';
const outputPath = process.argv[2] ?? 'docs/validation/official-squad-check-epl-2026-27.json';
type OfficialPlayer = { id: string; name: string; position: 'G' | 'D' | 'M' | 'F' };
type TeamDirectoryEntry = { team: string; url: string };
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchPage(url: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch(url, { headers: { 'user-agent': 'FM single-match roster audit/1.0' } });
    if (response.ok) return response.text();
    if ((response.status !== 429 && response.status < 500) || attempt === 4) {
      throw new Error(`官方页面返回 HTTP ${response.status}: ${url}`);
    }
    const retryAfter = Number(response.headers.get('retry-after'));
    const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1500 * (2 ** attempt);
    await delay(Math.min(waitMs, 30000));
  }
  throw new Error(`无法读取官方页面: ${url}`);
}

function decodeHtml(value: string): string {
  return value
    .replace(/&#x([\da-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&ndash;|&mdash;/gi, '-');
}

function plainText(html: string): string {
  return decodeHtml(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
}

function parseTeamDirectory(html: string): TeamDirectoryEntry[] {
  const regex = /<h5\b[^>]*>\s*<a\b[^>]*href=["'](?<href>[^"']+)["'][^>]*>(?<team>[^<]+)<\/a>\s*<\/h5>/gi;
  return [...html.matchAll(regex)].map((match) => ({
    team: decodeHtml(match.groups?.team ?? '').trim(),
    url: new URL(match.groups?.href ?? '', directoryUrl).toString(),
  }));
}

function parseClubSquad(html: string, team: string): { title: string; players: OfficialPlayer[] } {
  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? plainText(titleMatch[1]) : '';
  if (!title.includes('2026/27')) throw new Error(`${team} 官方阵容页不是 2026/27 赛季：${title}`);

  const listRegex = /<ul\b(?=[^>]*data-testid=["']squadList["'])[^>]*>(?<body>[\s\S]*?)<\/ul>/gi;
  const players = new Map<string, OfficialPlayer>();
  for (const list of html.matchAll(listRegex)) {
    const listStart = list.index ?? 0;
    const precedingHeadings = [...html.slice(0, listStart).matchAll(/<h4\b[^>]*>([\s\S]*?)<\/h4>/gi)];
    const label = plainText(precedingHeadings.at(-1)?.[1] ?? '').toLowerCase();
    const position: OfficialPlayer['position'] | null = label.includes('goalkeeper') ? 'G'
      : label.includes('defender') ? 'D'
        : label.includes('midfielder') ? 'M'
          : label.includes('forward') ? 'F' : null;
    if (!position) continue;

    const itemRegex = /<li\b(?=[^>]*data-testid=["']squadListItem["'])[^>]*>(?<body>[\s\S]*?)<\/li>/gi;
    for (const item of (list.groups?.body ?? '').matchAll(itemRegex)) {
      const body = item.groups?.body ?? '';
      const href = body.match(/href=["']\/en\/players\/(\d+)\/[^"']+["']/i);
      const name = body.match(/<span\b(?=[^>]*data-testid=["']squadPlayerName["'])[^>]*>([\s\S]*?)<\/span>/i);
      if (!href || !name) continue;
      players.set(href[1], { id: href[1], name: plainText(name[1]), position });
    }
  }
  if (!players.size) throw new Error(`${team} 官方阵容页没有解析到球员`);
  return { title, players: [...players.values()] };
}

function matchNames(official: OfficialPlayer[], local: RadarProfile[]) {
  const unused = new Set(local.map((_, index) => index));
  const matches: Array<{ official: OfficialPlayer; local: Pick<RadarProfile, 'id' | 'name' | 'pos' | 'selectionPos' | 'selectionPosSource' | 'source' | 'apps' | 'rating'>; score: number }> = [];
  const missing: OfficialPlayer[] = [];
  const ambiguous: Array<{ official: OfficialPlayer; candidates: string[] }> = [];
  for (const player of official) {
    const ranked = [...unused]
      .map((index) => ({ index, player: local[index], score: playerMatchScore(player.name, local[index].name) }))
      .filter((candidate) => candidate.score > 0)
      .sort((a, b) => b.score - a.score || a.player.name.localeCompare(b.player.name));
    if (!ranked.length) {
      missing.push(player);
      continue;
    }
    if (ranked.length > 1 && ranked[0].score === ranked[1].score) {
      ambiguous.push({ official: player, candidates: ranked.filter((candidate) => candidate.score === ranked[0].score).map((candidate) => candidate.player.name) });
      continue;
    }
    const selected = ranked[0];
    unused.delete(selected.index);
    matches.push({
      official: player,
      local: {
        id: selected.player.id,
        name: selected.player.name,
        pos: selected.player.pos,
        selectionPos: selected.player.selectionPos,
        selectionPosSource: selected.player.selectionPosSource,
        source: selected.player.source,
        apps: selected.player.apps,
        rating: selected.player.rating,
      },
      score: selected.score,
    });
  }
  return { matches, missing, ambiguous, unmatchedLocal: [...unused].map((index) => local[index]) };
}

async function mapLimit<T, R>(items: T[], limit: number, mapper: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index]);
    }
  }));
  return results;
}

const directoryHtml = await fetchPage(directoryUrl);
const directory = parseTeamDirectory(directoryHtml);
if (directory.length !== 20) throw new Error(`官方球队目录解析到 ${directory.length} 支球队，预期 20 支`);

const radar = JSON.parse(readFileSync(radarPath, 'utf8')) as { players?: RadarProfile[]; built?: string | null };
if (!Array.isArray(radar.players)) throw new Error(`无效的球员数据文件 ${radarPath}`);
const localPlayers = radar.players.filter((player) => player.league === 'EPL');
const localTeams = new Map<string, RadarProfile[]>();
for (const player of localPlayers) {
  const key = teamKey(player.team);
  const list = localTeams.get(key) ?? [];
  list.push(player);
  localTeams.set(key, list);
}

const teamReports = await mapLimit(directory, 1, async (entry) => {
  const clubUrl = entry.url.replace(/\/overview(?:\?.*)?$/i, '/squad');
  const page = parseClubSquad(await fetchPage(clubUrl), entry.team);
  const local = localTeams.get(teamKey(entry.team)) ?? [];
  const comparison = matchNames(page.players, local);
  await delay(900);
  return {
    officialTeam: entry.team,
    localTeam: local[0]?.team ?? null,
    officialSquadUrl: clubUrl,
    officialPageTitle: page.title,
    officialPlayers: page.players.length,
    localProfiles: local.length,
    matched: comparison.matches.length,
    missingOfficial: comparison.missing,
    ambiguousOfficial: comparison.ambiguous,
    positionMismatches: comparison.matches
      .filter(({ official: registered, local: profile }) => registered.position !== profile.pos)
      .map(({ official: registered, local: profile }) => ({ officialName: registered.name, officialPosition: registered.position, localName: profile.name, localPosition: profile.pos, source: profile.source })),
    selectionPositionMismatches: comparison.matches
      .filter(({ official: registered, local: profile }) => registered.position !== (profile.selectionPos ?? profile.pos))
      .map(({ official: registered, local: profile }) => ({ officialName: registered.name, officialPosition: registered.position, localName: profile.name, localSelectionPosition: profile.selectionPos ?? profile.pos, source: profile.selectionPosSource ?? 'player source' })),
    localNotOnOfficialPage: comparison.unmatchedLocal.map((player) => ({
      id: player.id,
      name: player.name,
      pos: player.pos,
      apps: player.apps ?? null,
      rating: player.rating ?? null,
      source: player.source,
    })),
    nameMatches: comparison.matches,
  };
});

const missingTeams = teamReports.filter((team) => !team.localTeam).map((team) => team.officialTeam);
const totalOfficial = teamReports.reduce((sum, team) => sum + team.officialPlayers, 0);
const totalMatched = teamReports.reduce((sum, team) => sum + team.matched, 0);
const totalAmbiguous = teamReports.reduce((sum, team) => sum + team.ambiguousOfficial.length, 0);
const matchedProfiles = teamReports.flatMap((team) => team.nameMatches.map((match) => match.local));
const matchedSources = Object.fromEntries([...new Set(matchedProfiles.map((profile) => profile.source))]
  .sort()
  .map((source) => [source, matchedProfiles.filter((profile) => profile.source === source).length]));
const report = {
  structurallyValid: missingTeams.length === 0 && teamReports.length === 20,
  directorySource: directoryUrl,
  retrievedAt: new Date().toISOString(),
  season: '2026/27',
  localRadarBuilt: radar.built ?? null,
  localRadarPath: radarPath,
  league: 'EPL',
  officialTeamCount: directory.length,
  localEplProfiles: localPlayers.length,
  totals: {
    officialCurrentSquadProfiles: totalOfficial,
    localProfiles: localPlayers.length,
    matched: totalMatched,
    missingOfficial: teamReports.reduce((sum, team) => sum + team.missingOfficial.length, 0),
    ambiguousOfficial: totalAmbiguous,
    localOutsideOfficialPages: teamReports.reduce((sum, team) => sum + team.localNotOnOfficialPage.length, 0),
    matchedShareOfOfficial: +(totalMatched / Math.max(1, totalOfficial)).toFixed(5),
    matchedWithAppearances: matchedProfiles.filter((profile) => profile.apps != null && profile.apps > 0).length,
    matchedWithRatings: matchedProfiles.filter((profile) => profile.rating != null).length,
    matchedSources,
    matchedPositionDifferences: teamReports.reduce((sum, team) => sum + team.positionMismatches.length, 0),
    matchedSelectionPositionDifferences: teamReports.reduce((sum, team) => sum + team.selectionPositionMismatches.length, 0),
  },
  officialAliasMappings,
  method: 'Current official 2026/27 club squad pages, grouped by position. Player-name matching is accent-insensitive and order-independent. Missing and extra names are reported for review. This script never modifies radar.json.',
  missingTeams,
  teams: teamReports,
};

writeFileSync(outputPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({
  structurallyValid: report.structurallyValid,
  season: report.season,
  retrievedAt: report.retrievedAt,
  localRadarBuilt: report.localRadarBuilt,
  totals: report.totals,
  missingTeams,
  teams: teamReports.map((team) => ({
    officialTeam: team.officialTeam,
    localTeam: team.localTeam,
    officialPlayers: team.officialPlayers,
    localProfiles: team.localProfiles,
    matched: team.matched,
    missingOfficial: team.missingOfficial.length,
    ambiguousOfficial: team.ambiguousOfficial.length,
    positionMismatches: team.positionMismatches.length,
    selectionPositionMismatches: team.selectionPositionMismatches.length,
    localOutsideOfficialPages: team.localNotOnOfficialPage.length,
  })),
  output: outputPath,
}, null, 2));
if (missingTeams.length) process.exitCode = 1;
