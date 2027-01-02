import { create } from 'zustand';
import { sound } from '../audio/sound';
import { loadRadarJson, type RadarSource } from '../data/radar';
import { loadMarket, loadPortraitAtlas, type Market, type PortraitAtlas } from '../data/market';
import { hashPasscode, type League8Account, type League8State } from '../data/league8';
import { CENTER_Y, HALF_SEC, PITCH_L, TICK } from '../engine/consts';
import {
  advance,
  applyTeamTalk,
  clearOppositionInstructions,
  createMatch,
  DEFAULT_PARAMS,
  resetAllZones,
  resetPlayerZone,
  runToEnd,
  setFormation,
  setOppositionInstruction,
  setPlayerZone,
  setDualFormation,
  setSetPieceRoutine,
  setSetPieceTaker,
  setTacticRole,
  setTactics,
  startMatch,
  substitute,
  swapPositions,
  talkLabel,
  type InstructionPatch,
} from '../engine/engine';
import { zoneCenter, zoneCode, zoneLabel } from '../engine/zones';
import { DUTY_LABEL, ROLE_LABEL, effectiveRoleMods, validRoleChoice } from '../engine/roles';
import { FORMATIONS } from '../engine/formations';
import { roleGroupForZone } from '../engine/lineupGroups';
import type { CornerRoutine, Duty, EventType, MatchEvent, MatchState, RoleSelection, SetPieceKind, Side, TacticRoleId, Tactics, Team, TeamTalkTone } from '../engine/types';
import type { OfficialFrame } from '../engine/official';
import { resolveKits } from '../ui/kit';
import { fmtMatchMinute } from '../ui/format';
import { applyPreRoles, buildTeams, changeTeamFormation, preSubstitute, selectReserve, roleSlotKey, swapStarterSlots, teamInfos } from '../ui/squads';
import { DEFAULT_AWAY, DEFAULT_HOME, DEMO_KEY, type TeamInfo } from '../ui/teamCatalog';
import { aerialCue, type AerialCue, commit, facingAngle, markPrev, reset, resync } from './view';
import { replacementOptions } from './replacements';
import { collectCareerOutcome } from './careerMatch';
import { savePendingCareerResult } from './careerPending';

export type Tab = 'match' | 'stats' | 'players' | 'tactics';
export type Speed = 0 | 1 | 2 | 4 | 8 | 16;

export interface FeedItem {
  id: number;
  e: MatchEvent;
}

export type OfficialStoredEvent = {
  id: number;
  t: number; clock: number; half: 1 | 2; minute?: string;
  type: EventType; side: Side;
  teamId?: string; teamName?: string; teamShort?: string; teamColor?: string;
  player?: string; playerId?: string; second?: string; secondId?: string;
  detail?: string; xg?: number; card?: string; score?: [number, number];
};

/** 回放的一帧：所有球员位置、球位置和持球人（球员 id，-1 表示无主） */
export interface ReplayFrame {
  t: number;
  bx: number;
  by: number;
  bz: number;
  aerial?: AerialCue;
  holder: number;
  facing: number[];
  x: number[];
  y: number[];
  on: boolean[];
}

/** 一次进球的回放 */
export interface GoalReplay {
  id: number;
  side: Side;
  scorer: number;
  score: [number, number];
  half: 1 | 2;
  clock: number;
  frames: ReplayFrame[];
  kind?: 'goal' | 'event';
  detail?: string;
}

export type WatchMode = 'instant' | 'goals' | 'key' | 'extended' | 'full';
export const WATCH_MODES: { key: WatchMode; label: string }[] = [
  { key: 'instant', label: '即时结果' },
  { key: 'goals', label: '仅进球' },
  { key: 'key', label: '关键镜头' },
  { key: 'extended', label: '扩展镜头' },
  { key: 'full', label: '完整比赛' },
];

/** 开球页的名单预览：赛前换人直接改这里，开球时原样交给引擎，保证所见即所得 */
export interface Preview {
  teams: [Team, Team];
  warnings: string[];
}

/** 开球页预览用固定种子，保证开球页和实际开球队的名单、颜色完全一致 */
const PREVIEW_SEED = 0x51e1;

/** 赛前换人记录：[首发下标, 替补下标]，按发生顺序重放到重新构建的球队上 */
export type PreSub = [number, number];
/** 赛前换位记录：[首发下标 a, 首发下标 b] */
export type PreSwap = [number, number];

function applyPreSubs(team: Team, list: PreSub[]): Team {
  let t = team;
  for (const [starter, bench] of list) {
    const next = preSubstitute(t, starter, bench);
    if (!next) break;
    t = next;
  }
  return t;
}

function applyPreSwaps(team: Team, list: PreSwap[]): Team {
  let t = team;
  for (const [a, b] of list) {
    const next = swapStarterSlots(t, a, b);
    if (!next) continue;
    t = next;
  }
  return t;
}

function buildPreview(
  source: RadarSource | null,
  homeKey: string,
  awayKey: string,
  preSubs: [PreSub[], PreSub[]] = [[], []],
  preSwaps: [PreSwap[], PreSwap[]] = [[], []],
  preRoles: [Record<string, RoleSelection>, Record<string, RoleSelection>] = [{}, {}],
  preFormationOff: [string, string] = ['', ''],
): Preview {
  const built = buildTeams(source, homeKey, awayKey, PREVIEW_SEED);
  const teams: [Team, Team] = [
    applyPreRoles(applyPreSwaps(applyPreSubs(built.teams[0], preSubs[0]), preSwaps[0]), preRoles[0]),
    applyPreRoles(applyPreSwaps(applyPreSubs(built.teams[1], preSubs[1]), preSwaps[1]), preRoles[1]),
  ];
  // 无球阵型是独立可重放状态，重建 preview 时写回，避免换队/换边后丢失
  teams[0].formationOff = preFormationOff[0] || undefined;
  teams[1].formationOff = preFormationOff[1] || undefined;
  resolveKits(teams[0], teams[1]);
  return { teams, warnings: built.warnings };
}

/** 「关键镜头」要找的事件：射门 / 进球 / 红黄牌 / 点球 / 换人 / 伤病 / VAR / 半场 / 终场 */
const KEY_EVENTS: ReadonlySet<EventType> = new Set<EventType>([
  'shot',
  'goal',
  'card',
  'penalty',
  'sub',
  'injury',
  'var',
  'half',
  'full',
]);

/** 近门射门距离阈值（米）：观赛镜头与回放优先聚焦这类高价值机会。 */
const NEAR_GOAL_M = 16;
function nearGoalShot(e: MatchEvent): boolean {
  if (e.type !== 'shot' && e.type !== 'goal') return false;
  return Math.hypot((e.attackDir === 1 ? PITCH_L : 0) - e.x, CENTER_Y - e.y) < NEAR_GOAL_M;
}

const FEED_MAX = 80;

/** 渲染层的时间状态：alpha 是「距离上一步引擎 tick 过了多久 / TICK」，0..1 */
export const loop = { alpha: 1 };

let readPos = 0;
let feedBuf: FeedItem[] = [];
let rafId = 0;
let lastNow = 0;
let sim = 0;
let danger = 0;
let lastSig = '';
let feedDirty = false;

// 服务器权威的官方比赛：客户端只播放官方帧。
let officialFrames: OfficialFrame[] = [];
let officialStoredEvents: OfficialStoredEvent[] = [];
let officialEventPos = 0;
let officialTime = 0;
let officialLastFrame = -1;
let officialLastPoll = 0;
let officialFixtureId = 0;
let officialToken = '';
let officialLive = false;
let officialFramesUrl = '';
let officialActionUrl = '';
let officialActionMeta: Record<string, unknown> = {};

interface GameState {
  dataStatus: 'idle' | 'loading' | 'ok' | 'failed';
  source: RadarSource | null;
  infos: TeamInfo[];
  homeKey: string;
  awayKey: string;
  /** 玩家亲手控制的球队（0=主队 1=客队）；另一队由 AI 自动换人/变阵 */
  controlledSide: Side;

  match: MatchState | null;
  warnings: string[];
  seed: number;
  /** 开球页的名单（含赛前换人）；开球后不清空，重选球队回来还能继续改 */
  preview: Preview | null;
  /** 两侧各自的赛前换人记录；换另一支球队时只清那一侧 */
  preSubs: [PreSub[], PreSub[]];
  /** 两侧各自的赛前换位记录；换另一支球队时只清那一侧 */
  preSwaps: [PreSwap[], PreSwap[]];
  /** 赛前角色覆盖：按阵型位置坐标记住，换位/换人后仍然落在同一个位置 */
  preRoles: [Record<string, RoleSelection>, Record<string, RoleSelection>];
  /** 赛前无球阵型（每侧一个），换队/换边重建 preview 时保留 */
  preFormationOff: [string, string];

  speed: Speed;
  watchMode: WatchMode;
  /** 当前是否是 8 队联赛的 AI 试阵（不计联赛成绩）。 */
  testMatch: boolean;
  careerMatch: boolean;
  /** 当前是否是房间实时对战（不计联赛成绩）。 */
  roomMatch: boolean;
  /** 当前是联赛历史比赛的重放；不写入任何赛果。 */
  replayMatch: boolean;
  /** 当前是联赛现场直播：锁定 16× 完整观赛，不写入任何赛果。 */
  liveMatch: boolean;
  /** 服务器权威的官方直播/录像；本地只播放服务器帧 */
  officialMode: 'live' | 'replay' | null;
  replayPaused: boolean;
  skipping: boolean;
  simBusy: boolean;
  muted: boolean;
  fullOpen: boolean;
  tab: Tab;
  feed: FeedItem[];
  /** 任何会变的比赛数据都靠它触发重绘（时钟、比分、统计……） */
  frame: number;

  squadSide: Side;
  tacticSide: Side;
  /** 球员页里选中的场上球员（准备换下），-1 为没选 */
  selOff: number;
  /** 打开球员详情的那位，-1 为没打开 */
  detailId: number;
  /** 正在播放的进球回放；非空时比赛引擎暂停 */
  replay: GoalReplay | null;
  hint: string;
  /** 16 项属性说明页；打开时若比赛在跑会临时暂停，关闭后恢复原速度 */
  guideOpen: boolean;
  guideResumeSpeed: Speed | null;
  /** 8 队联赛：身价与头像、本地账号状态 */
  market: Market | null;
  portraitAtlas: PortraitAtlas | null;
  /** 本场已录制的回放集，终场后仍可回看 */
  matchReplays: GoalReplay[];
  league8: League8State | null;
  league8Account: League8Account | null;
  league8Msg: string;
  league8Login: (accountId: string, passcode: string) => Promise<boolean>;
  league8Logout: () => void;
  league8SaveTeam: (teamId: string, formation: string, formationOff: string, playerIds: string[], roles: Record<string, string>) => void;
  league8Import: (raw: string) => boolean;
  league8Export: () => string;
  /** 终场后从回放集手动打开某一段回放 */
  openMatchReplay: (id: number) => void;
  /** 官方动画模式下跳到某个比赛时间（秒），用于从事件/进球直接看对应画面 */
  seekOfficial: (clock: number) => void;

