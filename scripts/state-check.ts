/** 按比分状态累计实际暴露时间。追平率以每次形成一球领先为分母，终场未追平也计入。 */
import { writeFileSync } from 'node:fs';
import { advance, DEFAULT_PARAMS, startMatch } from '../src/engine/engine';
import { TICK } from '../src/engine/consts';
import type { Params } from '../src/engine/types';
import { fixture, realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';
import { compareRows, mean, round } from './lib/study';

const [count='120', mode='real', seed='2026', out='-', ...variants] = process.argv.slice(2);
const n = Number(count);
if (!['demo','real'].includes(mode) || !Number.isSafeInteger(+seed) || !Number.isInteger(n) || n < 4 || n % 4)
  throw Error('state-check 场数(4的倍数) demo|real 种子 文件 [参数=数值 ...]');
const teams = mode === 'real' && process.env.FM_SHARD !== undefined ? realTeams(null) : null;
if (mode === 'real' && process.env.FM_SHARD !== undefined && !teams?.length) throw Error('缺少真实阵容');
const configs: [string,Params][] = [['default', {...DEFAULT_PARAMS}]];
for (const variant of variants) {
  const [key, value, other] = variant.split('=');
  if (other || !value || typeof DEFAULT_PARAMS[key as keyof Params] !== 'number' || !Number.isFinite(+value))
    throw Error('单变量格式错误 ' + variant);
  configs.push([variant, {...DEFAULT_PARAMS, [key]: +value}]);
}
const phases = ['before55','55to76','77plus'];
const labels = ['trailing','level','leading'];
function empty() { return { ticks:0, shots:0, xg:0, goals:0, live:0, own:0, entries:0, equalised:0 }; }
function play(i:number, p:Params) {
  const s = fixture(i, +seed, teams, p);
  const bins = Array.from({length:9}, empty);
  const [h,a] = s.stats;
  startMatch(s);
  let entry = -1, entries = 0, equalised = 0;
  for (let tick=0; !s.done && tick<100000; tick++) {
    if (s.phase === 'half') { advance(s,TICK); continue; }
    const phase = s.half===1 || s.clock<55*60 ? 0 : s.clock<77*60 ? 1 : 2;
    const diff = h.goals-a.goals;
    const index = phase*3+1;
    const left = bins[index+Math.sign(diff)], right = bins[index-Math.sign(diff)];
    const hs=h.shots, as=a.shots, hx=h.xg, ax=a.xg, hg=h.goals, ag=a.goals;
    left.ticks++; right.ticks++;
    if (s.phase === 'play') {
      left.live++; right.live++;
      (s.possSide===0 ? left:right).own++;
    }
    advance(s,TICK);
    left.shots+=h.shots-hs; left.xg+=h.xg-hx; left.goals+=h.goals-hg;
    right.shots+=a.shots-as; right.xg+=a.xg-ax; right.goals+=a.goals-ag;
    if (hg!==h.goals || ag!==a.goals) {
      if (entry>=0 && h.goals===a.goals) { bins[entry].equalised++; equalised++; }
      entry=Math.abs(h.goals-a.goals)===1 ? index-1 : -1;
      if (entry>=0) { bins[entry].entries++; entries++; }
    }
  }
  if (!s.done || bins.reduce((v,b)=>v+b.goals,0)!==h.goals+a.goals ||
      bins.reduce((v,b)=>v+b.shots,0)!==h.shots+a.shots ||
      Math.abs(bins.reduce((v,b)=>v+b.xg,0)-h.xg-a.xg)>1e-6) throw Error('比分分段错位 '+i);
  return {bins, totals:{ goals:h.goals+a.goals, shots:h.shots+a.shots, xg:h.xg+a.xg, draws:+(h.goals===a.goals),
    goalMargin:Math.abs(h.goals-a.goals), scoreProduct:h.goals*a.goals, home:h.goals,away:a.goals,
    entries, equalised, lateShots:bins.slice(6).reduce((v,b)=>v+b.shots,0) }};
}
const rows = await parallel(import.meta.url,n,i=>configs.map(([,p])=>play(i,p)));
if(rows) {
  const data = Object.fromEntries(configs.map(([key],j)=>{
    const totals=rows.map(r=>r[j].totals);
    const base=rows.map(r=>r[0].totals);
    const bins=Array.from({length:9},(_,idx)=>{
      const b=empty();
      for(const r of rows) for(const k of Object.keys(b) as (keyof typeof b)[]) b[k]+=r[j].bins[idx][k];
      const rate=(x:number)=>b.ticks ? round(5400*x/(b.ticks*TICK)) : null;
      return { phase:phases[Math.floor(idx/3)], state:labels[idx%3], teamMinutes:round(b.ticks*TICK/60),
        possession:b.live?round(b.own/b.live):null, goals90:rate(b.goals), shots90:rate(b.shots), xg90:rate(b.xg),
        ...(idx%3===0 ? {entries:b.entries,equalised:b.equalised, nextGoalEqualiser:b.entries?round(b.equalised/b.entries):null} : {}) };
    });
    const avg=(k:keyof typeof totals[number])=>mean(totals.map(r=>r[k]));
    const covariance=avg('scoreProduct')-avg('home')*avg('away');
    const variance=(k:'home'|'away')=>mean(totals.map(r=>r[k]**2))-avg(k)**2;
    return [key,{mean:Object.fromEntries(Object.keys(totals[0]).map(k=>[k,round(avg(k as keyof typeof totals[number]))])),
      correlation:round(covariance/Math.sqrt(Math.max(1e-12,variance('home')*variance('away')))),
      nextGoalEqualiser:avg('entries')?round(avg('equalised')/avg('entries')):null,
      ...(j?{paired:compareRows(base,totals,2)}:{}),bins}];
  }));
  const report={mode,seed:+seed,matchesPerCondition:n,clusters:n/2,defaults:DEFAULT_PARAMS,data};
  if(out!=='-') writeFileSync(out,JSON.stringify(report,null,2)+'\n');
  for(const [k,v] of Object.entries(data)) console.log(k,JSON.stringify(v.mean),v.correlation,v.nextGoalEqualiser);
  if(out==='-') console.log(JSON.stringify(report,null,2));
}
