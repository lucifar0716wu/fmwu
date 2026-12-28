import { emit } from './events';
import { HALF_SEC } from './consts';
import { clamp, opp } from './geom';
import type { MatchState, Side, Tactics } from './types';

export const DEFAULT_TACTICS: Tactics = {
  mentality: 0,
  pressing: 0.5,
  tempo: 0.5,
  width: 0.5,
  line: 0.5,
  directness: 0.5,
  attackTransition: 0.5,
  defTransition: 0.5,
  crossStyle: 0.5,
  longShots: 0.5,
  dribbleStyle: 0.5,
  gkDistribution: 0.5,
  pressingTrap: 0.5,
  defLineBehavior: 0.5,
  passStyle: 0.5,
  progChannel: 0.5,
  patience: 0.5,
  overlap: 0.5,
};

export const MENTALITY_LABELS = ['死守', '防守', '均衡', '进攻', '压上'] as const;

/** 教练可以微调心态。保留小数，否则谨慎和主动都会显示成均衡。 */
export function mentalityLabel(value: number): string {
  if (Number.isInteger(value)) return MENTALITY_LABELS[value + 2] ?? '均衡';
  const label = Math.abs(value) < .75 ? (value < 0 ? '略偏防守' : '略偏进攻')
    : MENTALITY_LABELS[Math.round(value) + 2];
  return label + ' ' + (value > 0 ? '+' : '') + Number(value.toFixed(2));
}

/** 五段式标签（0/0.25/0.5/0.75/1） */
export const TRANSITION_LABELS = ['保持阵型', '偏稳', '标准', '偏快', '快速反击'] as const;
export const DEF_TRANSITION_LABELS = ['退回站位', '偏退', '标准', '偏抢', '就地反抢'] as const;
export const CROSS_LABELS = ['高球', '偏高', '均衡', '偏低', '低平球'] as const;
export const SHOT_LABELS = ['抑制', '少射', '均衡', '多射', '鼓励'] as const;
export const DRIBBLE_LABELS = ['少盘带', '偏少', '均衡', '偏多', '多盘带'] as const;
export const GK_LABELS = ['短传', '偏短', '均衡', '偏长', '长传'] as const;
export const TRAP_LABELS = ['堵内赶边', '偏赶边', '均衡', '偏赶中', '堵外赶中'] as const;
export const DEF_LINE_LABELS = ['回收', '偏收', '均衡', '偏压上', '造越位'] as const;
export const PASS_STYLE_LABELS = ['传脚下', '偏脚下', '均衡', '偏空间', '传空间'] as const;
export const CHANNEL_LABELS = ['走中路', '偏中路', '均衡', '偏边路', '走边路'] as const;
export const PATIENCE_LABELS = ['快速直传', '偏直接', '均衡', '偏耐心', '耐心渗透'] as const;
export const OVERLAP_LABELS = ['内套', '偏内', '均衡', '偏套上', '套上'] as const;

