export type Side = 0 | 1;
export type Role = 'GK' | 'DEF' | 'MID' | 'FWD';

/** 位置角色所属的大组：决定该位置可以选哪些角色 */
export type RoleGroupId = 'GK' | 'CB' | 'FB' | 'DM' | 'CM' | 'AM' | 'WIDE' | 'WB' | 'ST';
/** 位置角色：比 GK/DEF/MID/FWD 更细的战术角色 */
export type TacticRoleId =
  | 'GK'
  | 'GKS'
  | 'CB'
  | 'CB_BALL'
  | 'WCB'
  | 'FB'
  | 'WB'
  | 'IWB'
  | 'DM'
  | 'DLP'
  | 'CM'
  | 'B2B'
  | 'AM'
  | 'AP'
  | 'W'
  | 'IF'
  | 'ST'
  | 'TM';
/** 职责：防守 / 策应 / 进攻 */
export type Duty = 'defend' | 'support' | 'attack';
/** 一个位置所选的角色+职责 */
export interface RoleSelection {
  role: TacticRoleId;
  duty: Duty;
}

/** 角色和职责最终叠加成的引擎修正，全部是相对默认职责的增量 */
export interface RoleMods {
  width: number;
  push: number;
  drop: number;
  runForward: number;
  runWide: number;
  runBox: number;
  runThird: number;
  runFar: number;
  dropRun: number;
  press: number;
  defend: number;
  sweep: number;
  crossBias: number;
  progBias: number;
  dribbleBias: number;
  shootThresh: number;
}

/** 球队指令。心态为 -2 至 2，其余指令为 0 至 1，0.5 为均衡。 */
export interface Tactics {
  /** -2 死守 … +2 压上 */
  mentality: number;
  /** 0..1 逼抢强度 */
  pressing: number;
  /** 0..1 传球节奏 */
  tempo: number;
  /** 0..1 阵型宽度，0.5 为均衡 */
  width: number;
  /** 0..1 防线高度，0.5 为均衡 */
  line: number;
  /** 0..1 传球直接程度，0.5 为均衡 */
  directness: number;
  /** 进攻转换：0 保持阵型 / 0.5 标准 / 1 快速反击 */
  attackTransition: number;
  /** 防守转换：0 退回站位 / 0.5 标准 / 1 就地反抢 */
  defTransition: number;
  /** 传中风格：0 高球 / 0.5 均衡 / 1 低平球 */
  crossStyle: number;
  /** 远射倾向：0 抑制 / 0.5 均衡 / 1 鼓励 */
  longShots: number;
  /** 盘带倾向：0 少盘带 / 0.5 均衡 / 1 多盘带 */
  dribbleStyle: number;
  /** 门将出球：0 短传 / 0.5 均衡 / 1 长传 */
  gkDistribution: number;
  /** 压迫陷阱：0 堵内(赶边) / 0.5 均衡 / 1 堵外(赶中) */
  pressingTrap: number;
  /** 防线行为：0 回收 / 0.5 均衡 / 1 造越位(压上) */
  defLineBehavior: number;
  // —— 第二档：传跑细节 ——
  /** 接球方式：0 传脚下 / 0.5 均衡 / 1 传空间 */
  passStyle: number;
  /** 推进通道：0 走中路 / 0.5 均衡 / 1 走边路 */
  progChannel: number;
  /** 耐心渗透：0 快速直传 / 0.5 均衡 / 1 耐心短传 */
  patience: number;
  /** 边路套上：0 内套 / 0.5 均衡 / 1 套上 */
  overlap: number;
}

export type PassKind = 'ground' | 'lofted' | 'cross' | 'throw' | 'clear';
export type ShotKind = 'open' | 'header' | 'freekick' | 'penalty';
export type ShotResult = 'goal' | 'saved' | 'off' | 'blocked' | 'post';
export type RestartType = 'kickoff' | 'throwin' | 'goalkick' | 'corner' | 'freekick' | 'penalty';
export type Phase = 'dead' | 'play' | 'goal' | 'half' | 'full';
export type EventType =
  | 'kickoff'
  | 'pass'
  | 'shot'
  | 'goal'
  | 'save'
  | 'post'
  | 'miss'
  | 'block'
  | 'corner'
  | 'throwin'
  | 'goalkick'
  | 'freekick'
  | 'penalty'
  | 'foul'
  | 'card'
  | 'offside'
  | 'interception'
  | 'receptionDuel'
  | 'recovery'
  | 'clearance'
  | 'sub'
  | 'tactic'
  | 'injury'
  | 'var'
  | 'advantage'
  | 'half'
  | 'full';

