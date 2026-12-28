const surnameParticles = new Set(['de', 'da', 'do', 'dos', 'das', 'del', 'van', 'von', 'di', 'du', 'la', 'le', 'den', 'der', 'ter', 'ten']);

export const officialAliasMappings = [
  {
    official: 'Loureiro Da Costa, Joao Pedro',
    localAliases: ['Costinha'],
    rationale: 'The Premier League player profile uses João Pedro Loureiro da Costa for Costinha.',
    source: 'https://www.premierleague.com/en/players/451490/joao-pedro-loureiro-da-costa/overview',
  },
  {
    official: 'Tymur Tutierov',
    localAliases: ['Timur Tuterov'],
    rationale: 'The Premier League profile uses Tymur Tutierov for the player locally represented as Timur Tuterov.',
    source: 'https://www.premierleague.com/en/players/604211/tymur-tutierov/overview',
  },
  { official: 'Dan Bentley', localAliases: ['Daniel Bentley'], rationale: 'The club squad page shortens Daniel to Dan.' },
  { official: 'Vitalii Mykolenko', localAliases: ['Vitaliy Mykolenko'], rationale: 'Common transliteration variants of the same Ukrainian name.' },
  { official: 'Charly Alcaraz', localAliases: ['Carlos Alcaraz'], rationale: 'The player is listed by the familiar name Charly Alcaraz.' },
  { official: 'Joe Cowan', localAliases: ['Joseph Cowan'], rationale: 'The club squad page shortens Joseph to Joe.' },
  { official: 'Dan Ballard', localAliases: ['Daniel Ballard'], rationale: 'The club squad page shortens Daniel to Dan.' },
  { official: 'Florentino', localAliases: ['Florentino Luís'], rationale: 'The club squad page uses the player’s single registered name.' },
  { official: 'Alisson Becker', localAliases: ['Alisson'], rationale: 'The official squad page uses Alisson Becker while the local profile uses his registered short name.' },
  { official: 'Jair Cunha', localAliases: ['Jair'], rationale: 'The official squad page uses Jair Cunha while the local profile uses his registered short name.' },
] as const;

export function normalizeNameTokens(name: string): string[] {
  return name
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .replace(/[œŒ]/g, 'oe')
    .replace(/[łŁ]/g, 'l')
    .replace(/[đĐ]/g, 'dj')
    .replace(/[ðÐ]/g, 'd')
    .replace(/[þÞ]/g, 'th')
    .replace(/[ßẞ]/g, 'ss')
    .replace(/ı/g, 'i')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((token) => token.length>0 && !['afc', 'fc', 'jr', 'sr', 'ii', 'iii', 'iv'].includes(token));
}

function tokenKey(name: string): string {
  return normalizeNameTokens(name).sort().join(' ');
}

export function teamKey(name: string): string {
  return normalizeNameTokens(name).filter((token) => token !== 'and').join(' ');
}

export function playerMatchScore(officialName: string, localName: string): number {
  if (officialAliasMappings.some((mapping) => tokenKey(mapping.official) === tokenKey(officialName) &&
    mapping.localAliases.some((alias) => tokenKey(alias) === tokenKey(localName)))) return 1;

  const official = new Set(normalizeNameTokens(officialName));
  const local = new Set(normalizeNameTokens(localName));
  if (!official.size || !local.size) return 0;
  if (official.size === local.size && [...official].every((token) => local.has(token))) return 0.95;

  // Full official registration names may contain extra middle names. Require both a
  // family-name and given-name overlap so a shared surname alone cannot consume a player.
  if (officialName.includes(',')) {
    const [surnameRaw = '', givenRaw = ''] = officialName.split(',', 2);
    const surname = new Set(normalizeNameTokens(surnameRaw).filter((token) => !surnameParticles.has(token)));
    const given = new Set(normalizeNameTokens(givenRaw));
    const surnameOverlap = [...local].some((token) => surname.has(token));
    const givenOverlap = [...local].some((token) => given.has(token));
    if (surnameOverlap && givenOverlap) return 0.9;
  }

  const smaller = official.size <= local.size ? official : local;
  const larger = official.size <= local.size ? local : official;
  return smaller.size >= 2 && [...smaller].every((token) => larger.has(token)) ? 0.9 : 0;
}

/** A league page may use a shirt name or spell a compound given name without separators.
 * Require exact full-token agreement for short names. A single shared surname cannot qualify. */
export function leagueMatchScore(official:string,local:string,shirt?:string,slug?:string):number {
  const direct=playerMatchScore(official,local);
  const compact=(v:string)=>normalizeNameTokens(v.replace(/['’\-]/g,'')).sort();
  const full=compact(official), own=compact(local);
  if(full.length>=2 && full.join(' ')===own.join(' '))return Math.max(.95,direct);
  const display=shirt && tokenKey(shirt) && tokenKey(shirt)===tokenKey(local) ? .95 : 0;
  const alternative=(v:string|undefined)=>v&&normalizeNameTokens(v).length>=2?Math.min(.9,playerMatchScore(v,local)):0;
  return Math.max(direct,display,alternative(shirt),alternative(slug));
}

