import { clamp, dist, inBox, matchupEdge, ownX } from './geom';
import { makeLoose, takeBall } from './ball';
import { DBG } from './debug';
import { foul } from './resolve';
import { activeTeamTalk } from './talks';
import type { MatchState } from './types';

/** 防守人贴身后抢断持球人 */
export function updateDuels(s: MatchState): void {
  const b = s.ball;
  if (b.mode !== 'held') return;
  const c = s.players[b.owner];
  const p = s.p;
  const rng = s.rng;
  // 门将在自家禁区内持球时不逼抢
  if (c.role === 'GK' && inBox(c.x, c.y, ownX(s, c.side))) return;
  const dirx = s.dir[c.side];
  for (const o of s.players) {
    if (o.role === 'GK' || o.side === c.side || !o.onPitch || s.t < o.stun || s.t < o.tackleReady) continue;
    const d = dist(o.x, o.y, c.x, c.y);
    if (d > p.tackleRange) continue;
    // 到位不等于下脚：大部分时间只是卡位
    // 下脚需要真实贴近，协防者先封路。抢断成功后原持球人有恢复时间。
    const press = o.isPresser ? 1 : o.isCover ? 0.7 : 0.5;
    const reach = clamp(1.5 - d / p.tackleRange, 0.5, 1.3);
    // 针对性抢断指令与半场训话修正：tackleHard 提高下脚意愿与成功率、同时增加犯规代价。
    // 只对当前盯防目标（或持球人本人被指派的指令）生效，避免协防者同时吃叠加上限。
    const inst = s.opposition[o.side][o.id];
    const hard = inst?.tackleHard && inst.targetId === c.id ? 1 : 0;
    const talk = activeTeamTalk(s, o.side);
    const talkTackle = talk ? talk.tackleTryMod : 1;
    const talkFoul = talk ? talk.foulMod : 1;
    const talkDuel = talk ? talk.duelMod : 0;
    if (!rng.chance(p.tackleTry * press * reach * (0.7 + 0.6 * s.tactics[o.side].pressing) * (hard ? 1.38 : 1) * talkTackle)) continue;
    s.stats[o.side].duelAttempts++;
    o.tackleReady = s.t + p.tackleCooldown * (o.traits?.includes('presser') ? 0.75 : 1);
    DBG.tackleAttempts++;
    const rel = (o.x - c.x) * dirx;
    const goalSide = rel > 0.2;
    const behind = rel < -0.3;
    // 先摇犯规（踢到人），再摇抢断成功与否
    const inArea = inBox(c.x, c.y, ownX(s, o.side));
    const pFoul = p.foulRate * (behind ? 1 + p.foulBehindBonus : 1) *
      (inArea ? p.penFoulRate : 1) * (o.st.yellows ? 0.72 : 1) * (hard ? 1.32 : 1) * talkFoul;
    if (rng.chance(pFoul)) {
      DBG.tackleFouls++;
      foul(s, o, c, behind);
      return;
    }
    let pWin =
      p.tackleBase +
      0.12 * o.roleMods.defend +
      0.05 * o.roleMods.press +
      (p.tackleSkill * p.skillGain * (o.attr.defending - c.attr.dribbling)) / 20 +
      matchupEdge(s, o.side, (o.attr.defending - c.attr.dribbling) / 2) * 0.03 +
      talkDuel + (hard ? 0.04 : 0) +
      0.012 * (o.attr.anticipation - 10) +
      (goalSide ? p.tackleFront : behind ? -p.tackleBehind : 0) +
      (inBox(o.x, o.y, ownX(s, o.side)) ? p.tackleBox : 0);
    pWin = clamp(pWin, 0.05, 0.85);
    if (rng.chance(pWin)) {
      DBG.tackleWins++;
      o.st.tackles++;
      s.stats[o.side].tackles++;
      c.stun = s.t + 1.1;
      c.tackleReady = s.t + 2.5;
      c.noBallUntil = s.t + 0.9;
      if (rng.chance(p.tackleClean)) {
        DBG.tackleClean++;
        takeBall(s, o.id);
      } else {
        b.lastTouchSide = o.side;
        b.lastTouchPlayer = o.id;
        makeLoose(s, rng.range(-4, 4), rng.range(-4, 4));
      }
      return;
    }
    DBG.tackleLost++;
    o.stun = s.t + 0.7;
    c.st.dribbles++;
  }
}
