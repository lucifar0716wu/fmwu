import { PlayerActivity } from './PlayerActivity';
import { ShotScene } from './ShotScene';
import { processRows } from './processRows';
import { PROGRESSION_WINDOW, SHOT_WINDOW } from '../engine/transitions';
import { useRef, useState } from 'react';
import type { MatchEvent, MatchState, Side } from '../engine/types';
import { eligible, ranked } from '../engine/ratings';
import { fmtMatchMinute, ratingColor, ROLE_LABEL } from './format';
import { buildXgSeries, shotLocation, adjustmentWindows, nearbyShots, periodOverview, matchObservations } from './matchReport';

const resultNames = { goal:'进球', blocked:'被封堵', post:'击中门框', off:'偏出', saved:'被扑出' };
function ShotMap({s,side,initial}:{s:MatchState;side:Side;initial:number}) {
  const shots = s.events.filter(e => e.type === 'shot' && e.side === side);
  const [selected,setSelected]=useState(initial);
  const [near,setNear]=useState<{x:number;y:number;ids:number[]}|null>(null);
  const active=shots.find(e=>e.id===selected) ?? shots.find(e=>e.result==='goal') ?? shots[0];
  function choose(id:number) {
    setNear(null);
    setSelected(id);
  }
  function pick(ev:React.MouseEvent<SVGSVGElement>) {
    const svg=ev.currentTarget;
    const matrix=svg.getScreenCTM();
    if(!matrix||!shots.length)return;
    const cursor=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(matrix.inverse());
    const scale=Math.hypot(matrix.a,matrix.b);
    const x=cursor.x-2,y=cursor.y-2;
    const repeat=near&&Math.hypot(x-near.x,y-near.y)*scale<6;
    const ids=repeat?near.ids:nearbyShots(shots,x,y,Math.max(3.4,13/scale));
    if(!ids.length){setNear(null);return;}
    const index=repeat?(ids.indexOf(selected)+1)%ids.length:0;
    setSelected(ids[index]);
    if(!repeat)setNear({x,y,ids});
  }
  const detail=(e:MatchEvent)=>`${fmtMatchMinute(e.clock,e.half)} · ${s.players[e.player]?.name ?? ''} · ${e.result ? resultNames[e.result] : '射门'} · xG ${e.xg.toFixed(2)}`;
  return <div className="analysis-map-wrap">
    <svg onClick={pick} className="analysis-map" viewBox="0 0 109 72" role="group" aria-label={s.teams[side].name+' 射门分布，向右进攻'}>
      <rect x="2" y="2" width="105" height="68" rx="1" className="map-pitch" />
      <path d="M54.5 2v68 M2 15.84h16.5v40.32H2 M107 15.84H90.5v40.32H107 M2 26.84h5.5v18.32H2 M107 26.84h-5.5v18.32H107 M90.5 28.7a9.15 9.15 0 0 0 0 14.6 M18.5 28.7a9.15 9.15 0 0 1 0 14.6" className="map-lines" />
      <circle cx="54.5" cy="36" r="9.15" className="map-lines" />
      <path d="M107 32.34h1.5v7.32H107" className="map-lines" />
      {shots.map(e => {
        const [u,w]=shotLocation(e);
        const css=e.result==='goal'?'shot-goal':e.result==='blocked'?'shot-block':e.result==='saved'?'shot-on':'shot-miss';
        return <g key={e.id} className="map-shot" data-shot={e.id} role="button" tabIndex={0}
          aria-label={detail(e)} aria-pressed={active?.id===e.id}
          onClick={ev=>{if(ev.detail===0){ev.stopPropagation();choose(e.id);}}}
          onKeyDown={ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();choose(e.id);}}}>
          <title>{detail(e)}</title>
          <circle cx={u+2} cy={w+2} r="3.4" fill="transparent"/>
          <circle cx={u+2} cy={w+2} r={e.result==='goal'?1.85:1+Math.sqrt(e.xg)*1.45} className={css}/>
        </g>;
      })}
      {active && <circle cx={shotLocation(active)[0]+2} cy={shotLocation(active)[1]+2} r="3.2"
        fill="none" stroke="white" strokeWidth=".55" pointerEvents="none" />}
    </svg>
    <div className="map-legend"><i className="shot-goal" /> 进球 <i className="shot-on" /> 扑救 <i className="shot-block" /> 封堵 <i className="shot-miss" /> 偏出 / 门柱 <span>进攻 →</span></div>
    {active ? <div className="shot-detail">
      <button type="button" aria-label="上一次射门" onClick={()=>choose(shots[(shots.indexOf(active)+shots.length-1)%shots.length].id)}>‹</button>
      <span aria-live="polite">{detail(active)}
        <small>{shots.indexOf(active)+1} / {shots.length} · {active.shotKind==='header'?'头球':active.shotKind==='penalty'?'点球':active.shotKind==='freekick'?'任意球':active.oneOnOne?'单刀':'运动战'} · {Math.round(Math.hypot(105-shotLocation(active)[0],34-shotLocation(active)[1]))} 米</small>
        {near&&near.ids.length>1&&<small>附近 {near.ids.length} 次射门，再点同一处切换</small>}
      </span>
      <button type="button" aria-label="下一次射门" onClick={()=>choose(shots[(shots.indexOf(active)+1)%shots.length].id)}>›</button>
    </div>:<p className="analysis-empty">本场没有射门</p>}
    {active && <ShotScene s={s} event={active}/>}
  </div>;
}

