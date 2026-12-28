/** 测量压迫选项是否使持球人和逼抢者脱离实际对抗，排除死球、飞行和门将手持球。 */
import { writeFileSync } from 'node:fs';
import { advance, setTactics, startMatch } from '../src/engine/engine';
import { TICK } from '../src/engine/consts';
import { fixture, realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';
import { compareRows, mean, round } from './lib/study';

const [count='60', mode='demo', seed='2026', out='-', values='0,0.3,0.45,0.65,0.7,1'] = process.argv.slice(2);
const n=+count, traps=[...new Set([0.5,...values.split(',').map(Number)])];
if(!Number.isInteger(n)||n<4||n%4||!['demo','real'].includes(mode)||!Number.isInteger(+seed)||
  !traps.every(x=>Number.isFinite(x)&&x>=0&&x<=1)) throw Error('无效的场次、阵容、种子或压迫档位');
const teams=mode==='real'&&process.env.FM_SHARD!==undefined?realTeams(null):null;
if(mode==='real'&&process.env.FM_SHARD!==undefined&&!teams?.length) throw Error('缺少真实阵容');
function play(i:number, trap:number) {
  const s=fixture(i,+seed,teams);
  s.aiSides=[false,false];
  // 每队都在同一对阵里防守一次。首开球在相邻两对之间轮换。
  setTactics(s,0,{pressingTrap:trap},'压迫角度');
  setTactics(s,1,{progChannel:0.85},'固定边路推进');
  startMatch(s);
  let owner=-1, held=0, maxHeld=0, stalled=0, exposed=0, inReach=0, long=0, quiet=0, maxQuiet=0;
  let loose=0, longestLoose=0, stillLoose=0, longestStill=0, blockedSeconds=0;
  for(let t=0;!s.done&&t<100000;t++){
    advance(s,TICK);
    const b=s.ball;
    const free=s.phase==='play' && b.mode==='loose';
    loose=free ? loose+1 : 0;
    stillLoose=free && b.z<0.1 && Math.hypot(b.vx,b.vy)<0.1 ? stillLoose+1 : 0;
    longestLoose=Math.max(longestLoose,loose);
    longestStill=Math.max(longestStill,stillLoose);
    if(stillLoose>50) blockedSeconds+=TICK;
    const c=s.phase==='play'&&b.mode==='held'&&s.possSide===1?s.players[b.owner]:null;
    if(!c||c.role==='GK') { owner=-1; held=0; quiet=0; continue; }
    if(c.id!==owner){owner=c.id; held=0; quiet=0;}
    held++; maxHeld=Math.max(maxHeld,held);
    if(held===200) long++;
    quiet=Math.hypot(c.vx,c.vy)<0.35 ? quiet+1 : 0;
    maxQuiet=Math.max(quiet,maxQuiet);
    if(quiet>30) stalled++;
    const d=s.players[s.presser];
    if(d && d.side!==c.side) {
      exposed++;
      if(Math.hypot(c.x-d.x,c.y-d.y)<=s.p.tackleRange) inReach++;
    }
  }
  if(!s.done)throw Error('未完场 '+i);
  const [d,a]=s.stats;
  return {possession:s.possTicks[1]/Math.max(1,s.possTicks[0]+s.possTicks[1]),maxHeld:maxHeld*TICK,
    maxQuiet:maxQuiet*TICK, stationarySeconds:stalled*TICK, holds20s:long, reachFraction:inReach/Math.max(1,exposed),
    longestLoose:longestLoose*TICK, longestStill:longestStill*TICK, blockedSeconds,
    duelAttempts:d.duelAttempts, passes:a.passes, shots:a.shots,xg:a.xg};
}
const rows=await parallel(import.meta.url,n,i=>traps.map(t=>play(i,t)));
if(rows){
  const report=traps.map((trap,j)=>{
    const samples=rows.map(r=>r[j]);
    const paired=compareRows(rows.map(r=>r[0]),samples,2);
    return {trap, means:Object.fromEntries(Object.entries(paired).map(([key,v])=>[key,v.trial])),
      worstHold:round(Math.max(...samples.map(x=>x.maxHeld))),over75:round(mean(samples.map(x=>+(x.possession>.75)))),paired};
  });
  if(out!=='-')writeFileSync(out,JSON.stringify({mode,seed:+seed,matchesPerCondition:n,report},null,2)+'\n');
  console.table(report.map(r=>({trap:r.trap,...r.means,worstHold:r.worstHold,over75:r.over75})));
  if(process.argv.includes('--assert')&&report.some(r=>Math.abs(r.paired.possession.delta)>.08||r.over75>.05||r.means.blockedSeconds>1))
    throw Error('压迫方向导致异常控球');
}
