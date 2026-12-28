import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { toAttributes,extraFromSource } from '../src/data/sofascore';
import type {RadarProfile, RadarAxis} from '../src/data/radar';

const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
const snap=read(process.env.RADAR_PATH||'public/data/radar.json');
const audit=read('docs/validation/league-review-applied.json');
assert.equal(audit.season,snap.season);
assert.equal(audit.built,snap.built);
const players:RadarProfile[]=snap.players;
const pending=new Set<string>(Object.values<{pending:string[]}>(snap.rosterReview.teams).flatMap(c=>c.pending));
const known=players.filter(p=>!pending.has(p.id)&&p.source!=='estimated'&&
  (p.apps??0)>0&&(p.apps??0)<=5&&p.axes.length===5&&p.axes.every(q=>Number.isFinite(q.value)));
const median=(a:number[])=>{
  const s=a.slice().sort((x,y)=>x-y);
  assert.ok(s.length);
  return (s[Math.floor((s.length-1)/2)]+s[Math.floor(s.length/2)])/2;
};
function predict(ref:RadarProfile[],league:string|undefined,byLeague:boolean):RadarAxis[]{
  const local=ref.filter(q=>q.league===league);
  return ref[0].axes.map(({key,label})=>{
    const values=(a:RadarProfile[])=>a.map(q=>q.axes.find(v=>v.key===key)!.value);
    const global=median(values(ref));
    const weight=byLeague?local.length/(local.length+20):0;
    const value=Math.round(global+weight*((weight?median(values(local)):global)-global));
    return {key,label,value};
  });
}
const average=(xs:number[])=>xs.reduce((v,s)=>v+s,0)/xs.length;
const errors=known.map(p=>{
  const group=known.filter(q=>q.pos===p.pos&&q.team!==p.team);
  const actual=toAttributes(p,extraFromSource({extrasOf:id=>snap.extras[id]},p.id));
  const estimate=(axes:RadarAxis[])=>{
    const pred=toAttributes({id:'held-out',team:p.team,pos:p.pos,axes,name:'sample',source:'estimated'});
    const residuals=(Object.keys(actual) as (keyof typeof actual)[]).map(k=>pred[k]-actual[k]);
    return {mae:average(residuals.map(Math.abs)),bias:average(residuals)};
  };
  return {pos:p.pos,flat:estimate([]),pooled:estimate(predict(group,p.league,false)),regional:estimate(predict(group,p.league,true))};
});
const round=(x:number)=>+x.toFixed(4);
const comparison=Object.fromEntries(['all','G','D','M','F'].map(pos=>{
  const group=errors.filter(p=>pos==='all'||p.pos===pos);
  return [pos,{n:group.length,...Object.fromEntries((['flat','pooled','regional'] as const).map(k=>[k,{mae:round(average(group.map(v=>v[k].mae))),bias:round(average(group.map(v=>v[k].bias)))}]))}];
}));
type Listing={team:string;source:{date:string;url:string};missing:{name:string;id:string;position:RadarProfile['pos']}[]};
const clean=(name:string)=>name.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const identity=new Set(players.map(p=>p.id));
const names=new Set(players.map(p=>clean(p.name)));
const additions:RadarProfile[]=[];
const counts:Record<string,number>={};
const teams=new Set<string>();
for(const club of audit.unresolved as Listing[]){
  const base=snap.rosterReview.teams[club.team];
  assert.ok(base&&!teams.has(club.team)&&base.date===club.source.date.slice(0,10));
  teams.add(club.team);
  const league=players.find(p=>p.team===club.team)!.league!;
  assert.equal(club.missing.length+base.matched,base.total);
  for(const record of club.missing){
    const pos=record.position;
    assert.ok(typeof record.id==='string'&&record.id.length>0&&['G','D','M','F'].includes(pos));
    const id='league:'+league+':'+record.id;
    assert.ok(!identity.has(id)&&clean(record.name)&&!names.has(clean(record.name)),'review possible duplicate '+id+' '+record.name);
    identity.add(id);names.add(clean(record.name));
    const peers=known.filter(q=>q.pos===pos);
    assert.ok(peers.length>=20);
    const axes=predict(peers,league,pos!=='G');
    assert.ok(axes.length===5&&axes.every(axis=>Number.isFinite(axis.value)&&axis.value>=0&&axis.value<=100));
    additions.push({id,team:club.team,name:record.name,league,pos,axes,source:'league-estimate'});
    counts[pos]=(counts[pos]??0)+1;
  }
}
assert.equal(teams.size,Object.keys(snap.rosterReview.teams).length);
assert.equal(additions.length+audit.totals.matched,audit.totals.official);
assert.equal(identity.size,players.length+additions.length);
const extra={season:snap.season,built:snap.built,players:additions};
const file=process.env.RADAR_PATH||'public/data/radar.json';
const report={season:snap.season,built:snap.built,source:'league-review-applied.json',
  teams:teams.size,clubsWithAdditions:new Set(additions.map(p=>p.team)).size,
  original:players.length,matched:audit.totals.matched,unconfirmed:pending.size,
  added:additions.length,total:identity.size,counts,comparison,
  method:'Leave each club out. Compare position medians and league-weighted medians with unknown axes. Only players with one to five appearances and recorded attributes are used. No match counts or ratings are imputed.'};
if(process.argv.includes('--apply')){
  assert.ok(!snap.leagueSupplement,'review and remove the old supplement before rebuilding');
  const doc={...snap,leagueSupplement:extra};
  const tmp=file+'.supplement.tmp';
  writeFileSync(tmp,JSON.stringify(doc),{flag:'wx'});
  assert.deepEqual(read(tmp),doc);
  assert.deepEqual(read(file),snap);
  renameSync(tmp,file);
}else if(process.argv.includes('--verify')){
  assert.deepEqual(snap.leagueSupplement,extra);
}
const output=process.argv.find(arg=>arg.startsWith('--report='))?.slice(9);
if(output)writeFileSync(output,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report));