export type IntentKind = '' | 'receive' | 'intercept' | 'run' | 'overlap' | 'drop' | 'third' | 'far' | 'dive' | 'box' | 'wall' | 'celebrate';

/** 属性 1..20 */
export interface Attributes {
  pace: number;
  passing: number;
  finishing: number;
  dribbling: number;
  defending: number;
  keeping: number;
  stamina: number;
  strength: number;
  /** —— 以下为第二批行为属性 —— */
  /** 无球跑动：前插、回撤、后点包抄的意愿 */
  offBall: number;
  /** 停球：接球失误率和压力下的接球能力 */
  firstTouch: number;
  /** 传中：传中落点误差和传中质量 */
  crossing: number;
  /** 争顶：头球对抗、角球禁区选人 */
  aerial: number;
  /** 镇定：被压迫时射门/点球的质量 */
  composure: number;
  /** 视野：向前传球和高价值传球的倾向 */
  vision: number;
  /** 跑动积极性：逼抢、跑位频率和体能消耗 */
  workRate: number;
  /** 预判：拦截、抢断和防守站位 */
  anticipation: number;
}

/** 球员习惯/特质：比属性更直接地改变某个具体行为 */
export type TraitId =
  | 'longShot'
  | 'dribbler'
  | 'cutInside'
  | 'lateRun'
  | 'presser'
  | 'setPiece'
  | 'aerialThreat'
  | 'targetMan';

export interface PlayerDef {
  name: string;
  number: number;
  role: Role;
  attr: Attributes;
  /** 阵型站位（进攻方向坐标）：u 0..105 自家球门→对方球门，w 0..68 */
  slotU: number;
  slotW: number;
  /** 该阵型槽位的默认站位：负责区域调整只改 slotU/slotW，保留这里以便恢复初始位置 */
  homeU?: number;
  homeW?: number;
  /** 赛前调整阵容后「当前占的槽位角色」，没设就等于 role；换下后清空 */
  slotRole?: Role;
  /** 当前槽位所属的角色组（门将/中卫/边卫/后腰/中场/前腰/边路/翼卫/中锋） */
  roleGroup?: RoleGroupId;
  /** 当前选择的战术角色 */
  tacticRole?: TacticRoleId;
  /** 当前选择的职责 */
  duty?: Duty;
  /** 球员习惯；没有则不显示也不触发 */
  traits?: TraitId[];
  /** 引擎不解释的外部元数据。目前只放五维图 id，UI 层凭它去数据源取图。 */
  meta?: PlayerMeta;
}

export interface PlayerMeta {
  /** 五维图数据源里的球员 id（字符串，兼容不同来源） */
  radarId?: string;
  /** 数据来源标记，便于界面区分「官方数值 / 推算数值 / 虚构」 */
  source?: string;
}

/** 一名球员在某个相位（持球/无球）下的槽位配置，用于相位切换时镜像到球员实例 */
export interface SlotSnapshot {
  slotU: number;
  slotW: number;
  homeU?: number;
  homeW?: number;
  slotRole?: Role;
  roleGroup?: RoleGroupId;
  tacticRole?: TacticRoleId;
  duty?: Duty;
  roleMods: RoleMods;
}

export interface Team {
  name: string;
  short: string;
  color: string;
  color2: string;
  formation: string;
  /** 无球阵型；未设或无球沿用持球时为空 */
  formationOff?: string;
  strength: number;
  players: PlayerDef[];
  subs: PlayerDef[];
  /** 只用于赛前挑选比赛名单，不进入球场或临场可换人名单。 */
  reserves?: PlayerDef[];
}

