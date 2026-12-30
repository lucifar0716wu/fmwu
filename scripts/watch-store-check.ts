import { selectRebounds } from './lib/watch-cases';
import { watchQualifies } from '../src/game/store';
/** 驱动真实 Zustand 状态及逐帧回调，逐场核对五种观赛模式。 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { useGame, WATCH_MODES, type WatchMode } from '../src/game/store';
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
// 固定引擎时钟暂停输入，防止观赛模式先后影响换人或战术修改时刻。
function atGameTime(s:NonNullable<ReturnType<typeof useGame.getState>['match']>,target:number,run:()=>void) {
  const store=read();
  store.setWatchMode('full');
  if(read().speed===0)read().setSpeed(1);
  let steps=0;
  while(s.t+1e-7<target&&!s.done) {
    tick();
    // 进入受控观赛模式前统一跳过暖场阶段自动出现的进球回放。
    if(read().replay)read().skipReplay();
    if(++steps>Math.ceil(target*10)+100)throw Error('定时操作未能到场上时刻 '+JSON.stringify({target,t:s.t,phase:s.phase,done:s.done,speed:read().speed,watchMode:read().watchMode,replay:!!read().replay,guide:read().guideOpen,busy:read().simBusy}));
  }
  assert.ok(Math.abs(s.t-target)<=.10001,'操作落在预定时刻 '+target+' '+s.t);
  read().setSpeed(0);
  const frozen=s.t;
  run();
  assert.equal(s.t,frozen,'暂停操作时比赛时间应保持不变');
  read().setSpeed(1);
}
// 真实引擎样本。每次扑救后原进攻方都在三秒内补射，落点和结局不同。
const reboundCases=selectRebounds();
const report:{seed:number;operations:string[];mode:WatchMode;score:number[];count:number;goalReplays:number;nonGoalClips:number;paused:number;maxFrames:number;events:number;maxCelebration:number;liveRestarts:number;aerialFrames:number;keeperFrames:number}[]=[];
function play(seed:number,mode:WatchMode,manage=false) {
  const originalRandom=Math.random;
  useGame.setState({preview:{teams:demoTeams(new RNG(48000)),warnings:[]},controlledSide:0});
  try{Math.random=()=>seed/0x7fffffff; read().kickoff();}finally{Math.random=originalRandom;}
  const s=read().match!;
  assert.equal(read().seed,seed);
  if(manage){
    read().setSpeed(0);
    read().setWatchMode('extended');
    tick();
    assert.equal(s.t,0);
    read().tactics(0,{tempo:.67,progChannel:.35});
    assert.equal(s.tactics[0].tempo,.67);
    read().setWatchMode('key');
    assert.equal(read().speed,0);
    read().setSpeed(1);
  }
  const operations:string[]=[];
  if(manage){
    atGameTime(s,120,()=>{read().tactics(0,{tempo:.67,progChannel:.35});});
    operations.push('02:00 tactics tempo=0.67 channel=0.35');
    atGameTime(s,600,()=>{
      const off=s.players.find(p=>p.side===0&&p.onPitch&&p.role!=='GK'&&!p.needsReplacement);
      assert.ok(off,'固定时刻应有可换下的场上球员');
      const on=s.players.find(p=>p.side===0&&!p.onPitch&&!p.played&&!p.sentOff&&p.injury!=='out'&&((p.role==='GK')===(off.role==='GK')));
      assert.ok(on,'固定时刻应有门将/外场位置匹配的替补');
      assert.ok(read().sub(off.id,on.id),'固定时刻换人合法');
    });
    operations.push('10:00 substitution');
    atGameTime(s,900,()=>{assert.ok(read().formation(0,'4-2-3-1'),'固定时刻切换阵型合法');});
    operations.push('15:00 formation=4-2-3-1');
  }
  // 在目标模式生效前结束已开始的庆祝/回放，确保镜头事件边界明确。
  let settleSteps=0;
  while(!s.done&&(s.phase==='goal'||read().replay)){
    tick();
    if(read().replay)read().skipReplay();
    if(++settleSteps>Math.ceil(s.p.goalPause*20)+50)throw Error('无法在模式切换前结束暖场回放');
  }
  const watchStart=s.t;
  read().setWatchMode(mode);
  if(mode!=='instant'){
    read().setSpeed(0);
    const t=s.t;
    tick();tick();
    assert.equal(s.t,t);
    assert.equal(read().watchMode,mode);
    read().setSpeed(1);
    assert.equal(read().watchMode,mode);
    read().openGuide();
    tick();tick();
    assert.equal(s.t,t);
    read().closeGuide();
  }
  let aerialFrames=0, keeperFrames=0;
  let count=0, goalReplays=0,nonGoalClips=0,maxFrames=0,lastEnd=-1, paused=0;
  let celebration=0, maxCelebration=0;
  const liveRestarts=new Set<number>();
  const ids=new Set<number>();
  const sample=reboundCases.find(c=>c.seed===seed);
  const clips:{id:number;from:number;to:number}[]=[];
  for(let i=0;i<120000;i++){
    const before=s.t;
    const restart=s.restart;
    tick();
    if(before+1e-6>=watchStart&&restart && !s.restart && s.phase==='play' && s.t-before<.11) {
      const gx=s.dir[restart.side]===1?105:0;
      if (restart.type==='penalty'||(restart.type==='freekick'&&Math.hypot(gx-restart.x,34-restart.y)<30)||
        (mode==='extended'&&restart.type==='corner')) liveRestarts.add(restart.at);
    }
    celebration=s.phase==='goal'?celebration+1:0;
    maxCelebration=Math.max(maxCelebration,celebration);
    const clip=read().replay;
    if(clip) {
      const event=s.events[clip.id],t=s.t;
      assert.ok(!ids.has(clip.id),'镜头重复');
      ids.add(clip.id);
      assert.notEqual(event.type,'shot','起脚时提前中断');
      if(mode==='goals'||mode==='full')assert.equal(event.type,'goal');
      if(event.type==='goal')goalReplays++;
      const poses=clip.frames;
      if(event.type==='goal'){
        const shot=s.events.slice(0,clip.id).reverse().find(q=>q.type==='shot'&&q.side===event.side&&q.player===event.player);
        if(shot){
          assert.ok(poses[0].t<=shot.t-0.2,'进球回放缺少起脚前情 '+seed+' '+mode+' '+clip.id);
          assert.ok(poses.at(-1)!.t>=shot.t-1e-6,'进球回放缺少射门 '+seed+' '+mode+' '+clip.id);
        }
      }
      if(event.type!=='goal'){
        nonGoalClips++;
        assert.ok(poses.at(-1)!.t-poses[0].t<=5.21,'非进球关键镜头前情过长 '+seed+' '+mode+' '+clip.id);
      }
      for(const frame of poses){
        const cue=frame.aerial;
        if(!cue)continue;
        aerialFrames++;
        assert.equal(frame.holder,-1,'high delivery already held');
        assert.ok(Number.isFinite(cue.x+cue.y+cue.seconds)&&cue.seconds>=0&&cue.seconds<=1.25);
        for(const id of [cue.runner,cue.marker,cue.keeper])if(id>=0){
          assert.ok(frame.on[id] && Number.isFinite(frame.x[id]+frame.y[id]),'absent player in aerial cue');
        }
        if(cue.runner>=0&&cue.marker>=0)assert.notEqual(s.players[cue.runner].side,s.players[cue.marker].side);
        if(cue.keeper>=0)keeperFrames++;
      }
      assert.ok(poses.length>=2&&poses.length<=144);
      assert.ok(poses.every(p=>p.facing.length===s.players.length&&p.facing.every(Number.isFinite)),'无效朝向');
      assert.ok(poses[0].t>=lastEnd-1e-6, '相邻回放时间重叠');
      assert.ok(poses.every((p,j)=>!j||p.t>poses[j-1].t&&p.t-poses[j-1].t<.201),'回放跨越死球');
      assert.ok(poses.at(-1)!.t-poses[0].t<14.01);
      lastEnd=poses.at(-1)!.t;
      clips.push({id:clip.id,from:poses[0].t,to:lastEnd});
      maxFrames=Math.max(maxFrames,poses.length);
      read().toggleReplay();
      assert.ok(read().replayPaused);
      tick();tick();
      assert.equal(s.t,t);
      read().toggleReplay();
      read().skipReplay();
      paused++;count++;
    }
    if(s.done && read().fullOpen && !read().replay){
      // 终场当步进球可能还在等待展示。
      tick();
      if(!read().replay)break;
    }
  }
  assert.ok(s.done&&read().fullOpen,'自动推进未走到终场 '+mode);
  const viewedGoals=s.events.filter(e=>e.type==='goal'&&e.t>=watchStart).length;
  if(!manage)assert.equal(goalReplays,mode==='instant'?0:s.stats[0].goals+s.stats[1].goals,'进球录像缺失 '+mode);
  else {
    const viewedGoalReplays=clips.filter(c=>s.events[c.id]?.type==='goal'&&s.events[c.id].t>=watchStart).length;
    assert.equal(viewedGoalReplays,mode==='instant'?0:viewedGoals,'模式开始后进球录像缺失 '+mode);
  }
  assert.ok(mode==='full'||maxCelebration<=25,'自动镜头卡在进球庆祝 '+mode);
  const signature=JSON.stringify([s.stats,s.events,s.timeline,s.processSamples,s.activity,s.possessionRuns,s.players.map(q=>q.st),s.subsUsed,s.tactics,s.formation,s.coach,(s.rng as unknown as {a:number}).a]);
  if(mode==='key'||mode==='extended') {
    if(sample) {
      const {outcome}=sample;
      const first=s.events.findIndex((shot,i,events)=>{
        const save=events[i+1], next=events[i+2], end=events[i+3];
        return i===sample.first && shot.type==='shot' && save?.type==='save' &&
          (watchQualifies('key',shot) || watchQualifies('key',save)) &&
          next?.type==='shot' && next.side===shot.side && next.half===shot.half &&
          next.t>save.t && next.t-save.t<=3+1e-6 && end?.type===outcome;
      });
      assert.ok(first>=0,'缺少符合关键镜头条件的连续射门 '+seed+' '+outcome);
      const last=first+3;
      const chain=s.events.slice(first,last+1);
      assert.deepEqual(chain.map(e=>e.type),['shot','save','shot',outcome],'连续射门样本变化 '+seed);
      assert.equal(chain[0].side,chain[2].side);
      assert.ok(Number.isInteger(chain[0].shotChain)&&Number.isInteger(chain[2].shotChain));
      assert.equal(chain[0].shotChain!==chain[2].shotChain,sample.separate,'补射前的实际控球变化与样本不一致');
      const selected=clips.filter(c=>c.id>=first&&c.id<=last);
      const label=seed+' '+mode+' '+JSON.stringify(selected);
      if ('separate' in sample && sample.separate) {
        assert.deepEqual(selected.map(c=>c.id),[first+1,last],'丢失并夺回球权后应拆分为两个镜头 '+label);
        assert.ok(selected[1].from>=selected[0].to-1e-6 && selected[1].to>=chain[3].t-1e-6);
      } else {
      assert.deepEqual(selected.map(c=>c.id),[last],'连续射门应以最后一脚合并为一个镜头 '+label);
      assert.ok(selected[0].from<=chain[0].t-.1+1e-6&&selected[0].to>=chain.at(-1)!.t-1e-6,'补射镜头缺少前情或结局 '+label);
      }
      console.log('PASS 连续射门',label);
    }
    const due=s.events.filter(e=>e.type==='penalty'||(e.type==='freekick'&&Math.hypot((e.attackDir===1?105:0)-e.x,34-e.y)<30)||
      (mode==='extended'&&e.type==='corner')).filter(e=>e.t>=watchStart).filter(e=>{
      const end=s.events.find(q=>q.half===e.half&&(q.type==='half'||q.type==='full'))!;
      const delay=e.type==='corner'?s.p.cornerPause:e.type==='penalty'?s.p.penaltyPause:s.p.freekickPause;
      return e.t+delay<end.t-.11;
    });
    assert.ok(liveRestarts.size>=due.length,'漏播危险定位球 '+mode+' '+liveRestarts.size+'/'+due.length);
  }
  report.push({seed,operations,mode,score:s.stats.map(t=>t.goals),count,goalReplays,nonGoalClips,paused,maxFrames,events:s.events.length,maxCelebration:maxCelebration/10,liveRestarts:liveRestarts.size,aerialFrames,keeperFrames});
  read().backToSetup();
  return signature;
}
for(const {seed} of reboundCases) {
  const baseline=play(seed,'instant');
  for(const {key:mode} of WATCH_MODES.filter(m=>m.key!=='instant')) {
    assert.equal(play(seed,mode)===baseline,true,'连续射门改变比赛 '+seed+' '+mode);
  }
}
for(const seed of [20261222,20261223,20261224]){
  const baseline=play(seed,'instant');
  for(const m of WATCH_MODES.filter(x=>x.key!=='instant')){
    const result=play(seed,m.key);
    assert.ok(result===baseline,'观赛改变比赛 '+seed+' '+m.key);
  }
}
for(const seed of [20261222,20261223,20261224]){
  const baseline=play(seed,'instant',true);
  for(const m of WATCH_MODES.filter(x=>x.key!=='instant')){
    const result=play(seed,m.key,true);
    assert.ok(result===baseline,'相同比赛中途操作被观赛改变 '+seed+' '+m.key);
  }
}
assert.ok(report.some(r=>r.goalReplays>0));
assert.ok(report.some(r=>r.nonGoalClips>0),'需要包含非进球关键镜头以验证横传铺垫已缩短');
assert.ok(report.some(r=>r.mode==='key'&&r.maxFrames>=80));
assert.ok(report.some(r=>r.mode==='key'&&r.liveRestarts>0));
console.table(report);
assert.ok(report.some(r=>r.aerialFrames>0)&&report.some(r=>r.keeperFrames>0),'需要包含实际的高球争顶和门将出击');
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n');
