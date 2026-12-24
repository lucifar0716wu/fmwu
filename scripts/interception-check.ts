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
  interceptions:number;passes:number;passesOk:number;goals:number;shots:number;xg:number;}
function play(i:number):Row {
  resetDbg();
  const s=fixture(i,seed,teams);
  startMatch(s);runToEnd(s);
  if(!s.done)throw Error('未完场 '+i);
  const laneCuts=DBG.laneCuts, laneCutRolls=DBG.laneCutRolls, laneContacts=DBG.laneContactFrames, laneRepeatFrames=DBG.laneRepeatFrames;
  const arrivalInterceptions=DBG.arriveIntercept;
  const [h,a]=s.stats;
  if(laneCutRolls+laneRepeatFrames!==laneContacts)throw Error(`飞行拦截计数失配 ${i}`);
  if(laneCuts>laneCutRolls||arrivalInterceptions>h.interceptions+a.interceptions)throw Error(`拦截分项超出总计 ${i}`);
  return {laneCuts,laneCutRolls,laneContacts,laneRepeatFrames,arrivalInterceptions,
    interceptions:h.interceptions+a.interceptions,passes:h.passes+a.passes,passesOk:h.passesOk+a.passesOk,
    goals:h.goals+a.goals,shots:h.shots+a.shots,xg:h.xg+a.xg};
}
const rows=await parallel(import.meta.url,n,play);
if(!rows)process.exit(0);
function mean(k:keyof Row){return rows!.reduce((sum,r)=>sum+r[k],0)/rows!.length;}
const report={matches:n,mode,seed,mean:Object.fromEntries((Object.keys(rows[0]) as (keyof Row)[]).map(k=>[k,+mean(k).toFixed(3)])),
  repeatsPerContact:+(mean('laneRepeatFrames')/Math.max(1,mean('laneContacts'))).toFixed(3),
  repeatShareOfContactFrames:+(100*mean('laneRepeatFrames')/Math.max(1,mean('laneContacts'))).toFixed(1),
  rollInvariant:mean('laneCutRolls')+mean('laneRepeatFrames')===mean('laneContacts'),
  laneCutsPer100Passes:+(100*mean('laneCuts')/Math.max(1,mean('passes'))).toFixed(2),
  accuracy:+(mean('passesOk')/Math.max(1,mean('passes'))).toFixed(3)};
const json=JSON.stringify(report,null,2)+'\n';console.log(json);if(output)writeFileSync(output,json);
