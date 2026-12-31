import { currentAbility } from './roleFit';
import { CENTER_X, CENTER_Y, HALF_SEC } from './consts';
import { ROLE_IDX } from './formations';
import { DEFAULT_PARAMS } from './params';
import { RNG } from './rng';
import { defaultRoleFields, effectiveRoleMods, fallbackRoleGroup } from './roles';
import { DEFAULT_TACTICS } from './tactics';
import type { MatchState, Params, Player, PlayerStats, Side, Team, TeamStats } from './types';

export function newPlayerStats(): PlayerStats {
  return {
    goalsFor: 0,
    seconds: 0,
    conceded: 0,
    shotsFacedXg: 0,
    goals: 0,
    assists: 0,
    shots: 0,
    onTarget: 0,
    xg: 0,
    passes: 0,
    passesOk: 0,
    passMetres: 0,
    progressivePasses: 0,
    keyPasses: 0,
    tackles: 0,
    interceptions: 0,
    receptionDuelsWon: 0,
    recoveries: 0,
    clearances: 0,
    saves: 0,
    fouls: 0,
    fouled: 0,
    yellows: 0,
    reds: 0,
    touches: 0,
    miscontrols: 0,
    dribbles: 0,
    rating: 0,
  };
}

export function newTeamStats(): TeamStats {
  return {
    goals: 0,
    passMetres: 0, shortPasses: 0, directPasses: 0, widePasses: 0, switches: 0,
    backPasses: 0, cutbacks: 0, crosses: 0,
    overlapRuns: 0, overlapTargets: 0, overlapReceives: 0, overlapDeliveries: 0,
    farTargets: 0, farFinishes: 0, targetReceives: 0, thirdManRuns: 0, layoffAttempts: 0, layoffCompletions: 0,
    pressTicks: 0, highPressTicks: 0, highWins: 0,
    counterWindows: 0, regainsInBuildUp: 0, counters: 0, counterShots: 0, lineSum: 0, lineSamples: 0, duelAttempts: 0,
    ratingSum: 0,
    ratedPlayers: 0,
    shots: 0,
    onTarget: 0,
    xg: 0,
    blocked: 0,
    corners: 0,
    fouls: 0,
    yellows: 0,
    reds: 0,
    offsides: 0,
    passes: 0,
    passesOk: 0,
    tackles: 0,
    interceptions: 0,
    receptionDuelsWon: 0,
    recoveries: 0,
    clearances: 0,
    saves: 0,
    penalties: 0,
  };
}

function lineAverages(team: Team): number[] {
  const sums = [0, 0, 0, 0];
  const cnt = [0, 0, 0, 0];
  for (const p of team.players) {
    const i = ROLE_IDX[p.slotRole ?? p.role];
    sums[i] += p.slotU;
    cnt[i]++;
  }
  return sums.map((v, i) => (cnt[i] ? v / cnt[i] : 0));
}

