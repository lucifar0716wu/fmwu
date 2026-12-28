import { readFileSync,writeFileSync } from 'node:fs';
import {MemoryRadarSource} from '../src/data/radar';
import {buildTeams} from '../src/ui/squads';
import {DEFAULT_HOME,DEFAULT_AWAY} from '../src/ui/teamCatalog';
import {createMatch,runToEnd,startMatch} from '../src/engine/engine';
import {parallel} from './lib/parallel';
const data=JSON.parse(readFileSync(process.env.RADAR_PATH??'public/data/radar.json','utf8'));
const source=new MemoryRadarSource(data.players,data.source,data.extras);
const {teams}=buildTeams(source,DEFAULT_HOME,DEFAULT_AWAY,0x51e1);
const [start='15400',n='48',out]=process.argv.slice(2);
const batch=await parallel(import.meta.url,Number(n),index=>{
  const seed=Number(start)+index;
  const s=createMatch(teams,seed,undefined,((seed>>>5)&1) as 0|1);
  s.aiSides=[false,true];
  startMatch(s);
  runToEnd(s);
  const event=s.events.find(e=>e.type==='injury'&&e.side===0&&s.players[e.player].needsReplacement&&e.detail.includes('无法坚持'));
  if(!event)return null;
  return {seed,t:event.t,goalBefore:s.events.some(e=>e.type==='goal'&&e.t<event.t),off:s.players[event.player].name};
});
if(batch){
  const rows=batch.filter(x=>x!==null).sort((a,b)=>a.t-b.t);
  console.log(rows.slice(0,6));
  if(out)writeFileSync(out,JSON.stringify(rows,null,2)+'\n');
}