  load: () => Promise<void>;
  pick: (side: Side, key: string) => void;
  setControlledSide: (side: Side) => void;
  swapSides: () => void;
  kickoff: () => void;
  /** 8 队联赛试阵：用自定义阵容和 AI 球队踢一场，不写入联赛成绩。 */
  startTestMatch: (home: Team, away: Team, homeTactics?: Partial<Tactics>, homeOff?: {
    starters: string[];
    zones: Array<{ col: number; row: number } | null>;
    roles: Array<{ role: TacticRoleId; duty: Duty }>;
  }, career?: boolean, careerSide?: Side, awayTactics?: Partial<Tactics>, awayOff?: {
    starters: string[];
    zones: Array<{ col: number; row: number } | null>;
    roles: Array<{ role: TacticRoleId; duty: Duty }>;
  }) => void;
  /** 房间实时对战：双方阵容/战术先由服务器锁定，客户端对齐同一 seed 与开始时间。 */
  startRoomMatch: (home: Team, away: Team, seed: number, opts?: {
    replay?: boolean;
    live?: boolean;
    homeTactics?: Partial<Tactics>;
    awayTactics?: Partial<Tactics>;
    homeOff?: {
      starters: string[]; zones: Array<{ col: number; row: number } | null>;
      roles: Array<{ role: TacticRoleId; duty: Duty }>;
    };
    awayOff?: {
      starters: string[]; zones: Array<{ col: number; row: number } | null>;
      roles: Array<{ role: TacticRoleId; duty: Duty }>;
    };
    elapsedSec?: number;
    /** 联赛直播/重演：AI 只换人，不改变玩家设置的阵型和战术 */
    aiTactics?: boolean;
    /** 服务器权威直播/录像：客户端只播放服务器帧 */
    official?: {
      fixtureId: number;
      frames: OfficialFrame[];
      events: OfficialStoredEvent[];
      live: boolean;
      token: string;
      framesUrl: string;
      actionUrl: string;
      actionMeta: Record<string, unknown>;
      kind?: 'league' | 'room';
    };
    controlledSide?: Side;
  }) => void;
  again: () => void;
  backToSetup: () => void;
  setSpeed: (v: Speed) => void;
  setWatchMode: (mode: WatchMode) => void;
  skipToKey: () => void;
  skipToEnd: () => void;
  toggleMute: () => void;
  setTab: (t: Tab) => void;
  setSquadSide: (side: Side) => void;
  setTacticSide: (side: Side) => void;
  selectOff: (id: number) => void;
  openDetail: (id: number) => void;
  closeDetail: () => void;
  skipReplay: () => void;
  toggleReplay: () => void;
  closeFull: () => void;
  openGuide: () => void;
  closeGuide: () => void;
  flash: (msg: string) => void;
  sub: (offId: number, onId: number) => boolean;
  /** 比赛中两名场上球员互换位置（不占换人名额） */
  swapPos: (aId: number, bId: number) => boolean;
  /** 比赛中修改一名在场球员的角色/职责（不占换人名额） */
  setPlayerRole: (playerId: number, choice: RoleSelection) => boolean;
  /** 赛前修改某一名首发（按首发数组下标）的角色/职责 */
  preRole: (side: Side, starterIdx: number, choice: RoleSelection) => boolean;
  /** 赛前换人：首发第 starterIdx 个换下，替补席第 benchIdx 个换上 */
  preReserve: (side: Side, outsideId:string, outgoingId:string) => boolean;
  preSub: (side: Side, starterIdx: number, benchIdx: number) => boolean;
  preSwap: (side: Side, aIdx: number, bIdx: number) => boolean;
  preFormation: (side: Side, name: string) => boolean;
  /** 赛前设置/取消无球阵型（空字符串=取消） */
  preDualFormation: (side: Side, offName: string) => boolean;
  preReset: () => void;
  /** 赛前修改一名首发的负责区域（5×5 格子，0-based） */
  preZone: (side: Side, starterIdx: number, col: number, row: number) => boolean;
  /** 赛前把一名首发的负责区域恢复成阵型初始站位；starterIdx<0 表示全部首发 */
  preResetZone: (side: Side, starterIdx: number) => boolean;
  /** 比赛中修改一名在场球员的负责区域 */
  setZone: (playerId: number, col: number, row: number) => boolean;
  /** 比赛中把一名球员（或全队，playerId<0）的负责区域恢复成阵型初始站位 */
  resetZone: (playerId: number) => boolean;
  formation: (side: Side, name: string) => boolean;
  /** 设置/取消无球阵型（空字符串=取消双阵型） */
  dualFormation: (side: Side, offName: string) => boolean;
  tactics: (side: Side, patch: Partial<Tactics>) => void;
  /** 设置本方某名防守球员对对方进攻球员的针对性指令 */
  setOpposition: (defenderId: number, targetId: number, patch: InstructionPatch) => boolean;
  /** 清除针对性指令；defenderId 省略或 <0 时清空所属 side 全队 */
  clearOpposition: (defenderId?: number) => void;
  /** 设置定位球主罚人（作用于战术页当前 side，playerId=-1 恢复自动） */
  setTaker: (kind: SetPieceKind, playerId: number) => boolean;
  /** 设置角球落点套路（作用于战术页当前 side） */
  setRoutine: (routine: CornerRoutine) => void;
  /** 下达半场训话（作用于玩家控制的一侧；不强制改速度或取消中场暂停） */
  chooseTeamTalk: (tone: TeamTalkTone) => boolean;
}

const REPLAY_MAX_SECONDS = 14;
/** 非进球关键镜头只保留起脚附近的前情，避免禁区内横传铺垫占满慢镜。 */
const EVENT_REPLAY_MAX_SECONDS = 5;
const REPLAY_MAX_FRAMES = 144;
let watchUntil = 0;
// 伤退窗口只在球员首次离场时开启，用户未处理时仍能自动继续比赛。
let replacementUntil = 0;

type OffSetup = {
  starters: string[];
  zones: Array<{ col: number; row: number } | null>;
  roles: Array<{ role: TacticRoleId; duty: Duty }>;
};
type TestMatchArgs = {
  home: Team;
  away: Team;
  homeTactics?: Partial<Tactics>;
  homeOff?: OffSetup;
  awayTactics?: Partial<Tactics>;
  awayOff?: OffSetup;
};
let lastTestMatch: TestMatchArgs | null = null;
const savedTestMatches = new WeakSet<MatchState>();
// 射门起脚后先等这次飞行结束，扑救、门柱和进球使用同一条录像。
let pendingShot: MatchEvent | null = null;
// 扑出、封堵和门柱反弹后保留当前活球画面，等二点球归属确定再出片。
type Rebound = { event: MatchEvent; side: Side; chain: number; until: number };
let rebound: Rebound | null = null;
function clearShotSequence(): void {
  rebound = null;
  pendingShot = null;
}
let lastClipEnd = -Infinity;
let poseHistory: ReplayFrame[] = [];
let pendingReplay: GoalReplay | null = null;
const matchReplays: GoalReplay[] = [];
let lastEventPos = 0;

function snapshotPose(s: MatchState): ReplayFrame {
  const n = s.players.length;
  const x = new Array<number>(n);
  const y = new Array<number>(n);
  const on = new Array<boolean>(n);
  const facing = new Array<number>(n);
  const previous = poseHistory.at(-1);
  const continuous = previous && s.t - previous.t <= 2 * TICK + 1e-6;
  for (let i = 0; i < n; i++) {
    const p = s.players[i];
    x[i] = p.x;
    y[i] = p.y;
    on[i] = p.onPitch && !p.sentOff;
    const initial = s.dir[p.side] > 0 ? 0 : Math.PI;
    facing[i] = facingAngle(p.vx, p.vy, continuous && previous.on[i] ? previous.facing[i] : initial);
  }
  return {
    t: s.t,
    bx: s.ball.x,
    by: s.ball.y,
    bz: s.ball.z,
    aerial: aerialCue(s),
    holder: s.ball.mode === 'held' ? s.ball.owner : -1,
    facing,
    x,
    y,
    on,
  };
}

/** 只留当前活球阶段的最近几秒；死球/进球庆祝不进入回放，避免把上一次庆祝录进来 */
function recordPose(s: MatchState): void {
  if (s.phase !== 'play' && !(s.phase === 'dead' && s.restart &&
    ['penalty','freekick','corner'].includes(s.restart.type) && s.restart.at-s.t <= 1.5)) return;
  if (poseHistory.length && s.t - poseHistory[poseHistory.length-1].t > 2*TICK) poseHistory = [];
  poseHistory.push(snapshotPose(s));
  const cutoff = s.t - REPLAY_MAX_SECONDS;
  while (poseHistory.length && poseHistory[0].t < cutoff) poseHistory.shift();
  if (poseHistory.length > REPLAY_MAX_FRAMES) poseHistory.splice(0, poseHistory.length - REPLAY_MAX_FRAMES);
}

/** 低价值横传/回传慢镜不再自动录制；近门射门与关键事件仍保留。 */
function replayWorthy(s: MatchState, e: MatchEvent): boolean {
  if (e.type === 'goal' || e.type === 'half' || e.type === 'full') return false;
  if (nearGoalShot(e)) return true;
  if (e.type === 'shot') return e.xg >= 0.14 || !!e.oneOnOne;
  return e.type === 'save' || e.type === 'post' || e.type === 'block' || e.type === 'penalty' ||
    e.type === 'card' || e.type === 'injury' || e.type === 'var' || e.type === 'offside';
}

function captureEventReplay(s: MatchState, e: MatchEvent, force = false): GoalReplay | null {
  if (!force && !replayWorthy(s, e)) return null;
  // 一次出界通常同时产生射门结果和定位球。相同帧只保留一次。
  if (s.t <= lastClipEnd + 1e-6) return null;
  const from = Math.max(s.t - EVENT_REPLAY_MAX_SECONDS, lastClipEnd);
  const frames = poseHistory.filter(f => f.t >= from && f.t <= s.t);
  if (frames.length && s.t - frames[frames.length - 1].t > 2 * TICK) return null;
  if (frames.length && s.t > frames[frames.length-1].t + 0.01) {
    // 结算时引擎可能已布置下一次定位球，录像应在出界或犯规点结束。
    const frame = snapshotPose(s);
    if (s.phase === 'dead') {
      const last = frames[frames.length - 1];
      frame.x = last.x;
      frame.y = last.y;
      frame.facing = last.facing;
      frame.on = last.on;
      frame.bx = ['save','miss','block','post','card'].includes(e.type) ? e.x : last.bx;
      frame.by = ['save','miss','block','post','card'].includes(e.type) ? e.y : last.by;
    }
    frames.push(frame);
  }
  if (frames.length < 4) return null;
  lastClipEnd = s.t;
  const replay: GoalReplay = {
    id: e.id, side: e.side, scorer: e.player, score: [s.stats[0].goals,s.stats[1].goals],
    half: e.half, clock: e.clock, frames: [...frames], kind:'event', detail:e.detail,
  };
  matchReplays.push(replay);
  return replay;
}

