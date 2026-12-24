import { createMatch, demoTeams, RNG, runToEnd } from '../src/engine/engine';

const s=createMatch(demoTeams(new RNG(9201)),9202);
runToEnd(s);
const points=s.timeline;
const monotonic=points.every((p,i)=>i===0||points[i-1].minute<=p.minute);
const start=points[0]?.minute===0;
const halftime=points.some(p=>p.minute===45);
const fulltime=(points.at(-1)?.minute ?? -1)>=90;
const final=points.at(-1);
const agrees=!!final&&final.score[0]===s.stats[0].goals&&final.score[1]===s.stats[1].goals&&
  final.xg[0]===s.stats[0].xg&&final.xg[1]===s.stats[1].xg&&
  final.shots[0]===s.stats[0].shots&&final.shots[1]===s.stats[1].shots&&
  final.possessionTicks[0]===s.possTicks[0]&&final.possessionTicks[1]===s.possTicks[1];
for(const [label,pass] of [
  ['从 0 分钟开始',start],['分钟顺序单调',monotonic],['包含半场节点',halftime],
  ['包含终场节点',fulltime],['终场统计与比赛状态一致',agrees],
] as const) console.log(`${pass?'PASS':'FAIL'} ${label}`);
console.log(`timeline ${points.length} 点 · ${points[0]?.minute}′–${final?.minute}′ · 终场 ${s.stats[0].goals}:${s.stats[1].goals}`);
if(!start||!monotonic||!halftime||!fulltime||!agrees)process.exit(1);
