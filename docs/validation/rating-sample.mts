/** Run from the project root with node --import tsx docs/validation/rating-sample.mts 200 ui 635817 path.json */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {runToEnd, startMatch} from '../../src/engine/engine.ts';
import {ranked} from '../../src/engine/ratings.ts';
import {fixture,realTeams} from '../../scripts/lib/fixtures.ts';
import {parallel} from '../../scripts/lib/parallel.ts';

const [rawN='200', mode='ui', rawSeed='635817', out]=process.argv.slice(2);
const n=Number(rawN), seed=Number(rawSeed);
assert.ok(['ui','real','demo'].includes(mode) && Number.isSafeInteger(seed) && Number.isInteger(n) && n>0 && n%4===0);
const teams=mode!=='demo'&&process.env.FM_SHARD!==undefined?realTeams(null,mode==='ui'?'ui':'legacy'):null;
if(mode!=='demo'&&process.env.FM_SHARD!==undefined)assert.ok(teams?.length);
function sample(i:number) {
  const s=fixture(i,seed,teams);
  const starters=new Set(s.players.filter(p=>p.onPitch).map(p=>p.id));
  assert.equal(starters.size,22);
  startMatch(s);
  runToEnd(s);
  assert.ok(s.done);
  const top=ranked(s)[0];
  assert.ok(top?.st.rating);
  const rows=s.players.filter(p=>p.played).map(p=>{
    const a=p.st;
    const initial=starters.has(p.id);
    const decisive=a.goals+a.assists+a.reds>0 || a.shotsFacedXg>=.65;
    const brief=a.seconds<900-1e-6;
    const bucket=initial?'starter':brief?'subUnder15':a.seconds<1800-1e-6?'sub15To30':'sub30Plus';
    assert.ok(Number.isFinite(a.rating));
    if(brief&&!decisive)assert.equal(a.rating,0,'短时出场无决定性事件不应获得评分');
    if(!brief||decisive)assert.ok(a.rating>=3&&a.rating<=10,'出场或贡献达到评分条件');
    return {role:p.slotRole,bucket,rating:a.rating,seconds:a.seconds,goals:a.goals,assists:a.assists,red:a.reds,saves:a.saves,defence:a.tackles+a.interceptions+a.clearances,brief,decisive,motm:top.id===p.id};
  });
  assert.equal(rows.filter(p=>p.motm).length,1);
  assert.equal(Math.max(...rows.map(p=>p.rating)),top.st.rating);
  for(const p of s.players.filter(p=>!p.played))assert.equal(p.st.rating,0);
  return rows;
}
const games=await parallel(import.meta.url,n,sample);
if(games) {
  const all=games.flat();
  const round=(v:number)=>Math.round(v*1e4)/1e4;
  function stats(rows:typeof all){
    const rated=rows.filter(p=>p.rating>0),values=rated.map(p=>p.rating).sort((a,b)=>a-b);
    const quantile=(pct:number)=>values.length?values[Math.floor((values.length-1)*pct)]:null;
    const mean=(arr:number[])=>arr.length?round(arr.reduce((s,v)=>s+v,0)/arr.length):null;
    return {played:rows.length,rated:rated.length,unrated:rows.length-rated.length,minutes:mean(rows.map(p=>p.seconds/60)),mean:mean(values),p10:quantile(.1),p50:quantile(.5),p90:quantile(.9),p99:quantile(.99),max:values.at(-1)??null,
      motm:rated.filter(p=>p.motm).length,tens:rated.filter(p=>p.rating===10).length,highWithoutGoalAssist:rated.filter(p=>p.rating>=9&&!p.goals&&!p.assists).length,
      briefDecisive:rated.filter(p=>p.brief&&p.decisive).length,
      noGoalAssist:mean(rated.filter(p=>!p.goals&&!p.assists).map(p=>p.rating)),goalAssist:mean(rated.filter(p=>p.goals||p.assists).map(p=>p.rating))};
  }
  const by=(key:'role'|'bucket')=>Object.fromEntries([...new Set(all.map(p=>p[key]))].sort().map(k=>[k,stats(all.filter(p=>p[key]===k))]));
  const report={mode,seed,matches:n,measurement:'End-of-appearance playing position, original XI snapshotted before start. Ratings of zero are excluded from quantiles.',overall:stats(all),role:by('role'),minutes:by('bucket')};
  assert.equal(report.overall.motm,n);
  assert.equal(report.minutes.subUnder15?.rated??0,report.minutes.subUnder15?.briefDecisive??0);
  if(out)writeFileSync(out,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report.overall));
  console.table(report.role);
  console.table(report.minutes);
}
