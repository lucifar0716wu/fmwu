import { readFileSync,writeFileSync } from 'node:fs';
import {MemoryRadarSource} from '../src/data/radar';
import {buildTeams} from '../src/ui/squads';
import {DEFAULT_HOME,DEFAULT_AWAY} from '../src/ui/teamCatalog';
import {createMatch,advance,startMatch} from '../src/engine/engine';
import {parallel} from './lib/parallel';
const data=JSON.parse(readFileSync(process.env.RADAR_PATH??'public/data/radar.json','utf8'));
const source=new MemoryRadarSource(data.players,data.source,data.extras);
const {teams}=buildTeams(source,DEFAULT_HOME,DEFAULT_AWAY,0x51e1);
import {aerialCue} from '../src/game/view';
import {TICK} from '../src/engine/consts';
const [start='17100',n='40',out]=process.argv.slice(2);
const batch=await parallel(import.meta.url,Number(n),index=>{
  const seed=Number(start)+index;
  const s=createMatch(teams,seed,undefined,((seed>>>5)&1) as 0|1);
  s.aiSides=[false,true];
  startMatch(s);
  let frames:{t:number;keeper:number;runner:number;marker:number;seconds:number;z:number}[]=[];
  let tail=0,ticks=0;
  while(!s.done&&ticks++<90000){
    advance(s,TICK);
    const cue=aerialCue(s);
    if(cue&&cue.runner>=0&&cue.marker>=0)frames.push({...cue,t:s.t,z:s.ball.z});
    while(frames.length&&frames[0].t<s.t-10)frames.shift();
    while(tail<s.events.length){
      const e=s.events[tail++];
      if(e.type==='injury'&&e.side===0&&e.detail.includes('无法坚持'))return null;
      if(e.type!=='goal')continue;
      const shot=s.events.slice(0,tail).reverse().find(a=>a.type==='shot'&&a.player===e.player);
      if(shot?.shotKind!=='header'||!frames.length)return null;
      const candidates=frames.filter(f=>f.t<shot.t&&shot.t-f.t<1.2&&f.runner===e.player&&f.z>1.7);
      const best=candidates.sort((a,b)=>Number(b.keeper>=0)-Number(a.keeper>=0)||Math.abs(a.seconds-.65)-Math.abs(b.seconds-.65))[0];
      if(!best)return null;
      return {seed,goal:e.t,scorer:s.players[e.player].name,beforeEnd:e.t-best.t,...best};
    }
  }
  return null;
});
if(batch){
  const rows=batch.filter(x=>x!==null).sort((a,b)=>Number(b.keeper>=0)-Number(a.keeper>=0)||a.goal-b.goal);
  console.log(rows.slice(0,2));
  if(out)writeFileSync(out,JSON.stringify(rows,null,2)+'\n');
}