export function watchQualifies(mode: WatchMode, e: MatchEvent): boolean {
  if (e.type === 'goal') return true;
  if (mode === 'instant' || mode === 'full') return false;
  if (mode === 'goals') return false;
  // 近门射门（<16m）始终优先进入关键镜头；远射按 xG 门槛筛选，避免低价值横传/远射慢镜
  if (e.type === 'shot') return nearGoalShot(e) || e.xg >= (mode === 'key' ? 0.14 : 0.065) || !!e.oneOnOne;
  if (mode === 'key') return (e.type === 'save' && e.xg >= 0.085) || e.type === 'post' || e.type === 'penalty' ||
    (e.type === 'freekick' && Math.hypot((e.attackDir === 1 ? PITCH_L : 0) - e.x, e.y - CENTER_Y) < 30) ||
    e.type === 'half' || e.type === 'full' || (e.type === 'card' && e.card === 'red');
  return e.type === 'save' || e.type === 'post' || e.type === 'block' || e.type === 'corner' ||
    e.type === 'penalty' || e.type === 'freekick' || e.type === 'offside' || e.type === 'sub' ||
    e.type === 'injury' || e.type === 'advantage' || e.type === 'half' || e.type === 'full' || e.type === 'card';
}

/**
 * 自动回放只在关键/扩展镜头模式生成；仅进球/完整比赛只回放进球。
 * 关键镜头沿用 watchQualifies 的筛选，避免黄牌、越位、伤病等也强行中断。
 */
function eventReplayWanted(mode: WatchMode, s: MatchState, e: MatchEvent): boolean {
  if (mode !== 'key' && mode !== 'extended') return false;
  if (!replayWorthy(s, e)) return false;
  if (mode === 'extended') return true;
  return watchQualifies('key', e) || e.type === 'var';
}

function captureGoalReplay(s: MatchState, e: MatchEvent): GoalReplay | null {
  if (e.type !== 'goal') return null;
  const from = Math.max(e.t - REPLAY_MAX_SECONDS, lastClipEnd);
  const frames = poseHistory.filter((f) => f.t >= from && f.t <= e.t);
  if (s.phase === 'goal' || s.done) {
    const last = snapshotPose(s);
    if (!frames.length || last.t > frames[frames.length - 1].t + 0.01) frames.push(last);
  }
  poseHistory = [];
  lastClipEnd = e.t;
  if (frames.length < 2) return null;
  const replay: GoalReplay = {
    id: e.id,
    side: e.side,
    scorer: e.player,
    score: [s.stats[0].goals, s.stats[1].goals],
    half: e.half,
    clock: e.clock,
    frames,
  };
  matchReplays.push(replay);
  return replay;
}

