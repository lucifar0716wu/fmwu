import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
import type {RadarProfile,RadarPos,RosterReview} from '../src/data/radar';
import {reviewedAliases} from './lib/reviewed-names';

type Pair = {official:{id:string;name:string;position:RadarPos};local:{id:string;name:string;pos:RadarPos};score:number};
type Club = {team:string;league:string;source:{date:string;url:string};matches:Pair[];official:number;missing:{name:string;position:RadarPos;id:string}[]};
type PremierClub = {localTeam:string;officialSquadUrl:string;nameMatches:Pair[];officialPlayers:number;missingOfficial:Club['missing']};
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const live='public/data/radar.json';
const audit=read('docs/validation/league-squad-audit.json');
const epl=read('docs/validation/official-squad-check-epl-2026-27-strict.json');
const original=read(live);
const data=process.argv.includes('--verify')?original:read('.shots/league-candidate.json');
assert.equal(audit.season,original.season);
assert.equal(audit.sourceBuilt,original.built);
assert.equal(epl.localRadarBuilt,original.built);
assert.equal(epl.season,original.season);
assert.ok(epl.structurallyValid);
const clubs:Club[]=[...epl.teams.map((c:PremierClub)=>({
  team:c.localTeam,league:'EPL',source:{date:epl.retrievedAt,url:c.officialSquadUrl},matches:c.nameMatches,
  missing:c.missingOfficial,official:c.officialPlayers,
})),...audit.results];
const players:RadarProfile[]=data.players;
assert.equal(new Set(reviewedAliases.map(a=>a.localId)).size,reviewedAliases.length);
for(const a of reviewedAliases){
  const club=clubs.find(c=>c.team===a.team);
  const hit=club?.matches.filter(m=>m.local.id===a.localId && m.official.id===a.officialId &&
      m.local.name===a.local && m.official.name===a.official);
  assert.equal(hit?.length,1,'reviewed identity missing or duplicated '+a.team+' '+a.local);
}
const prior:RadarProfile[]=original.players;
const plain=(p:RadarProfile)=>{const {selectionPos,selectionPosSource,...rest}=p;return rest;};
const fixed=(d:typeof data)=>{const {players,rosterReview,...rest}=d;return rest;};
assert.deepEqual(fixed(data),fixed(original));
assert.deepEqual(players.map(plain),prior.map(plain),'only selection positions can change');
assert.equal(new Set(players.map(p=>p.id)).size,players.length);
assert.equal(new Set(clubs.map(c=>c.team)).size,96);
assert.equal(clubs.length,96);
const changes:unknown[]=[];
const summary:Record<string,{teams:number;local:number;official:number;matched:number;overlays:number}>={};
const review:RosterReview={built:original.built,season:original.season,teams:{}};
const unresolved:unknown[]=[];
const covered=new Set<string>();
for(const c of clubs){
  const roster=players.filter(p=>p.team===c.team&&p.league===c.league);
  const group=summary[c.league]??={teams:0,local:0,official:0,matched:0,overlays:0};
  assert.ok(roster.length>=18&&c.matches.length>=13);
  assert.equal(c.matches.length+c.missing.length,c.official,c.team);
  assert.equal(new Set(c.matches.map(m=>m.official.id)).size,c.matches.length);
  const url=new URL(c.source.url);
  assert.ok(url.protocol==='https:'&&['www.premierleague.com','www.bundesliga.com','www.laliga.com','www.legaseriea.it','ligue1.com'].includes(url.hostname));
  assert.ok(Date.parse(c.source.date)>=Date.parse(original.built));
  group.teams++;group.local+=roster.length;group.official+=c.official;group.matched+=c.matches.length;
  for(const m of c.matches){
    const p=roster.find(q=>q.id===m.local.id);
    assert.ok(p&&p.name===m.local.name&&p.pos===m.local.pos&&m.score>=.9);
    assert.ok(!covered.has(p.id)&&['G','D','M','F'].includes(m.official.position));
    assert.equal(p.pos==='G',m.official.position==='G','keeper change '+p.name);
    assert.equal(p.selectionPos??p.pos,m.official.position,p.name);
    if(p.selectionPos){
      assert.equal(p.selectionPosSource,(c.league==='EPL'?'PL':c.league)+' 2026/27 official squad');
      group.overlays++;
    }
    covered.add(p.id);
  }
  const pending=roster.filter(p=>!covered.has(p.id)).map(p=>p.id);
  review.teams[c.team]={date:c.source.date.slice(0,10),total:c.official,matched:c.matches.length,pending};
  unresolved.push({team:c.team,source:c.source,missing:c.missing.map(m=>({id:m.id,name:m.name,position:m.position})),
    unconfirmed:roster.filter(p=>pending.includes(p.id)).map(p=>({id:p.id,name:p.name,position:p.pos}))});
}
for(const [i,p] of players.entries()){
  const old=prior[i];
  if(p.selectionPos===old.selectionPos&&p.selectionPosSource===old.selectionPosSource)continue;
  assert.ok(covered.has(p.id)&&p.league!=='EPL','unverified change '+p.name);
  assert.ok(!old.selectionPosSource||old.selectionPosSource===p.league+' 2026/27 official squad');
  changes.push({id:p.id,name:p.name,team:p.team,from:old.selectionPos??old.pos,to:p.selectionPos??p.pos,source:p.selectionPosSource});
}
assert.deepEqual(Object.keys(summary).sort(),['BUNDESLIGA','EPL','LALIGA','LIGUE1','SERIEA']);
const totals={official:clubs.reduce((n,c)=>n+c.official,0),local:players.length,matched:covered.size,overlays:players.filter(p=>p.selectionPos).length};
const report={built:original.built,season:original.season,summary,totals,unresolved,changes};
const out='docs/validation/league-review';
const formatted=(v:unknown)=>JSON.stringify(v,null,2)+'\n';
if(process.argv.includes('--apply')){
  assert.deepEqual(read(out+'-preview.json'),JSON.parse(formatted(report)),'preview changed');
  const final={...data,rosterReview:review};
  assert.deepEqual(read(live),original);
  const tmp=live+'.review.tmp';
  writeFileSync(tmp,JSON.stringify(final),{flag:'wx'});
  assert.deepEqual(read(tmp),final);
  renameSync(tmp,live);
  writeFileSync(out+'-applied.json',formatted(report));
}else if(process.argv.includes('--verify')){
  assert.deepEqual(original.rosterReview,review);
  assert.equal(changes.length,0);
  assert.deepEqual(read(out+'-applied.json').totals,totals);
}else writeFileSync(out+'-preview.json',formatted(report));
console.table(summary);
console.log(totals,'changes',changes.length);
