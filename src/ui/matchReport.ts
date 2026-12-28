import { processWindow } from '../engine/process';
import { PITCH_L, PITCH_W, HALF_SEC, TICK } from '../engine/consts';
import type { MatchEvent, MatchState } from '../engine/types';

export function shotLocation(e:MatchEvent):[number,number] {
  return [e.attackDir===-1 ? PITCH_L-e.x : e.x,e.attackW??(e.attackDir===-1?PITCH_W-e.y:e.y)];
}

/** 真实比赛经过时间保留两次补时，只扣除中场休息。 */
function reportClock(s:MatchState) {
  const half=s.events.find(e=>e.type==='half')?.t ?? HALF_SEC;
  const breakTime=s.halfBreak;
  const at=(e:MatchEvent)=>e.half===2?e.t-breakTime:Math.min(half,e.t);
  return {half,at,duration:Math.max(TICK,s.t-breakTime)};
}

export function buildXgSeries(s:MatchState) {
  const clock=reportClock(s);
  type Step={t:number;xg:number;goal:boolean;event:MatchEvent};
  const series:[Step[],Step[]]=[[],[]];
  const sums=[0,0];
  for(const e of s.events) {
    if(e.type!=='shot')continue;
    sums[e.side]+=e.xg;
    series[e.side].push({t:clock.at(e),xg:sums[e.side],goal:e.result==='goal',event:e});
  }
  return {series,half:clock.half,duration:clock.duration};
}

export function adjustmentWindows(s:MatchState,e:MatchEvent) {
  const clock=reportClock(s);
  const t=clock.at(e);
  const span=Math.max(0,Math.min(720,t,clock.duration-t));
  const sample=(before:boolean)=>{
    const lo=before?t-span:t;
    const hi=before?t:t+span;
    const shots=s.events.filter(q=>q.type==='shot'&&(before?q.id<e.id:q.id>e.id)&&clock.at(q)>=lo-1e-6&&clock.at(q)<=hi+1e-6);
    const mine=shots.filter(q=>q.side===e.side);
    const against=shots.filter(q=>q.side!==e.side);
    const total=(events:MatchEvent[])=>events.reduce((v,q)=>v+q.xg,0);
    const ticks=[0,0];
    const first=Math.round(lo/TICK),last=Math.round(hi/TICK);
    for (const run of s.possessionRuns) {
      if (run.startTick>=last)break;
      ticks[run.side]+=Math.max(0, Math.min(run.endTick,last)-Math.max(run.startTick,first));
    }
    const live=ticks[0]+ticks[1];
    const process=processWindow(s,e.side,lo,hi);
    const context=s.events.filter(q=>(before?q.id<e.id:q.id>e.id)&&clock.at(q)>=lo-1e-6&&clock.at(q)<=hi+1e-6&&
      (q.type==='tactic'||q.type==='sub'||(q.type==='card'&&q.card==='red'))).length;
    return {minutes:(hi-lo)/60,process,context,shots:mine.length,xg:total(mine),against:total(against),
      possession:live>0?ticks[e.side]/live:null};
  };
  return [sample(true),sample(false)] as const;
}

/** 点击半径由屏幕像素换算。重复点按同一区域可轮选距离很近的射门。 */
export function nearbyShots(shots:MatchEvent[],x:number,y:number,radius:number) {
  return shots.map(e=>{
    const [u,w]=shotLocation(e);
    return {id:e.id,dist:Math.hypot(u-x,w-y)};
  }).filter(p=>p.dist<=radius).sort((a,b)=>a.dist-b.dist||a.id-b.id).map(p=>p.id);
}


