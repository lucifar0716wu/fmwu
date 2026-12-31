import {useState} from 'react';
import {useGame} from '../game/store';
import {posToRole} from '../data/sofascore';
import {atlasBackground,marketValue,portraitOf} from '../data/market';
import {ROLE_LABEL,radarSourceLabel} from './format';
import type {PlayerDef} from '../engine/types';
import type {RadarProfile} from '../data/radar';

export function PlayerPortrait({player}:{player:PlayerDef}) {
  const source=useGame(g=>g.source);
  const market=useGame(g=>g.market);
  const atlas=useGame(g=>g.portraitAtlas);
  const id=player.meta?.radarId;
  const p=(id&&source?.byId(id))||(id&&source?.legends?.byId(id));
  const bg=p&&atlasBackground(p,atlas);
  if(bg)return <span className="player-portrait" style={{background:bg}} title={player.name} role="img" aria-label={player.name} />;
  const url=p&&portraitOf(p,market);
  if(!url)return <span className="player-portrait placeholder">{player.name.slice(0,1)}</span>;
  return <img className="player-portrait" src={url} alt={player.name} onError={e=>{e.currentTarget.style.display='none';}} />;
}

/** 卡包等只拿到雷达球员、还没有 PlayerDef 的场景。 */
export function RadarPortrait({player}:{player:RadarProfile}) {
  const market=useGame(g=>g.market);
  const atlas=useGame(g=>g.portraitAtlas);
  const [failed,setFailed]=useState(false);
  const bg=atlasBackground(player,atlas);
  if(bg)return <span className="player-portrait" style={{background:bg}} title={player.name} role="img" aria-label={player.name} />;
  const url=portraitOf(player,market);
  if(!url||failed)return <span className="player-portrait placeholder" title={player.name} role="img" aria-label={player.name}>{player.name.slice(0,1)}</span>;
  return <img className="player-portrait" src={url} alt={player.name} onError={()=>setFailed(true)} />;
}

export function PlayerEvidence({player}:{player:PlayerDef}) {
  const source=useGame(g=>g.source);
  const market=useGame(g=>g.market);
  const id=player.meta?.radarId;
  const p=(id&&source?.byId(id))||(id&&source?.legends?.byId(id));
  if(!p)return null;
  const mv=market?.get(p.id);
  if(p.source==='fc27-icon'||p.source==='fc27-hero'){
    const card=p.stats?.ovr!=null?' · 基础卡总评 '+p.stats.ovr:'';
    return <details className="player-evidence">
      <summary>球员资料 <span>{p.source==='fc27-icon'?'FC27 传奇卡':'FC27 英雄卡'}</span></summary>
      <p>{radarSourceLabel(p.source)}{card} · 身价 {marketValue(mv?.marketValueEur)}（{mv?.valueSource==='tm'?'Transfermarkt':'公式生成'}）。五维由 FC27 卡面六维换算，身体属性按位置和技术特点估算。</p>
      <p>该球员属于独立的传奇/英雄联队，不占用五大联赛现役俱乐部名单。</p>
    </details>;
  }
  const review=source?.rosterReview?.teams[p.team];
  if(p.source==='league-estimate')return <details className="player-evidence">
    <summary>球员资料 <span>联赛补录 · 位置估算</span></summary>
    <p>{review?.date} 联赛名单列为{ROLE_LABEL[posToRole(p.pos)]}。暂无个人能力和出场数据。</p>
    <p>能力参考五大联赛同位置出场 1 至 5 场的球员中位数{p.pos!=='G'?'，并结合本联赛样本':''}。身体属性也按位置估算。</p>
    <p>可手动选入首发或替补。自动排阵优先使用原有能力资料。</p>
  </details>;
  const extra=source?.extrasOf(p.id);
  const measured=p.pos!=='G' && (p.apps??0)>0 && !!extra &&
    [extra.topSpeed,extra.duelWonPct,extra.sprintsPer90].some(n=>Number.isFinite(n));
  const known=p.apps!=null&&p.apps>0;
  return <details className="player-evidence">
    <summary>球员资料 <span>{p.source==='estimated'?'位置估算':known?p.apps+' 场样本':'出场样本未知'}</span></summary>
    <p>{radarSourceLabel(p.source)}{p.rating!=null?' · 外部评分 '+p.rating.toFixed(2):''} · 身价 {marketValue(mv?.marketValueEur)}（{mv?.valueSource==='tm'?'Transfermarkt':'公式生成'}）。{p.source==='estimated'?'缺少个人五维记录，属性仅供参考。':known&&p.apps!<6?'出场样本较少，身体属性更多参考位置和技术特点。':''}</p>
    <p>{p.pos==='G'?'门将的身体属性根据守门特点估算。':measured?'有记录的身体指标按出场样本加权，其余指标根据位置和技术特点估算。':'身体属性根据位置和技术特点估算。'}</p>
    {p.pos!=='G'&&p.source!=='estimated'&&!p.axes.some(axis=>axis.key==='anticipation')&&
      <p>预判主要参考{p.pos==='F'?'进攻和战术':p.pos==='M'?'战术和创造':'防守和战术'}表现估算，换位后沿用原值。</p>}
    {review&&<p>{review.date} 联赛名单{review.pending.includes(p.id)?'暂未核实该球员，保留本地资料。':'已核对该球员。'}</p>}
    {p.selectionPos&&p.selectionPos!==p.pos&&<p>选人位置依据联赛名单调整为{ROLE_LABEL[posToRole(p.selectionPos)]}，能力换算沿用原资料的{ROLE_LABEL[posToRole(p.pos)]}位置。</p>}
  </details>;
}
