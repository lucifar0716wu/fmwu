import type { Role } from '../engine/types';
import { zoneOf, zoneTitle, ZONE_COLS, ZONE_ROWS } from '../engine/zones';
import { ROLE_LABEL, shortName } from './format';
import { textOn } from './kit';

export interface FormationPlayer {
  /** 父组件用来识别球员的 key（赛前是首发下标，比赛中是球员 id） */
  key: string | number;
  name: string;
  number: number;
  /** 当前阵型槽位角色（不是球员天生位置） */
  role: Role;
  u: number;
  w: number;
  selected?: boolean;
  disabled?: boolean;
}

interface Props {
  players: FormationPlayer[];
  color: string;
  onPick: (key: string | number) => void;
  title?: string;
  /** 打开后 5×5 区域格子可点击；普通模式下只显示网格，不影响换位/换人 */
  zoneMode?: boolean;
  onZonePick?: (col: number, row: number) => void;
}

/**
 * 首发/换人界面用的站位图：按阵型槽位 (u, w) 把球员摆在横向球场上。
 * 球门在左右，进攻方向向右；点击球员只负责回调，换位/换人逻辑由父组件决定。
 */
export function FormationPitch({ players, color, onPick, title, zoneMode = false, onZonePick }: Props) {
  const occupied = new Set<string>();
  let selectedKey = '';
  for (const p of players) {
    const z = zoneOf(p.u, p.w);
    const key = `${z.col}:${z.row}`;
    occupied.add(key);
    if (p.selected) selectedKey = key;
  }

  const zones: { col: number; row: number }[] = [];
  for (let row = 0; row < ZONE_ROWS; row++) {
    for (let col = 0; col < ZONE_COLS; col++) zones.push({ col, row });
  }

  return (
    <div className="fv">
      {title && <div className="fv-title">{title}</div>}
      <div className="fv-pitch">
        <svg className="fv-lines" viewBox="0 0 105 68" preserveAspectRatio="none" aria-hidden="true">
          <rect x="0.5" y="0.5" width="104" height="67" rx="0.6" />
          <line x1="52.5" y1="0.5" x2="52.5" y2="67.5" />
          <circle cx="52.5" cy="34" r="9.15" />
          <rect x="0.5" y="13.5" width="16.5" height="41" />
          <rect x="88" y="13.5" width="16.5" height="41" />
          <rect x="0.5" y="24.5" width="5.5" height="19" />
          <rect x="99" y="24.5" width="5.5" height="19" />
          <circle cx="11.5" cy="34" r="0.35" />
          <circle cx="93.5" cy="34" r="0.35" />
        </svg>
        <div
          className={`fv-zones ${zoneMode ? 'on' : ''}`}
          role={zoneMode ? 'group' : undefined}
          aria-label={zoneMode ? '5乘5负责区域' : undefined}
        >
          {zones.map(({ col, row }) => {
            const key = `${col}:${row}`;
            return (
              <button
                key={key}
                type="button"
                tabIndex={zoneMode ? 0 : -1}
                className={`fv-zone ${occupied.has(key) ? 'occ' : ''} ${selectedKey === key ? 'sel' : ''}`}
                data-col={col}
                data-row={row}
                aria-label={zoneTitle(col, row)}
                title={zoneMode ? zoneTitle(col, row) : undefined}
                onClick={zoneMode && onZonePick ? () => onZonePick(col, row) : undefined}
              />
            );
          })}
        </div>
        {players.map((p) => (
          <button
            key={p.key}
            type="button"
            className={`fv-p ${p.selected ? 'on' : ''} ${p.disabled ? 'dis' : ''}`}
            style={{
              left: `${(Math.min(105, Math.max(0, p.u)) / 105) * 100}%`,
              top: `${(Math.min(68, Math.max(0, p.w)) / 68) * 100}%`,
            }}
            onClick={() => onPick(p.key)}
            title={`${p.number}号 ${p.name} · ${ROLE_LABEL[p.role]}`}
          >
            <span className="fv-num" style={{ background: color, color: textOn(color) }}>
              {p.number}
            </span>
            <span className="fv-name">{shortName(p.name)}</span>
          </button>
        ))}
      </div>
      <div className="fv-arrow">进攻方向 →</div>
    </div>
  );
}
