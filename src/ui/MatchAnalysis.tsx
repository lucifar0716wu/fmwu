import type { MatchState, Side } from '../engine/types';
import { ranked } from '../engine/ratings';
import { HALF_SEC } from '../engine/consts';
import { fmtMatchMinute } from './format';

function ShotMap({ s, side }: { s: MatchState; side: Side }) {
  const shots = s.events.filter(e => e.type === 'shot' && e.side === side && e.attackDir !== undefined);
  const x = (u: number) => 8 + u * 84 / 105;
  const y = (w: number) => 7 + w * 54 / 68;
  return <div className="analysis-map-wrap">
    <svg className="analysis-map" viewBox="0 0 100 68" role="img" aria-label={`${s.teams[side].name} 射门分布`}>
      <rect x="1" y="1" width="98" height="66" rx="1" className="map-pitch" />
      <path d="M50 1v66 M1 13.84h15.4v40.32H1 M99 13.84H83.6v40.32H99 M1 24.84h5v18.32H1 M99 24.84h-5v18.32h5" className="map-lines" />
      <circle cx="50" cy="34" r="9.2" className="map-lines" />
      {shots.map(e => {
        const u = e.attackDir! > 0 ? e.x : 105 - e.x;
        const xx = x(u);
        const yy = y(e.attackW ?? e.y);
        const goal = e.result === 'goal';
        const off = e.result === 'off' || e.result === 'post';
        return <g key={e.id}>
          <circle cx={xx} cy={yy} r={goal ? 1.7 : e.oneOnOne ? 1.55 : 1.25}
            className={goal ? 'shot-goal' : off ? 'shot-miss' : 'shot-on'} />
          <title>{`${fmtMatchMinute(e.clock, e.half)} · ${e.result ?? '射门'} · xG ${e.xg.toFixed(2)}`}</title>
        </g>;
      })}
    </svg>
    <div className="map-legend"><i className="shot-on" /> 射正 / 封堵 <i className="shot-goal" /> 进球 <i className="shot-miss" /> 偏出 / 门柱</div>
  </div>;
}

function XgTimeline({ s }: { s: MatchState }) {
  const points = s.timeline.length ? s.timeline : [{ minute:0, xg:[0,0] as [number,number], score:[0,0] as [number,number], shots:[0,0] as [number,number] }];
  const max = Math.max(0.5, ...points.map(p => Math.max(...p.xg))) * 1.12;
  const px = (minute:number) => 8 + minute / Math.max(95, points.at(-1)!.minute) * 184;
  const py = (value:number) => 82 - value / max * 68;
  const path = (side:Side) => points.map((p,i) => `${i?'L':'M'}${px(p.minute).toFixed(1)},${py(p.xg[side]).toFixed(1)}`).join(' ');
  return <svg className="analysis-chart" viewBox="0 0 200 92" role="img" aria-label="双方累计 xG 比赛走势">
    <path d="M8 14H192 M8 48H192 M8 82H192 M100 8V84" className="chart-grid" />
    <path d={path(0)} className="chart-home" />
    <path d={path(1)} className="chart-away" />
    {points.filter(p=>p.score[0]+p.score[1]>0).filter((p,i,a)=>i===0||a[i-1].score[0]+a[i-1].score[1]!==p.score[0]+p.score[1]).map(p => <g key={p.minute}>
      <circle cx={px(p.minute)} cy={py(p.xg[0])} r="2.2" className="chart-home-point" />
      <title>{`${p.minute}′ · ${p.score[0]}:${p.score[1]}`}</title>
    </g>)}
    <text x="8" y="91">0′</text><text x="96" y="91">45′</text><text x="183" y="91">90′</text>
  </svg>;
}