export const useGame = create<GameState>()((set, get) => ({
  dataStatus: 'idle',
  source: null,
  infos: [],
  homeKey: DEFAULT_HOME,
  awayKey: DEFAULT_AWAY,
  controlledSide: 0,

  match: null,
  warnings: [],
  seed: 0,
  preview: null,
  preSubs: [[], []],
  preSwaps: [[], []],
  preRoles: [{}, {}],
  preFormationOff: ['', ''],

  speed: 1,
  watchMode: 'full',
  testMatch: false,
  careerMatch: false,
  roomMatch: false,
  replayMatch: false,
  liveMatch: false,
  officialMode: null,
  replayPaused: false,
  skipping: false,
  simBusy: false,
  muted: false,
  fullOpen: false,
  tab: 'match',
  feed: [],
  frame: 0,

  squadSide: 0,
  tacticSide: 0,
  selOff: -1,
  detailId: -1,
  replay: null,
  hint: '',
  guideOpen: false,
  guideResumeSpeed: null,
  market: null,
  portraitAtlas: null,
  matchReplays: [],
  league8: null,
  league8Account: null,
  league8Msg: '',

  league8Login: async (accountId, passcode) => {
    const state = get().league8;
    if (!state) return false;
    const account = state.accounts.find((a) => a.id === accountId);
    if (!account) return false;
    const expected = await hashPasscode('fm-league8-v1', passcode);
    if (expected !== account.passcodeHash) {
      set({ league8Msg: '口令错误' });
      return false;
    }
    set({ league8Account: account, league8Msg: `已登录 ${account.name} · ${state.teams.find((t) => t.id === account.teamId)?.name ?? ''}` });
    return true;
  },
  league8Logout: () => set({ league8Account: null, league8Msg: '' }),
  league8SaveTeam: (teamId, formation, formationOff, playerIds, roles) =>
    set((s) => {
      if (!s.league8Account || s.league8Account.teamId !== teamId) return { league8Msg: '无权编辑该球队' };
      const teams = s.league8!.teams.map((t) => (t.id === teamId ? { ...t, formation, formationOff, playerIds, roles } : t));
      return { league8: { ...s.league8!, teams, updatedAt: new Date().toISOString() }, league8Msg: '已保存本队阵型与首发（本地）' };
    }),
  league8Import: (raw) => {
    try {
      const state = JSON.parse(raw) as League8State;
      if (state.schemaVersion !== 1 || !Array.isArray(state.accounts) || state.accounts.length !== 8 ||
          !Array.isArray(state.teams) || state.teams.length !== 8 || !Array.isArray(state.fixtures)) return false;
      set({ league8: state, league8Msg: '已导入联赛状态' });
      return true;
    } catch {
      return false;
    }
  },
  league8Export: () => JSON.stringify(get().league8 ?? {}, null, 2),
  openMatchReplay: (id) => {
    const r = matchReplays.find((x) => x.id === id);
    if (r) set({ replay: r, replayPaused: false });
  },
  seekOfficial: (clock) => {
    const st = get();
    const s = st.match;
    if (!s || !st.officialMode || !officialFrames.length) return;
    if (officialLive) return;
    const target = Math.max(0, Math.min(clock, officialFrames[officialFrames.length - 1].t));
    let idx = 0;
    for (let i = 0; i < officialFrames.length; i++) {
      if (officialFrames[i].t <= target + 1e-6) idx = i;
      else break;
    }
    s.done = false;
    officialTime = officialFrames[idx].t;
    officialLastFrame = idx;
    set({ fullOpen: false, speed: 16, skipping: false });
    applyOfficialFrame(s, officialFrames[idx]);
  },

  load: async () => {
    if (get().dataStatus !== 'idle') return;
    set({ dataStatus: 'loading' });
    const [source, market, portraitAtlas, league8] = await Promise.all([
      loadRadarJson('./data/radar.json', './data/fc27-legends.json'),
      loadMarket(),
      loadPortraitAtlas(),
      fetch('./data/league8.json').then((r) => (r.ok ? r.json() as Promise<League8State> : null)).catch(() => null),
    ]);
    const infos = teamInfos(source);
    const keys = infos.map((t) => t.key);
    const fallback = keys.length ? keys : [DEMO_KEY];
    const home = fallback.includes(DEFAULT_HOME) ? DEFAULT_HOME : fallback[0];
    let away = fallback.includes(DEFAULT_AWAY) ? DEFAULT_AWAY : fallback[Math.min(1, fallback.length - 1)];
    if (away === home && fallback.length > 1) away = fallback.find((k) => k !== home) ?? away;
    set({
      source,
      market,
      portraitAtlas,
      league8,
      infos,
      dataStatus: source ? 'ok' : 'failed',
      homeKey: home,
      awayKey: away,
      preFormationOff: ['', ''],
      preview: buildPreview(source, home, away),
    });
  },

  pick: (side, key) =>
    set((s) => {
      const homeKey = side === 0 ? key : s.homeKey;
      const awayKey = side === 0 ? s.awayKey : key;
      if (homeKey === s.homeKey && awayKey === s.awayKey) return {};
      const preSubs: [PreSub[], PreSub[]] = [s.preSubs[0].slice(), s.preSubs[1].slice()];
      const preSwaps: [PreSwap[], PreSwap[]] = [s.preSwaps[0].slice(), s.preSwaps[1].slice()];
      const preRoles: [Record<string, RoleSelection>, Record<string, RoleSelection>] = [
        { ...s.preRoles[0] },
        { ...s.preRoles[1] },
      ];
      // 只清换队那一侧的赛前换人/换位/角色/无球阵型；另一侧保持原样
      preSubs[side] = [];
      preSwaps[side] = [];
      preRoles[side] = {};
      const preFormationOff: [string, string] = [s.preFormationOff[0], s.preFormationOff[1]];
      preFormationOff[side] = '';
      const preview=buildPreview(s.source,homeKey,awayKey,preSubs,preSwaps,preRoles,preFormationOff);
      // 保留另一队完整的赛前编辑，包括手选大名单、职责与区域。
      const other=side===0?1:0;
      if(s.preview)preview.teams[other]={...preview.teams[other],players:s.preview.teams[other].players,
        subs:s.preview.teams[other].subs,reserves:s.preview.teams[other].reserves,
        formation:s.preview.teams[other].formation,formationOff:s.preview.teams[other].formationOff,
        strength:s.preview.teams[other].strength};
      return {
        homeKey,
        awayKey,
        preSubs,
        preSwaps,
        preRoles,
        preFormationOff,
        preview,
      };
    }),

  setControlledSide: (side) => set({ controlledSide: side }),

  swapSides: () =>
    set((s) => {
      const homeKey = s.awayKey;
      const awayKey = s.homeKey;
      const newHomeDemo = homeKey === DEMO_KEY;
      const newAwayDemo = awayKey === DEMO_KEY;
      let preSubs: [PreSub[], PreSub[]];
      let preSwaps: [PreSwap[], PreSwap[]];
      let preRoles: [Record<string, RoleSelection>, Record<string, RoleSelection>];
      let preFormationOff: [string, string];
      if (!newHomeDemo && !newAwayDemo) {
        // 两支真实球队：赛前换人/换位/角色/无球阵型跟着球队走
        preSubs = [s.preSubs[1].slice(), s.preSubs[0].slice()];
        preSwaps = [s.preSwaps[1].slice(), s.preSwaps[0].slice()];
        preRoles = [{ ...s.preRoles[1] }, { ...s.preRoles[0] }];
        preFormationOff = [s.preFormationOff[1], s.preFormationOff[0]];
      } else if (newHomeDemo && newAwayDemo) {
        // 两边都是演示球队：主队始终是 demo[0]、客队 demo[1]，换边名单不变
        preSubs = [s.preSubs[0].slice(), s.preSubs[1].slice()];
        preSwaps = [s.preSwaps[0].slice(), s.preSwaps[1].slice()];
        preRoles = [{ ...s.preRoles[0] }, { ...s.preRoles[1] }];
        preFormationOff = [s.preFormationOff[0], s.preFormationOff[1]];
      } else {
        // 一侧是演示球队：真实球队的换人/换位/角色跟着球队走；演示球队换边后会换成另一套名单，只能清掉
        preSubs = [s.preSubs[1].slice(), s.preSubs[0].slice()];
        preSwaps = [s.preSwaps[1].slice(), s.preSwaps[0].slice()];
        preRoles = [{ ...s.preRoles[1] }, { ...s.preRoles[0] }];
        preFormationOff = [s.preFormationOff[1], s.preFormationOff[0]];
        if (newHomeDemo) {
          preSubs[0] = [];
          preSwaps[0] = [];
          preRoles[0] = {};
          preFormationOff[0] = '';
        }
        if (newAwayDemo) {
          preSubs[1] = [];
          preSwaps[1] = [];
          preRoles[1] = {};
          preFormationOff[1] = '';
        }
      }
      const preview=buildPreview(s.source,homeKey,awayKey,preSubs,preSwaps,preRoles,preFormationOff);
      if(s.preview){
        for(const side of [0,1] as const){
          if(side===0?newHomeDemo:newAwayDemo)continue;
          const {players,subs,reserves,formation,formationOff,strength}=s.preview.teams[side===0?1:0];
          preview.teams[side]={...preview.teams[side],players,subs,reserves,formation,formationOff,strength};
        }
      }
      return {
        homeKey,
        awayKey,
        preSubs,
        preSwaps,
        preRoles,
        preFormationOff,
        preview,
      };
    }),

  kickoff: () => {
    lastTestMatch = null;
    const st = get();
    const seed = Math.floor(Math.random() * 0x7fffffff) || 1;
    // 开球页改过首发就用预览里的名单；否则现建一份
    const built: Preview =
      st.preview ?? buildPreview(st.source, st.homeKey, st.awayKey, st.preSubs, st.preSwaps, st.preRoles, st.preFormationOff);
    const teams = built.teams;
    const s = createMatch(teams, seed, DEFAULT_PARAMS, ((seed >>> 5) & 1) as Side);
    watchUntil = replacementUntil = 0;
    clearShotSequence();
    lastClipEnd = -Infinity;
    // 玩家手控选中的一侧，另一侧交给 AI 自动换人/变阵
    s.aiSides = [st.controlledSide !== 0, st.controlledSide !== 1];
    startMatch(s);
    // 赛前配置了无球阵型的，开赛后生成相位快照
    for (const side of [0, 1] as Side[]) {
      if (s.formationOff[side]) setDualFormation(s, side, s.formationOff[side]);
    }
    reset(s);
    s.cut = false;
    readPos = 0;
    lastEventPos = 0;
    feedBuf = [];
    poseHistory = [];
    pendingReplay = null;
    matchReplays.length = 0;
    useGame.setState({ matchReplays: [] });
    sim = 0;
    danger = 0;
    lastSig = '';
    loop.alpha = 1;
    // 只有在用户点击里才创建 AudioContext
    sound.unlock();
    sound.startBed();
    set((prev) => ({
      match: s,
      warnings: built.warnings,
      testMatch: false,
      roomMatch: false,
      replayMatch: false,
      liveMatch: false,
      officialMode: null,
      seed,
      speed: 1,
      watchMode: 'full',
      replayPaused: false,
      skipping: false,
      simBusy: false,
      fullOpen: false,
      tab: 'match',
      feed: [],
      selOff: -1,
      detailId: -1,
      replay: null,
      squadSide: st.controlledSide,
      tacticSide: st.controlledSide,
      hint: '',
      frame: prev.frame + 1,
    }));
    drain(s, false);
    set({ feed: feedBuf.slice() });
    ensureLoop();
  },

  startTestMatch: (home, away, homeTactics, homeOff, career, careerSide = 0, awayTactics, awayOff) => {
    lastTestMatch = { home, away, homeTactics, homeOff, awayTactics, awayOff };
    const seed = Math.floor(Math.random() * 0x7fffffff) || 1;
    const s = createMatch([home, away] as [Team, Team], seed, DEFAULT_PARAMS, 0);
    watchUntil = replacementUntil = 0;
    clearShotSequence();
    lastClipEnd = -Infinity;
    s.aiSides = careerSide === 1 ? [true, false] : [false, true];
    // 玩家控制哪一侧，就把存档里的战术同时应用到那一侧（客场也能生效）。
    s.aiSides = [careerSide !== 0, careerSide !== 1];
    if (homeTactics) s.tactics[0] = { ...s.tactics[0], ...homeTactics };
    if (awayTactics) s.tactics[1] = { ...s.tactics[1], ...awayTactics };
    startMatch(s);
    for (const side of [0, 1] as Side[]) {
      if (s.formationOff[side]) setDualFormation(s, side, s.formationOff[side]);
    }
    const applyOff = (side: Side, off?: OffSetup): void => {
      if (!off || !s.formationOff[side]) return;
      const offSlots = FORMATIONS[s.formationOff[side]];
      if (!offSlots) return;
      off.starters.forEach((radarId, i) => {
        const p = s.players.find((q) => q.side === side && q.meta?.radarId === radarId);
        const slot = offSlots[i];
        if (!p || !slot) return;
        const snap = s.offSlots[side][p.id];
        if (!snap) return;
        const z = off.zones[i];
        const [u, w] = z ? zoneCenter(z.col, z.row) : [slot.u, slot.w];
        const group = roleGroupForZone(slot.role, slot.group, z);
        const savedRole = off.roles[i];
        s.offSlots[side][p.id] = {
          ...snap, slotU: u, slotW: w, homeU: slot.u, homeW: slot.w,
          slotRole: slot.role, roleGroup: group,
          ...(savedRole ? {
            tacticRole: savedRole.role,
            duty: savedRole.duty,
            roleMods: effectiveRoleMods(group, savedRole.role, savedRole.duty, slot.role),
          } : {}),
        };
      });
    };
    applyOff(0, homeOff);
    applyOff(1, awayOff);
    reset(s);
    s.cut = false;
    readPos = 0;
    lastEventPos = 0;
    feedBuf = [];
    poseHistory = [];
    pendingReplay = null;
    matchReplays.length = 0;
    useGame.setState({ matchReplays: [] });
    sim = 0;
    danger = 0;
    lastSig = '';
    loop.alpha = 1;
    sound.unlock();
    sound.startBed();
    set((prev) => ({
      match: s,
      warnings: [],
      testMatch: !career,
      careerMatch: !!career,
      roomMatch: false,
      replayMatch: false,
      liveMatch: false,
      officialMode: null,
      seed,
      speed: 1,
      watchMode: 'full',
      replayPaused: false,
      skipping: false,
      simBusy: false,
      fullOpen: false,
      tab: 'match',
      feed: [],
      selOff: -1,
      detailId: -1,
      replay: null,
      controlledSide: careerSide,
      squadSide: careerSide,
      tacticSide: careerSide,
      hint: '',
      frame: prev.frame + 1,
    }));
    drain(s, false);
    set({ feed: feedBuf.slice() });
    ensureLoop();
  },

  startRoomMatch: (home, away, seed, opts) => {
    lastTestMatch = {
      home, away, homeTactics: opts?.homeTactics, awayTactics: opts?.awayTactics,
    };
    const s = createMatch([home, away] as [Team, Team], seed, DEFAULT_PARAMS, 0);
    watchUntil = replacementUntil = 0;
    clearShotSequence();
    lastClipEnd = -Infinity;
    s.aiSides = [true, true];
    s.aiTactics = [opts?.aiTactics ?? true, opts?.aiTactics ?? true];
    s.aiSubs = [true, true];
    if (opts?.homeTactics) s.tactics[0] = { ...s.tactics[0], ...opts.homeTactics };
    if (opts?.awayTactics) s.tactics[1] = { ...s.tactics[1], ...opts.awayTactics };
    startMatch(s);
    for (const side of [0, 1] as Side[]) {
      if (s.formationOff[side]) setDualFormation(s, side, s.formationOff[side]);
    }
    const applyOff = (side: Side, off?: {
      starters: string[]; zones: Array<{ col: number; row: number } | null>;
      roles: Array<{ role: TacticRoleId; duty: Duty }>;
    }) => {
      if (!off || !s.formationOff[side]) return;
      const offSlots = FORMATIONS[s.formationOff[side]];
      if (!offSlots) return;
      off.starters.forEach((radarId, i) => {
        const p = s.players.find((q) => q.side === side && q.meta?.radarId === radarId);
        const slot = offSlots[i];
        if (!p || !slot) return;
        const snap = s.offSlots[side][p.id];
        if (!snap) return;
        const z = off.zones[i];
        const [u, w] = z ? zoneCenter(z.col, z.row) : [slot.u, slot.w];
        const group = roleGroupForZone(slot.role, slot.group, z);
        const savedRole = off.roles[i];
        s.offSlots[side][p.id] = {
          ...snap, slotU: u, slotW: w, homeU: slot.u, homeW: slot.w,
          slotRole: slot.role, roleGroup: group,
          ...(savedRole ? {
            tacticRole: savedRole.role,
            duty: savedRole.duty,
            roleMods: effectiveRoleMods(group, savedRole.role, savedRole.duty, slot.role),
          } : {}),
        };
      });
    };
    applyOff(0, opts?.homeOff);
    applyOff(1, opts?.awayOff);
    const official = opts?.official;
    if (official) {
      officialFrames = official.frames.slice();
      officialStoredEvents = official.events.slice();
      officialEventPos = 0;
      officialTime = officialFrames[0]?.t ?? 0;
      officialLastFrame = -1;
      officialLastPoll = 0;
      officialFixtureId = official.fixtureId;
      officialToken = official.token;
      officialLive = official.live;
      officialFramesUrl = official.framesUrl;
      officialActionUrl = official.actionUrl;
      officialActionMeta = official.actionMeta || {};
      s.aiSides = [false, false];
      s.aiTactics = [false, false];
      s.aiSubs = [false, false];
      s.events = [];
      reset(s);
    } else {
      officialFrames = [];
      officialStoredEvents = [];
      officialEventPos = 0;
      officialTime = 0;
      officialLastFrame = -1;
      officialFixtureId = 0;
      officialToken = '';
      officialLive = false;
      officialFramesUrl = '';
      officialActionUrl = '';
      officialActionMeta = {};
      // 让后加入/较慢的客户端追到服务器统一的开赛时间。
      const elapsed = Math.max(0, Math.min(HALF_SEC * 2 - 1, opts?.elapsedSec ?? 0));
      while (!s.done && s.t < elapsed) advance(s, TICK);
      reset(s);
    }
    s.cut = false;
    readPos = official ? 0 : (opts?.live ? s.events.length : 0);
    lastEventPos = official ? 0 : (opts?.live ? s.events.length : 0);
    feedBuf = [];
    poseHistory = [];
    pendingReplay = null;
    matchReplays.length = 0;
    useGame.setState({ matchReplays: [] });
    sim = 0;
    danger = 0;
    lastSig = '';
    loop.alpha = 1;
    sound.unlock();
    sound.startBed();
    set((prev) => ({
      match: s,
      warnings: [],
      testMatch: false,
      careerMatch: false,
      roomMatch: official ? official.kind === 'room' : true,
      replayMatch: !!opts?.replay || !!official,
      liveMatch: !!opts?.live || !!official,
      officialMode: official ? (official.live ? 'live' : 'replay') : null,
      seed,
      speed: 16,
      watchMode: 'full',
      replayPaused: false,
      skipping: false,
      simBusy: false,
      fullOpen: false,
      tab: 'match',
      feed: [],
      selOff: -1,
      detailId: -1,
      replay: null,
      controlledSide: opts?.controlledSide ?? 0,
      squadSide: opts?.controlledSide ?? 0,
      tacticSide: opts?.controlledSide ?? 0,
      hint: official ? '官方比赛画面' : '',
      frame: prev.frame + 1,
    }));
    if (!official) drain(s, false);
    set({ feed: feedBuf.slice() });
    ensureLoop();
  },

  again: () => {
    const st = get();
    if (st.testMatch && lastTestMatch) {
      st.startTestMatch(
        lastTestMatch.home, lastTestMatch.away, lastTestMatch.homeTactics, lastTestMatch.homeOff,
        false, 0, lastTestMatch.awayTactics, lastTestMatch.awayOff,
      );
      return;
    }
    if (st.careerMatch) return;
    st.kickoff();
  },

  backToSetup: () => {
    sound.stopBed();
    stopLoop();
    pendingReplay = null;
    clearShotSequence();
    poseHistory = [];
    set((prev) => ({
      match: null,
      testMatch: false,
      careerMatch: false,
      roomMatch: false,
      replayMatch: false,
      liveMatch: false,
      officialMode: null,
      skipping: false,
      simBusy: false,
      fullOpen: false,
      selOff: -1,
      detailId: -1,
      replay: null,
      hint: '',
      frame: prev.frame + 1,
    }));
  },

  setSpeed: (v) => {
    const st = get();
    const s = st.match;
    if (!s || s.done || st.simBusy || st.liveMatch) return;
    if (v === 0) {
      set({ speed:0, skipping:false });
      return;
    }
    if (st.speed === 0 && v === 1 && st.watchMode !== 'full') {
      set({ speed:v, skipping:s.t >= Math.max(watchUntil,replacementUntil) && !pendingShot });
      return;
    }
    clearShotSequence();
    watchUntil = replacementUntil;
    set({ speed: v, skipping: false, watchMode: 'full' });
  },

  setWatchMode: (mode) => {
    const st = get();
    if (!st.match || st.match.done || st.simBusy || st.liveMatch) return;
    clearShotSequence();
    if (pendingReplay?.kind === 'event') pendingReplay = null;
    // 玩家队刚刚伤退时，切换模式也要保留现场处理时间。
    const reacting=st.match.t<replacementUntil;
    watchUntil = replacementUntil;
    if (mode === 'instant' && !reacting) {
      set({ watchMode: mode, skipping:false, replay:null, replayPaused:false });
      get().skipToEnd();
      return;
    }
    const paused = st.speed === 0;
    // 仅进球/完整比赛不再插播关键镜头：如果当前正开着关键镜头，切过去就立即关掉。
    const keepEventReplay = mode === 'key' || mode === 'extended';
    const clearReplay = !keepEventReplay && st.replay?.kind === 'event';
    set({
      watchMode: mode, speed: paused ? 0 : 1, skipping: !paused && !reacting && mode !== 'full',
      replayPaused: false, ...(clearReplay ? { replay: null } : {}),
    });
  },

  skipToKey: () => {
    const st = get();
    if (!st.match || st.match.done || st.simBusy || st.liveMatch) return;
    // 庆祝/回放期间不允许快进，保证进球后的画面固定 1×
    if (st.match.phase === 'goal' || st.replay || pendingReplay || st.match.t<replacementUntil) return;
    clearShotSequence();
    watchUntil = 0;
    set({ skipping: true, speed:1, watchMode:'full', hint: '' });
  },

  skipToEnd: () => {
    const st = get();
    const s = st.match;
    if (!s || s.done || st.simBusy || st.liveMatch || s.t<replacementUntil) return;
    pendingReplay = null;
    poseHistory = [];
    clearShotSequence();
    set({ simBusy: true, skipping: false, replay: null, hint: '' });
    // 先让「模拟中」画出来，再一口气踢完（引擎自己的 runToEnd）
    window.setTimeout(() => {
      // 竞态保护：期间若已重选/重开比赛，放弃这次过期回调
      if (get().match !== s || !get().simBusy) return;
      // 分段推进并逐帧录制姿态与事件，使快进也能留下完整回放。
      while (!s.done) {
        const from = s.t;
        advance(s, TICK);
        recordPose(s);
        drain(s, true);
        for (const e of s.events.slice(lastEventPos)) {
          // 快进时只收进球集锦；起脚事件不能单独成片，否则会把进球回放的前情截掉。
          if (e.type === 'goal') captureGoalReplay(s, e);
        }
        lastEventPos = s.events.length;
        if (s.t <= from + 1e-6) break;
      }
      s.cut = false;
      resync(s);
      sound.whistle('triple');
      loop.alpha = 1;
      set((prev) => ({
        simBusy: false,
        speed: 1,
        fullOpen: true,
        matchReplays: matchReplays.slice(),
        feed: feedBuf.slice(),
        selOff: -1,
        frame: prev.frame + 1,
      }));
    }, 60);
  },

  toggleMute: () => {
    const muted = !get().muted;
    sound.setMuted(muted);
    set({ muted });
  },

  setTab: (tab) => set({ tab, hint: '' }),
  setSquadSide: (squadSide) => {
    const st = get();
    if (st.officialMode === 'live' && squadSide !== st.controlledSide) return;
    set({ squadSide, selOff: -1, hint: '' });
  },
  setTacticSide: (tacticSide) => {
    const st = get();
    if (st.officialMode === 'live' && tacticSide !== st.controlledSide) return;
    set({ tacticSide, hint: '' });
  },
  selectOff: (id) => set((s) => ({ selOff: s.selOff === id ? -1 : id, hint: '' })),
  openDetail: (detailId) => set({ detailId }),
  closeDetail: () => set({ detailId: -1 }),
  skipReplay: () => {
    const s = get().match;
    if (s && get().watchMode !== 'full') watchUntil = Math.max(watchUntil,replacementUntil,s.t+(s.phase==='play'?2.6:0.6));
    set({ replay:null, replayPaused:false });
  },
  toggleReplay: () => set(st => ({ replayPaused:!st.replayPaused })),
  closeFull: () => set({ fullOpen: false }),
  openGuide: () =>
    set((s) => {
      if (s.guideOpen) return {};
      const resume = s.match && !s.match.done && s.speed > 0 ? s.speed : null;
      return {
        guideOpen: true,
        guideResumeSpeed: resume,
        ...(resume !== null ? { speed: 0 as Speed, skipping: false } : {}),
      };
    }),
  closeGuide: () =>
    set((s) => ({
      guideOpen: false,
      speed: s.guideResumeSpeed ?? s.speed,
      guideResumeSpeed: null,
    })),
  flash: (hint) => set({ hint }),

  sub: (offId, onId) => {
    const s = get().match;
    if (!s || s.done) return false;
    const off = s.players[offId];
    const on = s.players[onId];
    if(!off||!on)return false;
    const injury=!!off?.needsReplacement;
    const evLen = s.events.length;
    if (!substitute(s, offId, onId,injury?'伤退':'')) return false;
    if (officialLive) s.events.length = evLen;
    if (injury && !replacementOptions(s,off.side).length) {
      replacementUntil=0;
      watchUntil=s.t;
    }
    // 换人发生在渲染循环之外，场上名单变了，直接对齐一次
    resync(s);
    if (!officialLive) drain(s, false);
    sendOfficialAction({ type: 'sub', offId, onId, reason: injury ? '伤退' : '玩家临场换人' });
    set((prev) => ({
      selOff: -1,
      feed: feedBuf.slice(),
      hint: `${on.name} 换下 ${off.name}`,
      frame: prev.frame + 1,
    }));
    return true;
  },

  swapPos: (aId, bId) => {
    const s = get().match;
    if (!s || s.done) return false;
    const a = s.players[aId];
    const b = s.players[bId];
    const evLen = s.events.length;
    if (!a || !b || !swapPositions(s, aId, bId)) return false;
    if (officialLive) s.events.length = evLen;
    resync(s);
    if (!officialLive) drain(s, false);
    sendOfficialAction({ type: 'swapPos', aId, bId });
    set((prev) => ({
      selOff: -1,
      feed: feedBuf.slice(),
      hint: `${a.name} 与 ${b.name} 互换位置`,
      frame: prev.frame + 1,
    }));
    return true;
  },

  preReserve: (side, outsideId, outgoingId) => {
    const {preview,match}=get();
    if(!preview||match)return false;
    const next=selectReserve(preview.teams[side],outsideId,outgoingId);
    if(!next)return false;
    const teams:[Team,Team]=[...preview.teams];
    teams[side]=next;
    set({preview:{...preview,teams}});
    return true;
  },

  preSub: (side, starterIdx, benchIdx) => {
    const st = get();
    const pv = st.preview;
    if (!pv) return false;
    const next = preSubstitute(pv.teams[side], starterIdx, benchIdx);
    if (!next) return false;
    const teams: [Team, Team] = side === 0 ? [next, pv.teams[1]] : [pv.teams[0], next];
    const preSubs: [PreSub[], PreSub[]] = [st.preSubs[0].slice(), st.preSubs[1].slice()];
    preSubs[side] = [...preSubs[side], [starterIdx, benchIdx]];
    set((prev) => ({ preview: { ...pv, teams }, preSubs, frame: prev.frame + 1 }));
    return true;
  },

  preSwap: (side, aIdx, bIdx) => {
    const st = get();
    const pv = st.preview;
    if (!pv) return false;
    const next = swapStarterSlots(pv.teams[side], aIdx, bIdx);
    if (!next) return false;
    const teams: [Team, Team] = side === 0 ? [next, pv.teams[1]] : [pv.teams[0], next];
    const preSwaps: [PreSwap[], PreSwap[]] = [st.preSwaps[0].slice(), st.preSwaps[1].slice()];
    preSwaps[side] = [...preSwaps[side], [aIdx, bIdx]];
    set((prev) => ({ preview: { ...pv, teams }, preSwaps, frame: prev.frame + 1 }));
    return true;
  },

  setPlayerRole: (playerId, choice) => {
    const s = get().match;
    if (!s || s.done) return false;
    const p = s.players[playerId];
    if (!p || !p.onPitch) return false;
    const evLen = s.events.length;
    if (!setTacticRole(s, playerId, choice.role, choice.duty)) {
      set({ hint: '角色切换失败：该位置不支持这个角色或职责' });
      return false;
    }
    if (officialLive) s.events.length = evLen;
    if (!officialLive) drain(s, false);
    sendOfficialAction({ type: 'role', playerId, role: choice.role, duty: choice.duty });
    set((prev) => ({
      feed: feedBuf.slice(),
      hint: `${p.name}：${ROLE_LABEL[choice.role]} / ${DUTY_LABEL[choice.duty]} 已更新`,
      frame: prev.frame + 1,
    }));
    return true;
  },

  preRole: (side, starterIdx, choice) => {
    const st = get();
    const pv = st.preview;
    if (!pv) return false;
    const team = pv.teams[side];
    const p = team.players[starterIdx];
    if (!p || !validRoleChoice(p.roleGroup, choice.role, choice.duty)) return false;
    const players = team.players.slice();
    players[starterIdx] = { ...p, tacticRole: choice.role, duty: choice.duty };
    const next: Team = { ...team, players };
    const teams: [Team, Team] = side === 0 ? [next, pv.teams[1]] : [pv.teams[0], next];
    const preRoles: [Record<string, RoleSelection>, Record<string, RoleSelection>] = [
      { ...st.preRoles[0] },
      { ...st.preRoles[1] },
    ];
    preRoles[side] = { ...preRoles[side], [roleSlotKey(p)]: { ...choice } };
    set((prev) => ({
      preview: { ...pv, teams },
      preRoles,
      hint: `${p.name}：角色与职责已更新`,
      frame: prev.frame + 1,
    }));
    return true;
  },

  preZone: (side, starterIdx, col, row) => {
    const st = get();
    const pv = st.preview;
    if (!pv) return false;
    const team = pv.teams[side];
    const p = team.players[starterIdx];
    if (!p || (p.slotRole ?? p.role) === 'GK') return false;
    const [u, w] = zoneCenter(col, row);
    const players = team.players.slice();
    players[starterIdx] = {
      ...p,
      // 第一次调整前记下阵型初始站位，之后可恢复
      homeU: p.homeU ?? p.slotU,
      homeW: p.homeW ?? p.slotW,
      slotU: u,
      slotW: w,
    };
    const next: Team = { ...team, players };
    const teams: [Team, Team] = side === 0 ? [next, pv.teams[1]] : [pv.teams[0], next];
    set((prev) => ({
      preview: { ...pv, teams },
      hint: `${p.name} 负责区域：${zoneLabel(col, row)}（${zoneCode(col, row)}）`,
      frame: prev.frame + 1,
    }));
    return true;
  },

  preResetZone: (side, starterIdx) => {
    const st = get();
    const pv = st.preview;
    if (!pv) return false;
    const team = pv.teams[side];
    const players = team.players.slice();
    let name = '';
    if (starterIdx >= 0) {
      const p = players[starterIdx];
      if (!p || (p.slotRole ?? p.role) === 'GK' || p.homeU == null || p.homeW == null) return false;
      players[starterIdx] = { ...p, slotU: p.homeU, slotW: p.homeW };
      name = `${p.name} `;
    } else {
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if ((p.slotRole ?? p.role) === 'GK' || p.homeU == null || p.homeW == null) continue;
        players[i] = { ...p, slotU: p.homeU, slotW: p.homeW };
      }
      name = '全队 ';
    }
    const next: Team = { ...team, players };
    const teams: [Team, Team] = side === 0 ? [next, pv.teams[1]] : [pv.teams[0], next];
    set((prev) => ({
      preview: { ...pv, teams },
      hint: `${name}负责区域已恢复阵型初始站位`,
      frame: prev.frame + 1,
    }));
    return true;
  },

  setZone: (playerId, col, row) => {
    const s = get().match;
    if (!s || s.done) return false;
    const p = s.players[playerId];
    if (!p) return false;
    if (!setPlayerZone(s, playerId, col, row)) {
      set({ hint: p.role === 'GK' ? '门将不能调整负责区域' : '该球员现在不在场上，不能调整负责区域' });
      return false;
    }
    sendOfficialAction({ type: 'zone', playerId, col, row });
    set((prev) => ({
      hint: `${p.name} 负责区域：${zoneLabel(col, row)}（${zoneCode(col, row)}）`,
      frame: prev.frame + 1,
    }));
    return true;
  },

  resetZone: (playerId) => {
    const s = get().match;
    if (!s || s.done) return false;
    const ok = playerId < 0 ? resetAllZones(s, get().squadSide) : resetPlayerZone(s, playerId);
    if (!ok) {
      set({ hint: '门将不能调整负责区域' });
      return false;
    }
    resync(s);
    set((prev) => ({
      hint: playerId < 0 ? '全队负责区域已恢复阵型初始站位' : `${s.players[playerId].name} 负责区域已恢复阵型初始站位`,
      frame: prev.frame + 1,
    }));
    return true;
  },

  preFormation: (side, name) => {
    const st = get();
    const pv = st.preview;
    if (!pv) return false;
    const next = changeTeamFormation(pv.teams[side], name);
    if (!next) return false;
    if (next === pv.teams[side]) return true;
    const teams: [Team, Team] = [pv.teams[0], pv.teams[1]];
    teams[side] = next;
    const preSubs: [PreSub[], PreSub[]] = [st.preSubs[0].slice(), st.preSubs[1].slice()];
    const preSwaps: [PreSwap[], PreSwap[]] = [st.preSwaps[0].slice(), st.preSwaps[1].slice()];
    const preRoles: [Record<string, RoleSelection>, Record<string, RoleSelection>] = [
      { ...st.preRoles[0] },
      { ...st.preRoles[1] },
    ];
    preSubs[side] = [];
    preSwaps[side] = [];
    preRoles[side] = {};
    set((prev) => ({
      preview: { ...pv, teams },
      preSubs,
      preSwaps,
      preRoles,
      hint: `${next.name} 阵型改为 ${name}，首发已按新阵型重排`,
      frame: prev.frame + 1,
    }));
    return true;
  },

  preDualFormation: (side, offName) => {
    const st = get();
    const pv = st.preview;
    if (!pv) return false;
    const teams: [Team, Team] = [pv.teams[0], pv.teams[1]];
    teams[side] = { ...teams[side], formationOff: offName || undefined };
    const preFormationOff: [string, string] = [get().preFormationOff[0], get().preFormationOff[1]];
    preFormationOff[side] = offName || '';
    set((prev) => ({
      preview: { ...pv, teams },
      preFormationOff,
      hint: offName
        ? `${teams[side].name} 无球阵型设为 ${offName}（持球 ${teams[side].formation}）`
        : `${teams[side].name} 取消双阵型`,
      frame: prev.frame + 1,
    }));
    return true;
  },

  preReset: () => {
    const st = get();
    const preSubs: [PreSub[], PreSub[]] = [[], []];
    const preSwaps: [PreSwap[], PreSwap[]] = [[], []];
    const preRoles: [Record<string, RoleSelection>, Record<string, RoleSelection>] = [{}, {}];
    const preFormationOff: [string, string] = ['', ''];
    set((prev) => ({
      preview: buildPreview(st.source, st.homeKey, st.awayKey, preSubs, preSwaps, preRoles, preFormationOff),
      preSubs,
      preSwaps,
      preRoles,
      preFormationOff,
      frame: prev.frame + 1,
    }));
  },

  formation: (side, name) => {
    const s = get().match;
    if (!s || s.done) return false;
    const evLen = s.events.length;
    const ok = setFormation(s, side, name);
    if (officialLive) s.events.length = evLen;
    if (!officialLive) drain(s, false);
    if (ok) sendOfficialAction({ type: 'formation', name });
    set((prev) => ({
      feed: feedBuf.slice(),
      hint: ok ? '' : '无法变阵：门将已被罚下，或场上人数与阵型槽位对不上',
      frame: prev.frame + 1,
    }));
    return ok;
  },

  dualFormation: (side, offName) => {
    const s = get().match;
    if (!s || s.done) return false;
    const evLen = s.events.length;
    const ok = setDualFormation(s, side, offName);
    if (officialLive) s.events.length = evLen;
    if (!officialLive) drain(s, false);
    if (ok) sendOfficialAction({ type: 'dualFormation', name: offName });
    set((prev) => ({
      feed: feedBuf.slice(),
      hint: ok ? '' : '无法设置无球阵型：场上人数与阵型槽位对不上',
      frame: prev.frame + 1,
    }));
    return ok;
  },

  tactics: (side, patch) => {
    const s = get().match;
    if (!s || s.done) return;
    const evLen = s.events.length;
    setTactics(s, side, patch);
    if (officialLive) s.events.length = evLen;
    if (!officialLive) drain(s, false);
    sendOfficialAction({ type: 'tactics', patch });
    set((prev) => ({ feed: feedBuf.slice(), frame: prev.frame + 1 }));
  },

  setOpposition: (defenderId, targetId, patch) => {
    const st = get();
    const s = st.match;
    if (!s || s.done) return false;
    const side = s.players[defenderId]?.side ?? st.controlledSide;
    const evLen = s.events.length;
    const ok = setOppositionInstruction(s, side, defenderId, targetId, patch);
    if (officialLive) s.events.length = evLen;
    if (!officialLive) drain(s, false);
    if (ok) sendOfficialAction({ type: 'opposition', defenderId, targetId, patch });
    set((prev) => ({
      feed: feedBuf.slice(),
      frame: prev.frame + 1,
      hint: ok ? '' : '该球员当前无法执行针对性指令（如已离场或目标无效）',
    }));
    return ok;
  },

  clearOpposition: (defenderId) => {
    const st = get();
    const s = st.match;
    if (!s || s.done) return;
    const side = (defenderId !== undefined ? s.players[defenderId]?.side : undefined) ?? st.tacticSide ?? st.controlledSide;
    const evLen = s.events.length;
    clearOppositionInstructions(s, side, defenderId ?? -1);
    if (officialLive) s.events.length = evLen;
    if (!officialLive) drain(s, false);
    sendOfficialAction({ type: 'clearOpposition', defenderId: defenderId ?? -1 });
    set((prev) => ({
      feed: feedBuf.slice(),
      frame: prev.frame + 1,
      hint: defenderId !== undefined && defenderId >= 0 ? '已清除该球员的针对性指令' : '已清空全队针对性指令',
    }));
  },

  setTaker: (kind, playerId) => {
    const st = get();
    const s = st.match;
    if (!s || s.done) return false;
    const side = st.tacticSide;
    const evLen = s.events.length;
    const ok = setSetPieceTaker(s, side, kind, playerId);
    if (officialLive) s.events.length = evLen;
    if (!officialLive) drain(s, false);
    if (ok) sendOfficialAction({ type: 'taker', kind, playerId });
    set((prev) => ({
      feed: feedBuf.slice(),
      frame: prev.frame + 1,
      hint: ok ? '' : '无法指定该主罚人：球员不在场上或已离场',
    }));
    return ok;
  },

  setRoutine: (routine) => {
    const st = get();
    const s = st.match;
    if (!s || s.done) return;
    const side = st.tacticSide;
    const evLen = s.events.length;
    setSetPieceRoutine(s, side, { cornerRoutine: routine });
    if (officialLive) s.events.length = evLen;
    if (!officialLive) drain(s, false);
    sendOfficialAction({ type: 'routine', routine });
    set((prev) => ({ feed: feedBuf.slice(), frame: prev.frame + 1 }));
  },

  chooseTeamTalk: (tone) => {
    const st = get();
    const s = st.match;
    if (!s || s.done) return false;
    const side = st.controlledSide;
    const evLen = s.events.length;
    const ok = applyTeamTalk(s, side, tone);
    if (officialLive) s.events.length = evLen;
    if (ok) {
      if (!officialLive) drain(s, false);
      sendOfficialAction({ type: 'talk', tone });
      set((prev) => ({
        feed: feedBuf.slice(),
        frame: prev.frame + 1,
        hint: `已下达训话：${talkLabel(tone)}`,
      }));
    } else {
      set((prev) => ({ frame: prev.frame + 1, hint: '当前不在半场训话时间窗口内' }));
    }
    return ok;
  },
}));

