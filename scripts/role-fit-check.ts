import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { assignSquad, roleAbility, slotFit, currentAbility, replacementFit } from '../src/engine/roleFit';
import { ROLE_GROUP_INFO } from '../src/engine/roles';
import { FORMATIONS, createMatch, demoTeams, RNG, setFormation, setDualFormation } from '../src/engine/engine';
import { buildSquad, posToRole, toAttributes } from '../src/data/sofascore';
import type { RadarProfile } from '../src/data/radar';
import { preSubstitute, changeTeamFormation } from '../src/ui/squads';
import type { Attributes } from '../src/engine/types';

const demo=demoTeams(new RNG(3328));
const uniform=Object.fromEntries(Object.keys(demo[0].players[0].attr).map(k=>[k,10])) as unknown as Attributes;
const sweeper = {...uniform,keeping:15,pace:18,anticipation:17};
assert.ok(roleAbility({...uniform,keeping:18},'GK','defend')>roleAbility({...uniform,keeping:8,passing:20,pace:20,stamina:20},'GK','defend'));
assert.ok(roleAbility(sweeper,'GKS','support')>roleAbility({...sweeper,pace:3},'GKS','support'));
for (const g of Object.values(ROLE_GROUP_INFO)) for (const role of g.roles) for (const duty of g.duties)
  assert.equal(roleAbility(uniform,role,duty),10,role);
const matrix=[[10,9],[9,1]];
assert.deepEqual(assignSquad([0,1],[0,1],(p,i)=>matrix[p][i]),[1,0]);
assert.deepEqual(assignSquad([0],[0,1],(_,i)=>i===0?-Infinity:12),[undefined,0]);
assert.deepEqual(assignSquad([],['GK','DEF'],()=>1),[undefined,undefined]);
const rng=new RNG(2000);
for(let k=0;k<96;k++){
  const scores=Array.from({length:5},()=>Array.from({length:4},()=>rng.int(-12,15)));
  const picks=assignSquad([0,1,2,3,4],[0,1,2,3],(i,j)=>scores[i][j]);
  const exhaustive=(remaining:number[],j:number):number=>j===4?0:Math.max(...remaining.map(i=>scores[i][j]+exhaustive(remaining.filter(p=>p!==i),j+1)));
  assert.equal(picks.reduce<number>((a,i,j)=>a+scores[i!][j],0),exhaustive([0,1,2,3,4],0));
}

const data=JSON.parse(readFileSync(process.env.RADAR_PATH??'public/data/radar.json','utf8'));
const profiles: RadarProfile[]=data.players;
const clubs = [...new Set(profiles.map(p=>p.team))];
let shapes=0, missing=0, emergency=0, reservePads=0, goalkeeperChanged=0;
let firstEleven=0, totalKeeping=0, oldKeeping=0;
const teamOpts={name:'Test',short:'T',color:'#fff',color2:'#000',extras:data.extras};
for(const name of clubs){
  const pool=profiles.filter(p=>p.team===name);
  const byId=new Map(pool.map(p=>[p.id,p]));
  const keepers=pool.filter(p=>p.pos==='G').map(p=>({p,attr:toAttributes(p,data.extras[p.id])}));
  const oldScore=(a:Attributes)=>a.pace+a.passing+a.finishing+a.dribbling+a.defending+a.stamina+a.strength;
  const oldKeeper=keepers.slice().sort((a,b)=>oldScore(b.attr)-oldScore(a.attr))[0];
  for(const [formation,slots] of Object.entries(FORMATIONS)){
    const {team}=buildSquad(pool,{...teamOpts,name,formation});
    const all=[...team.players,...team.subs];
    assert.equal(team.players.length,11);
    assert.equal(team.subs.length,7);
    const ids=all.flatMap(p=>p.meta?.radarId?[p.meta.radarId]:[]);
    assert.equal(new Set(ids).size,ids.length,name);
    for(const p of all){
      if(!p.meta?.radarId)continue;
      const raw=byId.get(p.meta.radarId)!;
      assert.equal(p.role,posToRole(raw.selectionPos??raw.pos));
      assert.equal((p.slotRole??p.role)==='GK',p.role==='GK');
      assert.deepEqual(p.attr,toAttributes(raw,data.extras[raw.id]));
    }
    const gk=team.players[0];
    if(keepers.length) assert.equal(currentAbility(gk),Math.max(...keepers.map(p=>roleAbility(p.attr,'GK','defend'))),name);
    if(keepers.length>1)assert.ok(team.subs.some(p=>p.role==='GK'&&p.meta?.radarId),name);
    if(formation==='4-3-3'&&oldKeeper){
      goalkeeperChanged+=Number(oldKeeper.p.id!==gk.meta?.radarId);
      totalKeeping+=gk.attr.keeping;
      oldKeeping+=oldKeeper.attr.keeping;
    }
    for(const [i,p] of team.players.entries()){
      if(!p.meta?.radarId)missing++;
      if(p.role!==p.slotRole) emergency++;
      assert.ok(Number.isFinite(slotFit(p,slots[i])));
      for(const q of team.subs)if(q.meta?.radarId)
        assert.ok(replacementFit(q,p)<=slotFit(p,slots[i])+1e-7,name+' '+formation+' '+p.name+' '+q.name);
    }
    firstEleven+=team.players.length;
    reservePads+=team.subs.filter(p=>p.meta?.source==='pad').length;
    const swapped=preSubstitute(team,0,0)!;
    const changed=changeTeamFormation(swapped,formation==='4-3-3'?'3-5-2':'4-3-3')!;
    assert.equal(changed.players[0].number,swapped.players[0].number);
    assert.deepEqual(changed.players.map(p=>p.number).sort((a,b)=>a-b),swapped.players.map(p=>p.number).sort((a,b)=>a-b));
    shapes++;
  }
}
const limited=profiles.filter(p=>p.team===clubs[0]&&p.pos!=='G').slice(0,17);
const short=buildSquad([...limited,limited[0]],teamOpts);
assert.equal(short.team.players[0].meta?.source,'pad');
assert.equal(short.team.subs[0].meta?.source,'pad');
assert.equal(short.team.subs[0].role,'GK');
assert.equal(short.team.subs[0].attr.keeping,10);
assert.equal(missing,0);
const a=createMatch(demo,71),b=createMatch(demo,71);
for(const p of b.players){p.x=rng.range(0,105);p.y=rng.range(0,68)}
assert.ok(setFormation(a,0,'3-5-2')&&setFormation(b,0,'3-5-2'));
assert.deepEqual(a.players.map(p=>[p.slotU,p.slotW]),b.players.map(p=>[p.slotU,p.slotW]));
assert.ok(setDualFormation(a,0,'4-2-3-1')&&setDualFormation(b,0,'4-2-3-1'));
assert.deepEqual(a.offSlots,b.offSlots);
const report={clubs:clubs.length,shapes,firstEleven,missing,reservePads,crossLineAssignments:emergency,goalkeeperChanged,
  meanKeepingBefore:oldKeeping/clubs.length,meanKeepingAfter:totalKeeping/clubs.length,exhaustiveAssignments:96};
console.log(report);
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n');