export interface PlayerStats {
  goalsFor: number;
  seconds: number;
  conceded: number;
  shotsFacedXg: number;
  goals: number;
  assists: number;
  shots: number;
  onTarget: number;
  xg: number;
  passes: number;
  passesOk: number;
  passMetres: number;
  progressivePasses: number;
  keyPasses: number;
  tackles: number;
  interceptions: number;
  receptionDuelsWon: number;
  recoveries: number;
  clearances: number;
  saves: number;
  fouls: number;
  fouled: number;
  yellows: number;
  reds: number;
  touches: number;
  miscontrols: number;
  dribbles: number;
  rating: number;
}

export interface Player extends PlayerDef {
  id: number;
  side: Side;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 当前移动目标（持球时是带球方向） */
  tx: number;
  ty: number;
  /** 阵型槽位上的角色。换阵型后会变，和天生位置 role 不同（门将永远是 GK） */
  slotRole: Role;
  /** 0..1 */
  stamina: number;
  /** 被过/被抢后短暂无法行动的时间戳 */
  stun: number;
  sentOff: boolean;
  onPitch: boolean;
  /** 本场是否出场过（含首发和替补登场）。换下后不能再次上场 */
  played: boolean;
  /** 伤病状态：out 无法坚持，knock 轻伤坚持中，'' 正常 */
  injury: '' | 'knock' | 'out';
  /** 轻伤影响结束的引擎时间（s.t） */
  knockUntil: number;
  needsReplacement?: boolean;
  /** 当前角色和职责换算出的引擎修正（默认角色/职责为全 0） */
  roleMods: RoleMods;
  /** 跑动者接到套边传球后，短时间内的传中或倒三角才记入本次配合。 */
  overlapUntil?: number;
  /** 回做意图仅在这次支点接球时有效。 */
  link?: { runner: number; expires: number; from: number };
  intentKind: IntentKind;
  intentX: number;
  intentY: number;
  intentUntil: number;
  noBallUntil: number;
  tackleReady: number;
  isPresser: boolean;
  isCover: boolean;
  /** Player tracked away from the ball this tick, or -1 when holding shape. */
  markId: number;
  /** 被针对性指令点名的盯防对象（进攻球员 id），-1 表示无 */
  instructionTargetId: number;
  /** 近距离起脚未中后的累积射门意愿（每次不射累加，起脚或丢失球权清零） */
  shotUrge: number;
  st: PlayerStats;
}

/** 针对性防守指令（防守方球员 → 进攻方目标球员） */
export interface OppositionInstruction {
  defenderId: number;
  targetId: number;
  /** 贴身盯防：优先分配盯人并拉近盯防距离 */
  tightMark: boolean;
  /** 凶狠抢断：提高下脚频率与抢断侵略性，同时提高犯规风险 */
  tackleHard: boolean;
  /** 逼向外线：防守站位偏向放底线/边路，压缩内切通道 */
  showOutside: boolean;
}

export type SetPieceKind = 'penalty' | 'corner' | 'freekick';
/** 角球落点套路：均衡 / 前点 / 后点 / 点球点 / 短角球 */
export type CornerRoutine = 'balanced' | 'near' | 'far' | 'spot' | 'short';

export interface SetPieceSettings {
  penaltyTaker: number;
  cornerTaker: number;
  freekickTaker: number;
  cornerRoutine: CornerRoutine;
}

export type TeamTalkTone = 'calm' | 'demand' | 'inspire' | 'tactical';

export interface TeamTalkEffect {
  tone: TeamTalkTone;
  /** true 表示球员手动点选，false 表示中场未选择时的自动/默认训话 */
  chosen: boolean;
  /** 下达训话的引擎时间 */
  at: number;
  /** 生效窗口时长（比赛时钟秒，下半场前 10–15 分钟） */
  durationSec: number;
  /** 士气偏移（-1..1） */
  morale: number;
  /** 专注度（0..1.5 参考区间，基准 1） */
  focus: number;
  /** 对抗成功率修正（加在抢断 pWin 上） */
  duelMod: number;
  /** 犯规率倍率 */
  foulMod: number;
  /** 下脚尝试概率倍率 */
  tackleTryMod: number;
  /** 传球决策镇定修正（影响 passProb 的 pp） */
  passMod: number;
  /** 射门起脚意愿倍率 */
  shootMod: number;
  /** 压迫强度修正（影响 duels 的 pressing 因子） */
  pressMod: number;
  /** 平均心态文本（供 UI 展示） */
  summary: string;
}

