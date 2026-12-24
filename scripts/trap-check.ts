/** Paired check of defensive pressing traps against wide and central attacks. */
import { writeFileSync } from 'node:fs';
import { createMatch, DEFAULT_PARAMS, demoTeams, runToEnd, RNG, setTactics, startMatch } from '../src/engine/engine';
import { realTeams } from './lib/fixtures';
import { parallel } from './lib/parallel';

const [rawN='120',mode='demo',rawSeed='2026',output,rawWideTrap='0.5',rawCentralTrap='0.45',rawWideDefWidth='0.65',rawCentralDefWidth='0.5']=process.argv.slice(2);
const n=Number(rawN),seed=Number(rawSeed);
const wideTrap=Number(rawWideTrap),centralTrap=Number(rawCentralTrap);
const wideDefWidth=Number(rawWideDefWidth),centralDefWidth=Number(rawCentralDefWidth);
if(!Number.isInteger(n)||n<60)throw Error('至少测试 60 个配对');
if(mode!=='demo'&&mode!=='real')throw Error('mode 必须为 demo 或 real');
if(![wideTrap,centralTrap,wideDefWidth,centralDefWidth].every(v=>Number.isFinite(v)&&v>=0&&v<=1))throw Error('战术参数必须在 0 到 1 之间');
const teams=mode==='demo'?demoTeams(new RNG(5512026)):realTeams(null);
if(!teams||teams.length<2)throw Error('测试阵容不可用');
const pair:[typeof teams[number],typeof teams[number]]=[teams[0],teams[1]];

type Metrics={widePasses:number;widePassShare:number;passes:number;passesOk:number;passAccuracy:number;opponentPossession:number;interceptions:number;
  shots:number;onTarget:number;xg:number;goals:number;corners:number;tackles:number;fouls:number;};
function run(i:number,attack:'wide'|'central',trap:number,defWidth:number):Metrics {
  const s=createMatch(pair,seed*7919+i,{...DEFAULT_PARAMS},(Math.floor(i/2)%2) as 0|1);
  s.aiSides=[false,false];
  setTactics(s,0,{pressingTrap:trap,width:defWidth},'逼抢陷阱和防守宽度实验');
  setTactics(s,1,attack==='wide'?{progChannel:0.85,width:0.5}:{progChannel:0.15,width:0.35},'固定进攻通道');
  startMatch(s);runToEnd(s);
  if(!s.done)throw Error('未完场 '+i);
  const d=s.stats[1],def=s.stats[0];
  const possessionTicks=s.possTicks[0]+s.possTicks[1];
  return {widePasses:d.widePasses,widePassShare:d.widePasses/Math.max(1,d.passes),passes:d.passes,passesOk:d.passesOk,
    passAccuracy:d.passesOk/Math.max(1,d.passes),opponentPossession:possessionTicks?s.possTicks[1]/possessionTicks:0.5,
    interceptions:def.interceptions,shots:d.shots,onTarget:d.onTarget,xg:d.xg,
    goals:d.goals,corners:d.corners,tackles:def.tackles,fouls:def.fouls};
}
type PairRow={base:Metrics;target:Metrics};
const rows=await parallel(import.meta.url,n,i=>({
  wide:{base:run(i,'wide',0.5,0.5),target:run(i,'wide',wideTrap,wideDefWidth)},
  central:{base:run(i,'central',0.5,0.5),target:run(i,'central',centralTrap,centralDefWidth)},
}));
if(!rows)process.exit(0);
const results=rows!;
function mean(xs:number[]){return xs.reduce((a,b)=>a+b,0)/xs.length;}
function compare(values:PairRow[],key:keyof Metrics){
  const deltas=values.map(r=>r.target[key]-r.base[key]);
  const delta=mean(deltas),sd=Math.sqrt(deltas.reduce((sum,v)=>sum+(v-delta)**2,0)/Math.max(1,deltas.length-1));
  const half=1.96*sd/Math.sqrt(deltas.length);
  return {baseline:+mean(values.map(r=>r.base[key])).toFixed(3),target:+mean(values.map(r=>r.target[key])).toFixed(3),
    delta:+delta.toFixed(3),ci95:[+(delta-half).toFixed(3),+(delta+half).toFixed(3)]};
}
const report={pairs:n,mode,seed,teams:pair.map(t=>t.name),opponentAI:false,pairedByIndex:true,
  wideAttack:{progChannel:0.85,trap:{baseline:0.5,candidate:wideTrap},defensiveWidth:{baseline:0.5,candidate:wideDefWidth},metrics:Object.fromEntries((Object.keys(results[0].wide.base) as (keyof Metrics)[]).map(k=>[k,compare(results.map(r=>r.wide),k)]))},
  centralAttack:{progChannel:0.15,trap:{baseline:0.5,candidate:centralTrap},defensiveWidth:{baseline:0.5,candidate:centralDefWidth},metrics:Object.fromEntries((Object.keys(results[0].central.base) as (keyof Metrics)[]).map(k=>[k,compare(results.map(r=>r.central),k)]))}};
const json=JSON.stringify(report,null,2)+'\n';console.log(json);if(output)writeFileSync(output,json);