function RatingList({ s, side }: { s: MatchState; side: Side }) {
  const players = ranked(s).filter(p=>p.side===side);
  return <div className="analysis-player-list">
    {players.map(p=><div key={p.id} className="analysis-player">
      <span className="analysis-player-name"><b>{p.number}</b> {p.name} <small>{p.slotRole==='GK'?'门将':p.slotRole==='DEF'?'后卫':p.slotRole==='MID'?'中场':'前锋'}</small></span>
      <span className="analysis-player-contribution">{p.st.goals?`${p.st.goals} 球 `:''}{p.st.assists?`${p.st.assists} 助 `:''}{p.slotRole==='GK'?`${p.st.saves} 扑救`:`${p.st.tackles} 抢断 · ${p.st.interceptions} 拦截`}</span>
      <b className="prate">{p.st.rating.toFixed(1)}</b>
    </div>)}
  </div>;
}

function advice(s:MatchState, side:Side): string[] {
  const st=s.stats[side], shots=s.events.filter(e=>e.type==='shot'&&e.side===side);
  const open=shots.filter(e=>e.shotKind==='open').length;
  const one=shots.filter(e=>e.oneOnOne).length;
  const messages:string[]=[];
  if(st.shots<9) messages.push('射门机会偏少，适度提高进攻站位，并安排至少一名中场前插。');
  else if(st.xg/st.shots<0.085) messages.push('射门选择偏远或角度偏窄，可降低远射倾向，优先寻找禁区内的回做。');
  else if(st.xg/st.shots>0.16) messages.push('高质量机会较多，可保持当前禁区渗透路线。');
  if(st.offsides>=5) messages.push('越位偏多，可将接球方式调向传脚下，并让前锋稍后启动。');
  if(st.corners<3&&st.shots>=13) messages.push('射门多、角球少，可提升边路传中与套边比例。');
  if(st.fouls>=15&&st.yellows>=3) messages.push('犯规和黄牌偏多，可减轻逼抢，避免身后追铲。');
  if(st.highPressTicks>st.pressTicks*.55&&st.lineSamples>0) messages.push('本场高位压迫占比较高，留意球员体能和防线身后空间。');
  if(open>0 && one===0 && st.xg<1.3) messages.push('运动战有射门但单刀较少，可增加前锋斜向跑动或第三人前插。');
  if(!messages.length) messages.push('机会质量、比赛节奏与攻守平衡较为稳定，可用相同阵容单独测试一项战术调整。');
  return messages.slice(0,3);
}

function eventMinute(e:MatchState['events'][number]): number {
  return e.half===1?Math.floor(e.clock/60):45+Math.floor((e.clock-HALF_SEC)/60);
}

function minuteLabel(e:MatchState['events'][number]): string {
  return fmtMatchMinute(e.clock, e.half);
}

function keyEvents(s:MatchState) {
  return s.events.filter(e=>e.type==='goal'||e.type==='card'||e.type==='sub'||e.type==='injury'||e.type==='penalty'||
    e.type==='post'||(e.type==='shot'&&(e.xg>=0.18||e.oneOnOne))||(e.type==='save'&&e.xg>=0.12));
}

function eventTitle(s:MatchState,e:MatchState['events'][number]):string {
  const prefix=e.side>=0?s.teams[e.side].short+' · ':'';
  if(e.type==='goal')return prefix+`进球 · ${e.detail}`;
  if(e.type==='card')return prefix+`${e.card==='red'?'红牌':'黄牌'} · ${e.detail}`;
  if(e.type==='shot')return prefix+`危险射门 · ${e.detail} · xG ${e.xg.toFixed(2)}`;
  if(e.type==='save')return prefix+`关键扑救 · ${e.detail} · xG ${e.xg.toFixed(2)}`;
  if(e.type==='post')return prefix+`击中门框 · ${e.detail}`;
  if(e.type==='penalty')return prefix+`点球 · ${e.detail}`;
  if(e.type==='sub')return prefix+`换人 · ${e.detail}`;
  return prefix+`伤病 · ${e.detail}`;
}

function timelinePoint(points:MatchState['timeline'],minute:number) {
  let result=points[0];
  for(const p of points){if(p.minute>minute)break;result=p;}
  return result;
}

