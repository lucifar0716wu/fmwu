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
};

/** 战术面板能改的三个旋钮 */
export const MENTALITY_LABELS = ['死守', '防守', '均衡', '进攻', '压上'] as const;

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
}

/**
 * 比分自适应：落后一方自动压上、领先一方自动回收。
 * 返回值是加到 mentality 上的偏移量（正 = 更进攻）。
 * gameStateK = 0 时恒为 0，引擎行为与旧版完全一致。
 */
export function gameStateShift(s: MatchState, side: Side): number {
  const k = s.p.gameStateK;
  if (!k) return 0;
  const diff = clamp(s.stats[side].goals - s.stats[opp(side)].goals, -3, 3);
  if (!diff) return 0;
  const progress = clamp(s.clock / (2 * HALF_SEC), 0, 1);
  return -k * diff * (0.35 + 0.65 * progress);
}

export function tacMods(s: MatchState, side: Side): TacMods {
  const t = s.tactics[side];
  const m = clamp(t.mentality + gameStateShift(s, side), -2, 2);
  const lineShift = (t.line - 0.5) * 2; // -1 低防线 … +1 高防线
  const direct = (t.directness - 0.5) * 2; // -1 短传 … +1 直传
  return {
    push: s.p.pushAtt + 2.2 * m + lineShift * 3,
    drop: s.p.dropDef - 1.5 * m - lineShift * 2.5,
    shootK: 1 + 0.12 * m,
    thinkK: 1.3 - 0.6 * t.tempo,
    passSpeedK: 0.9 + 0.25 * t.tempo,
    coverDist: 12 - 9 * t.pressing,
    drainK: 0.8 + 0.6 * t.pressing,
    pressing: t.pressing,
    widthK: clamp(1 + (t.width - 0.5) * 0.5, 0.75, 1.25),
    progK: clamp(1 + direct * 0.6, 0.55, 1.45),
    direct,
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
  };
}
