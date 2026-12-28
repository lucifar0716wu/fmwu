import assert from 'node:assert/strict';
import { advance, createMatch, demoTeams, RNG, setTacticRole, startMatch, substitute } from '../src/engine/engine';
import { activityBreakdown, MAP_COLS, MAP_ROWS, recordActivity, SAMPLE_TICKS } from '../src/engine/activity';
import { TICK } from '../src/engine/consts';
import { toWorld } from '../src/engine/geom';

const make = (seed:number) => createMatch(demoTeams(new RNG(seed)), seed);
const s = make(41077);
const home = s.players.find(p => p.onPitch && p.side===0 && p.roleGroup==='CB')!;
const away = s.players.find(p => p.onPitch && p.side===1 && p.roleGroup==='CB')!;
const replacement = s.players.find(p=>!p.onPitch && p.side===0 && p.role==='DEF')!;
assert.ok(home && away && replacement);
const observe=()=>{recordActivity(s);s.matchTicks+=SAMPLE_TICKS;};
const unit = (id:number) => activityBreakdown(s.activity,id,'attack');
assert.equal(unit(home.id),null);
for (const phase of ['dead','half','goal','full'] as const) { s.phase=phase;observe(); }
assert.equal(s.activity.length,0);
s.phase='play';
s.matchTicks++;
observe();
assert.equal(s.activity.length,0);
s.matchTicks--;
for(const half of [1,2] as const){
  s.half=half;
  s.dir=half===1?[1,-1]:[-1,1];
  for(const p of [home,away]){
    [p.x,p.y]=toWorld(s,p.side,91,18);
    p.isPresser=false;
    p.isCover=false;
    p.markId=-1;
  }
  s.possSide=0;
  away.isPresser=true;
  observe();
  s.possSide=1;
  home.isCover=true;
  observe();
  if(half===1)assert.ok(setTacticRole(s,home.id,'CB_BALL','support'));
}
const a=unit(home.id)!, b=unit(away.id)!;
assert.deepEqual(a.cells,b.cells);
assert.equal(a.cells.length,MAP_ROWS*MAP_COLS);
assert.equal(a.count,2);
assert.equal(a.averageU,91);
assert.equal(a.averageW,18);
assert.equal(a.box,1);
assert.equal(a.width,16);
assert.equal(a.roles.length,2);
assert.equal(activityBreakdown(s.activity,home.id,'attack',2)?.roles[0].role,'CB_BALL');
assert.equal(activityBreakdown(s.activity,home.id,'defence')!.cover,1);
assert.equal(activityBreakdown(s.activity,away.id,'defence')!.press,1);
assert.equal(unit(replacement.id),null);
s.possSide=0;
assert.ok(substitute(s,home.id,replacement.id));
[replacement.x,replacement.y]=toWorld(s,0,105,68);
observe();
assert.deepEqual(unit(home.id),a);
assert.equal(unit(replacement.id)!.count,1);
assert.equal(unit(replacement.id)!.cells.at(-1),1);
assert.equal(unit(replacement.id)!.roles[0].role,'CB_BALL');
replacement.sentOff=true;
observe();
assert.equal(unit(replacement.id)!.count,1);
const detached=unit(home.id)!;
detached.cells.fill(0);
assert.deepEqual(unit(home.id),a);

let observations=0;
const games=Number(process.argv[2]??4);
for(let i=0;i<games;i++){
  const live=make(216031+i);
  const expected=live.players.map(()=>[0,0]);
  let ticks=0;
  startMatch(live);
  while(!live.done && ++ticks<80000){
    if(live.phase==='play' && live.matchTicks%SAMPLE_TICKS===0)
      for(const p of live.players)if(p.onPitch&&!p.sentOff&&!p.needsReplacement)expected[p.id][+(live.possSide!==p.side)]++;
    advance(live,TICK);
  }
  assert.ok(live.done);
  for(const p of live.players)for(const phase of ['attack','defence'] as const){
    const chart=activityBreakdown(live.activity,p.id,phase);
    assert.equal(chart?.count??0,expected[p.id][+(phase==='defence')]);
    const halves=([1,2] as const).map(h=>activityBreakdown(live.activity,p.id,phase,h));
    if(!chart){assert.deepEqual(halves,[null,null]);continue;}
    assert.ok(p.played);
    assert.equal(chart.cells.reduce((x,y)=>x+y,0),chart.count);
    assert.equal(chart.roles.reduce((x,r)=>x+r.count,0),chart.count);
    assert.equal(halves.reduce((n,h)=>n+(h?.count??0),0),chart.count);
    assert.ok(chart.averageU>=0&&chart.averageU<=105&&chart.averageW>=0&&chart.averageW<=68);
    assert.ok(chart.box<=chart.finalThird&&chart.finalThird<=1);
    assert.ok(chart.press+chart.cover+chart.tracking<=1+1e-8);
    observations+=chart.count;
  }
}
console.log({games,observations,checks:'方向、半场、死球、换人、职责、罚下、分区总数、独立快照'});
