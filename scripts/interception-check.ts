/** Measure ground-pass lane exposure and separate it from pass-arrival wins. */
import { writeFileSync } from 'node:fs';
import { DBG, resetDbg } from '../src/engine/debug';
import { startMatch, runToEnd } from '../src/engine/engine';
import { fixture, realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';

const [rawN='200', mode='demo', rawSeed='2026', output] = process.argv.slice(2);
const n=Number(rawN), seed=Number(rawSeed);
if(!Number.isInteger(n)||n<40)throw Error('至少模拟 40 场');
if(mode!=='real'&&mode!=='demo')throw Error('mode 必须为 real 或 demo');
const teams=mode==='real'?realTeams(null):null;
if(mode==='real'&&!teams?.length)throw Error('真实球队数据不可用');

type Row={laneCuts:number;laneCutRolls:number;laneContacts:number;laneRepeatFrames:number;arrivalInterceptions:number;
  interceptions:number;receptionDuelsWon:number;recoveries:number;passWins:number;passes:number;passesOk:number;goals:number;shots:number;xg:number;}
function play(i:number):Row {
  resetDbg();
  const s=fixture(i,seed,teams);
  startMatch(s);runToEnd(s);
  if(!s.done)throw Error('未完场 '+i);
  const laneCuts=DBG.laneCuts, laneCutRolls=DBG.laneCutRolls, laneContacts=DBG.laneContactFrames, laneRepeatFrames=DBG.laneRepeatFrames;
  const arrivalInterceptions=DBG.arriveIntercept;
  const [h,a]=s.stats;
  if(laneCutRolls+laneRepeatFrames!==laneContacts)throw Error(`飞行拦截计数失配 ${i}`);
  const receptionDuelsWon=h.receptionDuelsWon+a.receptionDuelsWon;
  const recoveries=h.recoveries+a.recoveries;
  const passWins=laneCuts+receptionDuelsWon+recoveries;
  if(laneCuts>laneCutRolls||laneCuts!==h.interceptions+a.interceptions||
      arrivalInterceptions!==receptionDuelsWon+recoveries) throw Error('拦截来源不守恒 '+i);
  for(const side of [0,1] as const) {
    const t=s.stats[side], other=s.stats[1-side];
    if(t.interceptions+t.receptionDuelsWon+t.recoveries>other.passes-other.passesOk)
      throw Error('接管的传球超过对方失败传球数 '+i);
    for(const [event,field] of [['interception','interceptions'],['receptionDuel','receptionDuelsWon'],['recovery','recoveries']] as const){
      const events=s.events.filter(e=>e.side===side&&e.type===event);
      if(t[field]!==events.length||events.some(e=>s.players[e.second]?.side!==1-side))
        throw Error('防守数据与事件不一致 '+field+' '+i);
      for(const p of s.players.filter(p=>p.side===side)){
        if(p.st[field]!==events.filter(e=>e.player===p.id).length) throw Error('个人统计不一致 '+p.id);
      }
    }
  }
  return {laneCuts,laneCutRolls,laneContacts,laneRepeatFrames,arrivalInterceptions,receptionDuelsWon,recoveries,passWins,
    interceptions:h.interceptions+a.interceptions,passes:h.passes+a.passes,passesOk:h.passesOk+a.passesOk,
    goals:h.goals+a.goals,shots:h.shots+a.shots,xg:h.xg+a.xg};
}
const rows=await parallel(import.meta.url,n,play);
if(!rows)process.exit(0);
function mean(k:keyof Row){return rows!.reduce((sum,r)=>sum+r[k],0)/rows!.length;}
const report={matches:n,mode,seed,mean:Object.fromEntries((Object.keys(rows[0]) as (keyof Row)[]).map(k=>[k,+mean(k).toFixed(3)])),
  repeatsPerContact:+(mean('laneRepeatFrames')/Math.max(1,mean('laneContacts'))).toFixed(3),
  repeatShareOfContactFrames:+(100*mean('laneRepeatFrames')/Math.max(1,mean('laneContacts'))).toFixed(1),
  totalsInvariant:true,
  rollInvariant:rows.every(r=>r.laneCutRolls+r.laneRepeatFrames===r.laneContacts),
  laneCutsPer100Passes:+(100*mean('laneCuts')/Math.max(1,mean('passes'))).toFixed(2),
  accuracy:+(mean('passesOk')/Math.max(1,mean('passes'))).toFixed(3)};
const json=JSON.stringify(report,null,2)+'\n';console.log(json);if(output)writeFileSync(output,json);
