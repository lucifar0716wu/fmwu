import type { MatchEvent, MatchState } from '../engine/types';
import { shotContext, shotLocation } from './matchReport';

export function ShotScene({s,event:e}:{s:MatchState;event:MatchEvent}) {
  const detail=shotContext(e);
  if(!detail || !e.shotFrame)return null;
  const {keeper,defender,blocker,provider,depth,pressure,comparison,status,view}=detail;
  const [x,y]=shotLocation(e);
  const actor=(id:number)=>s.players[id]?.name??'';
  const name=actor(e.player);
  const players=e.shotFrame.players.filter(p=>p!==keeper&&p.id!==e.player&&p.u>view.left-1&&p.w>view.top-1&&p.w<view.top+view.height+1);
  const radius=Math.max(.78,view.width/65);
  const nearbyKeeper=keeper && Math.hypot(keeper.u-x,keeper.w-y)<radius*3.5;
  const tagX=keeper ? keeper.u+(keeper.u>view.left+view.width/2 ? -1 : 1)*radius*5.8 : 0;
  const tagY=keeper ? keeper.w+(keeper.w>view.top+view.height/2 ? -1 : 1)*radius*6 : 0;
  const showDiff=comparison!==null&&comparison>=.015;
  const distance=pressure===null ? '' : pressure.toFixed(1)+' 米';
  return <details className="shot-scene" data-scene={e.id}>
    <summary>
      <span>起脚时的站位</span>
      <small>{e.shotKind==='penalty'?'点球':blocker?'被封堵':e.oneOnOne?'单刀':distance?'最近防守人 '+distance:'查看详情'}</small>
    </summary>
    <div className="shot-scene-body">
      <svg viewBox={[view.left,view.top,view.width,view.height].join(' ')} role="img"
        aria-label={name+' 起脚时的站位，向右进攻。'+(status?status+'。':'')+'阴影表示射门角度。'}>
        <rect x="0" width="105" height="68" fill="#164f42"/>
        <path d="M0 0H105V68H0Z M105 13.84H88.5V54.16H105 M105 24.84H99.5V43.16H105 M88.5 26.69a9.15 9.15 0 0 0 0 14.62 M52.5 0V68" stroke="#81afa0" strokeWidth=".25" fill="none"/>
        <circle cx="94" cy="34" r=".26" fill="#a9cdc0"/>
        <path d="M105 30.34h1.9v7.32H105" stroke="#e5fff7" strokeWidth=".42" fill="#478374"/>
        <path d={'M'+x+' '+y+' L105 30.34 V37.66 Z'} fill="#ffe394" fillOpacity=".21" stroke="#ffdd86" strokeWidth=".19" strokeDasharray=".7 .6"/>
        {players.map(p=>{
          const fill=p.attacking?'#8fd4ff':'#ff9887';
          return <g key={p.id} transform={'translate('+p.u+' '+p.w+')'} data-position={p.attacking?'support':'opponent'}>
            <title>{actor(p.id)}</title>
            <circle r={radius} fill={fill} stroke="#0b2730" strokeWidth=".23"/>
            {p===blocker&&<circle r={radius+0.54} stroke="#fff" strokeWidth=".24" fill="none"/>}
          </g>;
        })}
        <circle data-position="shot" cx={x} cy={y} r={radius+.26} fill="#fcd34d" stroke="#151e28" strokeWidth=".26"/>
        <circle cx={x} cy={y} r={radius+.69} fill="none" stroke="#fff" strokeWidth=".21"/>
        {keeper&&<g data-position="keeper">
          <title>{actor(keeper.id)}</title>
          <rect x={keeper.u-radius} y={keeper.w-radius} width={2*radius} height={2*radius} rx=".23"
            fill={nearbyKeeper?'none':'#e6b3ff'} stroke={nearbyKeeper?'#f4c5ff':'#281439'} strokeWidth={nearbyKeeper ? .34 : .23}/>
          {nearbyKeeper&&<g data-marker="keeper">
            <path d={'M'+keeper.u+' '+keeper.w+' L'+tagX+' '+tagY} stroke="#ffdbff" strokeWidth=".28"/>
            <rect x={tagX-radius*3} y={tagY-radius*1.7} width={radius*6} height={radius*3.4} rx=".8" fill="#362045" stroke="#f4c5ff" strokeWidth=".2"/>
            <text x={tagX} y={tagY} textAnchor="middle" dominantBaseline="central" fontSize={radius*2.1} fontWeight={650} fill="#fae5ff">门将</text>
          </g>}
        </g>}
      </svg>
      <div className="scene-key"><i/>射手<i/>队友<i/>对手<i/>门将<span>进攻 →</span></div>
      <p><b>{name}</b>{provider&&<> · {actor(provider.id)} 传球</>}{e.shotKind==='header'&&e.shotFrame.ballHeight>0&&<> · 触球高度 {e.shotFrame.ballHeight.toFixed(1)} 米</>}</p>
      {e.shotKind!=='penalty'&&defender&&<p>最近的防守人 {actor(defender.id)} 距射手 {distance}。{blocker?actor(blocker.id)+' 封堵了射门。':e.shotFrame.screens>0?'射门线路上有 '+e.shotFrame.screens+' 名防守人。':''}</p>}
      <p>{keeper&&depth!==null?actor(keeper.id)+' 离门线 '+depth.toFixed(1)+' 米。':''}{status&&status+'。'}</p>
      {showDiff&&<p className="scene-xg">门将站位使这次机会的 xG 从 {e.positionXg!.toFixed(2)} 升至 {e.xg.toFixed(2)}。</p>}
    </div>
  </details>;
}