/** 恰好走一步引擎（0.1 s）。advance 自带累加器，这里每步都把它归零，保证一步一结算。 */
function stepOnce(s: MatchState): void {
  s.acc = 0;
  advance(s, TICK);
  recordPose(s);
}

/**
 * 把 s.events 里还没读的事件收进解说列表（只保留最新 80 条）。
 * 返回本批里最后一个「关键事件」（没有则为 null）。quiet 时不出声。
 */
function drain(s: MatchState, quiet: boolean): MatchEvent | null {
  const ev = s.events;
  if (ev.length <= readPos && !rebound) return null;
  const hasEvents = ev.length > readPos;
  let hit: MatchEvent | null = null;
  for (let i = readPos; i < ev.length; i++) {
    const e = ev[i];
    feedBuf.push({ id: e.id, e });
    if (!quiet) sound.onEvent(e, s);
    const gs = useGame.getState();
    if (gs.simBusy) continue;
    if (e.type==='injury' && e.side===gs.controlledSide && gs.watchMode!=='instant' &&
      replacementOptions(s,e.side).some(r=>r.off.id===e.player)) {
      replacementUntil=s.t+8;
      watchUntil=Math.max(watchUntil,replacementUntil);
      hit=e;
    }
    const targetEvent = gs.skipping && gs.watchMode !== 'full'
      ? watchQualifies(gs.watchMode,e)
      : gs.watchMode === 'full' && gs.skipping
        ? KEY_EVENTS.has(e.type) && (e.type !== 'shot' || e.xg >= 0.12)
        : gs.watchMode !== 'full' ? watchQualifies(gs.watchMode,e) : false;
    const followUp = rebound && e.side === rebound.side && e.half === rebound.event.half &&
      s.chains[e.side] === rebound.chain && e.t <= rebound.until + 1e-6;
    const replayWanted = eventReplayWanted(gs.watchMode, s, e);
    // 同次进攻的补射即使低于单独入选门槛，也要等球飞完；
    // 任何候选回放的射门都要等到 save/miss/post/block/goal 结算后再截，不能停在起脚瞬间。
    if (e.type === 'shot' && (targetEvent || followUp || replayWanted)) {
      pendingShot = e;
      continue;
    }
    const outcome = e.type === 'save' || e.type === 'miss' || e.type === 'post' ||
      e.type === 'block' || e.type === 'goal';
    const shot = outcome ? pendingShot : null;
    const endOfPlay = e.type === 'offside' || e.type === 'var' || e.type === 'half' || e.type === 'full';
    if (outcome || endOfPlay) pendingShot = null;
    if (outcome && (shot || targetEvent) && !hit && !pendingReplay &&
        (gs.watchMode === 'key' || gs.watchMode === 'extended') &&
        (e.type === 'save' || e.type === 'post' || e.type === 'block') &&
        s.phase === 'play' && s.ball.mode === 'loose') {
      // save 记在门将一方，攻方以球权链为准。后续由正常的 10 Hz 步进继续推进。
      const side = s.possSide;
      rebound = {event:e,side,chain:s.chains[side],until:s.t+3};
      continue;
    }
    if (outcome && (shot || targetEvent)) rebound = null;
    if (targetEvent || shot) hit = e;
    if (e.type === 'goal') {
      if (gs.watchMode !== 'instant' && !gs.liveMatch) {
        const replay = captureGoalReplay(s, e);
        if (replay) pendingReplay = replay;
      }
    } else if (gs.watchMode === 'key' || gs.watchMode === 'extended') {
      const replayEvent = shot || (replayWanted ? e : null);
      if (replayEvent && !pendingReplay) {
        const replay = captureEventReplay(s, e, !!shot);
        if (replay) pendingReplay = replay;
      }
    }
  }
  if (rebound) {
    const r = rebound;
    const lost = s.possSide !== r.side || s.chains[r.side] !== r.chain;
    const expired = s.t + 1e-6 >= r.until && !pendingShot;
    if (lost || expired || s.phase !== 'play' || s.done || hit) {
      rebound = null;
      if (!pendingReplay) pendingReplay = captureEventReplay(s,r.event);
      hit ??= r.event;
    }
  }
  if (hasEvents) {
    readPos = ev.length;
    if (feedBuf.length > FEED_MAX) feedBuf = feedBuf.slice(-FEED_MAX);
    feedDirty = true;
  }
  return hit;
}