export interface TacMods {
  /** 控球时整条线前压的米数 */
  push: number;
  /** 丢球时整条线回收的米数 */
  drop: number;
  /** 射门门槛倍率，>1 表示更挑剔 */
  shootK: number;
  /** 决策间隔倍率，越小出球越快 */
  thinkK: number;
  /** 传球球速倍率 */
  passSpeedK: number;
  /** 第二名逼抢人离球多远 */
  coverDist: number;
  /** 体能消耗倍率 */
  drainK: number;
  /** 逼抢强度 0..1（原样透出，给用到它的模块） */
  pressing: number;
  /** 球队宽度倍率：0.75..1.25 */
  widthK: number;
  /** 向前传球意愿倍率 */
  progK: number;
  /** 传球直接程度 -1..1，0 为均衡 */
  direct: number;
  // —— 第一档：阶段化指令派生倍率（0.5 均衡时均为中性值）——
  /** 反击窗口时长倍率 */
  counterDurK: number;
  /** 反击无球前插倍率 */
  counterRunK: number;
  /** 反击向前传球倍率 */
  counterProgK: number;
  /** 反击决策速度倍率（<1 更快） */
  counterThinkK: number;
  /** 反击窗口是否启用（0 保持阵型时为 0） */
  counterOn: number;
  /** 丢球后回收强度倍率（就地反抢档更小） */
  dropK: number;
  /** 围抢半径倍率（就地反抢档更大） */
  engageK: number;
  /** 低平传中概率覆盖（null 表示用全局基准） */
  lowCrossRate: number;
  /** 远射概率倍率 */
  longShotK: number;
  /** 盘带意愿倍率 */
  dribbleK: number;
  /** 门将长传概率覆盖 */
  gkLongRate: number;
  /** 逼抢横向诱导：-1 赶边 … +1 赶中，0 均衡 */
  trapSide: number;
  /** 防线联动强度倍率（造越位档更大） */
  lineCompactK: number;
  // —— 第二档：传跑细节派生 ——
  /** 传空间偏好：接球人空位在评分中的权重倍率（1 中性） */
  spaceWeight: number;
  /** 推进通道偏好：-1 中路 … +1 边路 */
  channelBias: number;
  /** 耐心渗透：向前传球权重倍率（<1 更有耐心） */
  patienceK: number;
  /** 边后卫套上概率倍率 */
  overlapK: number;
}

/**
 * 比分自适应：落后一方自动压上、领先一方自动回收。
 * 返回值是加到 mentality 上的偏移量（正 = 更进攻）。
 * gameStateK = 0 时恒为 0，引擎行为与旧版完全一致。
 */
export function gameStateShift(s: MatchState, side: Side): number {
  const k = s.p.gameStateK;
  if (!k || !s.aiSides[side]) return 0;
  const diff = clamp(s.stats[side].goals - s.stats[opp(side)].goals, -3, 3);
  if (!diff) return 0;
  const progress = clamp(s.clock / (2 * HALF_SEC), 0, 1);
  return -k * diff * (0.35 + 0.65 * progress);
}

/** 把 0..1 的旋钮映射成倍率：0.5→1（中性），两端按 span 缩放 */
function knob(v: number, span: number): number {
  return clamp(1 + (v - 0.5) * 2 * span, 0.1, 3);
}

export function tacMods(s: MatchState, side: Side): TacMods {
  const t = s.tactics[side];
  const m = clamp(t.mentality + gameStateShift(s, side), -2, 2);
  const lineShift = (t.line - 0.5) * 2; // -1 低防线 … +1 高防线
  const direct = (t.directness - 0.5) * 2; // -1 短传 … +1 直传
  // 进攻转换：0 保持阵型（关反击）→ 0.5 标准 → 1 快速反击（更强更长）
  const counterOn = t.attackTransition < 0.25 ? 0 : 1;
  // 压迫陷阱：0 赶边 → 0.5 均衡 → 1 赶中
  const trapSide = (t.pressingTrap - 0.5) * 2;
  return {
    push: s.p.pushAtt + 2.2 * m + lineShift * 3,
    drop: (s.p.dropDef - 1.5 * m - lineShift * 2.5) / knob(t.defTransition, 0.35),
    shootK: 1 - 0.085 * m,
    thinkK: 1.3 - 0.6 * t.tempo,
    passSpeedK: 0.9 + 0.25 * t.tempo,
    coverDist: (8 - 4.5 * t.pressing) / knob(t.defTransition, 0.2),
    drainK: 0.8 + 0.6 * t.pressing,
    pressing: t.pressing,
    widthK: clamp(1 + (t.width - 0.5) * 0.5, 0.75, 1.25),
    progK: clamp(1 + direct * 0.8, 0.25, 1.85),
    direct,
    counterDurK: knob(t.attackTransition, 0.5),
    counterRunK: knob(t.attackTransition, 0.6),
    counterProgK: knob(t.attackTransition, 0.5),
    counterThinkK: 1 / knob(t.attackTransition, 0.4), // >1 时 <1 更快出球
    counterOn,
    dropK: knob(t.defTransition, 0.4),
    engageK: knob(t.defTransition, 0.5),
    lowCrossRate: clamp(s.p.lowCrossRate + (t.crossStyle - 0.5) * 1.4, 0, 0.95),
    longShotK: knob(t.longShots, 0.8),
    dribbleK: knob(t.dribbleStyle, 0.25),
    gkLongRate: clamp(s.p.gkLongRate + (t.gkDistribution - 0.5) * 1.6, 0, 1),
    trapSide,
    lineCompactK: s.p.lineCompactK * knob(t.defLineBehavior, 0.8),
    spaceWeight: knob(t.passStyle, 0.7),
    channelBias: (t.progChannel - 0.5) * 2,
    // 右端为耐心渗透，降低向前冒险传球的权重。
    patienceK: knob(1 - t.patience, 0.55),
    overlapK: knob(t.overlap, 0.7),
  };
}

