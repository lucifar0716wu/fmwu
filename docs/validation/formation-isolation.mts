/** Independent 4-3-3 vs 4-4-2 study. Balance native XI, side, kick, direction and rival.
 * The equal-attributes arm uses a cloned, position-neutral outfield profile to
 * separate tactical geometry from reassigning specialist players. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {createMatch,DEFAULT_PARAMS,demoTeams,RNG,runToEnd,setFormation,startMatch} from '../../src/engine/engine.ts';
import {currentAbility,positionCost} from '../../src/engine/roleFit.ts';
import {parallel} from '../../scripts/lib/parallel.ts';
import {estimate,mean,round} from '../../scripts/lib/study.ts';
import type {Side,Team,Attributes} from '../../src/engine/types.ts';
const [count='128',seedText='1743851',out,arm='natural']=process.argv.slice(2);
const n=Number(count),seed=Number(seedText);
assert.ok(n>=64&&n%64===0&&Number.isSafeInteger(n)&&Number.isSafeInteger(seed));
assert.ok(arm==='natural'||arm==='uniform');
const shapes=['4-4-2','4-3-3','4-2-3-1','3-5-2'];
const params={...DEFAULT_PARAMS,homeAdv:0,homeShotK:0};
const rows=await parallel(import.meta.url,n,i=>{
  const team=demoTeams(new RNG(seed*67+i))[i%2];
  const side=(i>>1&1) as Side,first=(i>>2&1) as Side,rival=shapes[i>>3&3],reverse=!!(i>>5&1);
  if(arm==='uniform'){
    const field=team.players.filter(p=>p.role!=='GK');
    const axes=Object.keys(field[0].attr) as (keyof Attributes)[];
    const avg: Attributes = {...field[0].attr};
    for (const axis of axes) avg[axis] = Math.round(mean(field.map(p=>p.attr[axis])));
    for(const p of [...team.players,...team.subs])if(p.role!=='GK'){p.attr={...avg};p.traits=[]}
  }
  function trial(formation:string){
    const pair:[Team,Team]=[structuredClone(team),structuredClone(team)];
    const s=createMatch(pair,seed*7919+i,params,first);
    s.aiSides=[false,false];
    if(reverse)s.dir=[-1,1];
    for(const id of [0,1] as const)assert.ok(setFormation(s,id,id===side?formation:rival));
    const field=s.players.filter(p=>p.side===side&&p.onPitch&&p.slotRole!=='GK');
    assert.equal(field.length,10);
    const ability=mean(field.map(p=>currentAbility(p)));
    const fitCost=mean(field.map(p=>positionCost(p.role,p.slotRole,p.roleGroup!)));
    const wide=field.filter(p=>p.roleGroup==='WIDE');
    assert.equal(wide.length,2);
    const wingFinishing=mean(wide.map(p=>p.attr.finishing));
    startMatch(s);
    runToEnd(s);
    assert.ok(s.done);
    const own=s.stats[side],opp=s.stats[1-side];
    const strikes=s.events.filter(e=>e.type==='shot');
    function xg(ours:boolean,groups:string[]){
      return strikes.filter(e=>(e.side===side)===ours&&groups.includes(e.shotGroup??'')).reduce((v,e)=>v+e.xg,0);
    }
    return {ability,fitCost,wingFinishing,shots:own.shots,oppShots:opp.shots,
      own:own.xg,against:opp.xg,net:own.xg-opp.xg,
      perShot:own.xg/Math.max(1,own.shots),oppPerShot:opp.xg/Math.max(1,opp.shots),
      wide:xg(true,['WIDE','WB','FB']),oppWide:xg(false,['WIDE','WB','FB']),
      st:xg(true,['ST']),oppSt:xg(false,['ST']),
      central:xg(true,['AM','DM','CM']),oppCentral:xg(false,['AM','DM','CM']),
      crosses:own.crosses,cutbacks:own.cutbacks,passAttempts:own.passes};
  }
  return {rival,native:team.formation,side,first,reverse,base:trial('4-4-2'),variant:trial('4-3-3')};
});
if(rows){
  function summarize(data:typeof rows){
    assert.ok(data&&data.length>1);
    return Object.fromEntries((Object.keys(data[0].base) as (keyof typeof data[0]['base'])[]).map(k=>{
      const a=data.map(v=>v.base[k]),b=data.map(v=>v.variant[k]);
      return [k,{base:round(mean(a)),variant:round(mean(b)),...estimate(b.map((v,i)=>v-a[i]))}];
    }));
  }
  const byRival=Object.fromEntries(shapes.map(rival=>{const group=rows.filter(v=>v.rival===rival);assert.equal(group.length,n/4);return [rival,summarize(group)]}));
  const result={arm,n,matches:n*2,seed,ai:false,homeAdv:0,homeShotK:0,contrast:'4-3-3 minus 4-4-2',overall:summarize(rows),byRival};
  console.log(JSON.stringify([arm,result.overall.net,result.byRival['3-5-2'].net]));
  if(out)writeFileSync(out,JSON.stringify(result,null,2)+'\n');
}
