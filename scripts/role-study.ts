/** Matched role-behavior study for established and new tactical roles. */
import { writeFileSync } from 'node:fs';
import { advance, createMatch, demoTeams, RNG, setFormation, setTacticRole, startMatch } from '../src/engine/engine';
import { BOX_DEPTH, BOX_HALF_W, CENTER_Y, PITCH_L, TICK } from '../src/engine/consts';
import { toLocal } from '../src/engine/geom';
import { defaultRoleFields } from '../src/engine/roles';
import type { Player, RoleGroupId, Side, Team, TacticRoleId } from '../src/engine/types';
import { realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';

const [rawN = '64', rawSeed = '20261224', output, mode = 'demo', rawRoleFilter = 'all'] = process.argv.slice(2);
const n = Number(rawN);
const seed = Number(rawSeed);
if (!Number.isInteger(n) || n < 32 || n % 2 !== 0 || !Number.isSafeInteger(seed) || !['demo', 'real'].includes(mode)) {
  throw new Error('用法：role-study [配对数≥32且为偶数] [种子] [输出文件] [demo|real]');
}

const specs = [
  { key: 'IWB', formation: '4-3-3', group: 'FB', control: 'FB', role: 'IWB' },
  { key: 'WCB', formation: '3-5-2', group: 'CB', control: 'CB', role: 'WCB' },
  { key: 'WB', formation: '4-3-3', group: 'FB', control: 'FB', role: 'WB' },
  { key: 'CB_BALL', formation: '4-3-3', group: 'CB', control: 'CB', role: 'CB_BALL' },
  { key: 'DLP', formation: '4-3-3', group: 'DM', control: 'DM', role: 'DLP' },
  { key: 'B2B', formation: '4-3-3', group: 'CM', control: 'CM', role: 'B2B' },
  { key: 'AP', formation: '4-2-3-1', group: 'AM', control: 'AM', role: 'AP' },
  { key: 'IF', formation: '4-3-3', group: 'WIDE', control: 'W', role: 'IF' },
  { key: 'TM', formation: '4-3-3', group: 'ST', control: 'ST', role: 'TM' },
] as const satisfies ReadonlyArray<{
  key: string;
  formation: string;
  group: RoleGroupId;
  control: TacticRoleId;
  role: TacticRoleId;
}>;

type SpecKey = (typeof specs)[number]['key'];
const requestedRoles = rawRoleFilter === 'all' ? null : new Set(rawRoleFilter.split(',').map((key) => key.trim()).filter(Boolean));
const activeSpecs = requestedRoles ? specs.filter((spec) => requestedRoles.has(spec.key)) : specs;
if (!activeSpecs.length || (requestedRoles && activeSpecs.length !== requestedRoles.size)) {
  throw new Error(`未知角色筛选项: ${rawRoleFilter}`);
}
type Sample = {
  samples: number;
  boxEntries: number;
  boxSeconds: number;
  boxReceives: number;
  edgeSeconds: number;
  liveBoxShare: number;
  meanU: number;
  meanAbsW: number;
  centralShare: number;
  progressivePasses: number;
  progressiveShare: number;
  passLength: number;
  passAccuracy: number;
  passes: number;
  touches: number;
  shots: number;
  xg: number;
  goals: number;
  dribbles: number;
  run: number;
  third: number;
  far: number;
  drop: number;
  targetReceives: number;
  thirdManRuns: number;
  layoffAttempts: number;
  layoffCompletions: number;
  quickThirdPasses: number;
  quickThirdCompletions: number;
  overlap: number;
  teamShots: number;
  teamXg: number;
  teamGoals: number;
};
type Pair = Partial<Record<SpecKey, { control: Sample; role: Sample }>>;

const sourceTeams = mode === 'real' ? realTeams(null) : demoTeams(new RNG(seed ^ 0x4d3a21));
if (!sourceTeams?.length) throw new Error('找不到角色研究阵容');
const baseTeam = sourceTeams[0];

function cloneTeam(team: Team): Team {
  return {
    ...team,
    players: team.players.map((player) => ({ ...player, attr: { ...player.attr }, traits: player.traits ? [...player.traits] : undefined })),
    subs: team.subs.map((player) => ({ ...player, attr: { ...player.attr }, traits: player.traits ? [...player.traits] : undefined })),
  };
}

function subjectPlayer(s: ReturnType<typeof createMatch>, side: Side, group: RoleGroupId): Player {
  const player = s.players
    .filter((candidate) => candidate.side === side && candidate.onPitch && candidate.roleGroup === group)
    .sort((a, b) => a.slotW - b.slotW)[0];
  if (!player) throw new Error(`no ${group} player on side ${side}`);
  return player;
}

function trial(index: number, side: Side, spec: (typeof specs)[number], treatment: boolean): Sample {
  const teams: [Team, Team] = [cloneTeam(baseTeam), cloneTeam(baseTeam)];
  const firstKick = Math.floor(index / 2) % 2 as Side;
  const s = createMatch(teams, seed * 7919 + index, undefined, firstKick);
  s.aiSides = [false, false];
  for (const teamSide of [0, 1] as Side[]) {
    if (!setFormation(s, teamSide, spec.formation)) throw new Error(`cannot set ${spec.formation}`);
  }
  const subject = subjectPlayer(s, side, spec.group);
  const id = subject.id;
  const duty = defaultRoleFields(spec.group).duty;
  const choice = treatment ? spec.role : spec.control;
  if (!setTacticRole(s, id, choice, duty)) throw new Error(`cannot assign ${choice}`);
  startMatch(s);

  let samples = 0;
  let boxEntries = 0, boxTicks = 0, boxReceives = 0, edgeTicks = 0;
  let sumU = 0;
  let sumAbsW = 0;
  let central = 0;
  let run = 0;
  let third = 0;
  let far = 0;
  let drop = 0;
  let overlap=0,quickThirdPasses=0,quickThirdCompletions=0;
  let provider=-1,received=-Infinity,chain=-1;
  let tracking: import('../src/engine/types').Flight|null=null;
  let lastIntent = subject.intentKind, lastUntil = subject.intentUntil;
  let guard = 0;
  while (!s.done && guard++ < 100000) {
    const before=s.ball.flight;
    const liveBefore = s.phase==='play' && s.possSide===side && subject.onPitch;
    const [priorU,priorW]=toLocal(s,side,subject.x,subject.y);
    const insideBefore = priorU>=PITCH_L-BOX_DEPTH && Math.abs(priorW-CENTER_Y)<=BOX_HALF_W;
    advance(s, TICK);
    const player = s.players[id];
    const current=s.ball.flight;
    // 对照和实验组共用：A 传 B，B 在 2 秒内向不同的 C 送出 25 米内的短传。
    // 只认双方实际接控球，不依赖角色、跑位标识和预设配合路线。
    if (before && before!==current && s.ball.mode==='held' && before.to===s.ball.owner &&
        before.action==='control' && !before.flagged && s.players[before.from].side===side &&
        (before.passKind==='ground'||before.passKind==='lofted')) {
      if(before===tracking && before.to!==provider && chain===s.chains[side])quickThirdCompletions++;
      if(before.to===id){provider=before.from;received=s.t;chain=s.chains[side];}
    }
    if (before!==current) {
      tracking=null;
      if (current && current.from===id && current.to!==provider && current.to!==id && current.to>=0 &&
          current.action==='control' && s.t-received<=2.00001 && s.chains[side]===chain &&
          (current.passKind==='ground'||current.passKind==='lofted') &&
          Math.hypot(current.x1-current.x0,current.y1-current.y0)<=25) {
        quickThirdPasses++;
        tracking=current;
      }
      if(current?.from===id)received=-Infinity;
    }
    if (player.intentKind !== lastIntent || player.intentUntil !== lastUntil) {
      lastUntil = player.intentUntil;
      if (player.intentKind === 'run') run++;
      else if (player.intentKind==='overlap' && player.intentUntil>s.t) overlap++;
      else if (player.intentKind === 'third') third++;
      else if (player.intentKind === 'far') far++;
      else if (player.intentKind === 'drop') drop++;
      lastIntent = player.intentKind;
    }
    if (s.phase !== 'play' || s.possSide !== side || !player.onPitch) continue;
    const [u, w] = toLocal(s, side, player.x, player.y);
    const inBox = u>=PITCH_L-BOX_DEPTH && Math.abs(w-CENTER_Y)<=BOX_HALF_W;
    if(inBox){
      boxTicks++;
      if(liveBefore && !insideBefore)boxEntries++;
      if(before && before!==current && before.to===id && s.ball.mode==='held' && s.ball.owner===id &&
          s.players[before.from]?.side===side && !before.flagged && before.action==='control')boxReceives++;
    } else if (u>=PITCH_L-24 && u<PITCH_L-BOX_DEPTH && Math.abs(w-CENTER_Y)<=16) edgeTicks++;
    samples++;
    sumU += u;
    sumAbsW += Math.abs(w - CENTER_Y);
    if (Math.abs(w - CENTER_Y) < 18) central++;
  }
  if (!s.done) throw new Error(`simulation failed to finish at pair ${index} role ${spec.key}`);
  const player = s.players[id];
  const team = s.stats[side];
  const denom = Math.max(1, player.st.passes);
  return {
    samples,quickThirdPasses,quickThirdCompletions,overlap,
    boxEntries,boxSeconds:boxTicks*TICK,boxReceives,edgeSeconds:edgeTicks*TICK,liveBoxShare:boxTicks/Math.max(1,samples),
    meanU: sumU / Math.max(1, samples),
    meanAbsW: sumAbsW / Math.max(1, samples),
    centralShare: central / Math.max(1, samples),
    progressivePasses: player.st.progressivePasses,
    progressiveShare: player.st.progressivePasses / denom,
    passLength: player.st.passMetres / denom,
    passAccuracy: player.st.passesOk / denom,
    passes: player.st.passes,
    touches: player.st.touches,
    shots: player.st.shots,
    xg: player.st.xg,
    goals: player.st.goals,
    dribbles: player.st.dribbles,
    run,
    third,
    far,
    drop,
    targetReceives: team.targetReceives,
    thirdManRuns: team.thirdManRuns,
    layoffAttempts: team.layoffAttempts,
    layoffCompletions: team.layoffCompletions,
    teamShots: team.shots,
    teamXg: team.xg,
    teamGoals: team.goals,
  };
}

function pair(index: number): Pair {
  const side = index % 2 as Side;
  return Object.fromEntries(activeSpecs.map((spec) => [spec.key, {
    control: trial(index, side, spec, false),
    role: trial(index, side, spec, true),
  }])) as Pair;
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

function compare(rows: Pair[], key: SpecKey) {
  const control = rows.map((row) => row[key]!.control);
  const role = rows.map((row) => row[key]!.role);
  const metrics = Object.keys(control[0]) as (keyof Sample)[];
  return Object.fromEntries(metrics.map((metric) => {
    const base = control.map((sample) => sample[metric]);
    const trialValues = role.map((sample) => sample[metric]);
    const delta = trialValues.map((value, index) => value - base[index]);
    const avg = mean(delta);
    const sd = Math.sqrt(delta.reduce((sum, value) => sum + (value - avg) ** 2, 0) / Math.max(1, delta.length - 1));
    const half = 1.96 * sd / Math.sqrt(Math.max(1, delta.length));
    return [metric, {
      control: +mean(base).toFixed(4),
      role: +mean(trialValues).toFixed(4),
      delta: +avg.toFixed(4),
      ci95: [+(avg - half).toFixed(4), +(avg + half).toFixed(4)],
    }];
  }));
}

const rows = await parallel(import.meta.url, n, pair);
if (!rows) process.exit(0);
const report = {
  mode,
  seed,
  pairs: n,
  matches: n * activeSpecs.length * 2,
  selectedRoles: activeSpecs.map((spec) => spec.key),
  lineup: `fixed mirrored ${mode} squad (${baseTeam.name})`,
  ai: false,
  sideBalanced: true,
  kickoffBalanced: true,
  sampleSeconds: TICK,
  areaDefinition: 'Box entries require crossing the penalty-area boundary during continuous live possession. A controlled pass must reach this player in the area to count as a reception. Edge covers the central 32m between 16.5 and 24m from the goal line.',
  sampleUnit: 'one sample per simulation tick while the tested team has possession',
  methods: 'Matched pair seed, team identity, player selection, formation, role duty, kickoff, and side are held fixed. Only the tactical role changes. Intervals are paired per-seed 95% normal intervals.',
  roles: Object.fromEntries(activeSpecs.map((spec) => [spec.key, {
    formation: spec.formation,
    group: spec.group,
    control: spec.control,
    role: spec.role,
    metrics: compare(rows, spec.key),
  }])),
};
if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ pairs: n, matches: report.matches, mode, seed, roles: Object.fromEntries(
  Object.entries(report.roles).map(([key, item]) => [key, {
    metrics: Object.fromEntries(['meanU','boxEntries','boxSeconds','boxReceives','edgeSeconds','liveBoxShare','meanAbsW', 'centralShare', 'progressiveShare', 'passLength', 'passes', 'touches', 'shots', 'xg', 'third', 'far', 'drop', 'targetReceives', 'thirdManRuns', 'layoffAttempts', 'layoffCompletions','quickThirdPasses','quickThirdCompletions','overlap', 'teamXg']
      .map((metric) => [metric, { delta: item.metrics[metric].delta, ci95: item.metrics[metric].ci95 }])),
  }]),
) }, null, 2));
