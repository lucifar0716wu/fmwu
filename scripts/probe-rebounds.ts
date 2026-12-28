/** Discover fixed-seed replay cases from actual shots and changes of possession. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { useGame } from '../src/game/store';
import { demoTeams, RNG } from '../src/engine/engine';
import { sound } from '../src/audio/sound';

Object.assign(globalThis,{
  requestAnimationFrame:()=>1,cancelAnimationFrame:()=>{},window:{setTimeout:()=>1},
});
for(const k of ['unlock','startBed','stopBed','onEvent','setExcitement','whistle'] as const) sound[k]=()=>{};

const read=useGame.getState;
import { watchQualifies } from '../src/game/store';
import { runToEnd } from '../src/engine/engine';
import {parallel} from './lib/parallel';
function find(index:number) {
  const seed=Number(process.argv[4]??11100)+index;
  const originalRandom=Math.random;
  useGame.setState({preview:{teams:demoTeams(new RNG(48000)),warnings:[]},controlledSide:0});
  try{Math.random=()=>seed/0x7fffffff; read().kickoff();}finally{Math.random=originalRandom;}
  const s=read().match!;
  assert.equal(read().seed,seed);

  runToEnd(s);
  const result=[];
  for(let i=0;i+3<s.events.length;i++){
    const [shot,save,second,end]=s.events.slice(i,i+4);
    if(shot.type!=='shot'||save.type!=='save'||second.type!=='shot'||shot.side!==second.side||
       shot.half!==second.half||second.t<=save.t||!['goal','miss','block'].includes(end.type)||second.t-save.t>3.000001)continue;
    // 补射序列须构成独立镜头：4 秒内不接同方下一脚射门（否则合并镜头的 id 会落在 last 之外），
    // 且第一脚射门之前 4 秒内无同方射门，避免样本只是更长射门链的中间片段。
    const after=s.events[i+4], before=s.events[i-1];
    if(after&&after.type==='shot'&&after.side===shot.side&&after.t-end.t<=4.000001)continue;
    if(before&&before.type==='shot'&&before.side===shot.side&&shot.t-before.t<=4.000001)continue;
    assert.ok(Number.isInteger(shot.shotChain)&&Number.isInteger(second.shotChain));
    const separate=shot.shotChain!==second.shotChain;
    const secondKey=watchQualifies('key',second)||watchQualifies('key',end);
    result.push({seed,separate,secondKey,first:i,last:i+3,outcome:end.type,xg:shot.xg,one:shot.oneOnOne,kind:shot.shotKind,key:watchQualifies('key',shot)||watchQualifies('key',save),seconds:second.t-save.t});
  }
  const injuries=s.events.filter(e=>e.type==='injury'&&e.side===0&&e.detail.includes('无法坚持')&&s.players[e.player]?.needsReplacement)
    .map(e=>({seed,time:e.t,player:e.player,half:e.half}));
  read().backToSetup();
  return {result,injuries};
}
const found=await parallel(import.meta.url,Number(process.argv[2]??48),find);
if(found){
  const rows=found.flatMap(item=>item.result), injuries=found.flatMap(item=>item.injuries).sort((a,b)=>a.time-b.time);
  console.log('injuries',injuries.slice(0,6),'rebounds',rows.filter(item=>item.key).length);
  if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify({rows,injuries},null,2)+'\n');
}