function PeriodTable({s}:{s:MatchState}) {
  return <div className="period-summary">
    <table aria-label="按十五分钟对比双方进攻与控球">
      <thead><tr><th>时段</th><th>进球</th><th>射门</th><th>xG</th><th>控球 %</th></tr></thead>
      <tbody>{periodOverview(s).map((row,i)=>{
        const total=row.ticks[0]+row.ticks[1];
        const hp=total?Math.round(row.ticks[0]/total*100):null;
        const pair=(left:number|string,right:number|string)=><><span className="xg-home">{left}</span><i> / </i><span className="xg-away">{right}</span></>;
        return <tr key={i}>
          <th scope="row">{row.label}</th>
          <td>{pair(row.goals[0],row.goals[1])}</td>
          <td>{pair(row.shots[0],row.shots[1])}</td>
          <td>{pair(row.xg[0].toFixed(2),row.xg[1].toFixed(2))}</td>
          <td>{hp===null?'—':pair(hp,100-hp)}</td>
        </tr>;
      })}</tbody>
    </table>
    <p className="analysis-footnote">左侧为 {s.teams[0].short}，右侧为 {s.teams[1].short}。每半场末段包含补时，控球按活球时间统计。</p>
  </div>;
}

function XgTimeline({ s }: { s: MatchState }) {
  const chart=buildXgSeries(s);
  const max=Math.max(1,Math.ceil(Math.max(s.stats[0].xg,s.stats[1].xg)*2)/2);
  const px=(t:number)=>24+286*t/chart.duration;
  const py=(v:number)=>123-106*v/max;
  const path=(side:Side)=>'M24 123 '+chart.series[side].map(p=>'H'+px(p.t).toFixed(2)+' V'+py(p.xg).toFixed(2)).join(' ')+' H310';
  const half=px(chart.half);
  return <svg className="analysis-chart" viewBox="0 0 320 145" role="img" aria-label="双方累计 xG 比赛走势，圆点为进球">
    {[0,max/2,max].map(v=><g key={v}><path d={`M24 ${py(v)}H310`} className="chart-grid"/>
      <text x="20" y={py(v)+3} textAnchor="end">{+v.toFixed(2)}</text></g>)}
    <path d={`M${half} 12V125`} className="chart-grid"/>
    {([0,1] as const).map(side=><g key={side} className={side?'chart-away-team':'chart-home-team'}>
      <path d={path(side)} className={side?'chart-away':'chart-home'} />
      {chart.series[side].filter(p=>p.goal).map(p=><circle key={p.event.id} cx={px(p.t)} cy={py(p.xg)} r="3.3" className={side?'chart-away-point':'chart-home-point'}>
        <title>{`${s.teams[side].short} · ${minuteLabel(p.event)} · ${s.players[p.event.player].name} · 累计 xG ${p.xg.toFixed(2)}`}</title>
      </circle>)}
    </g>)}
    <text x="24" y="139">0′</text><text x={half} y="139" textAnchor="middle">半场</text><text x="310" y="139" textAnchor="end">终场</text>
  </svg>;
}

