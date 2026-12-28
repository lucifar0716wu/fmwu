import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import type { RadarProfile } from '../src/data/radar';
import { scaleTopSpeed, scaleDuelPct, toAttributes, type ExtraAttr } from '../src/data/sofascore';

const data: {players: RadarProfile[]; extras: Record<string, ExtraAttr>; built:string} = JSON.parse(readFileSync(process.env.RADAR_PATH??'public/data/radar.json','utf8'));
const summarize=(values:number[])=>{
  const list=values.slice().sort((a,b)=>a-b);
  return { n:list.length, mean:list.length?+(list.reduce((s,x)=>s+x,0)/list.length).toFixed(3):null,
    pct:[0,.1,.5,.9,1].map(q=>list[Math.round((list.length-1)*q)]??null),
    extreme:list.filter(x=>x===1||x===20).length };
};
function stats(players:RadarProfile[]){
  const attrs=players.map(p=>toAttributes(p,data.extras[p.id]));
  const observed=players.map(p=>data.extras[p.id]??{});
  const speed=observed.map(e=>e.topSpeed).filter((v):v is number=>Number.isFinite(v));
  const duel=observed.map(e=>e.duelWonPct).filter((v):v is number=>Number.isFinite(v));
  const sprint=observed.map(e=>e.sprintsPer90).filter((v):v is number=>Number.isFinite(v));
  for(const attr of attrs)for(const v of Object.values(attr))assert.ok(Number.isInteger(v)&&v>=1&&v<=20);
  return {n:players.length,speed:summarize(speed),duels:summarize(duel),sprints:summarize(sprint),
    rawSpeedScale:summarize(speed.map(scaleTopSpeed)),rawDuelScale:summarize(duel.map(scaleDuelPct)),
    pace:summarize(attrs.map(a=>a.pace)),strength:summarize(attrs.map(a=>a.strength)),workRate:summarize(attrs.map(a=>a.workRate))};
}
const sample=data.players.find(p=>p.pos==='M')!;
const noStats=toAttributes({...sample,apps:0});
assert.deepEqual(toAttributes({...sample,apps:0},{topSpeed:37,duelWonPct:100,sprintsPer90:40}),noStats);
assert.deepEqual(toAttributes({...sample,apps:10},{topSpeed:NaN,duelWonPct:Infinity,sprintsPer90:-1}),noStats);
const low=(apps:number)=>toAttributes({...sample,apps},{topSpeed:29,duelWonPct:10});
assert.ok(low(2).pace>low(16).pace && low(2).strength>low(16).strength);
const keeper=data.players.find(p=>p.pos==='G')!;
assert.deepEqual(toAttributes(keeper,{topSpeed:37,duelWonPct:100,sprintsPer90:40}),toAttributes(keeper));
const all=data.players.filter(p=>p.pos!=='G');
const by=(key:(p:RadarProfile)=>string)=>Object.fromEntries([...new Set(all.map(key))].sort().map(k=>[k,stats(all.filter(p=>key(p)===k))]));
const band=(p:RadarProfile)=>p.apps==null?'unknown':p.apps<6?'0-5':p.apps<12?'6-11':'12+';
const report={sourceBuilt:data.built,total:data.players.length,field:stats(all),byPosition:by(p=>p.pos),bySource:by(p=>p.source),bySample:by(band),byPositionSample:by(p=>p.pos+' '+band(p)),byLeague:by(p=>p.league??'none')};
for(const [group,m] of Object.entries(report.byPositionSample)) console.log(group,m.n,'speed',m.speed.n,m.speed.pct.join('/'),'duels',m.duels.n,m.duels.pct.join('/'),'extremes',m.pace.extreme,m.strength.extreme);
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n');
