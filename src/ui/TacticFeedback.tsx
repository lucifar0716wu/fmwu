import { TICK } from '../engine/consts';
import { processWindow } from '../engine/process';
import type { MatchState, Side } from '../engine/types';
import { fmtMatchMinute } from './format';

import { processRows } from './processRows';

export function TacticFeedback({s,side}:{s:MatchState;side:Side}) {
  const now=s.matchTicks*TICK;
  let last;
  for(let i=s.events.length-1;i>=0;i--){
    const e=s.events[i];
    if(e.type==='tactic'&&e.side===side){last=e;break;}
  }
  const halfEnd=s.events.find(e=>e.type==='half')?.t??now;
  const changed=last ? (last.half===1?Math.min(last.t,halfEnd):last.t-s.halfBreak) : 0;
  const delta=Math.max(0,now-changed);
  const window=Math.min(720,delta,changed);
  const paired=!!last&&window>=240;
  const start=paired?changed:Math.max(changed,now-720);
  const current=processWindow(s,side,start,paired?changed+window:now);
  const before=paired?processWindow(s,side,changed-window,changed):null;
  const subsequent=paired&&now-changed>window+5;
  const label=last?fmtMatchMinute(last.clock,last.half)+' 调整后':'本队比赛数据';
  return <details className="tactic-feedback">
    <summary><b>战术反馈</b><span>{paired?'前后各 '+(window/60).toFixed(1)+' 分钟':current&&now-start>=60?'近 '+((now-start)/60).toFixed(1)+' 分钟':'正在积累数据'}</span></summary>
    {last&&<p>{label} · {last.changes?.join('、')||last.detail}</p>}
    {!current||now-start<60?<p>踢满 1 分钟后显示传球、逼抢和防线数据。</p>:<>
      <table><thead><tr><th>指标</th>{before&&<th>调整前</th>}<th>{before?'调整后':'当前时段'}</th></tr></thead>
        <tbody>{processRows.map(([name,value])=>
          <tr key={name}><th scope="row">{name}</th>{before&&<td>{value(before)}</td>}<td>{value(current)}</td></tr>)}
        </tbody>
      </table>
      <p>{before?'以最近一次调整为界，前后各取最多 12 分钟。':'前后各满 4 分钟可比较最近一次调整。'}{subsequent?'调整后使用紧接调整的时段。':''} 传向边路按传球次数计算，高位逼抢按逼抢时间计算。各项按发生时刻计数，暂无样本时显示 —。</p>
    </>}
  </details>;
}
