import { useEffect, useRef, useState } from 'react';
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
  /** 把球员拖到 5×5 格子：父组件决定换位或设置负责区域 */
  onDropZone?: (key: string | number, col: number, row: number) => void;
  /** 把球员拖到另一名首发上：父组件决定换位 */
  onDropPlayer?: (key: string | number, targetKey: string | number) => void;
}

/**
 * 首发/换人界面用的站位图：按阵型槽位 (u, w) 把球员摆在横向球场上。
 * 支持点击，也支持鼠标/触屏拖拽：拖到格子或另一名首发上完成换位/设区域。
 */
export function FormationPitch({
  players, color, onPick, title, zoneMode = false, onZonePick, onDropZone, onDropPlayer,
}: Props) {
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

  const [drag, setDrag] = useState<{ key: string | number; x: number; y: number; moved: boolean } | null>(null);
  const dragRef = useRef<{ key: string | number; x: number; y: number; moved: boolean } | null>(null);

  const startDrag = (e: React.PointerEvent<HTMLButtonElement>, p: FormationPlayer) => {
    if (p.disabled || e.button !== 0) return;
    const next = { key: p.key, x: e.clientX, y: e.clientY, moved: false };
    dragRef.current = next;
    setDrag(next);
  };
  const moveDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const cur = dragRef.current;
    if (!cur) return;
    if (!cur.moved && Math.hypot(e.clientX - cur.x, e.clientY - cur.y) < 8) return;
    const next = { ...cur, x: e.clientX, y: e.clientY, moved: true };
    dragRef.current = next;
    setDrag(next);
  };
  const endDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const cur = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!cur || !cur.moved) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const zone = el?.closest('.fv-zone') as HTMLElement | null;
    const player = el?.closest('.fv-p') as HTMLElement | null;
    const key = cur.key;
    if (zone && onDropZone) {
      onDropZone(key, Number(zone.dataset.col), Number(zone.dataset.row));
      e.preventDefault();
    } else if (player && onDropPlayer) {
      const other = players.find((p) => String(p.key) === player.dataset.key);
      if (other && other.key !== key) { onDropPlayer(key, other.key); e.preventDefault(); }
    }
  };

  const windowDrag = (e: PointerEvent) => {
    const cur = dragRef.current;
    if (!cur) return;
    if (e.type === 'pointermove') {
      if (!cur.moved && Math.hypot(e.clientX - cur.x, e.clientY - cur.y) < 8) return;
      const next = { ...cur, x: e.clientX, y: e.clientY, moved: true };
      dragRef.current = next;
      setDrag(next);
    } else if (e.type === 'pointerup') {
      dragRef.current = null;
      setDrag(null);
      if (!cur.moved) return;
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const zone = el?.closest('.fv-zone') as HTMLElement | null;
      const player = el?.closest('.fv-p') as HTMLElement | null;
      if (zone && onDropZone) onDropZone(cur.key, Number(zone.dataset.col), Number(zone.dataset.row));
      else if (player) {
        const other = players.find((p) => String(p.key) === player.dataset.key);
        if (other && other.key !== cur.key && onDropPlayer) onDropPlayer(cur.key, other.key);
      }
    } else {
      dragRef.current = null;
      setDrag(null);
    }
  };

  useEffect(() => {
    if (!drag) return;
    window.addEventListener('pointermove', windowDrag);
    window.addEventListener('pointerup', windowDrag);
    window.addEventListener('pointercancel', windowDrag);
    return () => {
      window.removeEventListener('pointermove', windowDrag);
      window.removeEventListener('pointerup', windowDrag);
      window.removeEventListener('pointercancel', windowDrag);
    };
  }, [drag, players, onDropZone, onDropPlayer]);

  const active = drag?.moved ? players.find((p) => p.key === drag.key) : null;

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
          className={`fv-zones ${zoneMode ? 'on' : ''} ${drag?.moved ? 'drag-on' : ''}`}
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
            data-key={String(p.key)}
            className={`fv-p ${p.selected ? 'on' : ''} ${p.disabled ? 'dis' : ''} ${drag?.moved && drag.key === p.key ? 'dragging' : ''}`}
            style={{
              left: `${(Math.min(105, Math.max(0, p.u)) / 105) * 100}%`,
              top: `${(Math.min(68, Math.max(0, p.w)) / 68) * 100}%`,
            }}
            onClick={() => onPick(p.key)}
            onPointerDown={(e) => startDrag(e, p)}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={() => setDrag(null)}
            title={`${p.number}号 ${p.name} · ${ROLE_LABEL[p.role]}`}
          >
            <span className="fv-num" style={{ background: color, color: textOn(color) }}>
              {p.number}
            </span>
            <span className="fv-name">{shortName(p.name)}</span>
          </button>
        ))}
        {active && (
          <div className="fv-drag-ghost" style={{ left: drag!.x, top: drag!.y, background: color, color: textOn(color) }}>
            {active.number} {shortName(active.name)}
          </div>
        )}
      </div>
      <div className="fv-arrow">进攻方向 →</div>
    </div>
  );
}