function windowStats(s:MatchState,side:Side,from:number,to:number) {
  const a=timelinePoint(s.timeline,from),b=timelinePoint(s.timeline,to);
  const ticks=[b.possessionTicks[0]-a.possessionTicks[0],b.possessionTicks[1]-a.possessionTicks[1]];
  const total=ticks[0]+ticks[1];
  return {minutes:Math.max(0,b.minute-a.minute),shots:Math.max(0,b.shots[side]-a.shots[side]),
    xg:Math.max(0,b.xg[side]-a.xg[side]),possession:total>0?ticks[side]/total:0.5};
}

function AdjustmentWindows({s,events}:{s:MatchState;events:MatchState['events']}) {
  const points=s.timeline;
  if(events.length===0)return <p className="analysis-empty">本场没有 AI 战术调整记录。</p>;
  return <div className="analysis-adjustments">
    {events.map(e=>{
      const minute=eventMinute(e),before=windowStats(s,e.side,Math.max(0,minute-12),minute),after=windowStats(s,e.side,minute,minute+12);
      const summarize=(v:ReturnType<typeof windowStats>)=>`${v.minutes}′ · ${v.shots} 射门 · xG ${v.xg.toFixed(2)} · 控球 ${Math.round(v.possession*100)}%`;
      const ready=points.length>1&&before.minutes>=4&&after.minutes>=4;
      return <div className="analysis-adjustment" key={e.id}>
        <b>{minuteLabel(e)} · {s.teams[e.side].short}</b>
        <span>{e.changes?.join(' · ')||e.detail}</span>
        <div className="adjustment-compare"><small>调整前 {summarize(before)}</small><small>调整后 {ready?summarize(after):'临近终场，后续样本不足'}</small></div>
      </div>;
    })}
    <p className="analysis-footnote">前后各取最多 12 分钟的描述性窗口，比赛比分和对手策略也会影响结果，因果效果以配对实验为准。</p>
  </div>;
}

export function MatchAnalysis({s}:{s:MatchState}) {
  const tactical=s.events.filter(e=>e.type==='tactic'&&e.changes?.length);
  const key=keyEvents(s).sort((a,b)=>a.t-b.t);
  return <div className="analysis">
    <h3 className="sec">双方 xG 走势</h3>
    <div className="analysis-team-key"><span style={{color:s.teams[0].color}}>● {s.teams[0].short} {s.stats[0].xg.toFixed(2)}</span><span style={{color:s.teams[1].color}}>● {s.teams[1].short} {s.stats[1].xg.toFixed(2)}</span></div>
    <XgTimeline s={s}/>
    <h3 className="sec">关键事件时间轴</h3>
    {key.length?<ol className="analysis-key-timeline">{key.map(e=><li key={e.id} className={`key-event ${e.type}`}>
      <time>{minuteLabel(e)}</time><span>{eventTitle(s,e)}</span>
    </li>)}</ol>:<p className="analysis-empty">本场没有进球、牌、换人、伤病或高威胁射门事件。</p>}
    <h3 className="sec">射门地图</h3>
    <div className="analysis-maps">{([0,1] as const).map(side=><div className="analysis-map-card" key={side}>
      <b>{s.teams[side].name} · {s.stats[side].shots} 次射门</b><ShotMap s={s} side={side}/>
    </div>)}</div>
    <h3 className="sec">战术调整前后对比</h3>
    <AdjustmentWindows s={s} events={tactical}/>
    <h3 className="sec">赛后观察</h3>
    <div className="analysis-maps">{([0,1] as const).map(side=><div className="analysis-advice" key={side}>
      <b>{s.teams[side].name}</b><ul>{advice(s,side).map((v,i)=><li key={i}>{v}</li>)}</ul>
    </div>)}</div>
    <h3 className="sec">出场球员评分与贡献</h3>
    <div className="analysis-maps">{([0,1] as const).map(side=><div className="analysis-map-card" key={side}>
      <b>{s.teams[side].name} · 均分 {s.stats[side].ratedPlayers ? (s.stats[side].ratingSum/s.stats[side].ratedPlayers).toFixed(1) : '—'}</b>
      <RatingList s={s} side={side}/>
    </div>)}</div>
  </div>;
}
