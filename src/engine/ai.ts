import { clamp, opp } from './geom';
import { setDualFormation } from './phases';
import { currentAbility, replacementFit } from './roleFit';
import { rating } from './ratings';
import { substitute } from './substitute';
import { setFormation, lineupOf, benchOf } from './squad';
import { setTactics } from './tactics';
import type { MatchState, Player, Side } from './types';

export function playerValue(q: Player, position = q.slotRole): number {
  // 保留旧批量报告的量纲，按实际角色比较球员。
  return 4.35 * (position === q.slotRole ? currentAbility(q)
    : currentAbility({attr:q.attr,role:position}));
}

function changes(s: MatchState, side: Side, team: Player[], diff: number): void {
  const coach = s.coach[side];
  if (s.phase === 'play' || s.clock < 50 * 60 || s.t < coach.nextSub || s.subsUsed[side] >= s.maxSubs) return;
  const subs = benchOf(s,side).filter(q => q.role !== 'GK');
  let pick: { off: Player; on: Player; score: number; why: string } | undefined;
  for (const off of team) {
    if (off.role === 'GK' || off.st.seconds < 1200 || off.id === s.restart?.taker) continue;
    // Reserve changes should respond to clear fatigue. The old 0.78 baseline
    // made ordinary late-game stamina loss plus bench quality trigger all five.
    const tired = Math.max(0, 0.68 - off.stamina) * 5.5;
    const poor = Math.max(0, 6.3 - rating(off));
    const risk = off.st.yellows * (off.slotRole === 'DEF' ? 0.82 : 0.57);
    const need = (diff < 0 && off.slotRole === 'FWD') || (diff > 0 && off.slotRole === 'DEF') ? 0.32 : 0;
    const why = off.injury ? '保护伤员' : risk > tired && risk > poor ? '避免再吃牌' : poor > tired ? '状态不佳' : '补充体能';
    for (const on of subs) {
      const fit = replacementFit(on,off);
      const quality = clamp((fit - currentAbility(off)) * 0.16, -0.85, 0.45);
      const score = tired + poor + risk + need + quality + (off.injury ? 2 : 0);
      const threshold=s.clock<62*60?1.8:s.clock<80*60?1.65:1.45;
      if (score >= threshold && (!pick || score > pick.score)) pick = {off,on,score,why};
    }
  }
  if (pick && substitute(s,pick.off.id,pick.on.id,pick.why)) {
    coach.nextSub = s.t + 8 * 60;
    s.cut = true;
  }
}

/** 每队独立节流，比赛用时 t 在补时、换边后仍单调。阵容缺员有更高优先级。 */
export function updateAI(s: MatchState): void {
  if (s.done || s.phase === 'half') return;
  for (const side of [0,1] as const) {
    if (!s.aiSides[side]) continue;
    const c = s.coach[side];
    if (s.t < c.nextCheck) continue;
    c.nextCheck = s.t + 5;
    c.base ??= { ...s.tactics[side] };
    const team = lineupOf(s,side);
    const other = opp(side);
    const mine = s.stats[side], theirs = s.stats[other];
    const diff = mine.goals - theirs.goals;
    const shortage = team.length < lineupOf(s,other).length;
    const emergency = team.length < c.lastMen;
    if (emergency) {
      if (s.formationOff[side]) setDualFormation(s,side,'');
      if (setFormation(s,side,'4-4-2',true)) s.aiFormationShifted[side] = true;
    }
    c.lastMen = team.length;
    if (s.aiSubs[side]) changes(s,side,team,diff);
    if (!s.aiTactics[side]) continue;
    const minute = s.clock/60;
    if (!emergency && (s.t < c.nextChange || minute < 25)) continue;
    const tired = team.reduce((sum,q)=>sum+q.stamina,0)/Math.max(1,team.length) < 0.67;
    const chasing = diff < 0 && (minute >= 55 || diff < -1);
    const protecting = diff > 0 && minute >= s.p.aiProtectMinute;
    const urgent = minute >= 77 || diff < -1;
    const outplayed = theirs.xg > mine.xg + 0.6 || theirs.shots >= mine.shots + 6;
    const opponent = s.tactics[other];
    const bypass = opponent.pressing >= 0.72 || opponent.line >= 0.72;
    const wide = opponent.progChannel > 0.7 || opponent.width >= 0.78;
    const central = opponent.progChannel < 0.3 && opponent.width < 0.42;
    const plan = chasing ? (urgent ? '全力追分' : '增加进攻') : protecting ? '领先控节奏' :
      shortage ? '少打一人，收紧中路' : outplayed ? '减轻防线压力' : '保持均衡';
    const state = [plan,shortage,tired,bypass,wide,central].join('/');
    if (!emergency && c.plan === state) continue;
    c.plan = state;
    const base = c.base;
    const mood = chasing ? (urgent ? 2 : 1) : protecting ? -1 : shortage ? -1 : outplayed ? -0.5 : base.mentality;
    const reason = [plan, bypass ? '绕开高压' : '', wide ? '应对边路进攻' : central ? '应对中路进攻' : '', tired ? '节省体能' : ''].filter(Boolean).join(' · ');
    const patch = {
      mentality: shortage && chasing && !urgent ? 0 : mood,
      tempo: chasing ? 0.73 : protecting ? 0.31 : base.tempo,
      pressing: (chasing ? 0.74 : protecting || shortage ? 0.39 : base.pressing) - (tired ? 0.13 : 0),
      directness: bypass ? 0.77 : chasing ? 0.64 : protecting ? 0.32 : base.directness,
      width: wide ? 0.65 : shortage ? 0.36 : base.width,
      // 对窄路进攻只轻微赶边，宽路进攻优先匹配防守宽度。
      pressingTrap: central ? 0.45 : base.pressingTrap,
      line: shortage ? 0.32 : chasing ? 0.65 : outplayed || protecting ? 0.39 : base.line,
      attackTransition: bypass || chasing ? 0.82 : protecting ? 0.33 : base.attackTransition,
      defTransition: shortage || tired ? 0.24 : chasing ? 0.74 : base.defTransition,
    };
    const intensity = chasing ? s.p.aiChaseK : protecting ? s.p.aiLeadK : 1;
    if (intensity !== 1) {
      for (const key of ['mentality','tempo','pressing','directness','line','attackTransition','defTransition'] as const) {
        if (shortage && (key === 'line' || key === 'defTransition')) continue;
        if (tired && key === 'defTransition') continue;
        if (bypass && (key === 'directness' || key === 'attackTransition')) continue;
        patch[key] = base[key] + (patch[key] - base[key]) * intensity;
      }
    }
    if (patch.mentality !== s.tactics[side].mentality) s.aiMentalityShifted[side] = true;
    setTactics(s,side,patch,reason);
    if (team.length === 11 && chasing && urgent && !s.aiFormationShifted[side]) {
      const shape = s.formation[side] === '4-3-3' ? '3-5-2' : '4-3-3';
      if (setFormation(s,side,shape)) s.aiFormationShifted[side] = true;
    }
    c.nextChange = s.t + 6 * 60;
  }
}