function RatingList({ s, side }: { s: MatchState; side: Side }) {
  const players = [...ranked(s).filter(p=>p.side===side), ...s.players.filter(p=>p.side===side&&p.played&&!eligible(p))];
  const [active,setActive]=useState<number|null>(null);
  const display=active===null?null:s.players[active];
  const chart=useRef<HTMLDivElement>(null);
  return <>
  <div className="analysis-player-list">
    {players.map(p=>{
      const a=p.st;
      const role=p.slotRole;
      const contributions=[a.goals?`${a.goals} 球`:'',a.assists?`${a.assists} 助`:'',a.reds?'红牌':'',
        role==='GK'?`${a.saves} 扑救`:role==='DEF'?`${a.tackles} 抢断 · ${a.interceptions} 拦截`:
        role==='MID'?`${a.keyPasses} 关键传球 · ${a.passesOk} 成功传球`:`${a.shots} 射门 · xG ${a.xg.toFixed(2)}`].filter(Boolean);
      return <button type="button" key={p.id} className="analysis-player" data-id={p.id}
        aria-expanded={active===p.id} aria-label={p.name+' 的活动区域和评分 '+(a.rating?a.rating.toFixed(1):'暂无评分')}
        onClick={()=>{
          setActive(active===p.id?null:p.id);
          if(active!==p.id)requestAnimationFrame(()=>chart.current?.scrollIntoView({block:'start'}));
        }}>
        <span className="analysis-player-name"><span className="analysis-player-expand" aria-hidden="true">{active===p.id?'−':'+'}</span><b>{p.number}</b> {p.name} <small>{ROLE_LABEL[role]} · {Math.max(1,Math.round(a.seconds/60))}′</small></span>
        <span className="analysis-player-contribution">{contributions.join(' · ')}</span>
        <b className="prate" style={{color:a.rating?ratingColor(a.rating):undefined}}>{a.rating?a.rating.toFixed(1):'—'}</b>
      </button>;
    })}
  </div>
  {display&&<div className="activity-expanded" ref={chart}><PlayerActivity key={display.id} s={s} player={display}/></div>}
  </>;
}
function minuteLabel(e:MatchState['events'][number]): string {
  return fmtMatchMinute(e.clock, e.half);
}

function keyEvents(s:MatchState) {
  return s.events.filter(e=>e.type==='goal'||e.type==='card'||e.type==='sub'||e.type==='injury'||e.type==='penalty'||
    e.type==='post'||(e.type==='shot'&&(e.xg>=0.18||e.oneOnOne)&&e.result!=='goal'&&e.result!=='post'&&
      !(e.result==='saved'&&e.xg>=.12))||(e.type==='save'&&e.xg>=0.12));
}

function eventTitle(s:MatchState,e:MatchState['events'][number]):string {
  const prefix=e.side>=0?s.teams[e.side].short+' · ':'';
  if(e.type==='penalty')return prefix+'获得点球';
  if(e.type==='shot')return prefix+e.detail+' · '+(e.result?resultNames[e.result]:'危险机会')+' · xG '+e.xg.toFixed(2);
  return prefix+e.detail+(e.xg>0?' · xG '+e.xg.toFixed(2):'');
}


