import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sourceFromBundle } from '../src/data/radar';
import { buildTeams } from '../src/ui/squads';
import { REAL_TEAMS } from '../src/ui/teamCatalog';
import { fixture, realTeams } from './lib/fixtures';
import type { Team } from '../src/engine/types';

function signature(team: Team): string {
  return `${team.name}|${team.formation}|${team.players.map(p => p.name).join(',')}`;
}

function check(mode: 'demo' | 'real' | 'ui', teams: Team[] | null): void {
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

const ui = realTeams(null, 'ui');
assert.ok(ui);
check('ui', ui);
const data = JSON.parse(readFileSync(process.env.RADAR_PATH || 'public/data/radar.json', 'utf8'));
const source = sourceFromBundle(data);
const keys = source.teams();
const native = new Map(REAL_TEAMS.map(team => [team.key,team]));
assert.equal(ui.length, native.size);
const shapes: Record<string,number> = {};
for (const [i,team] of ui.entries()) {
  const info = native.get(keys[i]);
  assert.ok(info, keys[i]);
  const other = keys[(i+3)%keys.length];
  const away = buildTeams(source, other, keys[i], 67891);
  assert.deepEqual(away.warnings, []);
  assert.equal(team.formation, info.formation);
  assert.equal(team.name, info.name);
  assert.deepEqual(team.players, away.teams[1].players, '首发、替补、属性、职责与选队页不一致 ' + keys[i]);
  assert.deepEqual(team.subs,away.teams[1].subs,'替补与选队页不一致 '+keys[i]);
  assert.deepEqual(team.reserves,away.teams[1].reserves,'未入选名单与选队页不一致 '+keys[i]);
  shapes[team.formation] = (shapes[team.formation] ?? 0) + 1;
}
console.log('选队页阵容与批测相符', shapes);
