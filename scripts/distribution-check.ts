/** 校验生成的整场报告，检查分布、核心数据、统计守恒与随机种子覆盖。 */
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {round} from './lib/study';
import {DEFAULT_PARAMS} from '../src/engine/params';

const [out,...files]=process.argv.slice(2);
if(!files.length)throw Error('distribution-check 输出文件 报告文件...');
type Report={matches:number;mode:string;seed:number;aiMode:string;params:typeof DEFAULT_PARAMS;mean:Record<string,number>;distribution:Record<string,number>;scorelines:Record<string,number>};
const ranges:Record<string,[number,number]>={goals:[2.4,3.2],shots:[22,30],onTarget:[7,11],corners:[8,13],fouls:[18,30],offsides:[2,6],xg:[2.2,3.2],conversion:[.08,.14]};
const scenarios=files.map(file=>{
  const r=JSON.parse(readFileSync(file,'utf8')) as Report;
  assert.ok(r.matches>=500&&r.matches%4===0);
  assert.ok(Number.isSafeInteger(r.seed));
  assert.deepEqual(r.params,DEFAULT_PARAMS,'验收报告和当前默认配置不一致 '+file);
  assert.ok(['real','demo','ui'].includes(r.mode)&&r.aiMode==='on');
  const m=r.mean;
  assert.ok(Object.values(m).every(Number.isFinite));
  const lines=Object.entries(r.scorelines).map(([score,n])=>({score:score.split('-').map(Number),n}));
  const hist:Record<string,number>={};
  for(const {score:[a,b],n} of lines)hist[a+b]=(hist[a+b]??0)+n;
  assert.deepEqual(hist,r.distribution);
  assert.equal(lines.reduce((a,r)=>a+r.n,0),r.matches);
  const expect=(key:string,value:number)=>assert.ok(Math.abs(m[key]-value)<.00003,file+' '+key);
  expect('goals',lines.reduce((v,r)=>v+(r.score[0]+r.score[1])*r.n,0)/r.matches);
  expect('draws',lines.filter(r=>r.score[0]===r.score[1]).reduce((v,r)=>v+r.n,0)/r.matches);
  expect('passWins',m.interceptions+m.receptionDuelsWon+m.recoveries);
  expect('conversion',m.goals/m.shots);
  expect('accuracy',m.completed/m.passes);
  expect('onTarget',m.goals+m.saves);
  expect('goalResidual',m.goals-m.expectedGoals);
  expect('homeGoals',lines.reduce((v,r)=>v+r.score[0]*r.n,0)/r.matches);
  expect('awayGoals',lines.reduce((v,r)=>v+r.score[1]*r.n,0)/r.matches);
  expect('homeWins',lines.filter(r=>r.score[0]>r.score[1]).reduce((v,r)=>v+r.n,0)/r.matches);
  expect('shutout',(r.scorelines['0-0']??0)/r.matches);
  expect('over25',lines.filter(r=>r.score[0]+r.score[1]>2).reduce((v,r)=>v+r.n,0)/r.matches);
  assert.ok(m.expectedGoals>0 && m.expectedGoals<=m.shots && m.shots>=m.onTarget+m.blocked);
  assert.ok(m.tens<.15&&m.passWins<=m.passes-m.completed+.001);
  const misses=Object.keys(ranges).filter(k=>!(m[k]>=ranges[k][0]&&m[k]<=ranges[k][1]));
  return {file,mode:r.mode,seed:r.seed,matches:r.matches,misses,values:Object.fromEntries([...Object.keys(ranges),'expectedGoals','goalResidual','draws','homeAwayScoreCorrelation','homeGoals','awayGoals','homeShots','awayShots','homeWins','shutout','over25','blocked','closeShots','repeatCorners','tackles','attempts','endFitness','subs','passes','accuracy','interceptions','receptionDuelsWon','recoveries','passWins','switches','tens','liveMin','reds','yellows'].map(k=>[k,m[k]]))};
});
const modes = ['demo','real'];
if (scenarios.some(row=>row.mode==='ui')) modes.push('ui');
const groups=modes.map(mode=>{
  const subset=scenarios.filter(s=>s.mode===mode);
  const seeds=subset.map(s=>s.seed);
  assert.ok(new Set(seeds).size===subset.length&&subset.length>=2,'每种球队至少两组独立种子');
  // fixture 的随机数生成器使用 32 位状态。检查不同批次是否复用了比赛流。
  const matchSeeds=new Set<number>();
  const fixtureSeeds=new Set<number>();
  for(const s of subset){
    for(let i=0;i<s.matches;i++)matchSeeds.add(((s.seed*7919+i)>>>0)||0x9e3779b9);
    for(let i=0;i<s.matches/2;i++)fixtureSeeds.add(((s.seed*1000003+i)>>>0)||0x9e3779b9);
  }
  const matches=subset.reduce((acc,r)=>acc+r.matches,0);
  assert.ok(matchSeeds.size===matches&&fixtureSeeds.size===matches/2,'独立种子分组存在重合');
  const values=Object.fromEntries(Object.keys(subset[0].values).map(k=>[k,round(subset.reduce((v,r)=>v+r.values[k]*r.matches,0)/matches)]));
  values.conversion=round(values.goals/values.shots);
  values.accuracy=round(values.passes>0 ? subset.reduce((sum,r)=>sum+r.values.accuracy*r.values.passes*r.matches,0)/(values.passes*matches):0);
  const distribution:Record<string,number>={};
  const scorelines:Record<string,number>={};
  for(const scenario of subset) {
    const source=JSON.parse(readFileSync(scenario.file,'utf8')) as Report;
    for(const [score,n] of Object.entries(source.scorelines))scorelines[score]=(scorelines[score]??0)+n;
    for(const [goals,n] of Object.entries(source.distribution))distribution[goals]=(distribution[goals]??0)+n;
  }
  const lines=Object.entries(scorelines).map(([score,n])=>({score:score.split('-').map(Number),n}));
  const home=values.homeGoals,away=values.awayGoals;
  const sum=(cb:(a:number,b:number)=>number)=>lines.reduce((v,{score:[a,b],n})=>v+cb(a,b)*n,0);
  const cov=sum((a,b)=>(a-home)*(b-away));
  values.homeAwayScoreCorrelation=round(cov/Math.sqrt(sum(a=>(a-home)**2)*sum((_,b)=>(b-away)**2)));
  return {mode,seeds,matches,values,distribution,scorelines};
});
const passed=scenarios.every(r=>!r.misses.length);
if(out!=='-')writeFileSync(out,JSON.stringify({passed,ranges,scenarios,groups},null,2)+'\n');
console.table(scenarios.map(r=>({mode:r.mode,seed:r.seed,misses:r.misses.join(','),...r.values})));
if(!passed)process.exitCode=1;
