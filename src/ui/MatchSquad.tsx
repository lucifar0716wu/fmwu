import { useEffect, useRef, useState } from 'react';
import { currentAbility, replacementFit } from '../engine/roleFit';
import type {PlayerDef, Role, Side, Team} from '../engine/types';
import { useGame } from '../game/store';
import { ROLE_LABEL } from './format';
import { ROLE_LABEL as ROLE_NAME } from '../engine/roles';
import { PrePlayerDetail } from './PrePlayerDetail';

type Group='players'|'subs'|'reserves';
type Entry={p:PlayerDef;group:Group};
const labels={players:'首发',subs:'替补',reserves:'未入选'};
const simplify=(name:string)=>name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const idOf=(p:PlayerDef)=>p.meta?.radarId??'';

export function MatchSquad({team,side,onChange}:{team:Team;side:Side;onChange:(msg:string)=>void}){
  const [open,setOpen]=useState(false);
  const [position,setPosition]=useState<Role|''>('');
  const [view,setView]=useState<Group|''>('');
  const [query,setQuery]=useState('');
  const [info,setInfo]=useState<PlayerDef|null>(null);
  const [pick,setPick]=useState<Entry|null>(null);
  const [feedback,setFeedback]=useState('');
  const source=useGame(g=>g.source);
  const badge=(p:PlayerDef)=>{
    const id=idOf(p);
    const profile=id ? source?.byId(id) : undefined;
    if(!profile)return '';
    if(profile.source==='league-estimate')return '联赛补录 · 能力估算';
    const pending=source?.rosterReview?.teams[profile.team]?.pending.includes(id);
    return [pending?'名单待核':'',profile.source==='estimated'?'能力估算':''].filter(Boolean).join(' · ');
  };
  const move=useGame(g=>g.preReserve);
  const trigger=useRef<HTMLButtonElement>(null);
  const closeButton=useRef<HTMLButtonElement>(null);
  const list=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!open)return;
    if(!info)closeButton.current?.focus({preventScroll:true});
    const listener=(e:KeyboardEvent)=>{
      if(e.key!=='Escape')return;
      if(info)setInfo(null);
      else if(pick)setPick(null);
      else setOpen(false);
    };
    document.addEventListener('keydown',listener);
    return ()=>document.removeEventListener('keydown',listener);
  },[open,info,pick]);
  useEffect(()=>{
    if(!open)return;
    const button=trigger.current;
    return ()=>button?.focus({preventScroll:true});
  },[open]);
  useEffect(()=>{if(list.current)list.current.scrollTop=0;},[pick,position,view,query]);
  if(!team.reserves?.length)return null;
  const rows:Entry[]=(['players','subs','reserves'] as const).flatMap(group=>(team[group]??[]).map(p=>({p,group})));
  function select(entry:Entry){
    if(!pick){
      setPick(entry);setFeedback('');setPosition('');setView('');setQuery('');return;
    }
    const incoming=entry.group==='reserves'?entry:pick;
    const outgoing=incoming===entry?pick:entry;
    if(!move(side,idOf(incoming.p),idOf(outgoing.p))){
      setFeedback('这两名球员无法互换，请重新选择。');return;
    }
    const message=incoming.p.name+' 入选'+labels[outgoing.group]+'，'+outgoing.p.name+' 移出比赛名单';
    setFeedback(message);onChange(message);
    setPick(null);setView('');setPosition('');setQuery('');
  }
  const candidates=rows.filter(({p,group})=>
    (!position||p.role===position)&&(!view||group===view)&&(!query||simplify(p.name+' '+badge(p)).includes(simplify(query)))&&
    (!pick||((pick.group==='reserves')!==(group==='reserves')&&(pick.p.role==='GK')===(p.role==='GK'))));
  const comparison=(p:PlayerDef)=>pick?.group==='players'?replacementFit(p,pick.p):currentAbility(p);
  if(pick)candidates.sort((a,b)=>comparison(b.p)-comparison(a.p)||a.p.number-b.p.number);
  const close=()=>{setInfo(null);setOpen(false);setPick(null);setFeedback('');setPosition('');setView('');setQuery('');};
  return <>
    <button className="squad-open" ref={trigger} onClick={()=>setOpen(true)}>
      <b>全队名单 · {rows.length} 人</b><span>已选 {team.players.length+team.subs.length} 人　›</span>
    </button>
    {open&&<div className="modal roster-modal" onClick={close}>
      <section role="dialog" aria-modal="true" aria-label="全队名单" className="sheet roster-sheet" onClick={e=>e.stopPropagation()}>
        <header><div><b>{team.name}</b><small>首发 {team.players.length} · 替补 {team.subs.length} · 未入选 {team.reserves.length}</small></div>
          <button ref={closeButton} onClick={close}>完成</button></header>
        {pick?<div className="roster-choice">
          <div><b>{pick.p.name}</b><small>{pick.group==='reserves'?'选择要移出比赛名单的球员':'选择一名未入选球员接替他'}</small></div>
          <button onClick={()=>{setPick(null);setPosition('');setQuery('');}}>取消</button>
        </div>:<div className="roster-filter">
          {(['','players','subs','reserves'] as const).map(k=><button key={k} aria-pressed={view===k} onClick={()=>setView(k)}>{k?labels[k]:'全部'}</button>)}
        </div>}
        <div className="roster-search">
          <input type="search" aria-label="搜索球员" placeholder="姓名、补录、待核、估算" value={query} onChange={e=>setQuery(e.target.value)} />
          <select value={position} aria-label="筛选位置" onChange={e=>setPosition(e.target.value as Role|'')}>
            <option value="">全部位置</option>{(['GK','DEF','MID','FWD'] as const).map(k=><option value={k} key={k}>{ROLE_LABEL[k]}</option>)}
          </select>
        </div>
        <p role="status">{feedback || (pick?.group==='players'?'按目标角色和位置的选人分排序，满分 20。':
          pick?.group==='reserves'?'首发行显示这名球员接替该位置的选人分。':'点姓名查看属性。分数为当前位置能力，满分 20。')}</p>
        <div ref={list} className="roster-list">
          {candidates.map(entry=>{
            const {p,group}=entry;
            const note=badge(p);
            const score=pick?.group==='reserves'&&group==='players'?replacementFit(pick.p,p):comparison(p);
            return <div className={'roster-row '+group} key={idOf(p)||p.number}>
              <button className="roster-profile" onClick={()=>setInfo(p)}>
                <b>{p.name}</b><small>{labels[group]} · {ROLE_LABEL[p.role]}{group==='players'&&p.tacticRole?' · '+ROLE_NAME[p.tacticRole]:''}</small>
                {note&&<small className="roster-note">{note}</small>}
              </button>
              <strong>{score.toFixed(1)}</strong>
              <button className="roster-pick" disabled={!idOf(p)} onClick={()=>select(entry)}>{pick?'确认换人':group==='reserves'?'选入':'替换'}</button>
            </div>;
          })}
          {!candidates.length&&<p className="roster-none">没有符合条件的球员</p>}
        </div>
      </section>
    </div>}
    {open&&info&&<PrePlayerDetail player={info} team={team} onClose={()=>setInfo(null)} />}
  </>;
}