export interface ShotInfo {
  shooter: number;
  result: ShotResult;
  xg: number;
  kind: ShotKind;
  gk: number;
  blocker?: number;
}

export interface Flight {
  /** 高球飞行期间固定争顶人。外侧球员绕到先占位者身旁争顶。 */
  duel?: {
    runner: number; marker: number; runnerStart: number; markerStart: number;
    outside: number; dx: number; dy: number;
  };
  /** 同一记身后球只争一次。记录出击和实际到达时间，供落点与飞行中共用。 */
  sweep?: { keeper: number; started: number; arrived?: number; result?: 'clear'|'won'|'miss' };
  kind: 'ground' | 'air';
  t0: number;
  T: number;
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  apex: number;
  action: 'control' | 'loose' | 'header' | 'shot';
  actor: number;
  passKind: PassKind | '';
  from: number;
  to: number;
  /** 传球出脚时保存接应路线，接球者的跑动意图随后会切换到 receive。 */
  route?: 'overlap' | 'layoff' | 'drop' | 'far' | 'third';
  /** 传球时接球人处于越位位置 */
  flagged: boolean;
  /** 传球失误：到位但停不住 */
  miscontrol: boolean;
  /** 传中来自角球 */
  corner: boolean;
  shot: ShotInfo | null;
}

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  mode: 'held' | 'flight' | 'loose' | 'dead';
  owner: number;
  flight: Flight | null;
  lastTouchSide: Side;
  lastTouchPlayer: number;
}

export interface Restart {
  type: RestartType;
  side: Side;
  x: number;
  y: number;
  taker: number;
  at: number;
}

export interface MatchTimelinePoint {
  minute: number;
  elapsed: number;
  score: [number, number];
  xg: [number, number];
  shots: [number, number];
  possessionTicks: [number, number];
}

export interface TeamStats {
  /** 非界外球的传球总距离（含角球与任意球传中，不含定位球射门的飞行） */
  passMetres: number;
  shortPasses: number;
  /** 向前推进 ≥20 米的非界外球传球 */
  directPasses: number;
  /** 目标落点位于边路区域（距中线 ≥17 米）的非界外球传球 */
  widePasses: number;
  /** 从一侧边路（距中线 ≥17 米）传到另一侧边路的转移球（横向位移 ≥34 米，非界外球） */
  switches: number;
  backPasses: number;
  cutbacks: number;
  crosses: number;
  overlapRuns: number;
  overlapTargets: number;
  overlapReceives: number;
  overlapDeliveries: number;
  farTargets: number;
  farFinishes: number;
  targetReceives: number;
  thirdManRuns: number;
  layoffAttempts: number;
  layoffCompletions: number;
  pressTicks: number;
  highPressTicks: number;
  lineSum: number;
  lineSamples: number;
  highWins: number;
  counterWindows: number;
  regainsInBuildUp: number;
  counters: number;
  counterShots: number;
  duelAttempts: number;
  goals: number;
  /** 球队平均评分的累计值 */
  ratingSum: number;
  ratedPlayers: number;
  shots: number;
  onTarget: number;
  xg: number;
  blocked: number;
  corners: number;
  fouls: number;
  yellows: number;
  reds: number;
  offsides: number;
  /** 出脚传球次数：不含掷界外球（throwKind 单列），含角球与非直接射门的任意球传中 */
  passes: number;
  /** 指定接球人控住球的次数（不含界外球；头球顶到球也算成功） */
  passesOk: number;
  tackles: number;
  interceptions: number;
  receptionDuelsWon: number;
  recoveries: number;
  clearances: number;
  saves: number;
  penalties: number;
}

/** Freeze player positions in the attacking team's coordinates, independent of later substitutions. */
export interface ShotFrame {
  players: { id: number; u: number; w: number; keeper: boolean; attacking: boolean }[];
  screens: number;
  blocker: number;
  provider: number;
  nearest: number;
  ballHeight: number;
}

