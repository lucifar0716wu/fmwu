import { selectInjury } from './lib/watch-cases';
import assert from 'node:assert/strict';
import { replacementOptions } from '../src/game/replacements';
import { useGame } from '../src/game/store';
import { demoTeams, RNG } from '../src/engine/engine';
import { sound } from '../src/audio/sound';

let callback: FrameRequestCallback | null = null;
let timer: (()=>void) | null=null;
Object.assign(globalThis,{
  requestAnimationFrame:(fn:FrameRequestCallback)=>{callback=fn; return 1;},
  cancelAnimationFrame:()=>{callback=null;},
  window:{setTimeout:(fn:()=>void)=>{timer=fn;return 1;}},
});
for(const k of ['unlock','startBed','stopBed','onEvent','setExcitement','whistle'] as const) sound[k]=()=>{};
let now=performance.now();
const read=useGame.getState;
const tick=()=>{
  if(timer){const fn=timer;timer=null;fn();}
  if(callback){now+=100;callback(now);}
};

function verify(seed:number,entry:'goals'|'key'|'extended'|'full',choose:boolean) {
  const originalRandom=Math.random;
  useGame.setState({preview:{teams:demoTeams(new RNG(48000)),warnings:[]},controlledSide:0});
  try{Math.random=()=>seed/0x7fffffff; read().kickoff();}finally{Math.random=originalRandom;}
  const s=read().match!;
  assert.equal(read().seed,seed);

  if(entry==='full')read().setSpeed(8);
  else read().setWatchMode(entry);
  let event;
  for(let n=0;n<65000&&!s.done;n++) {
    tick();
    const off=replacementOptions(s,0)[0]?.off;
    if(off){event=s.events.slice().reverse().find(e=>e.type==='injury'&&e.player===off.id);break;}
    if(read().replay)read().skipReplay();
  }
  assert.ok(event,'手控方必须有重伤事件 '+seed);
  assert.ok(Math.abs(s.t-event.t)<1e-6,'伤退当帧必须停止快进 '+entry+' '+s.t+' '+event.t);
  assert.ok(!read().skipping&&!read().simBusy);
  if(read().replay)read().skipReplay();
  const at=s.t;
  for(const mode of ['key','goals','extended','full','instant','goals'] as const) {
    read().setWatchMode(mode);
    read().skipToKey();
    read().skipToEnd();
    assert.ok(!read().skipping&&!read().simBusy);
    const last=s.t;
    tick();
    if(read().replay)read().skipReplay();
    assert.ok(s.t-last<=.10001 && !s.done,'切换模式不应跨过伤退反应时间');
  }
  read().setSpeed(0);
  const paused=s.t;
  read().setWatchMode('extended');
  for(let i=0;i<40;i++)tick();
  assert.equal(s.t,paused);
  const {off,choices}=replacementOptions(s,0)[0];
  if(choose) {
    assert.ok(read().sub(off.id,choices[0].id));
    assert.ok(choices[0].onPitch&&!off.onPitch);
    tick();tick();assert.equal(s.t,paused);
    assert.equal(s.players.filter(p=>p.onPitch&&p.side===0).length,11);
    assert.equal(replacementOptions(s,0).length,0);
  } else {
    read().setSpeed(1);
    for(let i=0;i<68;i++){
      const prev=s.t;tick();
      if(read().replay)read().skipReplay();
      assert.ok(s.t-prev<=.10001&&!read().skipping);
    }
    assert.ok(s.t-at>=7&&s.t-at<=8);
    for(let i=0;i<50;i++){tick();if(read().replay)read().skipReplay();}
    assert.ok(s.t>at+8);
  }
  read().backToSetup();
  console.log('PASS',entry,seed,at,choose?'补位':'恢复推进');
}
const injurySeed=selectInjury();
for(const mode of ['goals','key','extended','full'] as const) verify(injurySeed,mode,true);
verify(injurySeed,'goals',false);
