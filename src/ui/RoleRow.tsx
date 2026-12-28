import { DUTY_LABEL, ROLE_GROUP_INFO, ROLE_HINT, ROLE_LABEL } from '../engine/roles';
import { roleAbility } from '../engine/roleFit';
import type { Attributes, Duty, RoleGroupId, TacticRoleId } from '../engine/types';
import { shortName } from './format';

export interface RoleRowPlayer {
  attr: Attributes;
  name: string;
  number: number;
  roleGroup?: RoleGroupId;
  tacticRole?: TacticRoleId;
  duty?: Duty;
}

/** 位置角色编辑行：角色下拉、职责下拉、查看属性按钮 */
export function RoleRow({
  p,
  color,
  onChange,
  onInfo,
  disabled = false,
}: {
  p: RoleRowPlayer;
  color: string;
  onChange: (role: TacticRoleId, duty: Duty) => void;
  onInfo: () => void;
  disabled?: boolean;
}) {
  const group = p.roleGroup ? ROLE_GROUP_INFO[p.roleGroup] : null;
  if (!group) return null;
  const role = p.tacticRole && group.roles.includes(p.tacticRole) ? p.tacticRole : group.defaultRole;
  const duty = p.duty && group.duties.includes(p.duty) ? p.duty : group.defaultDuty;
  return (
    <div className="role-row">
      <span className="role-player" title={`${p.number} 号 ${p.name}`}>
        <span className="pnum" style={{ borderColor: color }}>
          {p.number}
        </span>
        <span className="role-id">
          <span className="role-name">{shortName(p.name)}</span>
          <small className="fit-number" title={ROLE_HINT[role]}>适配 {roleAbility(p.attr,role,duty).toFixed(1)}</small>
        </span>
      </span>
      <select
        className="role-select"
        value={role}
        aria-label={`${p.name} 角色`}
        title={ROLE_HINT[role]}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as TacticRoleId, duty)}
      >
        {group.roles.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
      </select>
      <select
        className="role-select duty-select"
        value={duty}
        aria-label={`${p.name} 职责`}
        disabled={disabled}
        onChange={(e) => onChange(role, e.target.value as Duty)}
      >
        {group.duties.map((d) => (
          <option key={d} value={d}>
            {DUTY_LABEL[d]}
          </option>
        ))}
      </select>
      <button className="pinfo" onClick={onInfo} aria-label={p.name + " 属性与角色适配"} title="查看球员属性与角色适配">
        属性
      </button>
    </div>
  );
}