function signature(s: MatchState): string {
  return `${Math.floor(s.clock)}|${s.phase}|${s.half}|${s.stats[0].goals}-${s.stats[1].goals}`;
}

function ensureLoop(): void {
  if (rafId) return;
  lastNow = performance.now();
  rafId = requestAnimationFrame(frame);
}

function stopLoop(): void {
  if (!rafId) return;
  cancelAnimationFrame(rafId);
  rafId = 0;
}

function pendingCareerResult(s: MatchState, side: Side) {
  const saveId = pendingCareerSaveId;
  if (!saveId) return null;
  return {
    saveId,
    home: s.teams[0].name,
    away: s.teams[1].name,
    homeGoals: s.stats[0].goals,
    awayGoals: s.stats[1].goals,
    outcome: collectCareerOutcome(s, side),
    stats: {
      home: { shots: s.stats[0].shots, onTarget: s.stats[0].onTarget, xg: Number(s.stats[0].xg.toFixed(2)) },
      away: { shots: s.stats[1].shots, onTarget: s.stats[1].onTarget, xg: Number(s.stats[1].xg.toFixed(2)) },
    },
    at: new Date().toISOString(),
  };
}

/** 当前生涯比赛的存档 ID（开赛时由生涯页写入） */
let pendingCareerSaveId: string | null = null;