export interface MatchEvent {
  id: number;
  /** 引擎时间（秒） */
  t: number;
  /** 比赛时钟（秒） */
  clock: number;
  half: 1 | 2;
  type: EventType;
  side: Side;
  player: number;
  second: number;
  x: number;
  y: number;
  xg: number;
  card: '' | 'yellow' | 'red';
  detail: string;
  attackW?: number;
  changes?: string[];
  shotKind?: ShotKind;
  /** Role at the moment of the shot, before later substitutions or formation changes. */
  shotGroup?: RoleGroupId;
  /** Attacking possession at the instant of the attempt, including same-tick turnovers. */
  shotChain?: number;
  shotFrame?: ShotFrame;
  result?: ShotResult;
  attackDir?: number;
  oneOnOne?: boolean;
  /** 结算前的进球概率，含射手和门将能力。纯机会质量留在 xg。 */
  goalProbability?: number;
  /** 起脚时的门将位置和不计门将失位的机会质量，供录像、分析和批量诊断使用。 */
  positionXg?: number;
  keeperExposure?: number;
  keeperGap?: number;
  keeperDepth?: number;
  keeperBeaten?: boolean;
  keeperRecovering?: boolean;
}

export interface RNGLike {
  next(): number;
  range(a: number, b: number): number;
  int(a: number, b: number): number;
  chance(p: number): boolean;
  pick<T>(arr: readonly T[]): T;
  gauss(): number;
  weightedIndex(weights: readonly number[]): number;
  shuffle<T>(arr: T[]): T[];
}

/** 延迟举旗中的越位：先让比赛继续，超时或进球时再处理 */
export interface PendingOffside {
  side: Side;
  playerId: number;
  x: number;
  y: number;
  at: number;
  expires: number;
}

export interface CoachState {
  nextCheck: number;
  nextChange: number;
  nextSub: number;
  lastMen: number;
  base?: Tactics;
  plan: string;
}
export interface MatchState {
  rng: RNGLike;
  p: Params;
  teams: [Team, Team];
  players: Player[];
  /** 赛前首发 XI 平均能力（职责：强弱机会质量差，只算一次且不涉及比分） */
  xiStrength: [number, number];
  /** 已进行的引擎秒数（含补时与中场休息） */
  t: number;
  /** 比赛时钟（秒）：上半场 0..2700+，下半场 2700..5400+ */
  clock: number;
  half: 1 | 2;
  halfStartT: number;
  /** 中场实际暂停时长。停止的时钟不算在战术窗口内。 */
  halfBreak: number;
  matchTicks: number;
  /** 活球段按持球队记录，死球时间在相邻段之间自然留空。 */
  possessionRuns: {startTick:number;endTick:number;side:Side}[];
  halfEndClock: number;
  /** 上下半场补时（分钟） */
  added: [number, number];
  /** 上下半场实际累积的补时秒数（事件驱动的补时基础） */
  stoppage: [number, number];
  /** 延迟举旗中的越位 */
  offsidePending: PendingOffside | null;
  phase: Phase;
  phaseUntil: number;
  /** 各队进攻方向：+1 向 +x，-1 向 -x */
  dir: [number, number];
  possSide: Side;
  chainPasses: number;
  lastPassFrom: number;
  lastPassTo: number;
  lastPassT: number;
  decideAt: number;
  ball: Ball;
  restart: Restart | null;
  stats: [TeamStats, TeamStats];
  possTicks: [number, number];
  /** 各队夺回球权的次数 */
  chains: [number, number];
  events: MatchEvent[];
  presser: number;
  cover: number;
  nextKickoff: Side;
  firstKick: Side;
  /** 反击窗口截止时间（s.t），0 表示没有反击 */
  transition?: {side:Side;u:number;at:number;advanced:boolean;shot:boolean};
  counterUntil: [number, number];
  lostAt: [number, number];
  /** 各位置线的阵型平均深度 [GK, DEF, MID, FWD] */
  lineU: [number[], number[]];
  /** 当前阵型名（持球阵型，换阵型后更新） */
  formation: [string, string];
  /** 无球阵型名；空字符串表示无球沿用持球阵型（默认，零行为变化） */
  formationOff: [string, string];
  /** 当前生效相位：0=持球镜像 1=无球镜像 */
  slotPhase: [number, number];
  /** 持球阵型的槽位快照（player id → 配置）；仅在配置了无球阵型时填充 */
  onSlots: [Record<number, SlotSnapshot>, Record<number, SlotSnapshot>];
  /** 无球阵型的槽位快照（player id → 配置）；未配置无球阵型时为空 */
  offSlots: [Record<number, SlotSnapshot>, Record<number, SlotSnapshot>];
  /** 实时战术 */
  tactics: [Tactics, Tactics];
  /** 针对性指令：按防守方 side 存放，key 为防守球员 id（值为单个或数组，一人可设多条不同指令，通常对一人一条） */
  opposition: [Record<number, OppositionInstruction>, Record<number, OppositionInstruction>];
  /** 定位球主罚与套路设置 */
  setPieces: [SetPieceSettings, SetPieceSettings];
  /** 当前已生效的训话状态（双方各一，未生效/过期后由 talks.ts 判定窗口） */
  teamTalks: [TeamTalkEffect | null, TeamTalkEffect | null];
  /** 用户在下半场开始前手动预选的训话语气（未预选则开下半场时自动决定） */
  pendingTalkTone: [TeamTalkTone | null, TeamTalkTone | null];
  /** 已用换人名额 / 上限 */
  subsUsed: [number, number];
  maxSubs: number;
  /** 各队是否由 AI 控制（true=AI 自动换人/变阵；false=玩家手控，引擎不干预） */
  aiSides: [boolean, boolean];
  /** AI 是否允许自行调整阵型和战术（按主客队分别设置） */
  aiTactics: [boolean, boolean];
  /** AI 是否允许自行换人（按主客队分别设置） */
  aiSubs: [boolean, boolean];
  /** AI 是否已因落后变过阵（每队一次性） */
  aiFormationShifted: [boolean, boolean];
  /** AI 本场是否曾调整心态（仅统计） */
  aiMentalityShifted: [boolean, boolean];
  coach: [CoachState, CoachState];
  /** 渲染层的时间累加器 */
  acc: number;
  /** 画面需要硬切（球员瞬移）时置 true，由渲染层消费 */
  cut: boolean;
  timeline: MatchTimelinePoint[];
  processSamples: import('./process').ProcessSample[];
  /** 每秒采集活球站位，球员下场后保留实际角色和职责。 */
  activity: import('./activity').ActivityLog;
  done: boolean;
}

