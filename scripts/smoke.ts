import { createMatch, startMatch, runToEnd, demoTeams, RNG, DEFAULT_PARAMS, possession } from '../src/engine/engine';

const t0 = Date.now();
const rng = new RNG(20261215);
const s = createMatch(demoTeams(rng), 7, DEFAULT_PARAMS, 0);
startMatch(s);
runToEnd(s);
const ms = Date.now() - t0;
const [a, b] = s.stats;
console.log(`用时 ${ms}ms  ticks=${Math.round(s.t / 0.1)}  结束=${s.done}`);
console.log(`${s.teams[0].name} ${a.goals}:${b.goals} ${s.teams[1].name}  (xG ${a.xg.toFixed(2)} : ${b.xg.toFixed(2)})`);
console.log(`射门 ${a.shots}:${b.shots}  射正 ${a.onTarget}:${b.onTarget}  控球 ${(possession(s, 0) * 100).toFixed(0)}%`);
console.log(`传球 ${a.passes}(${a.passesOk}) : ${b.passes}(${b.passesOk})  角球 ${a.corners}:${b.corners}  犯规 ${a.fouls}:${b.fouls}  黄 ${a.yellows}:${b.yellows}  红 ${a.reds}:${b.reds}  越位 ${a.offsides}:${b.offsides}`);
console.log('事件数', s.events.length, ' 类型分布', JSON.stringify(s.events.reduce((m: Record<string, number>, e) => ((m[e.type] = (m[e.type] || 0) + 1), m), {})));
