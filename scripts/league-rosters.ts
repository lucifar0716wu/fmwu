/** Extract only public first-team cards. Keep HTML out of the app bundle. */
import {readdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {leagueMatchScore,teamKey} from './lib/official-roster-matching';
import {reviewedAliases} from './lib/reviewed-names';
import type {RadarProfile,RadarPos} from '../src/data/radar';
import assert from 'node:assert/strict';
const root='.shots/league-pages/';
type Page={id:string;url:string;date:string};
type Card={name:string;id:string;position:RadarPos;display?:string;slug?:string;profileUrl?:string;profileRetrieved?:string};
type Club={league:string;team:string;source:Page;players:Card[]};
const pages:Page[]=JSON.parse(readFileSync(root+'index.json','utf8'));
const radar=JSON.parse(readFileSync(process.env.RADAR_PATH??'public/data/radar.json','utf8')) as {players:RadarProfile[];built:string};
const clubs:Club[]=[];
const unescapeName=(s:string)=>s.replace(/&amp;/g,'&').replace(/&apos;|&#x27;|&#39;|&#039;/gi,"'").replace(/&quot;/g,'"').replace(/&nbsp;/g,' ').replace(/&#(\d+);/g,(_,d)=>String.fromCodePoint(Number(d))).replace(/\s+/g,' ').trim().normalize('NFC');
const mapping:Record<string,RadarPos>={Goalkeepers:'G',Defenders:'D',Midfielders:'M',Strikers:'F',Forwards:'F',Goalkeeper:'G',Defender:'D',Midfielder:'M',Forward:'F',Portiere:'G',Difensore:'D',Centrocampista:'M',Attaccante:'F'};
const aliases:Record<string,string>={
  'Borussia Mönchengladbach':"Borussia M'gladbach",'SV Elversberg':'SV 07 Elversberg','Sport-Club Freiburg':'SC Freiburg',
  milan:'AC Milan',napoli:'SSC Napoli',roma:'AS Roma',
  'athletic-club':'Athletic Club','atletico-de-madrid':'Atlético Madrid','c-a-osasuna':'Osasuna','d-alaves':'Deportivo Alavés',
  'elche-c-f':'Elche','fc-barcelona':'FC Barcelona','getafe-cf':'Getafe','levante-ud':'Levante UD','malaga-cf':'Málaga CF',
  'r-racing-club':'Real Racing Club','rayo-vallecano':'Rayo Vallecano','rc-celta':'Celta Vigo','rc-deportivo':'Deportivo de A Coruña',
  'rcd-espanyol':'Espanyol','real-betis':'Real Betis','real-madrid':'Real Madrid','real-sociedad':'Real Sociedad',
  'sevilla-fc':'Sevilla','valencia-cf':'Valencia','villarreal-cf':'Villarreal',
};
const localTeams=[...new Set(radar.players.map(p=>p.team))];
function add(league:string,name:string,source:Page,players:Card[]){
  const team=aliases[name]??localTeams.find(t=>teamKey(t)===teamKey(name));
  assert.ok(team&&radar.players.some(p=>p.league===league&&p.team===team),'unmapped team '+name);
  assert.ok(players.length>=16&&players.length<=65&&new Set(players.map(p=>p.position)).size===4,'incomplete squad '+name+' '+players.length);
  assert.ok(players.every(q=>q.id&&q.name&&q.position),'incomplete player '+name);
  assert.equal(new Set(players.map(p=>p.id)).size,players.length,'duplicate cards '+name);
  assert.ok(!clubs.some(c=>c.team===team),'duplicate club '+name);
  clubs.push({league,team,source,players});
}
const strip=(v:string)=>unescapeName(v.replace(/<[^>]+>/g,' '));
for(const source of pages){
  const {id}=source;
  if(!/^(de|it-.+)$/.test(id))continue;
  const html=readFileSync(root+id+'.html','utf8');
  if(id==='de'){
    const chunks=html.split(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i);
    for(let i=1;i<chunks.length;i+=2){
      const players:Card[]=[];
      let position:RadarPos|undefined;
      for(const m of chunks[i+1].matchAll(/class="col-12 position">([^<]+)<|class="playercard">[\s\S]*?href="(\/en\/player\/[^"]+)"[\s\S]*?<img[^>]*?alt="([^"]*)"/g)){
        if(m[1])position=mapping[m[1].trim()];
        else {assert.ok(position,'missing position');players.push({position,id:m[2],name:unescapeName(m[3])});}
      }
      add('BUNDESLIGA',strip(chunks[i]),source,players);
    }
  }else{
    let position:RadarPos|undefined;
    const players:Card[]=[];
    for(const m of html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>|aria-label="([^"]+) profile link" href="https:\/\/www\.legaseriea\.it\/players\/([^"]+)"/g)){
      if(m[1])position=mapping[strip(m[1])];
      else if(position)players.push({position,id:m[3],name:unescapeName(m[2])});
    }
    add('SERIEA',id.slice(3),source,players);
  }
}
assert.equal(clubs.filter(c=>c.league==='BUNDESLIGA').length,18);
assert.equal(clubs.filter(c=>c.league==='SERIEA').length,20);

type BrowserPage={url:string;date:string;team:string;title:string;body:string;version:number;rows:{tag:string;title:string;path:string|null;card?:string}[]};
const titleCache=root+'es-player-titles.json';
const officialNames:Record<string,{name:string;date:string;url:string}>=existsSync(titleCache)?JSON.parse(readFileSync(titleCache,'utf8')):{};
for(const source of pages.filter(p=>p.id.startsWith('es-'))){
  const path=root+source.id+'.public.json';
  if(!existsSync(path))continue;
  const page:BrowserPage=JSON.parse(readFileSync(path,'utf8'));
  if(page.version!==2)continue;
  assert.ok(page.url===source.url&&page.title.includes('2026/27'));
  const players:Card[]=[];
  const positions:Record<string,RadarPos>={GOALKEEPER:'G',DEFENDER:'D',MIDFIELDER:'M',FORWARD:'F'};
  for(const row of page.rows) {
    if(!row.path?.startsWith('/en-GB/player/')||!row.card||row.card.includes('COACH'))continue;
    const lines=row.card.split(/\n+/).map(s=>s.trim()).filter(Boolean);
    const index=lines.findIndex(s=>!!positions[s]);
    assert.ok(index>=2,'missing position '+row.path);
    const displayName=unescapeName(lines[index-2]);
    const profile=officialNames[row.path];
    const slug=row.path.split('/').at(-1)!.replace(/-\d+$/,'').replaceAll('-',' ');
    if(profile)assert.equal(new URL(profile.url).pathname,row.path,'wrong LaLiga player path');
    players.push({id:row.path,name:unescapeName(profile?.name??displayName),position:positions[lines[index]],
      display:displayName,slug,profileUrl:profile?.url,profileRetrieved:profile?.date});
  }
  add('LALIGA',source.id.slice(3),{...source,date:page.date},players);
}

const frPositions:Record<string,RadarPos>={Gardien:'G',Défenseur:'D',Milieu:'M',Attaquant:'F'};
for(const file of readdirSync(root).filter(s=>/^fr-squad-\d+\.public\.json$/.test(s)).sort()){
  const page:BrowserPage=JSON.parse(readFileSync(root+file,'utf8'));
  const id=file.split('.')[0], club=id.slice('fr-squad-'.length);
  assert.ok(page.url==='https://ligue1.com/fr/club-sheet/l1_championship_club_2026_'+club+'/squad');
  const players:Card[]=[];
  for(const row of page.rows){
    if(!row.path?.startsWith('/fr/player-sheet/'))continue;
    assert.ok(row.path.startsWith('/fr/player-sheet/l1_championship_player_2026_'+club+'_'),'foreign squad row '+row.path);
    const parts=row.title.split(/\n+/g).filter(Boolean);
    const pos=parts.find(t=>frPositions[t]!==undefined);
    assert.ok(pos,'unrecognized position '+row.path+' '+row.title);
    const name=unescapeName(parts.slice(parts.lastIndexOf(pos)+1).join(' '));
    players.push({name,id:row.path,position:frPositions[pos]});
  }
  add('LIGUE1',page.team,{id,url:page.url,date:page.date},players);
}

// Both IDs and both names are required. Never extend a spelling change to a different player or club.
const verifiedNames:readonly [string,string,string,string,string][]=[
  ["Borussia M'gladbach",'/en/player/yukhym-konoplia','Yukhym Konoplia','904852','Yukhym Konoplya'],
  ['SC Freiburg','/en/player/max-rosenfelder','Max Rosenfelder','1131337','Maximilian Rosenfelder'],
  ['SC Freiburg','/en/player/yannik-engelhardt','Yannik Engelhardt','990209','Yannick Engelhardt'],
  ['Eintracht Frankfurt','/en/player/noell-aseko','Noëll Aséko','1410926','Noël Aséko'],
  ['Juventus','bremer/','Bremer','885197','Gleison Bremer'],
  ['AC Milan','oluwafikayomi-oluwadamilola-tomori/','Oluwafikayomi Oluwadamilola Tomori','788255','Fikayo Tomori'],
  ['Paris Saint-Germain','/fr/player-sheet/l1_championship_player_2026_13_105341/profile','Illia Zabarnyi','1023567','Ilya Zabarnyi'],
  ['OGC Nice','/fr/player-sheet/l1_championship_player_2026_30_509867/profile','Mohammed Amoura','1107591','Mohamed Amoura'],
  ['Stade Brestois','/fr/player-sheet/l1_championship_player_2026_44_101882/profile','Luck Zogbe','1499870','Luc Zogbé'],
  ['Lorient','/fr/player-sheet/l1_championship_player_2026_7_509866/profile','Srdan Kuzmic','1139788','Srđan Kuzmić'],
  ['Elche','/en-GB/player/fer-nino','Fer Niño','1016019','Fernando Niño'],
  ['Levante UD','/en-GB/player/m-sanchez','Manu Sánchez','984789','Manuel Sánchez'],
  ['Espanyol','/en-GB/player/javi-hernandez-1','Javi Hernández','1514913','Javier Hernández'],
  ['FC Barcelona','/en-GB/player/rodrigo-1','Rodrigo Hernández Cascante','827606','Rodri'],
];
function verified(team:string,official:Card,local:RadarProfile){
  return verifiedNames.some(([club,key,a,id,b])=>team===club&&key===official.id&&a===official.name&&id===local.id&&b===local.name)
    || reviewedAliases.some(a=>a.team===team&&a.officialId===official.id&&a.official===official.name&&
       a.localId===local.id&&a.local===local.name);
}

// Select only mutual unique best matches within one club. Do not resolve equal scores by array order.
function link(club:Club){
  const local=radar.players.filter(p=>p.team===club.team&&p.league===club.league);
  const candidates=club.players.flatMap(official=>local.map(p=>({
    official,local:{id:p.id,name:p.name,pos:p.pos},score:verified(club.team,official,p)?1:leagueMatchScore(official.name,p.name,official.display,official.slug)
  })).filter(v=>v.score>=.9));
  const matches=candidates.filter(m=>!candidates.some(other=>m!==other&&other.score>=m.score&&
    (m.official.id===other.official.id||m.local.id===other.local.id)));
  const missing=club.players.filter(p=>!matches.some(m=>m.official.id===p.id));
  const ambiguous=missing.filter(p=>candidates.some(c=>c.official.id===p.id));
  const unmatched=local.filter(p=>!matches.some(m=>m.local.id===p.id)).map(p=>({id:p.id,name:p.name,pos:p.pos}));
  const changes=matches.filter(m=>m.official.position!==m.local.pos);
  const unsafe=changes.filter(m=>m.official.position==='G'||m.local.pos==='G');
  assert.equal(new Set(matches.map(m=>m.local.id)).size,matches.length);
  return {league:club.league,team:club.team,source:club.source,official:club.players.length,local:local.length,matches,missing,ambiguous,unmatched,changes,unsafe};
}
const results=clubs.map(link);
const stats=Object.fromEntries([...new Set(clubs.map(c=>c.league))].map(key=>{
  const teams=results.filter(c=>c.league===key);
  return [key,{teams:teams.length,official:teams.reduce((n,c)=>n+c.official,0),local:teams.reduce((n,c)=>n+c.local,0),
    ...Object.fromEntries((['matches','missing','ambiguous','unmatched','changes','unsafe'] as const).map(k=>[k,teams.reduce((n,c)=>n+c[k].length,0)]))}];
}));
console.table(stats);
const report={season:'2026/27',sourceBuilt:radar.built,stats,results};
writeFileSync(process.argv[2]??'docs/validation/league-squad-audit.json',JSON.stringify(report,null,2)+'\n');
const out=process.argv.find(s=>s.startsWith('--candidate='))?.slice(12);
if(out){
  assert.equal(clubs.length,76,'need all 76 club pages');
  for(const [league,expected] of Object.entries({BUNDESLIGA:18,SERIEA:20,LALIGA:20,LIGUE1:18})){
    const teams=results.filter(t=>t.league===league);
    assert.equal(teams.length,expected,'incomplete league '+league);
    assert.deepEqual(new Set(teams.map(t=>t.team)),new Set(radar.players.filter(p=>p.league===league).map(p=>p.team)));
    const ids=teams.flatMap(t=>[...t.matches.map(m=>m.official.id),...t.missing.map(p=>p.id)]);
    assert.equal(new Set(ids).size,ids.length,'player listed for multiple clubs in '+league);
  }
  assert.ok(out.startsWith('.shots/')&&!out.includes('..')&&!out.includes('\\'));
  for(const c of results){
    assert.ok(c.matches.length>=13 && c.matches.length/c.local>=.55,'insufficient matches '+c.team);
    assert.equal(c.unsafe.length,0,'keeper reassignment '+c.team);
    for(const m of c.matches){
      const p=radar.players.find(q=>q.id===m.local.id)!;
      const label=c.league+' 2026/27 official squad';
      if(p.selectionPosSource&&p.selectionPosSource!==label)continue;
      if(p.pos!==m.official.position){
        p.selectionPos=m.official.position;p.selectionPosSource=label;
      }else{delete p.selectionPos;delete p.selectionPosSource;}
    }
  }
  writeFileSync(out,JSON.stringify(radar));
}