/** 引擎全部可调参数。校准脚本就是改这些数。 */
export interface Params {
  // —— 移动 ——
  speedBase: number;
  speedPerPace: number;
  accel: number;
  arriveGain: number;
  ballSpeedFactor: number;
  fatigueFloor: number;
  staminaDrain: number;
  staminaRecover: number;
  looseDecel: number;
  controlRadius: number;

  // —— 阵型 ——
  /** 后卫/中场/前锋线跟随皮球前后移动的幅度（0..1） */
  kDef: number;
  kMid: number;
  kFwd: number;
  pushAtt: number;
  dropDef: number;
  compact: number;
  ballSideShift: number;
  /** 无球防守人盯防身前对手的距离（米） */
  markDist: number;
  /** 盯防时把站位往对手身前拉的比例（0..1） */
  markPull: number;
  /** 弱侧内收：球在一侧时，弱侧边路球员向中路收的米数上限（0=关闭） */
  weakSideTuck: number;
  /** 中卫互补位：一名中卫离位上抢时，另一名中卫回补中路的强度（0..1） */
  cbCoverK: number;
  /** 防线联动：后卫线向队内最靠后的后卫看齐、保持平整的强度（0=关闭） */
  lineCompactK: number;
  /** 每 tick 每名进攻球员前插跑动的概率 */
  runRate: number;
  /** 反击窗口时长（秒）：夺回球权后的一段时间内加快向前推进 */
  counterDur: number;
  /** 反击时无球前插概率倍率（相对 runRate） */
  counterRunK: number;
  /** 反击时传球向前权重倍率（越大越倾向直塞/向前传） */
  counterProgK: number;
  /** 反击时持球人决策间隔倍率（小于 1 表示更快出球/带球） */
  counterThinkK: number;
  /** 边后卫/边翼卫套上的无球跑动概率（每 tick） */
  runWideRate: number;
  /** 中场后插上进禁区的无球跑动概率（每 tick） */
  runBoxRate: number;
  /** 后场/中场持球时，中锋回撤到球前方接应的概率（每 tick） */
  dropRate: number;
  /** 中锋回撤后，中场第三人前插防线身后的概率（每 tick） */
  runThirdRate: number;
  /** 球到前场边路时，远端进攻球员插后点抢点的概率（每 tick） */
  runFarRate: number;
  /** 前腰/内切边锋肋部斜插概率（每 tick，独立可调） */
  runHalfSpaceRate: number;
  /** 小禁区（dGoal<urgentShotDist）起脚意愿下限 */
  urgentShotFloor: number;
  /** 触发小禁区起脚意愿下限的距离上限 */
  urgentShotDist: number;
  /** 触发小禁区起脚意愿下限的最低原始 xG */
  urgentShotMinXg: number;
  /** 小禁区取消回传奖励的生效距离上限 */
  smallBoxRecycleDist: number;
  /** 贴身倒三角传球的最小距离（小禁区附近生效） */
  closePassMinDist: number;
  /** 真实结果公式中个人属性差项的增益倍率（1=当前基线），用于强弱胜率校准实验 */
  skillGain: number;
  /** 对方半场（u>62m）边路向前推进与下底倒三角的传球权重增益（1=当前基线） */
  wideLoopK: number;
  /** 防线滑块对 push/drop 的放大系数 */
  lineSliderGain: number;
  /** 对位能力差对称放大器（1=关闭；>1 放大强弱队机会质量差而保持均值） */
  matchupGain: number;
  /** 2026-12-30 实验开关：finishChoice 近距离横传折减（0.68=基线，实验已撤回，勿改默认） */
  closeSquareK: number;
  /** 2026-12-30 实验开关：bestPass 倒三角加分（0.39=基线，实验已撤回，勿改默认） */
  cutbackBoost: number;
  /** 2026-12-30 实验开关：持球人处于清晰射门窗口时对横向/回传的惩罚（0=关闭） */
  openShotLateralPenalty: number;
  /** 2026-12-30 实验开关：门线前被围堵时带球目标转向侧前清晰区（0=关闭） */
  goalLineDribbleStop: number;
  /** 2026-12-30 实验开关：门线前多人封堵时降低硬挤射门概率（0=关闭） */
  crowdedGoalLinePenalty: number;
  /** 带「内切」特质的边路球员在进攻三区带球时真正向内切的概率 */
  cutInsideRate: number;
  /** 每次犯规导致伤病的概率 */
  injuryRate: number;
  /** 伤病中「无法坚持、必须换下」的比例 */
  injurySevereRate: number;
  /** 越位延迟举旗的等待时间（秒） */
  offsideDelay: number;
  /** 裁判掌握有利、不吹停犯规的概率（无牌且球权在手时） */
  advantageRate: number;
  /** 传中选择低平球而不是高球的比例 */
  lowCrossRate: number;
  /** 门将球门球选择长传的比例 */
  gkLongRate: number;

