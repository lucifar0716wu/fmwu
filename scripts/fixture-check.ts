import { fixture, realTeams } from './lib/fixtures';
import type { Team } from '../src/engine/types';

function signature(team: Team): string {
  return `${team.name}|${team.formation}|${team.players.map(p => p.name).join(',')}`;
}

function check(mode: 'demo' | 'real', teams: Team[] | null): void {
  if (mode === 'real' && !teams) {
    console.log('SKIP real fixture check: radar data unavailable');
    return;
  }
  const a = fixture(0, 2026, teams);
  const b = fixture(1, 2026, teams);
  const c = fixture(2, 2026, teams);
  const d = fixture(3, 2026, teams);
  if (signature(a.teams[0]) !== signature(b.teams[1]) || signature(a.teams[1]) !== signature(b.teams[0])) {
    throw Error(`${mode}: consecutive fixtures must reverse the same teams`);
  }
  if (signature(c.teams[0]) !== signature(d.teams[1]) || signature(c.teams[1]) !== signature(d.teams[0])) {
    throw Error(`${mode}: second fixture pair must reverse the same teams`);
  }
  if (a.firstKick !== b.firstKick || c.firstKick !== d.firstKick || a.firstKick === c.firstKick) {
    throw Error(`${mode}: first kick must balance independently across pairs`);
  }
  console.log(`PASS ${mode}: paired teams reverse sides, first kick balances (${a.firstKick}/${c.firstKick})`);
}

check('demo', null);
check('real', realTeams(null));