export function clampTactics(t: Partial<Tactics>, base: Tactics): Tactics {
  const c = (v: number | undefined, lo: number, hi: number, d: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  return {
    mentality: c(t.mentality, -2, 2, base.mentality),
    pressing: c(t.pressing, 0, 1, base.pressing),
    tempo: c(t.tempo, 0, 1, base.tempo),
    width: c(t.width, 0, 1, base.width),
    line: c(t.line, 0, 1, base.line),
    directness: c(t.directness, 0, 1, base.directness),
    attackTransition: c(t.attackTransition, 0, 1, base.attackTransition),
    defTransition: c(t.defTransition, 0, 1, base.defTransition),
    crossStyle: c(t.crossStyle, 0, 1, base.crossStyle),
    longShots: c(t.longShots, 0, 1, base.longShots),
    dribbleStyle: c(t.dribbleStyle, 0, 1, base.dribbleStyle),
    gkDistribution: c(t.gkDistribution, 0, 1, base.gkDistribution),
    pressingTrap: c(t.pressingTrap, 0, 1, base.pressingTrap),
    defLineBehavior: c(t.defLineBehavior, 0, 1, base.defLineBehavior),
    passStyle: c(t.passStyle, 0, 1, base.passStyle),
    progChannel: c(t.progChannel, 0, 1, base.progChannel),
    patience: c(t.patience, 0, 1, base.patience),
    overlap: c(t.overlap, 0, 1, base.overlap),
  };
}
const TACTIC_NAMES: Record<keyof Tactics, string> = {
  mentality: '心态', pressing:'逼抢', tempo:'节奏', width:'宽度', line:'防线',
  directness:'直接度', attackTransition:'反击', defTransition:'防守转换',
  crossStyle:'传中', longShots:'远射', dribbleStyle:'盘带', gkDistribution:'门将出球',
  pressingTrap:'逼抢方向', defLineBehavior:'防线行为', passStyle:'接球',
  progChannel:'推进通道', patience:'耐心', overlap:'套上',
};

export function setTactics(s: MatchState, side: Side, patch: Partial<Tactics>, reason = ''): Tactics {
  const prev = s.tactics[side];
  const next = clampTactics(patch, prev);
  const changed = (Object.keys(next) as (keyof Tactics)[]).filter(k => next[k] !== prev[k]);
  if (!changed.length || s.done) return prev;
  s.tactics[side] = next;
  if (next.attackTransition < 0.25) s.counterUntil[side] = 0;
  const changes = changed.map(k => {
    const describe = (v: number) => k === 'mentality' ? mentalityLabel(v) : Math.round(v*100) + '%';
    return TACTIC_NAMES[k] + ' ' + describe(prev[k]) + '→' + describe(next[k]);
  });
  const e = emit(s, 'tactic', side, -1, s.teams[side].short + ' · ' + (reason || changes.join('、')));
  e.changes = changes;
  return next;
}
