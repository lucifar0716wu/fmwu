/** Sample actual weak-side positions during wide attacks. Each pair keeps the
 * player, opponent, seed, direction and kick-off. Both flank slots change
 * role and duty together, from attacking wingers to supporting wing-backs. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {advance,createMatch,demoTeams,DEFAULT_PARAMS,RNG,setFormation,setTacticRole,startMatch} from '../../src/engine/engine.ts';
import {toLocal} from '../../src/engine/geom.ts';
import {TICK} from '../../src/engine/consts.ts';
import {parallel} from '../../scripts/lib/parallel.ts';
import {mean,estimate,round} from '../../scripts/lib/study.ts';
import type {Side,Team} from '../../src/engine/types.ts';

const [count='64',seedText='740433',output]=process.argv.slice(2);
const n=Number(count),seed=Number(seedText);
assert.ok(n>=32&&n%16===0&&Number.isSafeInteger(n)&&Number.isSafeInteger(seed));
const rows=await parallel(import.meta.url,n,i=>{
  const source=demoTeams(new RNG(seed*43+i))[i%2];
  const side=(i>>1&1) as Side,first=(i>>2&1) as Side;
  function trial(support:boolean){
    const pair:[Team,Team]=[structuredClone(source),structuredClone(source)];
    const s=createMatch(pair,seed*5021+i,{...DEFAULT_PARAMS,homeAdv:0,homeShotK:0},first);
    if(i>>3&1)s.dir=[-1,1];
    s.aiSides=[false,false];
    for(const team of [0,1] as const)assert.ok(setFormation(s,team,team===side?'3-5-2':'4-3-3'));
    const own=s.players.filter(p=>p.side===side&&p.onPitch);
    const wings=own.filter(p=>p.roleGroup==='WB');
    const backs=own.filter(p=>p.roleGroup==='CB');
    assert.equal(wings.length,2);assert.equal(backs.length,3);
    for(const p of wings)assert.ok(setTacticRole(s,p.id,support?'WB':'W',support?'support':'attack'));
    startMatch(s);
    let samples=0,depth=0,backLineGap=0,farCover=0,attacks=0,advanceSum=0,guard=0;
    while(!s.done&&guard++<90000){
      advance(s,TICK);
      if(guard%5!==0||s.phase!=='play'||s.ball.mode!=='held'||s.t-s.lostAt[side]<4)continue;
      const [u,w]=toLocal(s,side,s.ball.x,s.ball.y);
      if(backs.some(p=>!p.onPitch)||wings.some(p=>!p.onPitch))continue;
      if(s.possSide===side){
        if(u>60&&u<85){attacks++;advanceSum+=mean(wings.map(p=>toLocal(s,side,p.x,p.y)[0]));}
        continue;
      }
      if(u>32||Math.abs(w-34)<12)continue;
      const far=wings.find(p=>(p.slotW-34)*(w-34)<0);
      if(!far||far.id===s.presser||far.id===s.cover)continue;
      const [pu,pw]=toLocal(s,side,far.x,far.y);
      const line=mean(backs.map(p=>toLocal(s,side,p.x,p.y)[0]));
      samples++;depth+=pu;backLineGap+=pu-line;
      if(pu<line+6&&Math.abs(pw-34)<18&&(pw-34)*(w-34)<0)farCover++;
    }
    assert.ok(s.done&&samples>0&&attacks>0,'incomplete match or empty sample '+i+' '+samples+' '+attacks);
    return {samples,depth:depth/samples,gap:backLineGap/samples,cover:farCover/samples,attacking:advanceSum/attacks,
      xg:s.stats[side].xg,xga:s.stats[1-side].xg};
  }
  return {wide:trial(false),wing:trial(true)};
});
if(rows){
  const metrics=Object.fromEntries((Object.keys(rows[0].wide) as (keyof typeof rows[0]['wide'])[]).map(key=>{
    const wide=rows.map(q=>q.wide[key]),wing=rows.map(q=>q.wing[key]);
    return [key,{wide:round(mean(wide)),wing:round(mean(wing)),...estimate(wing.map((v,i)=>v-wide[i]))}];
  }));
  const result={seed,pairs:n,matches:2*n,metrics};
  if(output)writeFileSync(output,JSON.stringify(result,null,2)+'\n');
  console.log(JSON.stringify(result));
}
