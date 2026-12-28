import { TICK } from '../src/engine/consts';
import { processKeys,processWindow } from '../src/engine/process';
import assert from 'node:assert/strict';
import {createMatch, demoTeams, RNG, startMatch, runToEnd} from '../src/engine/engine';
import {shotContext,buildXgSeries, shotLocation, adjustmentWindows,periodOverview,matchObservations} from '../src/ui/matchReport';
import {parallel} from './lib/parallel';

const n=+(process.argv[2]??24);
const rows=await parallel(import.meta.url,n,i=>{
  const s=createMatch(demoTeams(new RNG(1731+i)),28764+i);
  startMatch(s);
  runToEnd(s);
  const chart=buildXgSeries(s);
  const half=s.events.find(e=>e.type==='half')!;
  assert.ok(s.done&&half);
  assert.ok(Math.abs(chart.duration-half.clock-(s.clock-2700))<.2);
  assert.ok(s.timeline.every((p,j)=>!j || p.elapsed>s.timeline[j-1].elapsed));
  assert.ok(Math.abs(s.timeline.at(-1)!.elapsed-chart.duration)<1e-5);
  const owned=[0,0];
  for(const [j,run] of s.possessionRuns.entries()){
    assert.ok(run.startTick<run.endTick&&(!j||s.possessionRuns[j-1].endTick<=run.startTick));
    owned[run.side]+=run.endTick-run.startTick;
  }
  assert.deepEqual(owned,s.possTicks);
  const periods=periodOverview(s);
  assert.equal(periods.length,6);
  for(const side of [0,1] as const) {
    const sums=periods.reduce((acc,row)=>({
      shots:acc.shots+row.shots[side],goals:acc.goals+row.goals[side],
      xg:acc.xg+row.xg[side],ticks:acc.ticks+row.ticks[side],
    }),{shots:0,goals:0,xg:0,ticks:0});
    assert.equal(sums.shots,s.stats[side].shots);
    assert.equal(sums.goals,s.stats[side].goals);
    assert.ok(Math.abs(sums.xg-s.stats[side].xg)<1e-6);
    assert.equal(sums.ticks,s.possTicks[side]);
    const notes=matchObservations(s,side);
    assert.ok(notes.length>=2&&notes.every(n=>!/(NaN|Infinity|undefined)/.test(n.body)));
    for(const [index,team] of [side,1-side].entries()) {
      const choice=notes[index].shot;
      assert.equal(!!choice,s.stats[team].shots>0);
      if(!choice)continue;
      assert.equal(s.events[choice.id].type,'shot');
      assert.equal(choice.side,team);
      if(index===1){
        const peak=periods.reduce((a,b)=>a.xg[team]>=b.xg[team]?a:b);
        assert.ok(notes[index].body.includes(peak.label));
        const minute=(choice.half-1)*45+Math.min(44,Math.floor((choice.clock-(choice.half-1)*2700+1e-6)/60));
        assert.equal(Math.floor(minute/15),periods.indexOf(peak));
      }
    }
  }
  assert.equal(s.matchTicks,Math.round(chart.duration*10));
  const marks=s.processSamples;
  assert.equal(marks[0].at,0);assert.ok(Math.abs(marks.at(-1)!.at-chart.duration)<.0001);
  for(const [index,m] of marks.entries()){
    if(!index)continue;
    const prev=marks[index-1];
    assert.ok(m.at>prev.at&&m.at-prev.at<=5.0001);
    for(const side of [0,1] as const)for(const key of processKeys)assert.ok(m.sides[side][key]>=prev.sides[side][key]);
  }
  for(const side of [0,1] as const){
    const full=processWindow(s,side,0,chart.duration)!;
    const team=s.stats[side];
    assert.equal(full.passes,team.passes);
    assert.equal(full.highWins,team.highWins);
    assert.equal(full.crosses,team.crosses);
    for(const key of ['overlapReceives','cutbacks','counterShots','counters'] as const)
      assert.equal(full[key],team[key]);
    assert.equal(full.overlaps,team.overlapRuns);
    assert.equal(full.pressTicks,team.pressTicks);
    assert.equal(full.wideShare,team.passes?team.widePasses/team.passes:null);
    assert.equal(full.pressure,team.pressTicks?team.highPressTicks/team.pressTicks:null);
    assert.equal(full.line,team.lineSamples?team.lineSum/team.lineSamples:null);
  }
  let goals=0;
  for(const side of [0,1] as const) {
    const pts=chart.series[side];
    assert.equal(pts.length,s.stats[side].shots);
    assert.equal(pts.filter(p=>p.goal).length,s.stats[side].goals);
    assert.equal(pts.at(-1)?.xg??0,s.stats[side].xg);
    for(const p of pts) {
      const e=p.event;
      const [u,w]=shotLocation(e);
      const dir=e.half===1?(side===0?1:-1):(side===0?-1:1);
      assert.deepEqual([u,w],dir===1?[e.x,e.y]:[105-e.x,68-e.y]);
      const context=shotContext(e);
      const frame=e.shotFrame;
      assert.ok(frame&&context,'a recorded attempt should have its own positions');
      const shooter=frame.players.find(q=>q.id===e.player);
      assert.ok(shooter?.attacking);
      assert.deepEqual([shooter.u,shooter.w],[u,w],'freeze in attacking coordinates before a side change');
      assert.ok(frame.players.every(q=>q.attacking===(s.players[q.id].side===e.side)));
      assert.equal(new Set(frame.players.map(q=>q.id)).size,frame.players.length);
      assert.ok(frame.players.length<=22);
      const inside=(x:number,y:number)=>x>=context.view.left&&x<=context.view.left+context.view.width&&
        y>=context.view.top&&y<=context.view.top+context.view.height;
      assert.ok(inside(u,w)&&inside(105,30.34)&&inside(105,37.66),'the shot and goal must be in view');
      if(context.keeper){
        assert.ok(inside(context.keeper.u,context.keeper.w));
        assert.ok(Math.abs(context.depth!-e.keeperDepth!)<1e-6,'depth must survive half-time and substitutions');
      }
      if(e.result==='blocked')assert.ok(context.blocker&&frame.screens>0&&context.blocker.id!==e.player);
      if(e.shotKind==='penalty')assert.equal(context.comparison,null);
      if(e.shotKind==='header')assert.ok(frame.ballHeight>0,'header height recorded before ball resets');
      if(context.defender) {
        const opposing=frame.players.filter(q=>!q.attacking&&!q.keeper);
        const distance=Math.min(...opposing.map(q=>Math.hypot(q.u-u,q.w-w)));
        assert.ok(Math.abs(context.pressure!-distance)<1e-6,'nearest opponent incorrect after substitution');
      }
      assert.equal(shotContext({...e,shotFrame:undefined}),null,'historic matches have no freeze frame');
      assert.ok(p.t>=0&&p.t<=chart.duration);
      if(p.goal)goals++;
    }
  }
  const changes=s.events.filter(e=>e.type==='tactic');
  for(const change of changes) {
    const windows=adjustmentWindows(s,change);
    const seconds=(e:typeof change)=>e.half===1?e.clock:half.clock+e.clock-2700;
    const at=seconds(change);
    const available=Math.max(0,Math.min(720,at,s.matchTicks*TICK-at));
    assert.ok(Math.abs(windows[0].minutes-windows[1].minutes)<1e-6);
    for(const [index,w] of windows.entries()){
      assert.ok(Math.abs(60*w.minutes-available)<1e-5);
      const all=s.events.filter(e=>e.type==='shot'&&(index?e.id>change.id:e.id<change.id)&&Math.abs(seconds(e)-at)<=available+1e-6);
      assert.equal(w.shots,all.filter(e=>e.side===change.side).length);
      assert.ok(Math.abs(w.xg+w.against-all.reduce((a,e)=>a+e.xg,0))<1e-6);
      if(w.minutes>=4){
        assert.ok(w.process && w.process.passes>=0);
        assert.ok(Math.abs(w.process.to-w.process.from-60*w.minutes)<5.0001);
        assert.ok(w.process.pressure===null||w.process.pressure>=0&&w.process.pressure<=1);
        assert.ok(w.process.wideShare===null||w.process.wideShare>=0&&w.process.wideShare<=1);
      }
      assert.ok(w.minutes>=0&&w.minutes<=12.001);
      assert.ok(w.possession===null||w.possession>=0&&w.possession<=1);
    }
  }
  return {goals,shots:s.stats[0].shots+s.stats[1].shots,windows:2*changes.length};
});
if(rows)console.log('PASS 赛后事件与坐标校验',n,rows.reduce((a,r)=>({goals:a.goals+r.goals,shots:a.shots+r.shots,windows:a.windows+r.windows})));
