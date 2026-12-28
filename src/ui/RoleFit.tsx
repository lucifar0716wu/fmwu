import { positionCost, roleAbility, roleWeights } from '../engine/roleFit';
import { DUTY_LABEL, ROLE_GROUP_INFO, ROLE_HINT, ROLE_LABEL, fallbackRoleGroup } from '../engine/roles';
import type { PlayerDef } from '../engine/types';
import { ROLE_LABEL as POSITION_LABEL } from './format';
import { ATTR_LABEL } from './labels';

export function RoleFit({ player, active }: {player: PlayerDef; active: boolean}) {
  const line = player.slotRole ?? player.role;
  const groupId = player.roleGroup ?? fallbackRoleGroup(line);
  const group = ROLE_GROUP_INFO[groupId];
  const cost = positionCost(player.role,line,groupId);
  const current = player.tacticRole ?? group.defaultRole;
  const duty = player.duty ?? group.defaultDuty;
  const recovery = groupId !== 'WB' ? '' :
    current === 'W' || current === 'IF'
      ? '无球时留在中场接应，身后的边路由外侧中卫保护。'
      : duty === 'attack'
        ? '进攻时积极前插，回防时比支援型翼卫站得更高。'
        : '对手压入本方半场时退到中卫外侧，球在另一边时收向后点。';
  const rows = group.roles.map(role => ({role, score:roleAbility(player.attr, role, duty)}))
    .sort((a,b) => b.score-a.score);
  return <section className="fit-panel" aria-label="角色适配">
    <h3 className="sec">{active ? '角色适配' : '位置参考'}<small>{group.label} · {DUTY_LABEL[duty]} · 满分 20</small></h3>
    {active && player.role!==line && <div className="fit-position">
      常用位置为{POSITION_LABEL[player.role]}，当前{cost>=3?'客串':'担任'}{group.label}。{cost>=3?'自动选人会优先考虑熟悉这个位置的球员。':''}
    </div>}
    <p>{ROLE_HINT[current]}{recovery && <span className="fit-recovery">。{recovery}</span>}</p>
    <div className="fit-keys">
      {roleWeights(current,duty).slice(0,3).map(([k]) =>
        <span key={k}>{ATTR_LABEL[k]} <b>{player.attr[k]}</b></span>)}
    </div>
    {rows.map(({role,score}) => <div className={'fit-line'+(role===current?' chosen':'')} key={role}>
      <span>{ROLE_LABEL[role]}{role === current && active ? ' · 当前' : ''}</span>
      <i><i style={{width:score*5+'%'}} /></i><b>{score.toFixed(1)}</b>
    </div>)}
    <small>按职责和关键能力加权，换角色会改变跑位与决策。</small>
  </section>;
}