  // —— 传球 ——
  passBase: number;
  passDistSlope: number;
  passSkill: number;
  recvSkill: number;
  passPressClose: number;
  passPressNear: number;
  recvTight: number;
  recvNear: number;
  laneTight: number;
  laneNear: number;
  loftPenalty: number;
  fatigueErr: number;
  passSpeed: number;
  /** 落点误差 = passTemp × 距离 */
  passTemp: number;
  /** 往边线附近传球时，落点横向误差额外放大的倍数（逼抢下容易出界） */
  wideErr: number;
  /** 预定接球人比旁人能多够到的距离（米） */
  recvStretch: number;
  /** 到位时攻方与守方争抢，攻方的基础胜率 */
  arriveMateBase: number;
  /** 争抢中接球人相对落点的距离优势，每米增加的控制概率。 */
  arrivalDistanceK: number;
  /** 传球途中被断的基础概率（地面 / 高空） */
  laneCutBase: number;
  airCutBase: number;
  progW: number;
  /** 推进通道偏好对传球目标评分的倍率（0 关闭，1 为原始强度） */
  channelBiasStrength: number;
  xgW: number;
  /** 球附近、站在球门一侧的防守人一起上抢的距离（米） */
  engageDist: number;
  /** 传球手看没看见队友越位：看见就不传 */
  offsideAvoid: number;
  crossBoost: number;
  thinkMin: number;
  thinkMax: number;
  dribbleW: number;
  /** 带球倾向里"越靠近对方禁区越想带"的那一项权重 */
  dribbleProg: number;
  /** 带球选择对球员盘带属性的敏感度：0=所有球员一样，越大越看个人盘带能力 */
  dribbleSkillK: number;
  /** 位置差异：前锋带球倾向为 1+K，后卫为 1-K，中场为 1 */
  dribbleRoleK: number;
  /** 靠近对方禁区时的带球倾向折扣（1=不折扣；越小越少在门前粘球） */
  dribbleZoneK: number;
  clearProb: number;
  pressureDist: number;
  miscontrolRate: number;