function ProcessComparison({before,after}:{before:ReturnType<typeof adjustmentWindows>[0];after:ReturnType<typeof adjustmentWindows>[1]}) {
  const a=before.process,b=after.process;
  if(!a||!b||Math.min(before.minutes,after.minutes)<4)return null;
  const count=before.context+after.context;
  return <details className="process-comparison">
    <summary>查看传球、逼抢、防线和反击变化</summary>
    <table aria-label="战术调整前后等长时段对比"><thead><tr><th scope="col">比赛数据</th><th scope="col">调整前</th><th scope="col">调整后</th></tr></thead>
      <tbody>{processRows.map(([label,value])=><tr key={label}><th scope="row">{label}</th><td>{value(a)}</td><td>{value(b)}</td></tr>)}</tbody>
    </table>
    <p>{count>0?'同期另有 '+count+' 次战术变动、换人或红牌。':''}传向边路按传球次数计算，高位逼抢按逼抢时间计算。中后场夺回球权后，{PROGRESSION_WINDOW} 秒内带球或接球推进至少 20 米并进入前场三区，计一次反击推进。该次控球在夺回后 {SHOT_WINDOW} 秒内完成射门，计一次反击射门。没有样本时显示 —。</p>
  </details>;
}

function AdjustmentWindows({s,events}:{s:MatchState;events:MatchEvent[]}) {
  if(!events.length)return <p className="analysis-empty">本场没有调整战术。</p>;
  return <div className="analysis-adjustments">
    {events.map(e=>{
      const [before,after]=adjustmentWindows(s,e);
      const summarize=(v:typeof before)=>v.minutes<4?'可比较时间不足 4 分钟':
        `${+v.minutes.toFixed(1)}′ · ${v.shots} 射门 · xG ${v.xg.toFixed(2)} · 对手 xG ${v.against.toFixed(2)} · 控球 ${v.possession===null?'—':Math.round(v.possession*100)+'%'}`;
      return <div className="analysis-adjustment" key={e.id}>
        <b>{minuteLabel(e)} · {s.teams[e.side].short}</b>
        {e.changes && !e.detail.endsWith(e.changes.join('、')) && <span>{e.detail}</span>}
        <span>{e.changes?.join(' · ')||e.detail}</span>
        <div className="adjustment-compare"><small>调整前 {summarize(before)}</small><small>调整后 {summarize(after)}</small></div>
        <ProcessComparison before={before} after={after} />
      </div>;
    })}
    <p className="analysis-footnote">前后各取最多 12 分钟，扣除中场休息。其他战术变化与场上人数也会影响数据。</p>
  </div>;
}
export function MatchAnalysis({s}:{s:MatchState}) {
  const maps=useRef<HTMLDivElement>(null);
  const [focus,setFocus]=useState([{id:-1,visit:0},{id:-1,visit:0}]);
  function review(e:MatchEvent) {
    setFocus(old=>old.map((prev,i)=>i===e.side?{id:e.id,visit:prev.visit+1}:prev));
    requestAnimationFrame(()=>{
      const el=maps.current?.querySelector<SVGGElement>('[data-shot="'+e.id+'"]');
      el?.closest('.analysis-map-card')?.scrollIntoView({block:'center'});
      el?.focus({preventScroll:true});
    });
  }
  const tactical=s.events.filter(e=>e.type==='tactic'&&e.t>0);
  const key=keyEvents(s).sort((a,b)=>a.t-b.t);
  return <div className="analysis">
    <h3 className="sec" data-section="走势">双方 xG 走势</h3>
    <div className="analysis-team-key"><span className="xg-home">● {s.teams[0].short} {s.stats[0].xg.toFixed(2)}</span><span className="xg-away">● {s.teams[1].short} {s.stats[1].xg.toFixed(2)}</span></div>
    <XgTimeline s={s}/>
    <p className="analysis-footnote">每次射门抬高一阶，实心圆标记进球。</p>
    <PeriodTable s={s}/>
    <h3 className="sec" data-section="事件">关键事件时间轴</h3>
    {key.length?<ol className="analysis-key-timeline">{key.map(e=><li key={e.id} className={`key-event ${e.type} ${e.card}`}>
      <time>{minuteLabel(e)}</time><span>{eventTitle(s,e)}</span>
    </li>)}</ol>:<p className="analysis-empty">本场没有进球、牌、换人、伤病或高威胁射门事件。</p>}
    <h3 className="sec" data-section="射门">射门地图</h3>
    <div className="analysis-maps" ref={maps}>{([0,1] as const).map(side=><div className="analysis-map-card" key={side}>
      <b>{s.teams[side].name} · {s.stats[side].shots} 次射门</b><ShotMap key={focus[side].visit} s={s} side={side} initial={focus[side].id}/>
    </div>)}</div>
    <h3 className="sec" data-section="战术">战术调整前后对比</h3>
    <AdjustmentWindows s={s} events={tactical}/>
    <h3 className="sec">进攻配合</h3>
    <div className="analysis-maps">{([0,1] as const).map(side=>{
      const a=s.stats[side];
      return <section className="analysis-advice combination-stats" key={side}>
        <b>{s.teams[side].name}</b>
        <dl>
          <div><dt>中后场夺回球权</dt><dd>{a.regainsInBuildUp}</dd></div>
          <div><dt>反击推进 / 反击射门</dt><dd>{a.counters} / {a.counterShots}</dd></div>
          <div><dt>套边跑动</dt><dd>{a.overlapRuns}</dd></div>
          <div><dt>套边接球 / 传向套边</dt><dd>{a.overlapReceives} / {a.overlapTargets}</dd></div>
          <div><dt>套边后传中或倒三角</dt><dd>{a.overlapDeliveries}</dd></div>
          <div><dt>运动战传中 / 倒三角</dt><dd>{a.crosses} / {a.cutbacks}</dd></div>
          <div><dt>后点头球 / 传向后点</dt><dd>{a.farFinishes} / {a.farTargets}</dd></div>
          {a.targetReceives>0 && <>
            <div><dt>支点接球 / 第三人启动</dt><dd>{a.targetReceives} / {a.thirdManRuns}</dd></div>
            <div><dt>做球成功 / 尝试</dt><dd>{a.layoffCompletions} / {a.layoffAttempts}</dd></div>
          </>}
        </dl>
        <p className="analysis-footnote">{a.overlapRuns>=8 && a.overlapTargets/a.overlapRuns<.12 ?
          '套边时较少得到传球。可让同侧边锋内切，给边后卫留出接球线路。':
          a.overlapReceives>=4 && !a.overlapDeliveries ? '套边接到球后缺少传中或倒三角，可安排中场后插上接应。':
          a.thirdManRuns>=4 && a.layoffCompletions<2 ? '支点与前插队员的配合较少完成，可缩短两人距离。':
          '套边后传中或倒三角只统计接球后 4 秒内的出球。'}</p>
      </section>;
    })}</div>
    <h3 className="sec">赛后观察</h3>
    <div className="analysis-maps">{([0,1] as const).map(side=><div className="analysis-advice" key={side}>
      <b>{s.teams[side].name}</b>
      {matchObservations(s,side).map(({title,body,shot})=><div className="report-note" key={title}>
        <strong>{title}</strong>
        <p>{body}</p>
        {shot&&<button type="button" className="review-chance" data-target={shot.id} onClick={()=>review(shot)}>
          查看{shot.side===side?'本队':'对手'} {minuteLabel(shot)} 射门 · {shot.xg.toFixed(2)} xG
        </button>}
      </div>)}
    </div>)}</div>
    <h3 className="sec" data-section="评分">出场球员评分与贡献</h3>
    <p className="analysis-footnote">点选球员查看控球和防守时的活动区域。出场不足 15 分钟且无决定性表现的球员显示为 —，不计入均分。</p>
    <div className="analysis-maps">{([0,1] as const).map(side=><div className="analysis-map-card" key={side}>
      <b>{s.teams[side].name} · 均分 {s.stats[side].ratedPlayers ? (s.stats[side].ratingSum/s.stats[side].ratedPlayers).toFixed(1) : '—'}</b>
      <RatingList s={s} side={side}/>
    </div>)}</div>
  </div>;
}
