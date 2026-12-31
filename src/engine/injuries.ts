import { emit } from './events';
import { substitute } from './substitute';
import type { MatchState, Player } from './types';

import { replacementFit } from './roleFit';

function autoReplace(s: MatchState, victim: Player): boolean {
  if (s.subsUsed[victim.side] >= s.maxSubs) return false;
  const gk = victim.role === 'GK';
  const pool = s.players.filter(
    (q) =>
      q.side === victim.side &&
      !q.onPitch &&
      !q.sentOff &&
      !q.played &&
      q.injury !== 'out' &&
      (q.role === 'GK') === gk,
  );
  if (!pool.length) return false;
  const choices = pool.sort((a,b) => replacementFit(b,victim) - replacementFit(a,victim) || a.number-b.number);
  return substitute(s, victim.id, choices[0].id, '伤退');
}

/**
 * 犯规后的伤病判定：轻伤继续、重伤无法坚持。
 * 目前只在犯规动作里触发，避免在活球时改变阵容造成状态复杂。
 */
export function maybeInjure(s: MatchState, fouled: Player, fouler: Player, behind: boolean): boolean {
  const p = s.p;
  const rng = s.rng;
  if (!fouled.onPitch && !fouler.onPitch) return false;
  const rate = p.injuryRate * (behind ? 1.3 : 1);
  if (!rng.chance(rate)) return false;

  let victim = fouled;
  if (fouler.onPitch && !fouler.sentOff && rng.chance(0.18)) victim = fouler;
  if (!victim.onPitch || victim.injury === 'out') return false;

  const severe = rng.chance(p.injurySevereRate);
  victim.stamina = Math.max(0.08, victim.stamina - (severe ? 0.25 : 0.14));

  if (!severe) {
    victim.injury = 'knock';
    victim.knockUntil = s.t + rng.range(120, 300);
    emit(s, 'injury', victim.side, victim.id, `${victim.name} 受伤，简单处理后继续比赛`, victim.x, victim.y);
    return false;
  }

  emit(s, 'injury', victim.side, victim.id, `${victim.name} 受伤无法坚持，被迫离场`, victim.x, victim.y);
  victim.injury = 'out';
  const aiHandlesSubs = s.aiSides[victim.side] && s.aiSubs[victim.side];
  const replaced = aiHandlesSubs && autoReplace(s, victim);
  if (!replaced) {
    // 名额用完或没有可用的同位置替补：少打一人
    victim.onPitch = false;
    if (!aiHandlesSubs && s.subsUsed[victim.side] < s.maxSubs) victim.needsReplacement = true;
    if (s.ball.owner === victim.id) {
      s.ball.owner = -1;
      s.ball.mode = 'loose';
      s.ball.vx = 0;
      s.ball.vy = 0;
    }
  }
  return true;
}
