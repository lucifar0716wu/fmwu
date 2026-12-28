import { HALF_SEC } from './consts';
import { emit } from './events';
import { clamp } from './geom';
import type { MatchState, Side, TeamTalkEffect, TeamTalkTone } from './types';

/**
 * 半场训话与士气/专注动态。
 * 设计约束：全部效果由 (语气, 半场净胜球, 上半场被射门/射正压力) 纯函数确定性计算，
 * 不消耗 s.rng，因此手动点选与自动训话都不会改变 RNG 流或造成观赛模式分歧。
 * 生效窗口按比赛时钟（不含中场休息）计算：下半场开球后 clock ∈ [2700, 2700+durationSec)。
 */

export const TALK_GRACE_SEC = 150; // 下半场开场 2 分半内仍可补选/改选训话
export const TALK_OPTIONS: { tone: TeamTalkTone; label: string; desc: string }[] = [
  { tone: 'calm', label: '冷静鼓励', desc: '稳定情绪、减少犯规、提升出球镇定；副作用是压迫侵略性略降（12 分钟）' },
  { tone: 'demand', label: '严格要求', desc: '逼抢与对抗强度拉高；但犯规风险上升、传球失误倾向增加，大比分落后时可能适得其反（10 分钟）' },
  { tone: 'inspire', label: '激情鼓舞', desc: '士气与对抗、起脚勇气显著提升；代价是决策毛躁、犯规增多、传球精度下降（13 分钟）' },
  { tone: 'tactical', label: '战术提点', desc: '专注度与传球选择大幅改善、犯规减少；但踢法偏保守，起脚与前压身体对抗减少（15 分钟）' },
];

export function talkLabel(tone: TeamTalkTone): string {
  return TALK_OPTIONS.find((o) => o.tone === tone)?.label ?? tone;
}

/** 半场未手动选择时的默认训话语气：落后两球以上严要求，落后一球激情鼓舞，领先两球以上战术提醒，其余冷静鼓励。 */
export function defaultTalkTone(s: MatchState, side: Side): TeamTalkTone {
  const gd = s.stats[side].goals - s.stats[1 - side].goals;
  if (gd <= -2) return 'demand';
  if (gd === -1) return 'inspire';
  if (gd >= 2) return 'tactical';
  return 'calm';
}

export function computeTeamTalk(s: MatchState, side: Side, tone: TeamTalkTone, chosen: boolean): TeamTalkEffect {
  const gd = s.stats[side].goals - s.stats[1 - side].goals;
  const base: TeamTalkEffect = {
    tone,
    chosen,
    at: s.t,
    durationSec: 720,
    morale: 0.25,
    focus: 1.08,
    duelMod: 0.025,
    foulMod: 0.9,
    tackleTryMod: 0.97,
    passMod: 0.018,
    shootMod: 1.0,
    pressMod: 0.96,
    summary: '',
  };
  if (tone === 'calm') {
    base.durationSec = 720;
    base.morale = 0.25 + clamp(gd, -2, 2) * 0.04;
    base.focus = 1.08;
    base.duelMod = 0.024;
    base.foulMod = 0.9;
    base.tackleTryMod = 0.97;
    base.passMod = 0.018;
    base.shootMod = 1.0;
    base.pressMod = 0.96;
    base.summary = '情绪稳定：对抗与出球镇定小幅提升，犯规减少，压迫略收';
  } else if (tone === 'demand') {
    base.durationSec = 600;
    if (gd <= -2) {
      // 大比分落后时严厉训斥引发抵触：动作变大但心智涣散
      base.morale = -0.3;
      base.focus = 0.88;
      base.duelMod = 0.015;
      base.foulMod = 1.32;
      base.tackleTryMod = 1.2;
      base.passMod = -0.026;
      base.shootMod = 1.04;
      base.pressMod = 1.1;
      base.summary = '严厉施压引发焦虑：下脚更凶但犯规大增、传球失误倾向上升';
    } else {
      base.morale = 0.1;
      base.focus = 1.06;
      base.duelMod = 0.04;
      base.foulMod = 1.2;
      base.tackleTryMod = 1.16;
      base.passMod = -0.011;
      base.shootMod = 1.05;
      base.pressMod = 1.12;
      base.summary = '强度拉满：对抗与逼抢提升，代价是犯规增多、出球略毛躁';
    }
  } else if (tone === 'inspire') {
    base.durationSec = 780;
    base.morale = 0.55;
    base.focus = 0.94;
    base.duelMod = gd <= -1 ? 0.055 : 0.045;
    base.foulMod = 1.26;
    base.tackleTryMod = 1.15;
    base.passMod = -0.019;
    base.shootMod = 1.15;
    base.pressMod = 1.1;
    base.summary = '士气高涨：对抗与射门勇气大涨，但决策偏急躁、犯规与传球失误增加';
  } else {
    base.durationSec = 900;
    base.morale = 0.12;
    base.focus = 1.2;
    base.duelMod = -0.012;
    base.foulMod = 0.84;
    base.tackleTryMod = 0.9;
    base.passMod = 0.034;
    base.shootMod = 0.9;
    base.pressMod = 0.97;
    base.summary = '专注度拉满：传球更稳、犯规更少，但身体对抗与起脚侵略性下降';
  }
  return base;
}

/**
 * 手动下达/修改训话：
 * - 中场休息阶段（s.phase === 'half'）：立即写入并标记为手动选择，下半场开球后自动生效；
 * - 下半场开场宽限期（clock ∈ [2700, 2700+TALK_GRACE_SEC)）内：立即替换生效中的训话；
 * - 其余时间返回 false。
 */
export function applyTeamTalk(s: MatchState, side: Side, tone: TeamTalkTone): boolean {
  if (s.done || !TALK_OPTIONS.some((o) => o.tone === tone)) return false;
  const inHalf = s.half === 1 && s.phase === 'half';
  const inGrace = s.half === 2 && s.clock >= HALF_SEC && s.clock < HALF_SEC + TALK_GRACE_SEC;
  if (!inHalf && !inGrace) return false;
  s.pendingTalkTone[side] = tone;
  s.teamTalks[side] = computeTeamTalk(s, side, tone, true);
  emit(s, 'tactic', side, -1, `半场训话（${talkLabel(tone)}）：${s.teamTalks[side].summary}`);
  return true;
}

/** 下半场开球时结算未手动选择的球队训话（不消耗 RNG） */
export function resolveTeamTalksAtHalfStart(s: MatchState): void {
  for (const side of [0, 1] as const) {
    if (s.teamTalks[side] && s.teamTalks[side]!.chosen) continue;
    const tone = s.pendingTalkTone[side] ?? defaultTalkTone(s, side);
    s.teamTalks[side] = computeTeamTalk(s, side, tone, false);
  }
}

/** 当前处于有效时间窗内的训话效果（未在窗口内返回 null） */
export function activeTeamTalk(s: MatchState, side: Side): TeamTalkEffect | null {
  const t = s.teamTalks[side];
  if (!t || s.half !== 2 || s.clock < HALF_SEC) return null;
  if (s.clock - HALF_SEC >= t.durationSec) return null;
  return t;
}
