/** Matched on-pitch positional experiment for IWB and WCB roles. */
import { writeFileSync } from 'node:fs';
import { advance, createMatch, demoTeams, RNG, setFormation, setTacticRole, startMatch } from '../src/engine/engine';
import { CENTER_Y } from '../src/engine/consts';
import { toLocal } from '../src/engine/geom';
import { realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';
import type { Player, Side, Team, TacticRoleId } from '../src/engine/types';

const [rawN = '40', rawSeed = '20261224', output, mode = 'demo', rawWcbProgBoost = '0'] = process.argv.slice(2);
const n = Number(rawN);
const seed = Number(rawSeed);
const wcbProgBoost = Number(rawWcbProgBoost);
if (
  !Number.isSafeInteger(n) || n < 16 || n % 4 !== 0 || !Number.isSafeInteger(seed) ||
  !['demo', 'real'].includes(mode) || !Number.isFinite(wcbProgBoost) || wcbProgBoost < 0 || wcbProgBoost > 0.5
) {
  throw Error('配对场数必须是至少 16 的 4 倍数，种子必须是整数，球队来源为 demo/real，额外 WCB 推进值为 0–0.5');
}

type Sample = {
  samples: number;
  midfieldPocket: number;
  central: number;
  wide: number;
  meanU: number;
  meanAbsW: number;
  playerPasses: number;
  playerPassAccuracy: number;
  playerPassLength: number;
  playerProgressivePasses: number;
  playerProgressiveShare: number;
  teamPassLength: number;
  teamWidePasses: number;
  teamCutbacks: number;
  teamShots: number;
  teamXg: number;
  teamGoals: number;
};
type Pair = { iwb: { base: Sample; role: Sample }; wcb: { base: Sample; role: Sample } };
const sourceTeams = mode === 'real' ? realTeams(null) : demoTeams(new RNG(seed ^ 0x4d3a21));
if (!sourceTeams?.length) throw Error('找不到角色实验阵容');
const baseTeam = sourceTeams[0];

function cloneTeam(team: Team): Team {
  return {
    ...team,
    players: team.players.map((p) => ({ ...p, attr: { ...p.attr }, traits: p.traits ? [...p.traits] : undefined })),
    subs: team.subs.map((p) => ({ ...p, attr: { ...p.attr }, traits: p.traits ? [...p.traits] : undefined })),
  };
}

function subjectPlayer(s: ReturnType<typeof createMatch>, side: Side, group: 'FB' | 'CB'): Player {
  const candidates = s.players
    .filter((p) => p.side === side && p.onPitch && p.roleGroup === group)
    .sort((a, b) => a.slotW - b.slotW);
  const p = candidates[0];
  if (!p) throw Error(`no ${group} player for side ${side}`);
  return p;
}

function trial(
  index: number,
  side: Side,
  formation: '4-3-3' | '3-5-2',
  group: 'FB' | 'CB',
  role: TacticRoleId,
  progBiasBoost = 0,
): Sample {
  const teams: [Team, Team] = [cloneTeam(baseTeam), cloneTeam(baseTeam)];
  const firstKick = Math.floor(index / 2) % 2 as Side;
  const s = createMatch(teams, seed * 7919 + index, undefined, firstKick);
  s.aiSides = [false, false];
  for (const teamSide of [0, 1] as Side[]) {
    if (!setFormation(s, teamSide, formation)) throw Error(`cannot set ${formation}`);
  }
  const subject = subjectPlayer(s, side, group);
  const id = subject.id;
  const duty = group === 'FB' ? 'support' : 'defend';
  if (!setTacticRole(s, id, role, duty)) throw Error(`cannot assign ${role}`);
  if (role === 'WCB' && progBiasBoost) s.players[id].roleMods.progBias += progBiasBoost;
  startMatch(s);

  let samples = 0;
  let midfieldPocket = 0;
  let central = 0;
  let wide = 0;
  let sumU = 0;
  let sumAbsW = 0;
  let guard = 0;
  while (!s.done && guard++ < 10000) {
    advance(s, 1);
    if (s.phase !== 'play' || s.possSide !== side) continue;
    const p = s.players[id];
    if (!p.onPitch) continue;
    const [u, w] = toLocal(s, side, p.x, p.y);
    const absW = Math.abs(w - CENTER_Y);
    samples++;
    sumU += u;
    sumAbsW += absW;
    if (absW < 18) central++;
    if (absW >= 14) wide++;
    if (u >= 34 && u <= 54 && absW >= 5 && absW <= 17) midfieldPocket++;
  }
  if (!s.done) throw Error(`simulation failed to finish at pair ${index}`);
  const denom = Math.max(1, samples);
  const teamStats = s.stats[side];
  return {
    samples,
    midfieldPocket: midfieldPocket / denom,
    central: central / denom,
    wide: wide / denom,
    meanU: sumU / denom,
    meanAbsW: sumAbsW / denom,
    playerPasses: s.players[id].st.passes,
    playerPassAccuracy: s.players[id].st.passes ? s.players[id].st.passesOk / s.players[id].st.passes : 0,
    playerPassLength: s.players[id].st.passes ? s.players[id].st.passMetres / s.players[id].st.passes : 0,
    playerProgressivePasses: s.players[id].st.progressivePasses,
    playerProgressiveShare: s.players[id].st.passes ? s.players[id].st.progressivePasses / s.players[id].st.passes : 0,
    teamPassLength: teamStats.passes ? teamStats.passMetres / teamStats.passes : 0,
    teamWidePasses: teamStats.widePasses,
    teamCutbacks: teamStats.cutbacks,
    teamShots: teamStats.shots,
    teamXg: teamStats.xg,
    teamGoals: teamStats.goals,
  };
}

function pair(index: number): Pair {
  const side = index % 2 as Side;
  const shape = '4-3-3' as const;
  const iwbBase = trial(index, side, shape, 'FB', 'FB');
  const iwbRole = trial(index, side, shape, 'FB', 'IWB');
  const wcbBase = trial(index, side, '3-5-2', 'CB', 'CB');
  const wcbRole = trial(index, side, '3-5-2', 'CB', 'WCB', wcbProgBoost);
  return { iwb: { base: iwbBase, role: iwbRole }, wcb: { base: wcbBase, role: wcbRole } };
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

function compare(rows: Pair[], roleKey: 'iwb' | 'wcb', metric: keyof Sample) {
  const base = rows.map((row) => row[roleKey].base[metric] as number);
  const role = rows.map((row) => row[roleKey].role[metric] as number);
  const delta = role.map((value, i) => value - base[i]);
  const avg = mean(delta);
  const sd = Math.sqrt(delta.reduce((sum, value) => sum + (value - avg) ** 2, 0) / Math.max(1, delta.length - 1));
  const half = 1.96 * sd / Math.sqrt(delta.length);
  return {
    base: +mean(base).toFixed(4),
    role: +mean(role).toFixed(4),
    delta: +avg.toFixed(4),
    ci95: [+(avg - half).toFixed(4), +(avg + half).toFixed(4)],
    signal: avg - half > 0 || avg + half < 0,
  };
}

const rows = await parallel(import.meta.url, n, pair);
if (!rows) process.exit(0);
const report = {
  seed,
  pairs: n,
  matches: n * 4,
  teams: `fixed mirrored ${mode} squad (${baseTeam.name})`,
  mode,
  extraWcbProgBias: wcbProgBoost,
  sideBalanced: true,
  kickoffBalanced: true,
  ai: false,
  sampleUnit: 'one sample per second when the subject team has possession',
  scenarios: {
    IWB: Object.fromEntries(([
      'midfieldPocket', 'central', 'wide', 'meanU', 'meanAbsW', 'playerPasses', 'playerPassAccuracy',
      'playerPassLength', 'playerProgressivePasses', 'playerProgressiveShare',
      'teamPassLength', 'teamWidePasses', 'teamCutbacks', 'teamShots', 'teamXg', 'teamGoals',
    ] as const).map((key) => [key, compare(rows, 'iwb', key)])),
    WCB: Object.fromEntries(([
      'midfieldPocket', 'central', 'wide', 'meanU', 'meanAbsW', 'playerPasses', 'playerPassAccuracy',
      'playerPassLength', 'playerProgressivePasses', 'playerProgressiveShare',
      'teamPassLength', 'teamWidePasses', 'teamCutbacks', 'teamShots', 'teamXg', 'teamGoals',
    ] as const).map((key) => [key, compare(rows, 'wcb', key)])),
  },
};
const json = JSON.stringify(report, null, 2) + '\n';
console.log(JSON.stringify(report.scenarios, null, 2));
if (output) writeFileSync(output, json);