  // —— 射门 ——
  shootRange: number;
  shootThresh: number;
  shootPressBonus: number;
  /** 远射的额外距离门槛与每 tick 概率（xG 不够也硬起脚） */
  longShotRange: number;
  longShotRate: number;
  /** 射门线路上每多一个防守人，起脚门槛抬高的比例 */
  shootCrowd: number;
  /** 判定"挡住射门线路"的距离：防守人离射手多远、离线路多近 */
  sightDist: number;
  sightLane: number;
  xgFree: number;
  xgDecay: number;
  xgAngleNorm: number;
  xgAngleMax: number;
  xgPressured: number;
  xgHeader: number;
  xgFkBase: number;
  xgFkSlope: number;
  xgPenalty: number;
  xgFinishing: number;
  /** xG 转换为实际进球的缩放系数（校准 xG/进球 与射门转化率） */
  conversionK: number;
  /** 防守人离射门线路多近算封堵 */
  blockRadius: number;
  blockBase: number;
  blockPer: number;
  blockMax: number;
  otClose: number;
  otMid: number;
  otFar: number;
  shotSpeed: number;
  parryRate: number;
  blockOut: number;
  deflectOut: number;

  // —— 对抗 ——
  tackleRange: number;
  tackleCooldown: number;
  tackleBase: number;
  tackleSkill: number;
  tackleBehind: number;
  tackleFront: number;
  tackleClean: number;
  /** 贴身时每 tick 真正下脚抢断的概率（其余时间是卡位/跟着走） */
  tackleTry: number;
  /** 在自家禁区内抢断成功率的额外加成（后卫在门前更敢下脚） */
  tackleBox: number;
  foulRate: number;
  foulBehindBonus: number;
  yellowRate: number;
  /** 已经背了一张黄牌的人，再犯规时吃到第二张黄牌的概率系数（相对于 yellowRate） */
  secondYellowK: number;
  redRate: number;
  penFoulRate: number;

  // —— 定位球 ——
  cornerHeader: number;
  crossHeader: number;
  /** 定位球防守时，盯人中卫站在进攻球员身后（更靠球门一侧）的距离（米） */
  boxMarkGap: number;
  fkShoot: number;
  fkCross: number;
  /** 解围直接出底线的概率 */
  clearOut: number;

  // —— 节奏 ——
  goalPause: number;
  halfPause: number;
  /** 各类死球恢复时长（引擎秒）。原来是硬编码的 2.2-5s，仅为真实值的 1/5-1/10，
   *  导致净比赛时间占比 90%（真实 60-72%）。参数化后可按游戏节奏取舍校准。 */
  throwinPause: number;
  cornerPause: number;
  goalkickPause: number;
  freekickPause: number;
  penaltyPause: number;
  kickoffPause: number;
  logPasses: boolean;

  // —— 比分自适应 ——
  /** 落后一方自动压上、领先一方自动回收的强度（0 = 关闭）；按落后球数 × 比赛进度缩放 */
  gameStateK: number;
  /** 终场前多少分钟起，比分打平时双方进入「保平」模式（射门更谨慎） */
  drawHoldMin: number;
  /** 保平模式下射门门槛的倍率（1=关闭；>1 表示更少起脚） */
  drawHoldK: number;
  /** AI 开始用领先心态控节奏的比赛分钟，默认 60′ */
  aiProtectMinute: number;
  /** 相对初始战术应用追分和控场指令的幅度，1 为全量。 */
  aiChaseK: number;
  aiLeadK: number;
  /** 主场终结修正，点球除外，不改变机会 xG */
  homeAdv: number;
  /** 主队（side 0）射门门槛的折扣，0.1 = 主队起脚的 xG 门槛低 10%（真实数据里主队射门数也更多） */
  homeShotK: number;
}