/** 生涯页在开赛前登记当前存档，比赛结束时据此暂存结果。 */
export function setCareerMatchContext(saveId: string | null): void {
  pendingCareerSaveId = saveId;
}

function finish(s: MatchState): void {
  clearShotSequence();
  loop.alpha = 1;
  poseHistory = [];
  sound.setExcitement(0.05);
  useGame.setState((prev) => ({
    fullOpen: true,
    skipping: false,
    speed: 1,
    feed: feedBuf.slice(),
    selOff: -1,
    replay: null,
    matchReplays: matchReplays.slice(),
    frame: prev.frame + 1,
  }));
  const state = useGame.getState();
  if (state.careerMatch && !state.replayMatch && !state.liveMatch) {
    // 生涯比赛结束：结果先写入 localStorage，生涯页回来时统一结算，
    // 不依赖页面轮询（比赛画面会把生涯页卸载）。
    const pending = pendingCareerResult(s, state.controlledSide);
    if (pending) savePendingCareerResult(pending);
  }
  if ((state.testMatch || state.roomMatch) && !state.careerMatch && !state.replayMatch && !state.liveMatch && !savedTestMatches.has(s)) {
    savedTestMatches.add(s);
    const scorers = s.events
      .filter((e) => e.type === 'goal')
      .map((e) => ({
        side: e.side,
        minute: fmtMatchMinute(e.clock, e.half),
        player: s.players[e.player]?.name ?? '',
        assist: e.second >= 0 ? (s.players[e.second]?.name ?? '') : '',
        xg: Number(e.xg.toFixed(2)),
      }));
    let admin = '';
    try { admin = localStorage.getItem('fm-league8-admin') || ''; } catch { /* 无 localStorage */ }
    void fetch('/api/test-result', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(admin ? { 'X-Admin-Token': admin } : {}) },
      body: JSON.stringify({
        homeName: s.teams[0].name, awayName: s.teams[1].name,
        homeShort: s.teams[0].short, awayShort: s.teams[1].short,
        homeColor: s.teams[0].color, awayColor: s.teams[1].color,
        homeGoals: s.stats[0].goals, awayGoals: s.stats[1].goals,
        scorers,
        stats: {
          home: { shots: s.stats[0].shots, onTarget: s.stats[0].onTarget, xg: Number(s.stats[0].xg.toFixed(2)) },
          away: { shots: s.stats[1].shots, onTarget: s.stats[1].onTarget, xg: Number(s.stats[1].xg.toFixed(2)) },
        },
      }),
    }).catch(() => { /* 静态预览或离线时忽略 */ });
  }
}

function officialToRawEvent(s: MatchState, e: OfficialStoredEvent): MatchEvent {
  const idx = (id: string | undefined, name: string | undefined): number => {
    if (id) {
      const byId = s.players.findIndex((p) => p.meta?.radarId === id);
      if (byId >= 0) return byId;
    }
    if (name) {
      const byName = s.players.findIndex((p) => p.name === name);
      if (byName >= 0) return byName;
    }
    return -1;
  };
  return {
    id: e.id, t: e.t, clock: e.clock, half: e.half, type: e.type, side: e.side,
    player: idx(e.playerId, e.player), second: idx(e.secondId, e.second),
    x: 0, y: 0, xg: e.xg ?? 0, card: (e.card as MatchEvent['card']) || '',
    detail: e.detail ?? '',
  };
}

function officialHeaders(): Record<string, string> {
  let admin = '';
  try { admin = localStorage.getItem('fm-league8-admin') || ''; } catch { /* 隐私模式 */ }
  return { Authorization: `Bearer ${officialToken}`, ...(admin ? { 'X-Admin-Token': admin } : {}) };
}