/** 赛后每条观察都保留对应射门。机会大小按射前 xG 衡量，点球单独计算。 */
export function matchObservations(s:MatchState,side:0|1) {
  const other=side===0?1:0;
  const st=s.stats[side];
  const all=s.events.filter(e=>e.type==='shot');
  const own=all.filter(e=>e.side===side);
  const against=all.filter(e=>e.side===other);
  const nonPenalty=own.filter(e=>e.shotKind!=='penalty');
  const open=own.filter(e=>e.shotKind==='open');
  const box=open.filter(e=>{
    const [u,w]=shotLocation(e);
    return u>=PITCH_L-16.5&&Math.abs(w-PITCH_W/2)<=20.16;
  });
  const xg=(shots:MatchEvent[])=>shots.reduce((a,e)=>a+e.xg,0);
  const best=(shots:MatchEvent[])=>shots.reduce<MatchEvent|undefined>((a,e)=>!a||e.xg>a.xg?e:a,undefined);
  const observations:{title:string;body:string;shot?:MatchEvent}[]=[];
  const count=nonPenalty.length;
  const average=count?xg(nonPenalty)/count:0;
  const penalties=own.length-count;
  const quality=count?`每脚非点球射门平均 ${average.toFixed(2)} xG。`:'';
  const setPieces=penalties?`其中 ${penalties} 次点球。`:'';
  const chance=best(nonPenalty)??best(own);
  let attack='';
  if(!count)attack='尝试让一名中场前插，在禁区前接应中锋回做。';
  else if(open.length>=4&&box.length*2<open.length)
    attack=`运动战 ${open.length} 脚中只有 ${box.length} 脚在禁区内。可降低远射倾向，让边路多找倒三角。`;
  else if(st.blocked>=3&&st.blocked>=st.shots*.3)
    attack=`${st.blocked} 脚被封堵。可先横传拉开防线，再让后插上的队友起脚。`;
  else if(count<8)attack='可让一名中场前插，为中锋增加一个接应点。';
  else if(average<.085)attack='可减少勉强起脚，优先寻找禁区内的回做。';
  else if(open.length)attack=`运动战 ${open.length} 脚中有 ${box.length} 脚来自禁区内。可复看最有威胁的机会，找出最后一传的空间。`;
  else attack='复看最有威胁的机会，检查门前的包抄位置。';
  observations.push({title:'机会质量',body:`${st.shots} 次射门，${st.onTarget} 次射正，合计 ${st.xg.toFixed(2)} xG。`+setPieces+quality+attack,shot:chance});

  // 和分段表使用相同边界，避免补时与下半场重叠。
  const rows=periodOverview(s);
  const peak=rows.reduce((a,row)=>row.xg[other]>a.xg[other]?row:a);
  const oppChance=best(against.filter(e=>periodIndex(e)===rows.indexOf(peak)));
  if (oppChance) {
    const area=oppChance.shotKind==='penalty'?'这段时间有点球，先检查禁区内的犯规。':
      oppChance.shotKind==='header'?'这段最危险的是头球，检查后点盯人和争顶分工。':
      oppChance.shotKind==='freekick'?'留意禁区前沿的犯规和定位球站位。':
      oppChance.oneOnOne?'对手获得了单刀，检查中卫身后和门将出击时机。':
      '复看最危险的一脚，检查后腰与中卫之间的空当。';
    observations.push({title:'防守压力',body:`${peak.label} 对手有 ${peak.shots[other]} 次射门，合计 ${peak.xg[other].toFixed(2)} xG。`+area,shot:oppChance});
  } else if(!against.length) {
    observations.push({title:'防守表现',body:'对手全场 0 次射门，可保留当前防守分工。'});
  }
  if(st.reds||st.fouls>=15&&st.yellows>=3)
    observations.push({title:'防守纪律',body:`全场 ${st.fouls} 次犯规、${st.yellows} 张黄牌、${st.reds} 张红牌。可让已吃牌的球员减少冒险上抢，必要时换人。`});
  else if(st.offsides>=4)
    observations.push({title:'前插时机',body:`全场越位 ${st.offsides} 次。可让中锋多接脚下球，等持球人转身后再启动。`});
  else if(st.pressTicks>0&&st.highPressTicks>st.pressTicks*.55)
    observations.push({title:'逼抢位置',body:`高位逼抢占全部逼抢时间的 ${Math.round(st.highPressTicks/st.pressTicks*100)}%。末段可先查看前场球员体能，再决定是否继续施压。`});
  return observations;
}

/** 每半场的补时计入该半场最后一段。 */
function periodIndex(e:MatchEvent) {
  const h=e.half-1;
  const ticks=Math.max(0,Math.round((e.clock-h*HALF_SEC)/TICK));
  return h*3+Math.min(2,Math.floor(ticks/(900/TICK)));
}

export function periodOverview(s:MatchState) {
  const clock=reportClock(s);
  const rows=[];
  for(const half of [1,2] as const) {
    const start=half===1?0:clock.half;
    const end=half===1?clock.half:clock.duration;
    for(let i=0;i<3;i++) {
      const from=start+i*900,to=i===2?end:start+(i+1)*900;
      const ticks=[0,0],goals=[0,0],shots=[0,0],xg=[0,0];
      const lo=Math.round(from/TICK),hi=Math.round(to/TICK);
      for(const run of s.possessionRuns) {
        if(run.startTick>=hi)break;
        ticks[run.side]+=Math.max(0,Math.min(hi,run.endTick)-Math.max(lo,run.startTick));
      }
      for(const e of s.events) {
        if(e.type!=='shot'||periodIndex(e)!==rows.length)continue;
        shots[e.side]++;
        xg[e.side]+=e.xg;
        if(e.result==='goal')goals[e.side]++;
      }
      const minute=(half-1)*45+i*15;
      rows.push({label:minute+1+'–'+(minute+15)+(i===2?'+':'')+'′',ticks,goals,shots,xg});
    }
  }
  return rows;
}

/** 起脚时防守者的距离和门将位置。站位比较使用相同防守、射手与射门角度。 */
export function shotContext(e:MatchEvent) {
  const frame=e.shotFrame;
  if(e.type!=='shot'||!frame)return null;
  const [u,w]=shotLocation(e);
  const keeper=frame.players.find(p=>!p.attacking&&p.keeper);
  const defender=frame.players.find(p=>p.id===frame.nearest&&!p.attacking&&!p.keeper);
  const blocker=frame.players.find(p=>p.id===frame.blocker&&!p.attacking&&!p.keeper);
  const provider=frame.players.find(p=>p.id===frame.provider&&p.attacking&&p.id!==e.player);
  const pressure=defender ? Math.hypot(u-defender.u,w-defender.w) : null;
  const depth=keeper ? Math.abs(PITCH_L-keeper.u) : null;
  const comparison=e.shotKind!=='penalty' && keeper && e.positionXg!==undefined
    ? e.xg-e.positionXg : null;
  const status=!keeper ? '门将缺位' : e.keeperBeaten ? '射手已越过门将'
    : e.keeperRecovering && e.keeperExposure===1 ? '门将来不及复位'
    : e.keeperExposure===1 ? '门将无法覆盖射门角度'
    : comparison!==null && comparison>=.025 ? '门将未封住角度' : '';
  // Both posts and the shooter must fit even on a wide shot.
  const left=Math.max(-1,Math.min(u-6,keeper ? keeper.u-3 : 105,80));
  const top=Math.max(-1,Math.min(16,w-4,keeper ? keeper.w-3 : 68));
  const bottom=Math.min(69,Math.max(52,w+4,keeper ? keeper.w+3 : 0));
  return {keeper,defender,provider,blocker,pressure,depth,comparison,status,
    view:{left,top,width:108-left,height:bottom-top}};
}
