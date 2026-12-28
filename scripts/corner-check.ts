/**
 * 角球摆位自检：统计角球开出前后，进攻方 / 防守方各自在禁区内的人数。
 * 用法：npx tsx scripts/corner-check.ts [场数=20]
 */
import { advance, createMatch, DEFAULT_PARAMS, demoTeams, RNG, startMatch } from '../src/engine/engine';
import { PITCH_L, TICK } from '../src/engine/consts';
import { attackX, inBox, opp } from '../src/engine/geom';
import type { MatchState, Side } from '../src/engine/types';

const N = Number(process.argv[2] ?? 20);

function inBoxCount(s: MatchState, side: Side, gx: number): number {
  return s.players.filter((p) => p.side === side && p.onPitch && p.role !== 'GK' && inBox(p.x, p.y, gx)).length;
}

let corners = 0;
let minAtt = 99;
let maxAtt = 0;
let attAward = 0;
let defAward = 0;
let attKick = 0;
let defKick = 0;
let defWrong = 0;

/** 防守方（不含门将）站在「另一个」禁区里的人 */
function defInWrongBox(s: MatchState, attSide: Side): number {
  const other = attackX(s, attSide) === 0 ? PITCH_L : 0;
  return inBoxCount(s, opp(attSide), other);
}
for (let i = 0; i < N; i++) {
  const rng = new RNG(1 + i);
  const s = createMatch(demoTeams(rng), 7 + i, DEFAULT_PARAMS, (i % 2) as Side);
  startMatch(s);
  let pending: Side | null = null;
  for (let k = 0; k < 200000 && !s.done; k++) {
    advance(s, TICK);
    if (s.restart?.type === 'corner') {
      if (pending === null) {
        corners++;
        const gx = attackX(s, s.restart.side);
        const a = inBoxCount(s, s.restart.side, gx);
        const d = inBoxCount(s, opp(s.restart.side), gx);
        attAward += a;
        defAward += d;
        defWrong += defInWrongBox(s, s.restart.side);
        minAtt = Math.min(minAtt, a);
        maxAtt = Math.max(maxAtt, a);
      }
      pending = s.restart.side;
    } else if (pending !== null) {
      const gx = attackX(s, pending);
      attKick += inBoxCount(s, pending, gx);
      defKick += inBoxCount(s, opp(pending), gx);
      pending = null;
    }
  }
}

if (!corners) {
  console.error('没有出现角球（角球机制未触发）');
  process.exitCode = 1;
} else {
  console.log(`角球 ${corners} 次`);
  console.log(`开角球前禁区人数：进攻 ${(attAward / corners).toFixed(2)}（${minAtt}~${maxAtt}） / 防守 ${(defAward / corners).toFixed(2)}`);
  console.log(`防守方站在错误禁区的人数：${(defWrong / corners).toFixed(2)}`);
  console.log(`球开出时禁区人数：进攻 ${(attKick / corners).toFixed(2)} / 防守 ${(defKick / corners).toFixed(2)}`);
  const failures: string[] = [];
  if (minAtt < 1) failures.push(`进攻方开角球前禁区内至少应有人接应（最少 ${minAtt}）`);
  if (defWrong > 0) failures.push(`有防守方球员站在错误禁区（平均 ${(defWrong / corners).toFixed(2)}）`);
  if (maxAtt > 9 || defAward / corners > 10) failures.push(`禁区内人数异常（进攻最多 ${maxAtt}，防守均值 ${(defAward / corners).toFixed(2)}）`);
  if (failures.length) {
    console.error('角球站位检查失败：\n' + failures.join('\n'));
    process.exitCode = 1;
  }
}
