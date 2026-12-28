/** 同一阵容、种子，分开比较落点距离与接球基础概率。 */
import { writeFileSync } from 'node:fs';
import { DEFAULT_PARAMS, startMatch, runToEnd } from '../src/engine/engine';
import { DBG, resetDbg } from '../src/engine/debug';
import { fixture, realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';
import { compareRows } from './lib/study';

const [count='100',mode='demo',seed='2026',output='-',...choices]=process.argv.slice(2);
const n=+count;
if(n<20||n%4||!Number.isInteger(n)||!['demo','real'].includes(mode)||!Number.isSafeInteger(+seed))throw Error('无效场次、球队或种子');
const teams=mode==='real'&&process.env.FM_SHARD!==undefined?realTeams(null):null;
if(mode==='real'&&process.env.FM_SHARD!==undefined&&!teams?.length)throw Error('缺少真实阵容');
const ks=[0,...(choices.length?choices.map(Number):[.05,.1])];
if(!ks.every(k=>k>=0&&k<=.5))throw Error('落点优势参数越界');
function play(i:number,k:number){
  const s=fixture(i,+seed,teams,{...DEFAULT_PARAMS,arrivalDistanceK:k});
  resetDbg();startMatch(s);runToEnd(s);
  if(!s.done)throw Error('未完赛 '+i);
  const [h,a]=s.stats;
  const passes=h.passes+a.passes;
  const lanes=h.interceptions+a.interceptions;
  const duels=h.receptionDuelsWon+a.receptionDuelsWon;
  const recoveries=h.recoveries+a.recoveries;
  const directWins=lanes+duels+recoveries;
  return {passes,lanes,duels,recoveries,directWins,passLossesPer100:directWins*100/passes,
    switches:s.chains[0]+s.chains[1],loose:DBG.arriveLoose,accuracy:(h.passesOk+a.passesOk)/passes,
    shots:h.shots+a.shots,onTarget:h.onTarget+a.onTarget,goals:h.goals+a.goals,xg:h.xg+a.xg,
    offsides:h.offsides+a.offsides,draws:Number(h.goals===a.goals),corners:h.corners+a.corners,fouls:h.fouls+a.fouls};
}
const rows=await parallel(import.meta.url,n,i=>ks.map(k=>play(i,k)));
if(rows){
  const data=ks.slice(1).map((k,j)=>({k,metrics:compareRows(rows.map(r=>r[0]),rows.map(r=>r[j+1]),2)}));
  if(output!=='-')writeFileSync(output,JSON.stringify({n,mode,seed:+seed,base:0,params:DEFAULT_PARAMS,data},null,2)+'\n');
  for(const entry of data)console.log(entry.k,Object.fromEntries(Object.entries(entry.metrics).map(([k,v])=>[k,[v.base,v.trial]])));
}
