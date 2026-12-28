/**
 * 射门行为回归：确保运动战射门不会退化成「带球贴到门线才射」。
 * 用与 sim.ts 相同的球队构建/随机配对/种子方式，统计射门距离分布与门将扑救。
 * 用法：npx tsx scripts/shooting-check.ts
 */
import { readFileSync } from 'node:fs';
import { createMatch, startMatch, runToEnd, RNG, DEFAULT_PARAMS } from '../src/engine/engine';
import { MemoryRadarSource } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';
import type { Team, Params } from '../src/engine/types';

const raw = JSON.parse(readFileSync('public/data/radar.json', 'utf8'));
const src = new MemoryRadarSource(raw.players, raw.source, raw.extras);
const names = src.teams();
const colors = ['#d6453d','#2f6fd6','#3fb950','#d29922','#8b5cf6','#f85149','#0ea5e9','#f97316','#14b8a6','#e11d48'];
const teams: Team[] = names.map((name, i) => {
  const profiles = src.byTeam(name);
  const extras: Record<string, ExtraAttr> = {};
  for (const p of profiles) { const e = extraFromSource(src, p.id); if (e) extras[p.id] = e; }
  return buildSquad(profiles, { name, short: `T${i}`, color: colors[i%colors.length], color2:'#ffffff', formation: i%2===0?'4-3-3':'4-4-2', extras }).team;
});

let fail = 0;
const ok = (c: boolean, m: string, d = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}${d ? ' — ' + d : ''}`); if (!c) fail++; };

const N = Number(process.argv[2] ?? 100);
if (!Number.isInteger(N) || N < 1) throw Error('请输入正整数场数');
const params = { ...DEFAULT_PARAMS } as Params;
const bins = [0,0,0,0,0];
let goals=0, shots=0, saves=0;
for (let i=0;i<N;i++) {
  const rng = new RNG(1*1000003+i);
  const h = teams[Math.floor(rng.next()*teams.length)];
  let aw = teams[Math.floor(rng.next()*teams.length)];
  if (aw===h) aw = teams[(teams.indexOf(h)+1)%teams.length];
  const s = createMatch([h, aw], 1*7919+i, params, (i%2) as 0|1);
  startMatch(s);
  runToEnd(s);
  goals += s.stats[0].goals + s.stats[1].goals;
  shots += s.stats[0].shots + s.stats[1].shots;
  saves += s.stats[0].saves + s.stats[1].saves;
  for (const e of s.events) {
    if (e.type !== 'shot') continue;
    const gx = (e.attackDir ?? (e.half === 2 ? s.dir[e.side] : -s.dir[e.side])) > 0 ? 105 : 0;
    const d = Math.hypot(gx - e.x, 34 - e.y);
    bins[d<6?0 : d<11?1 : d<16?2 : d<22?3 : 4]++;
  }
}
const g = goals/N/2, sh = shots/N/2, sv = saves/N/2;
const closePct = 100*bins[0]/Math.max(1,shots);
const midPct = 100*(bins[1]+bins[2])/Math.max(1,shots);

console.log(`进球/队=${g.toFixed(2)} 射门/队=${sh.toFixed(2)} 扑救/队=${sv.toFixed(2)}`);
console.log(`射门距离 <6m=${closePct.toFixed(0)}% 6-16m=${midPct.toFixed(0)}% 16m+=${(100*bins[3]/shots+100*bins[4]/shots).toFixed(0)}%`);
ok(sh >= 9, '运动战射门量充足', `射门/队=${sh.toFixed(2)}（原参数约5）`);
ok(g >= 0.9 && g <= 1.8, '进球率在合理区间', `进球/队=${g.toFixed(2)}`);
ok(closePct < 55, '射门不再集中在门线(<6m)', `<6m占比=${closePct.toFixed(0)}%`);
ok(midPct >= 35, '6-16m 成为主要射门区', `6-16m占比=${midPct.toFixed(0)}%`);
ok(sv >= 2.5, '门将有真实扑救', `扑救/队=${sv.toFixed(2)}`);

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
if (fail > 0) process.exit(1);
