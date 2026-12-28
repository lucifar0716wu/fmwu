/**
 * 验证第一档新增战术开关确实影响引擎行为。
 * 方法：同一批球队、同一种子，每对只切换一项指令，比较两端档位，
 * 比较关键统计指标是否有差异。
 * 用法：npx tsx scripts/tactics-options-check.ts
 */
import { parallel } from './lib/parallel';
import { readFileSync } from 'node:fs';
import { createMatch, runToEnd, startMatch, DEFAULT_PARAMS, DEFAULT_TACTICS } from '../src/engine/engine';
import { tacMods } from '../src/engine/tactics';
import { DBG, resetDbg } from '../src/engine/debug';
import { launchPass } from '../src/engine/actions';
import { MemoryRadarSource } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';
import { RNG } from '../src/engine/rng';
import type { MatchState, Tactics, Team } from '../src/engine/types';

let fail = 0;
const ok = (cond: boolean, msg: string, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${msg}${detail ? ' — ' + detail : ''}`);
  if (!cond) fail++;
};

const data = JSON.parse(readFileSync('public/data/radar.json', 'utf8')) as {
  source: string; players: any[]; extras: Record<string, Record<string, number>>;
};
const source = new MemoryRadarSource(data.players, data.source, data.extras);
function mkTeams(): Team[] {
  const names = source.teams().slice(0, 12);
  const colors = ['#d6453d', '#2f6fd6', '#3fb950', '#d29922', '#8b5cf6', '#0ea5e9'];
  return names.map((name, i) => {
    const profiles = source.byTeam(name);
    const extras: Record<string, ExtraAttr> = {};
    for (const p of profiles) { const e = extraFromSource(source, p.id); if (e) extras[p.id] = e; }
    return buildSquad(profiles, { name, short: `T${i}`, color: colors[i % colors.length], color2: '#fff', formation: i % 2 ? '4-3-3' : '4-4-2', extras }).team;
  });
}
const teams = mkTeams();

type Metric = (s: MatchState) => number;
function trial(k:number,seed:number,tac:Partial<Tactics>) {
  resetDbg();
  const s=createMatch([teams[(k*2)%teams.length],teams[(k*2+1)%teams.length]],seed+k,{...DEFAULT_PARAMS});
  s.tactics[0]={...DEFAULT_TACTICS,...tac};
  s.tactics[1]={...DEFAULT_TACTICS,...tac};
  s.aiSides=[false,false];
  startMatch(s);
  runToEnd(s);
  if(!s.done)throw Error('未完场 '+k);
  return s;
}

const longShots = (s: MatchState) => s.events.filter(e => e.type === 'shot' && e.shotKind==='open' &&
  Math.hypot((e.attackDir===1?105:0)-e.x,34-e.y)>17).length;
const highPress = (s:MatchState) => s.stats[0].highPressTicks + s.stats[1].highPressTicks;
const wide = (s:MatchState) => s.stats[0].widePasses + s.stats[1].widePasses;
const backShare = (s: MatchState) =>
  (s.stats[0].backPasses+s.stats[1].backPasses) / Math.max(1,s.stats[0].passes+s.stats[1].passes);
const cases: { name:string;field:keyof Tactics;metric:Metric }[] = [
  {name:'鼓励远射增加 17 米外运动战射门',field:'longShots',metric:longShots},
  {name:'就地反抢增加前场逼抢步数',field:'defTransition',metric:highPress},
  {name:'耐心渗透增加回传占比',field:'patience',metric:backShare},
  {name:'走边路增加边路传球',field:'progChannel',metric:wide},
  {name:'盘带倾向影响盘带决策',field:'dribbleStyle',metric:()=>DBG.decideDribbles},
  {name:'进攻转换控制反击窗口开关',field:'attackTransition',metric:s=>s.stats[0].counterWindows},
];

// 一对取相同球队和随机种子。子进程独立重置统计，父进程按种子顺序归并。
const count=24;
const trials=await parallel(import.meta.url,count*cases.length+8,index=>{
  const k=index%count, item=cases[Math.floor(index/count)];
  if(!item){
    const fingerprint=()=>{
      const s=trial(k,2000,{});
      return JSON.stringify([s.stats,s.events,s.possTicks]);
    };
    return {low:0,high:0,same:fingerprint()===fingerprint()};
  }
  const measure=(value:number)=>item.metric(trial(k,1000,{[item.field]:value}));
  return {low:measure(0),high:measure(1),same:true};
});
if(!trials)process.exit(0);
cases.forEach((c,i)=>{
  const rows=trials.slice(i*count,(i+1)*count);
  const mean=(key:'low'|'high')=>rows.reduce((s,row)=>s+row[key],0)/rows.length;
  const lo=mean('low'),hi=mean('high');
  ok(hi>lo&&(c.field!=='attackTransition'||lo===0),c.name,
    `低档=${lo.toFixed(4)} 高档=${hi.toFixed(4)}`);
});
ok(trials.slice(-8).every(t=>t.same),'相同种子比赛统计与逐条事件完全一致');

// 中性值精确断言：0.5 均衡时，所有派生倍率必须等于「未启用战术」的基准值
{
  const s = createMatch([teams[0], teams[1]], 1, { ...DEFAULT_PARAMS });
  const tm = tacMods(s, 0);
  const p = s.p;
  ok(Math.abs(tm.counterDurK - 1) < 1e-9, '均衡档 counterDurK = 1', String(tm.counterDurK));
  ok(Math.abs(tm.counterRunK - 1) < 1e-9, '均衡档 counterRunK = 1', String(tm.counterRunK));
  ok(Math.abs(tm.counterProgK - 1) < 1e-9, '均衡档 counterProgK = 1', String(tm.counterProgK));
  ok(Math.abs(tm.counterThinkK - 1) < 1e-9, '均衡档 counterThinkK = 1', String(tm.counterThinkK));
  ok(tm.counterOn === 1, '均衡档反击启用');
  ok(Math.abs(tm.engageK - 1) < 1e-9, '均衡档 engageK = 1', String(tm.engageK));
  ok(Math.abs(tm.lowCrossRate - p.lowCrossRate) < 1e-9, '均衡档 lowCrossRate 用全局基准');
  ok(Math.abs(tm.gkLongRate - p.gkLongRate) < 1e-9, '均衡档 gkLongRate 用全局基准');
  ok(Math.abs(tm.trapSide) < 1e-9, '均衡档 trapSide = 0（无横向诱导）');
  ok(Math.abs(tm.lineCompactK - p.lineCompactK) < 1e-9, '均衡档 lineCompactK 用全局基准');
  // 第二档中性值
  ok(Math.abs(tm.spaceWeight - 1) < 1e-9, '均衡档 spaceWeight = 1', String(tm.spaceWeight));
  ok(Math.abs(tm.channelBias) < 1e-9, '均衡档 channelBias = 0', String(tm.channelBias));
  ok(Math.abs(tm.patienceK - 1) < 1e-9, '均衡档 patienceK = 1', String(tm.patienceK));
  ok(Math.abs(tm.overlapK - 1) < 1e-9, '均衡档 overlapK = 1', String(tm.overlapK));
}

// 固定接球人、跑速、传球距离、压迫和随机流，比较向前的落点提前量。
for(const side of [0,1] as const) {
  function lead(style:number) {
    const s=createMatch([teams[0],teams[1]],123);
    s.aiSides=[false,false];
    s.tactics[side].passStyle=style;
    const [c,m]=s.players.filter(q=>q.side===side&&q.onPitch&&q.role!=='GK');
    Object.assign(c,{x:50,y:34});
    Object.assign(m,{x:c.x+12*s.dir[side],y:34});
    launchPass(s,c,{m,score:1,prob:1,lofted:false,off:false,cross:false});
    return (s.ball.flight!.x1-m.x)*s.dir[side];
  }
  const toFeet=lead(0), normal=lead(.5), space=lead(1);
  ok(space>normal&&normal>toFeet,'传空间让落点向进攻方向移动 '+side,`差 ${(space-toFeet).toFixed(2)} 米`);
}

console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
if (fail > 0) process.exit(1);