function sendOfficialAction(action: Record<string, unknown>): void {
  if (!officialLive || !officialActionUrl || !officialToken) return;
  void fetch(officialActionUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...officialHeaders() },
    body: JSON.stringify({ ...officialActionMeta, action }),
  }).then((r) => r.ok ? null : r.json().catch(() => null)).then((data) => {
    if (data && typeof data.error === 'string') {
      useGame.setState({ hint: `服务器未接受：${data.error}` });
    }
  }).catch(() => { /* 网络中断时等待下一帧官方状态 */ });
}

function officialPoll(): void {
  if (!officialLive || !officialFramesUrl || !officialToken) return;
  const now = performance.now();
  if (now - officialLastPoll < 500) return;
  officialLastPoll = now;
  const sep = officialFramesUrl.includes('?') ? '&' : '?';
  void fetch(`${officialFramesUrl}${sep}from=${officialFrames.length}`, {
    headers: officialHeaders(),
  }).then((r) => r.ok ? r.json() : null).then((data) => {
    if (!data) return;
    if (Array.isArray(data.frames) && data.frames.length) officialFrames.push(...(data.frames as OfficialFrame[]));
    if (Array.isArray(data.events)) officialStoredEvents = data.events as OfficialStoredEvent[];
    if (!data.live) officialLive = false;
  }).catch(() => { /* 离线时保持最后官方帧 */ });
}

function applyOfficialFrame(s: MatchState, frame: OfficialFrame): void {
  s.t = frame.t;
  s.clock = frame.clock;
  s.half = frame.half;
  s.phase = frame.phase;
  s.added = [frame.added[0], frame.added[1]];
  s.dir = [frame.dir[0], frame.dir[1]];
  s.possSide = frame.possSide;
  s.formation = [frame.formation[0], frame.formation[1]];
  s.tactics = [structuredClone(frame.tactics[0]), structuredClone(frame.tactics[1])];
  if (frame.subs) s.subsUsed = [frame.subs[0], frame.subs[1]];
  if (frame.fullStats) {
    s.stats = structuredClone(frame.fullStats) as MatchState['stats'];
  } else {
    for (const side of [0, 1] as const) {
      const key = frame.stats[side];
      s.stats[side].goals = key[0] ?? 0;
      s.stats[side].shots = key[1] ?? 0;
      s.stats[side].onTarget = key[2] ?? 0;
      s.stats[side].xg = key[3] ?? 0;
      s.stats[side].reds = key[4] ?? 0;
    }
  }
  for (let i = 0; i < s.players.length; i++) {
    const p = s.players[i];
    const base = i * 4;
    if (base + 3 >= frame.players.length) break;
    p.x = frame.players[base];
    p.y = frame.players[base + 1];
    p.onPitch = !!frame.players[base + 2];
    p.sentOff = !!frame.players[base + 3];
    p.vx = 0; p.vy = 0;
  }
  s.ball.x = frame.ball[0];
  s.ball.y = frame.ball[1];
  s.ball.z = frame.ball[2];
  s.ball.owner = frame.ball[3];
  s.ball.mode = frame.ball[4] as MatchState['ball']['mode'];
  s.ball.flight = null;
  while (officialEventPos < officialStoredEvents.length &&
    (frame.phase === 'full' || officialStoredEvents[officialEventPos].t <= frame.t + 1e-6)) {
    s.events.push(officialToRawEvent(s, officialStoredEvents[officialEventPos]));
    officialEventPos++;
  }
  drain(s, true);
  loop.alpha = 1;
  resync(s);
  if (frame.phase === 'full' && !s.done) {
    s.done = true;
    finish(s);
  }
  useGame.setState((prev) => ({ feed: feedBuf.slice(), frame: prev.frame + 1 }));
}

function officialTick(s: MatchState, st: ReturnType<typeof useGame.getState>, dt: number): void {
  if (!officialFrames.length) return;
  if (officialLive) {
    officialPoll();
    const idx = officialFrames.length - 1;
    if (idx !== officialLastFrame) {
      officialLastFrame = idx;
      applyOfficialFrame(s, officialFrames[idx]);
    }
    return;
  }
  if (st.speed <= 0) return;
  const last = officialFrames[officialFrames.length - 1];
  officialTime = Math.min(last.t, officialTime + dt * st.speed);
  let idx = officialLastFrame;
  for (let i = Math.max(0, officialLastFrame); i < officialFrames.length; i++) {
    if (officialFrames[i].t <= officialTime + 1e-6) idx = i;
    else break;
  }
  if (idx < 0) idx = 0;
  if (idx !== officialLastFrame) {
    officialLastFrame = idx;
    applyOfficialFrame(s, officialFrames[idx]);
  }
}

/** 在定位球准备结束前切回现场。即使直接任意球未达到射门筛选阈值，也能看到主罚。 */
function watchRestart(s: MatchState, mode: WatchMode): boolean {
  const r = s.restart;
  if (!r || s.phase !== 'dead' || r.at - s.t > 1.5 || (mode !== 'key' && mode !== 'extended')) return false;
  if (r.type === 'penalty') return true;
  if (mode === 'extended' && r.type === 'corner') return true;
  const goalX = s.dir[r.side] === 1 ? PITCH_L : 0;
  return r.type === 'freekick' && Math.hypot(goalX-r.x,CENTER_Y-r.y) < (mode === 'key' ? 30 : 40);
}

/** 每帧限时快进，到达关键事件或主罚前切回 1×。 */
function skipStep(s: MatchState): void {
  const t0 = performance.now();
  const mode = useGame.getState().watchMode;
  let hit: MatchEvent | null = null;
  let restart = watchRestart(s,mode);
  while (!s.done && !hit && !restart && performance.now() - t0 < 12) {
    stepOnce(s);
    hit = drain(s, true);
    restart = watchRestart(s,mode);
  }
  s.cut = false;
  resync(s);
  loop.alpha = 1;
  if (hit || restart || s.done) {
    if (hit) sound.onEvent(hit, s);
    if (s.done) {
      finish(s);
      return;
    }
    lastSig = signature(s);
    if (mode !== 'full') {
      const until=restart&&s.restart?s.restart.at+3.2:s.t+(s.phase==='play'?2.6:.6);
      watchUntil=Math.max(until,replacementUntil);
    }
    useGame.setState((prev) => ({ skipping: false, speed: 1, feed: feedBuf.slice(), frame: prev.frame + 1 }));
  } else {
    feedDirty = false;
    useGame.setState({ feed: feedBuf.slice() });
  }
}

function frame(now: number): void {
  rafId = requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
  lastNow = now;
  const st = useGame.getState();
  const s = st.match;
  if (!s) {
    stopLoop();
    return;
  }
  if (st.simBusy || st.speed === 0 || st.guideOpen) return;
  if (st.replay) return;
  if (st.officialMode) { officialTick(s, st, dt); return; }
  // 自动镜头保留进球后的第一段庆祝，其余时间沿用同一 10 Hz 步进到开球前。
  if (s.phase === 'goal' && st.watchMode !== 'full' && s.phaseUntil - s.t <= s.p.goalPause - 1.8) {
    const start = performance.now();
    do {
      stepOnce(s);
      drain(s, true);
    } while (s.phase === 'goal' && !s.done && performance.now() - start < 8);
    s.cut = false;
    resync(s);
    sim = 0;
    loop.alpha = 1;
    if (s.done) finish(s);
    return;
  }
  if (pendingReplay && s.phase !== 'goal') {
    // 进球庆祝/烟花播完后，在重新开球前插播回放；终场进球则压在终场面板上播
    const r = pendingReplay;
    pendingReplay = null;
    useGame.setState((prev) => ({
      replay: r,
      skipping: false,
      feed: feedBuf.slice(),
      frame: prev.frame + 1,
    }));
    return;
  }
  if (st.watchMode !== 'full' && !st.skipping && !s.done && s.phase !== 'goal' && !pendingShot && s.t >= Math.max(watchUntil,replacementUntil)) {
    if (st.watchMode === 'instant') {
      st.skipToEnd();
      return;
    }
    useGame.setState({ skipping:true, speed:1 });
    skipStep(s);
    return;
  }
  if (st.skipping) {
    if (s.phase === 'goal' || pendingReplay || s.t<replacementUntil) {
      useGame.setState({ skipping: false });
    } else {
      skipStep(s);
      return;
    }
  }
  if (s.done) return;

  // 庆祝可见的这段始终按 1× 播放。
  const goalPhase = s.phase === 'goal';
  const sp = goalPhase || s.t<replacementUntil ? 1 : st.speed;
  if (sp > 0) {
    sim += dt * sp;
    const maxSteps = sp * 3;
    let n = 0;
    let hitGoal = false;
    while (sim >= TICK && !s.done && n < maxSteps) {
      markPrev();
      stepOnce(s);
      commit(s);
      sim -= TICK;
      n++;
      if (s.cut) {
        resync(s);
        s.cut = false;
      }
      const reactionBefore=replacementUntil;
      drain(s, false);
      if (replacementUntil>reactionBefore) {sim=0;break;}
      if (s.phase === 'goal') {
        hitGoal = true;
        break;
      }
    }
    // 进球那一帧把之前高速模式攒下的时间清掉，下一帧起严格按 1× 走庆祝
    if (hitGoal) sim = 0;
    else if (sim > TICK) sim = 0;
    loop.alpha = s.done ? 1 : sim / TICK;
  }

  // 人群声跟着进攻危险程度走
  const b = s.ball;
  const ax = s.dir[s.possSide] > 0 ? PITCH_L : 0;
  let target = 1 - Math.hypot(b.x - ax, b.y - CENTER_Y) / 75;
  target = target < 0 ? 0 : target > 1 ? 1 : target;
  if ((b.mode === 'flight' && b.flight?.shot) || s.phase === 'goal') target = 1;
  if (s.phase === 'half' || s.phase === 'full') target = 0.05;
  danger += (target - danger) * 0.06;
  sound.setExcitement(danger);

  // 如果伤病自动换人把当前选中的球员换下了，清掉选中状态
  const selNow = useGame.getState().selOff;
  if (selNow >= 0 && (!s.players[selNow] || !s.players[selNow].onPitch)) {
    useGame.setState({ selOff: -1 });
  }

  const sig = signature(s);
  if (sig !== lastSig || feedDirty) {
    lastSig = sig;
    feedDirty = false;
    useGame.setState((prev) => ({ frame: prev.frame + 1, feed: feedBuf.slice() }));
  }
  if (s.done) finish(s);
}

/** 比赛时钟是否已经过了常规时间（该显示 +N 补时了） */
export function inAddedTime(s: MatchState): boolean {
  return s.clock >= (s.half === 1 ? HALF_SEC : 2 * HALF_SEC);
}