/** 只建状态，不开球。调用方接着调 engine.startMatch(s)。 */
export function createMatch(
  teams: [Team, Team],
  seed: number,
  params: Params = DEFAULT_PARAMS,
  firstKick: Side = 0,
): MatchState {
  const rng = new RNG(seed);
  const players: Player[] = [];
  for (const side of [0, 1] as Side[]) {
    const all = [...teams[side].players, ...teams[side].subs];
    all.forEach((d, i) => {
      const slotRole = d.slotRole ?? d.role;
      const roleGroup = d.roleGroup ?? fallbackRoleGroup(slotRole);
      const roleDefaults = defaultRoleFields(roleGroup);
      const tacticRole = d.tacticRole ?? roleDefaults.tacticRole;
      const duty = d.duty ?? roleDefaults.duty;
      players.push({
        ...d,
        id: players.length,
        side,
        x: CENTER_X,
        y: CENTER_Y,
        vx: 0,
        vy: 0,
        tx: CENTER_X,
        ty: CENTER_Y,
        slotRole,
        roleGroup,
        tacticRole,
        duty,
        roleMods: effectiveRoleMods(roleGroup, tacticRole, duty, slotRole),
        stamina: 1,
        stun: 0,
        sentOff: false,
        onPitch: i < 11,
        played: i < 11,
        injury: '',
        knockUntil: 0,
        intentKind: '',
        intentX: 0,
        intentY: 0,
        intentUntil: 0,
        noBallUntil: 0,
        tackleReady: 0,
        isPresser: false,
        isCover: false,
        markId: -1,
        instructionTargetId: -1,
        shotUrge: 0,
        st: newPlayerStats(),
      });
    });
  }


  // 补时由「基础时间 + 事件累积」组成：goal/牌/换人/伤病/VAR 等都会增加补时。
  const stoppage: [number, number] = [120, 180];

  return {
    rng,
    // 克隆默认参数，避免任何未来对 s.p 的原地修改跨比赛污染全局 DEFAULT_PARAMS
    p: { ...DEFAULT_PARAMS, ...params },
    teams,
    players,
    t: 0,
    clock: 0,
    half: 1,
    halfStartT: 0,
    halfBreak: 0,
    matchTicks: 0,
    possessionRuns: [],
    halfEndClock: HALF_SEC + Math.ceil(stoppage[0] / 60) * 60,
    added: [Math.ceil(stoppage[0] / 60), Math.ceil(stoppage[1] / 60)],
    stoppage,
    offsidePending: null,
    phase: 'dead',
    phaseUntil: 0,
    dir: [1, -1],
    possSide: firstKick,
    chainPasses: 0,
    lastPassFrom: -1,
    lastPassTo: -1,
    lastPassT: -100,
    decideAt: 0,
    ball: {
      x: CENTER_X,
      y: CENTER_Y,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      mode: 'dead',
      owner: -1,
      flight: null,
      lastTouchSide: firstKick,
      lastTouchPlayer: -1,
    },
    restart: null,
    // 赛前 XI 平均能力：只用于对称对位机会质量差放大，不读比分、不随换人改变。
    xiStrength: ([0, 1] as Side[]).map(side => {
      const xi = players.filter(p => p.side === side && p.onPitch);
      return xi.reduce((sum, p) => sum + currentAbility(p), 0) / Math.max(1, xi.length);
    }) as [number, number],
    stats: [newTeamStats(), newTeamStats()],
    possTicks: [0, 0],
    chains: [0, 0],
    events: [],
    presser: -1,
    cover: -1,
    nextKickoff: firstKick,
    firstKick,
    counterUntil: [0, 0],
    lostAt: [-100, -100],
    lineU: [lineAverages(teams[0]), lineAverages(teams[1])],
    formation: [teams[0].formation, teams[1].formation],
    formationOff: [teams[0].formationOff || '', teams[1].formationOff || ''],
    slotPhase: [0, 0],
    onSlots: [{}, {}],
    offSlots: [{}, {}],
    tactics: [{ ...DEFAULT_TACTICS }, { ...DEFAULT_TACTICS }],
    opposition: [{}, {}],
    setPieces: [
      { penaltyTaker: -1, cornerTaker: -1, freekickTaker: -1, cornerRoutine: 'balanced' },
      { penaltyTaker: -1, cornerTaker: -1, freekickTaker: -1, cornerRoutine: 'balanced' },
    ],
    teamTalks: [null, null],
    pendingTalkTone: [null, null],
    subsUsed: [0, 0],
    maxSubs: 5,
    aiSides: [true, true],
    aiTactics: [true, true],
    aiSubs: [true, true],
    aiFormationShifted: [false, false],
    aiMentalityShifted: [false, false],
    coach: [
      { nextCheck: 0, nextChange: 0, nextSub: 0, lastMen: 11, plan: '' },
      { nextCheck: 0, nextChange: 0, nextSub: 0, lastMen: 11, plan: '' },
    ],
    acc: 0,
    cut: true,
    activity: [],
    processSamples: [],
    timeline: [{ minute: 0, elapsed: 0, score: [0, 0], xg: [0, 0], shots: [0, 0], possessionTicks: [0, 0] }],
    done: false,
  };
}
