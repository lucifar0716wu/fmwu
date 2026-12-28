import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MemoryRadarSource,sourceFromBundle} from '../src/data/radar';
import {createMatch, startMatch} from '../src/engine/engine';
import {buildTeams,selectReserve,changeTeamFormation} from '../src/ui/squads';
import {useGame} from '../src/game/store';
import type {Team,PlayerDef} from '../src/engine/types';
const data=JSON.parse(readFileSync(process.env.RADAR_PATH??'public/data/radar.json','utf8'));
const source=sourceFromBundle(data);
const originalSource=new MemoryRadarSource(data.players,data.source,data.extras);
const extra=data.leagueSupplement?.players??[];
assert.equal(source.all().length,data.players.length+extra.length);
if(extra.length){
  const stale=sourceFromBundle({...data,leagueSupplement:{...data.leagueSupplement,built:'old'}});
  assert.equal(stale.all().length,data.players.length);
  assert.equal(new Set(source.all().map(p=>p.id)).size,source.all().length);
}
const clubs=source.teams();
const id=(q:PlayerDef)=>q.meta!.radarId!;
const all=(t:Team)=>[...t.players,...t.subs,...(t.reserves??[])];
const matchList=(t:Team)=>[...t.players,...t.subs].map(id).sort();
let tested=0,entered=0,supplementStarts=0;
for(const [i,club] of clubs.entries()){
  const opponent=clubs[(i+1)%clubs.length];
  const {teams:[team,other]}=buildTeams(source,club,opponent,1701);
  const wanted=source.byTeam(club).map(p=>p.id).sort();
  const base=buildTeams(originalSource,club,opponent,1701).teams[0];
  assert.deepEqual(team.players,base.players,club+' 补录影响原首发');
  assert.deepEqual(team.subs,base.subs,club+' 补录影响原替补');
  if(extra.length){
    const review=source.rosterReview!.teams[club];
    const completed=source.byTeam(club).filter(p=>p.source==='league-estimate');
    assert.equal(wanted.length,review.total+review.pending.length);
    assert.equal(completed.length,review.total-review.matched);
    assert.ok(completed.every(p=>p.apps==null&&p.rating==null&&p.axes.length===5&&!source.extrasOf(p.id)));
    for(const p of (team.reserves??[]).filter(p=>p.meta?.source==='league-estimate')){
      assert.ok(Object.values(p.attr).every(x=>Number.isInteger(x)&&x>=1&&x<=20));
    }
  }
  assert.deepEqual(all(team).map(id).sort(),wanted);
  const original=matchList(team);
  for(const incoming of team.reserves??[]){
    const key=id(incoming);
    const eligible=(p:PlayerDef)=>(incoming.role==='GK')===(p.role==='GK');
    for(const list of [team.players,team.subs]){
      const out=list.find(eligible)!;
      assert.equal(selectReserve(team,key,id(list.find(q=>!eligible(q))!)),null);
      const after=selectReserve(team,key,id(out))!;
      assert.ok(after);
      assert.deepEqual(all(after).map(id).sort(),wanted);
      assert.deepEqual(matchList(team),original);
      assert.ok(after.reserves?.some(q=>q===out||id(q)===id(out)));
      assert.ok(!matchList(after).includes(id(out)));
      assert.equal(new Set(all(after).map(q=>q.number)).size,wanted.length);
      if(list===team.players){
        const at=after.players.find(q=>id(q)===key)!;
        for(const k of ['slotRole','slotU','slotW','roleGroup','tacticRole','duty'] as const)assert.equal(at[k],out[k]);
        if(incoming.meta?.source==='league-estimate'){
          const match=createMatch([after,other],8000+supplementStarts);
          startMatch(match);
          const starter=match.players.filter(p=>p.side===0&&p.onPitch&&p.meta?.radarId===key);
          assert.equal(starter.length,1);
          assert.equal(starter[0].name,incoming.name);
          assert.deepEqual(starter[0].attr,incoming.attr);
          supplementStarts++;
        }
      }
      assert.deepEqual(matchList(selectReserve(after,id(out),key)!),original);
      tested++;
    }
  }
  const next=team.reserves!.find(q=>q.role!=='GK');
  if(!next)continue;
  const selected=selectReserve(team,id(next),id(team.players[1]))!;
  const shaped=changeTeamFormation(selected,'3-5-2')!;
  assert.deepEqual(matchList(shaped),matchList(selected));
  const s=createMatch([shaped,other],8922);
  startMatch(s);
  assert.equal(s.players.filter(p=>p.side===0).length,18);
  assert.ok(s.players.some(p=>p.side===0&&id(p)===id(next)));
  assert.equal(s.subsUsed[0],0);
  assert.equal(s.players.filter(p=>p.side===0&&p.onPitch).length,11);
  entered++;
}
useGame.setState({source,homeKey:clubs[0],awayKey:clubs[1],preview:buildTeams(source,clubs[0],clubs[1],1701)});
const game=useGame.getState;
const home=game().preview!.teams[0];
const added=home.reserves!.find(q=>q.role!=='GK')!;
assert.ok(game().preReserve(0,id(added),id(home.players[1])));
assert.ok(game().preZone(0,1,3,2));
const chosen=game().preview!.teams[0];
game().pick(1,clubs[2]);
assert.deepEqual(game().preview!.teams[0].players,chosen.players);
game().swapSides();
assert.deepEqual(game().preview!.teams[1].players,chosen.players);
assert.equal(game().awayKey,clubs[0]);
assert.ok(game().preFormation(1,'4-2-3-1'));
assert.deepEqual(matchList(game().preview!.teams[1]),matchList(chosen));
game().preReset();
assert.deepEqual(matchList(game().preview!.teams[1]),matchList(home));
assert.equal(supplementStarts,extra.length);
console.log({clubs:clubs.length,profiles:source.all().length,swaps:tested,kickoffs:entered,supplementStarts});
