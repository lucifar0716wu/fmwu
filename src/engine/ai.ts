import { emit } from './events';
import { substitute } from './substitute';
import { setFormation, FORMATION_NAMES } from './squad';
import type { MatchState, Player, Side } from './types';

/** 能力排序：同位置、综合属性更高者优先（与伤退换人一致） */
export function playerValue(q: Player): number {
  const a = q.attr;
  return a.pace + a.passing + a.finishing + a.dribbling + a.defending + a.stamina + a.strength;
}

/** AI 换人检查间隔（引擎秒）：约每 20 秒游戏时间评估一次 */
const CHECK_INTERVAL = 20;
/** 体能低于此阈值考虑换人 */
const STAMINA_THRESHOLD = 0.72;
/** 比赛进行到这个时钟后才开始体能换人（避免过早换） */
const EARLIEST_CLOCK = 55 * 60;

/**
 * 每 tick 调用的 AI 决策：只对标记为由 AI 控制的球队生效。
 * 玩家控制的球队（aiSides[side]===false）完全不干预。
 * 决策：体能换人 + 落后时变阵。所有动作走引擎既有 API，复用其全部约束检查。
 */
export function updateAI(s: MatchState): void {
  if (s.done) return;
  // 用 t 做节流，避免每 tick 都遍历
  if (Math.floor(s.t / CHECK_INTERVAL) === Math.floor((s.t - 0.1) / CHECK_INTERVAL)) return;
  for (const side of [0, 1] as Side[]) {
    if (!s.aiSides[side]) continue;
    maybeStaminaSub(s, side);
    maybeFormationShift(s, side);
  }
}

/** 体能换人：找到体能最低的首发，若有明显更好的替补且名额未满则换 */
function maybeStaminaSub(s: MatchState, side: Side): void {
  if (s.clock < EARLIEST_CLOCK) return;
  if (s.subsUsed[side] >= s.maxSubs) return;
  // 死球/死球恢复期换人更合理，避免在活球中打断
  if (s.phase === 'play') return;

  const onPitch = s.players.filter(
    (q) => q.side === side && q.onPitch && !q.sentOff && q.role !== 'GK',
  );
  if (!onPitch.length) return;
  const tired = onPitch.slice().sort((a, b) => a.stamina - b.stamina)[0];
  if (tired.stamina >= STAMINA_THRESHOLD) return;

  const pool = s.players.filter(
    (q) =>
      q.side === side &&
      !q.onPitch &&
      !q.sentOff &&
      !q.played &&
      q.injury !== 'out' &&
      q.role !== 'GK' &&
      q.stamina > tired.stamina + 0.15,
  );
  if (!pool.length) return;
  // 优先同角色组，其次综合属性最高
  const same = pool.filter((q) => q.roleGroup === tired.roleGroup);
  const choices = (same.length ? same : pool).slice().sort((a, b) => playerValue(b) - playerValue(a));
  if (substitute(s, tired.id, choices[0].id, '体能')) s.cut = true;
}

/** 落后时变阵：下半场60分钟后若落后2球以上，切到更进攻的阵型（一次性） */
function maybeFormationShift(s: MatchState, side: Side): void {
  if (s.clock < 60 * 60) return;
  if (s.aiFormationShifted[side]) return;
  const mine = s.stats[side].goals;
  const theirs = s.stats[1 - side].goals;
  if (mine >= theirs - 1) return; // 落后2球以上才变阵

  const aggressive: Record<string, string> = {
    '4-4-2': '4-3-3',
    '4-3-3': '4-2-4',
    '4-2-3-1': '4-3-3',
    '3-5-2': '4-3-3',
    '5-3-2': '4-3-3',
  };
  const cur = s.formation[side];
  const target = aggressive[cur] || '4-3-3';
  if (target === cur) return;
  // 数一下场上人数，确保目标阵型槽位兼容（setFormation 内部也会校验）
  const onCount = s.players.filter((q) => q.side === side && q.onPitch && !q.sentOff).length;
  const gkOn = s.players.some((q) => q.side === side && q.onPitch && q.role === 'GK');
  if (!gkOn || onCount !== 11) return;
  if (!FORMATION_NAMES.includes(target)) return;
  if (setFormation(s, side, target)) {
    s.aiFormationShifted[side] = true;
    emit(s, 'tactic', side, -1, `${s.teams[side].name} 变阵 ${target}（落后反扑）`, 0, 0, 0);
    s.cut = true;
  }
}
