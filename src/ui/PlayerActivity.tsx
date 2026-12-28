import {useState} from 'react';
import {activityBreakdown, MAP_COLS, MAP_ROWS} from '../engine/activity';
import type {ActivityHalf, ActivityPhase} from '../engine/activity';
import {DUTY_LABEL, ROLE_LABEL} from '../engine/roles';
import type {MatchState, Player} from '../engine/types';

const pct=(value:number)=>(100*value).toFixed(1)+'%';
const metres=(value:number)=>value.toFixed(1)+' 米';
const phaseName={attack:'本队控球',defence:'对手控球'};
const halfName=['全场','上半场','下半场'];
type Chart=NonNullable<ReturnType<typeof activityBreakdown>>;

function Field({chart,player,phase}:{chart:Chart;player:Player;phase:ActivityPhase}){
  const max=Math.max(...chart.cells);
  const width=105/MAP_COLS, height=68/MAP_ROWS;
  return <svg viewBox="-2 -2 109 72" role="img" aria-label={player.name+' · '+phaseName[phase]+'时的活动区域，平均距本方球门 '+metres(chart.averageU)}>
    <rect width="105" height="68" rx="1" fill="#113e37"/>
    {chart.cells.map((n,i)=>n>0&&<rect key={i} x={(i%MAP_COLS)*width} y={Math.floor(i/MAP_COLS)*height}
      width={width+.06} height={height+.06} fill={n/max>.6?'#ffb648':n/max>.25?'#e2d962':'#3fd8ad'}
      opacity={.15+.85*Math.sqrt(n/max)}><title>{pct(n/chart.count)}</title></rect>)}
    <g fill="none" stroke="#e6fff5" strokeWidth=".43" strokeOpacity=".64">
      <path d="M0 0H105V68H0Z M52.5 0V68 M0 13.84H16.5V54.16H0 M105 13.84H88.5V54.16H105 M0 24.84H5.5V43.16H0 M105 24.84H99.5V43.16H105 M0 30.34H-1.5V37.66H0 M105 30.34H106.5V37.66H105"/>
      <circle cx="52.5" cy="34" r="9.15"/>
    </g>
    <g data-position="mean" transform={'translate('+chart.averageU+' '+chart.averageW+')'}>
      <circle r="3.7" fill="#0a172d" stroke="#fff" strokeWidth=".7"/>
      <text fill="#fff" fontWeight="700" fontSize="3.9" dominantBaseline="central" textAnchor="middle">{player.number}</text>
    </g>
  </svg>;
}

export function PlayerActivity({s,player}:{s:MatchState;player:Player}){
  const [phase,setPhase]=useState<ActivityPhase>('attack');
  const [half,setHalf]=useState<ActivityHalf>(0);
  const chart=activityBreakdown(s.activity,player.id,phase,half);
  const attack=phase==='attack';
  const lines=chart ? [
    ['距本方门线',metres(chart.averageU)], ['距中轴线',metres(chart.width)],
    ...(attack ? [['在前场三区',pct(chart.finalThird)],['在对方禁区',pct(chart.box)]]
      : [['逼抢 / 保护',pct(chart.press)+' / '+pct(chart.cover)],['盯人',pct(chart.tracking)]])
  ] : [];
  return <section className="activity" aria-label={player.name+' 活动区域'} data-player={player.id} data-phase={phase} data-half={half}>
    <div className="activity-title"><b>{player.number} · {player.name}</b><span>进攻 →</span></div>
    <div className="activity-choices" role="group" aria-label="按控球方查看">
      {(['attack','defence'] as const).map(k=><button type="button" key={k} aria-pressed={phase===k} onClick={()=>setPhase(k)}>{phaseName[k]}</button>)}
    </div>
    <div className="activity-choices" role="group" aria-label="选择半场">
      {([0,1,2] as const).map(k=><button type="button" key={k} aria-pressed={half===k} disabled={k===2&&s.half===1} onClick={()=>setHalf(k)}>{halfName[k]}</button>)}
    </div>
    {chart ? <>
      <Field chart={chart} player={player} phase={phase}/>
      <div className="activity-key"><span><i/>平均站位</span><span>少 <em/> 多</span></div>
      <dl>{lines.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="activity-roles">{chart.roles.map(r=><span key={r.role+r.duty}>
        {ROLE_LABEL[r.role]} · {DUTY_LABEL[r.duty]}{chart.roles.length>1?' '+pct(r.count/chart.count):''}
      </span>)}</div>
      <p>{chart.count} 个站位样本。每秒记录一次活球站位，颜色按当前图内出现频率显示。{chart.count<60?'样本不足 1 分钟。':''}</p>
    </> : <p>{halfName[half]}{phaseName[phase]}时，暂未记录到该球员在场活动。</p>}
  </section>;
}
