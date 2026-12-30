import { useEffect, useMemo, useState } from 'react';
import type { RadarProfile } from '../data/radar';
import {
  DEFAULT_TACTICS, FORMATION_NAMES, FORMATIONS, CHANNEL_LABELS, CROSS_LABELS,
  DEF_LINE_LABELS, DEF_TRANSITION_LABELS, DRIBBLE_LABELS, GK_LABELS, OVERLAP_LABELS,
  PASS_STYLE_LABELS, PATIENCE_LABELS, SHOT_LABELS, TRANSITION_LABELS, TRAP_LABELS,
} from '../engine/engine';
import { mentalityLabel } from '../engine/tactics';
import { DUTY_LABEL, ROLE_GROUP_INFO, ROLE_LABEL } from '../engine/roles';
import { zoneCenter } from '../engine/zones';
import { roleGroupForZone } from '../engine/lineupGroups';
import type { Duty, TacticRoleId, Tactics } from '../engine/types';
import { FormationPitch, type FormationPlayer } from './FormationPitch';

export interface League8LineupTeam {
  id: string;
  color: string;
  formation: string;
  formationOff: string;
  tactics: Record<string, number>;
  lineup: {
    starters?: string[];
    roles?: Array<{ role: string; duty: string }>;
    zones?: Array<{ col: number; row: number } | null>;
    offStarters?: string[];
    offZones?: Array<{ col: number; row: number } | null>;
    offRoles?: Array<{ role: string; duty: string }>;
  };
  picks: Array<{ playerId: string }>;
}

interface Props {
  team: League8LineupTeam;
  byId: Map<string, RadarProfile>;
  abilityOf: (p: RadarProfile) => number;
  abilityMarkOf?: (p: RadarProfile) => string;
  onSave: (payload: {
    formation: string;
    formationOff: string;
    tactics: Tactics;
    lineup?: {
      starters: string[];
      roles: Array<{ role: TacticRoleId; duty: Duty }>;
      zones: Array<{ col: number; row: number } | null>;
      offStarters: string[];
      offZones: Array<{ col: number; row: number } | null>;
      offRoles: Array<{ role: TacticRoleId; duty: Duty }>;
    };
  }) => Promise<void>;
  onTestMatch?: () => void;
  opponents?: Array<{ key: string; name: string }>;
  opponentKey?: string;
  onOpponentChange?: (key: string) => void;
}

function TacSlider({
  label, value, min, max, step, text, left, right, onChange,
}: {
  label: string; value: number; min: number; max: number; step: number; text: string;
  left?: string; right?: string; onChange: (v: number) => void;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = (): void => { if (v !== value) onChange(v); };
  return (
    <label className="slider">
      <span className="slider-l">{label}<b>{text}</b></span>
      <input
        type="range" min={min} max={max} step={step} value={v}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      {(left || right) && (
        <span className="slider-ends"><span>{left}</span><span>{right}</span></span>
      )}
    </label>
  );
}

const POS_ROLE: Record<string, string> = { G: 'GK', D: 'DEF', M: 'MID', F: 'FWD' };
const WIDTH_LABELS = ['收缩', '偏窄', '均衡', '偏宽', '拉开'];
const LINE_LABELS = ['很低', '偏低', '均衡', '偏高', '很高'];
const DIRECT_LABELS = ['短传', '偏短', '均衡', '偏直', '直传'];

function five(v: number, names: readonly string[]): string {
  return names[Math.round(v * 4)] ?? '';
}

/** 8 队梦幻选秀：首发/替补分配 + 全部球队战术参数保存。 */
export function League8Lineup({ team, byId, abilityOf, abilityMarkOf, onSave, onTestMatch, opponents, opponentKey, onOpponentChange }: Props) {
  const [formation, setFormation] = useState(team.formation || '4-3-3');
  const [formationOff, setFormationOff] = useState(team.formationOff || '');
  const [starters, setStarters] = useState<string[]>([]);
  const [slotRoles, setSlotRoles] = useState<Array<{ role: TacticRoleId; duty: Duty }>>([]);
  const [zones, setZones] = useState<Array<{ col: number; row: number } | null>>([]);
  const [offStarters, setOffStarters] = useState<string[]>([]);
  const [offZones, setOffZones] = useState<Array<{ col: number; row: number } | null>>([]);
  const [offSlotRoles, setOffSlotRoles] = useState<Array<{ role: TacticRoleId; duty: Duty }>>([]);
  const [selectedOffSlot, setSelectedOffSlot] = useState<number | null>(null);
  const [tactics, setTactics] = useState<Tactics>(() => ({ ...DEFAULT_TACTICS, ...(team.tactics as Partial<Tactics>) }));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);

  const pickedPlayers = useMemo(
    () => team.picks
      .map((p) => byId.get(p.playerId))
      .filter((p): p is RadarProfile => !!p)
      .sort((a, b) => abilityOf(b) - abilityOf(a) || a.name.localeCompare(b.name)),
    [team.picks, byId, abilityOf],
  );
  const slots = FORMATIONS[formation] ?? FORMATIONS['4-3-3'];

  const assignSlots = (f: string, picked: RadarProfile[]): string[] => {
    const pool = picked.slice().sort((a, b) => abilityOf(b) - abilityOf(a) || a.name.localeCompare(b.name));
    const used = new Set<string>();
    return (FORMATIONS[f] ?? FORMATIONS['4-3-3']).map((slot) => {
      let p = pool.find((q) => !used.has(q.id) && POS_ROLE[q.pos] === slot.role);
      if (!p) p = pool.find((q) => !used.has(q.id));
      if (!p) return '';
      used.add(p.id);
      return p.id;
    });
  };
  const defaultRoles = (f: string) => (FORMATIONS[f] ?? FORMATIONS['4-3-3']).map((slot) => {
    const info = ROLE_GROUP_INFO[slot.group];
    return { role: info.defaultRole, duty: info.defaultDuty };
  });

  useEffect(() => {
    const f = team.formation || '4-3-3';
    setFormation(f);
    setFormationOff(team.formationOff || '');
    const roleSlots = FORMATIONS[f] ?? FORMATIONS['4-3-3'];
    const picked = team.picks
      .map((p) => byId.get(p.playerId))
      .filter((p): p is RadarProfile => !!p);
    const stored = team.lineup?.starters ?? [];
    const validStored = stored.length === roleSlots.length && new Set(stored).size === stored.length &&
      stored.every((id) => picked.some((p) => p.id === id));
    const nextStarters = validStored ? stored.slice() : assignSlots(f, picked);
    setStarters(nextStarters);
    const offF = team.formationOff || '';
    if (offF) {
      const offSlots = FORMATIONS[offF] ?? [];
      const starterSet = new Set(nextStarters.filter(Boolean));
      const storedOff = team.lineup?.offStarters ?? [];
      const validOff = storedOff.length === offSlots.length && new Set(storedOff).size === storedOff.length &&
        storedOff.every((id) => starterSet.has(id)) && starterSet.size === storedOff.length;
      const offPool = nextStarters
        .filter(Boolean)
        .map((id) => picked.find((p) => p.id === id))
        .filter((p): p is RadarProfile => !!p);
      setOffStarters(validOff ? storedOff.slice() : assignSlots(offF, offPool));
      const storedOffZones = team.lineup?.offZones;
      setOffZones(offSlots.map((_, i) => {
        const z = storedOffZones?.[i];
        return z && Number.isInteger(z.col) && Number.isInteger(z.row) && z.col >= 0 && z.col < 5 && z.row >= 0 && z.row < 5
          ? { col: z.col, row: z.row }
          : null;
      }));
      setOffSlotRoles(offSlots.map((slot, i) => {
        const r = team.lineup?.offRoles?.[i];
        const info = ROLE_GROUP_INFO[slot.group];
        const role = r?.role && info.roles.includes(r.role as TacticRoleId) ? r.role as TacticRoleId : info.defaultRole;
        const duty = r?.duty && info.duties.includes(r.duty as Duty) ? r.duty as Duty : info.defaultDuty;
        return { role, duty };
      }));
    } else {
      setOffStarters([]);
      setOffZones([]);
      setOffSlotRoles([]);
    }
    const roles = roleSlots.map((slot, i) => {
      const r = team.lineup?.roles?.[i];
      const info = ROLE_GROUP_INFO[slot.group];
      const role = r?.role && info.roles.includes(r.role as TacticRoleId) ? r.role as TacticRoleId : info.defaultRole;
      const duty = r?.duty && info.duties.includes(r.duty as Duty) ? r.duty as Duty : info.defaultDuty;
      return { role, duty };
    });
    setSlotRoles(roles);
    const storedZones = team.lineup?.zones;
    setZones(roleSlots.map((_, i) => {
      const z = storedZones?.[i];
      return z && Number.isInteger(z.col) && Number.isInteger(z.row) && z.col >= 0 && z.col < 5 && z.row >= 0 && z.row < 5
        ? { col: z.col, row: z.row }
        : null;
    }));
    setTactics({ ...DEFAULT_TACTICS, ...(team.tactics as Partial<Tactics>) });
    // 只在切换到另一支球队时重新加载，避免保存后的状态刷新覆盖正在编辑的内容。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team.id]);

  useEffect(() => {
    if (!formationOff) return;
    const offSlots = FORMATIONS[formationOff] ?? [];
    const currentSet = starters.filter(Boolean);
    const same = offStarters.length === offSlots.length && offStarters.length === currentSet.length &&
      offStarters.every((id) => currentSet.includes(id));
    if (same) return;
    const pool = currentSet
      .map((id) => byId.get(id))
      .filter((p): p is RadarProfile => !!p);
    setOffStarters(assignSlots(formationOff, pool));
    setOffZones(offSlots.map(() => null));
    setOffSlotRoles(defaultRoles(formationOff));
    setSelectedOffSlot(null);
    // 依赖只在首发或双阵型变化时触发；用户拖动无球站位不会重置。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formationOff, starters, offStarters, byId]);

  const onFormationChange = (f: string) => {
    if (!FORMATION_NAMES.includes(f)) return;
    setFormation(f);
    setStarters(assignSlots(f, pickedPlayers));
    setSlotRoles(defaultRoles(f));
    setZones((FORMATIONS[f] ?? FORMATIONS['4-3-3']).map(() => null));
    setSelectedSlot(null);
    setSaved('');
  };

  const onOffFormationChange = (f: string) => {
    if (f && !FORMATION_NAMES.includes(f)) return;
    setFormationOff(f);
    setSaved('');
    setSelectedOffSlot(null);
    if (!f) {
      setOffStarters([]);
      setOffZones([]);
      setOffSlotRoles([]);
      return;
    }
    const offSlots = FORMATIONS[f] ?? [];
    const pool = starters
      .filter(Boolean)
      .map((id) => byId.get(id))
      .filter((p): p is RadarProfile => !!p);
    setOffStarters(assignSlots(f, pool));
    setOffZones(offSlots.map(() => null));
    setOffSlotRoles(defaultRoles(f));
  };

  const setStarterAt = (i: number, id: string) => {
    setStarters((prev) => {
      const next = prev.slice();
      while (next.length < slots.length) next.push('');
      const old = next[i] ?? '';
      const j = next.indexOf(id);
      if (id && j >= 0 && j !== i) next[j] = old;
      next[i] = id;
      return next;
    });
    setSaved('');
  };

  const setRoleAt = (i: number, role: TacticRoleId, duty: Duty) => {
    setSlotRoles((prev) => {
      const next = prev.slice();
      next[i] = { role, duty };
      return next;
    });
    setSaved('');
  };

  const setTac = <K extends keyof Tactics>(k: K, v: number) => {
    setTactics((prev) => ({ ...prev, [k]: v }));
    setSaved('');
  };

  const bench = pickedPlayers.filter((p) => !starters.includes(p.id));
  const complete = starters.length === slots.length && starters.every(Boolean);
  const formationPlayers: FormationPlayer[] = slots.map((slot, i) => {
    const p = starters[i] ? byId.get(starters[i]) : undefined;
    const z = zones[i];
    const [u, w] = z ? zoneCenter(z.col, z.row) : [slot.u, slot.w];
    return {
      key: i, name: p?.name ?? '未选', number: i + 1, role: slot.role, u, w,
      selected: selectedSlot === i,
    };
  });

  const offSlots = formationOff ? (FORMATIONS[formationOff] ?? []) : [];
  const offFormationPlayers: FormationPlayer[] = offSlots.map((slot, i) => {
    const p = offStarters[i] ? byId.get(offStarters[i]) : undefined;
    const z = offZones[i];
    const [u, w] = z ? zoneCenter(z.col, z.row) : [slot.u, slot.w];
    return {
      key: i, name: p?.name ?? '未选', number: i + 1, role: slot.role, u, w,
      selected: selectedOffSlot === i,
    };
  });

  const swapSlots = (a: string | number, b: string | number) => {
    const i = Number(a), j = Number(b);
    if (i === j || !Number.isInteger(i) || !Number.isInteger(j)) return;
    setStarters((prev) => {
      const next = prev.slice();
      while (next.length < slots.length) next.push('');
      const tmp = next[i] ?? '';
      next[i] = next[j] ?? '';
      next[j] = tmp;
      return next;
    });
    setSelectedSlot(null);
    setSaved('');
  };

  const onPitchPick = (key: string | number) => {
    const idx = Number(key);
    if (selectedSlot === null) { setSelectedSlot(idx); return; }
    if (selectedSlot === idx) { setSelectedSlot(null); return; }
    swapSlots(selectedSlot, idx);
  };

  const onDropZone = (key: string | number, col: number, row: number) => {
    const idx = Number(key);
    setZones((prev) => {
      const next = prev.slice();
      while (next.length < slots.length) next.push(null);
      next[idx] = { col, row };
      return next;
    });
    setSelectedSlot(null);
    setSaved('');
  };

  const swapOffSlots = (a: string | number, b: string | number) => {
    const i = Number(a), j = Number(b);
    if (i === j || !Number.isInteger(i) || !Number.isInteger(j)) return;
    setOffStarters((prev) => {
      const next = prev.slice();
      while (next.length < offSlots.length) next.push('');
      const tmp = next[i] ?? '';
      next[i] = next[j] ?? '';
      next[j] = tmp;
      return next;
    });
    setSelectedOffSlot(null);
    setSaved('');
  };

  const setOffStarterAt = (i: number, id: string) => {
    setOffStarters((prev) => {
      const next = prev.slice();
      while (next.length < offSlots.length) next.push('');
      const old = next[i] ?? '';
      const j = next.indexOf(id);
      if (id && j >= 0 && j !== i) next[j] = old;
      next[i] = id;
      return next;
    });
    setSaved('');
  };

  const setOffRoleAt = (i: number, role: TacticRoleId, duty: Duty) => {
    setOffSlotRoles((prev) => {
      const next = prev.slice();
      next[i] = { role, duty };
      return next;
    });
    setSaved('');
  };

  const onOffPitchPick = (key: string | number) => {
    const idx = Number(key);
    if (selectedOffSlot === null) { setSelectedOffSlot(idx); return; }
    if (selectedOffSlot === idx) { setSelectedOffSlot(null); return; }
    swapOffSlots(selectedOffSlot, idx);
  };

  const onOffDropZone = (key: string | number, col: number, row: number) => {
    const idx = Number(key);
    setOffZones((prev) => {
      const next = prev.slice();
      while (next.length < offSlots.length) next.push(null);
      next[idx] = { col, row };
      return next;
    });
    setSelectedOffSlot(null);
    setSaved('');
  };

  const bringOn = (p: RadarProfile) => {
    if (selectedSlot === null) {
      setError('先在阵型图上点一个位置，再点替补换上');
      return;
    }
    setStarterAt(selectedSlot, p.id);
    setSelectedSlot(null);
    setError('');
  };

  const save = async () => {
    setSaving(true);
    setSaved('');
    setError('');
    const normalizedRoles = slots.map((slot, i) => {
      const info = ROLE_GROUP_INFO[roleGroupForZone(slot.role, slot.group, zones[i])];
      const r = slotRoles[i];
      return r && info.roles.includes(r.role) && info.duties.includes(r.duty)
        ? r : { role: info.defaultRole, duty: info.defaultDuty };
    });
    const normalizedOffRoles = offSlots.map((slot, i) => {
      const info = ROLE_GROUP_INFO[roleGroupForZone(slot.role, slot.group, offZones[i])];
      const r = offSlotRoles[i];
      return r && info.roles.includes(r.role) && info.duties.includes(r.duty)
        ? r : { role: info.defaultRole, duty: info.defaultDuty };
    });
    try {
      await onSave({
        formation,
        formationOff,
        tactics,
        lineup: complete ? {
          starters, roles: normalizedRoles, zones,
          offStarters: formationOff ? offStarters : [],
          offZones: formationOff ? offZones : [],
          offRoles: formationOff ? normalizedOffRoles : [],
        } : undefined,
      });
      setSaved(complete ? '首发与战术已保存' : '战术已保存；选满 11 人后可保存首发');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="league8-lineup">
      <h2>阵型、首发与战术</h2>
      <div className="league8-forms">
        <label>持球阵型
          <select value={formation} onChange={(e) => onFormationChange(e.target.value)}>
            {FORMATION_NAMES.map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
        <label>无球阵型
          <select value={formationOff} onChange={(e) => onOffFormationChange(e.target.value)}>
            <option value="">同持球</option>
            {FORMATION_NAMES.map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
      </div>
      <p className="note">每个位置可以改球员、角色和职责；改阵型会自动按位置与角色适配重排首发。未进首发的已选球员是替补。拖动球员到 5×5 格子可调整站位，拖到另一名球员身上可交换位置。</p>
      <div className="league8-actions">
        <button className="btn ghost" onClick={() => { setStarters(assignSlots(formation, pickedPlayers)); setSlotRoles(defaultRoles(formation)); setZones(slots.map(() => null)); setSelectedSlot(null); setSaved(''); }}>自动排首发</button>
        <button className="btn ghost" onClick={() => { setZones(slots.map(() => null)); setSelectedSlot(null); setSaved(''); }}>重置站位</button>
        <button className="btn primary" disabled={saving} onClick={() => void save()}>{saving ? '保存中…' : '保存首发与战术'}</button>
        {onTestMatch && opponents && (
          <label className="league8-inline">AI 对手
            <select value={opponentKey ?? ''} onChange={(e) => onOpponentChange?.(e.target.value)}>
              <option value="">随机</option>
              {opponents.map((o) => <option key={o.key} value={o.key}>{o.name}</option>)}
            </select>
          </label>
        )}
        {onTestMatch && (
          <button className="btn ghost" onClick={onTestMatch} title="使用已保存的首发、站位和战术，与指定或随机 AI 球队踢一场，不写入联赛成绩">与AI试阵（不记联赛成绩）</button>
        )}
        {saved && <span className="note">{saved}</span>}
        {error && <span className="note warn-note">{error}</span>}
      </div>
      <div className="league8-pitch">
        <FormationPitch
          players={formationPlayers}
          color={team.color || '#2f6fed'}
          onPick={onPitchPick}
          onDropPlayer={swapSlots}
          onDropZone={onDropZone}
        />
      </div>
      <p className="note">
        {selectedSlot === null
          ? '点击阵型图上的位置选中，再点另一名首发交换；选中位置后点替补可以换上。拖动球员到 5×5 格子可改站位；也可以在下方下拉里精确改位置、角色和职责。'
          : `已选中：${ROLE_GROUP_INFO[slots[selectedSlot]?.group ?? 'CM'].label}；点另一名首发交换，或点替补换上。`}
      </p>

      <h3 className="sec">首发 11 人</h3>
      <div className="league8-lineup-list">
        {slots.map((slot, i) => {
          const group = roleGroupForZone(slot.role, slot.group, zones[i]);
          const info = ROLE_GROUP_INFO[group];
          const raw = slotRoles[i];
          const cur = raw && info.roles.includes(raw.role) && info.duties.includes(raw.duty)
            ? raw : { role: info.defaultRole, duty: info.defaultDuty };
          return <div className="league8-lineup-row" key={i}>
            <span className="league8-lineup-slot">{info.label}</span>
            <select value={starters[i] ?? ''} onChange={(e) => setStarterAt(i, e.target.value)}>
              <option value="">未选</option>
              {pickedPlayers.map((p) => <option key={p.id} value={p.id}>{p.name}（{p.pos} · 总评 {abilityOf(p)}{abilityMarkOf?.(p) ?? ''}）</option>)}
            </select>
            <select value={cur.role} onChange={(e) => setRoleAt(i, e.target.value as TacticRoleId, cur.duty)}>
              {info.roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </select>
            <select value={cur.duty} onChange={(e) => setRoleAt(i, cur.role, e.target.value as Duty)}>
              {info.duties.map((d) => <option key={d} value={d}>{DUTY_LABEL[d]}</option>)}
            </select>
          </div>;
        })}
      </div>

      <h3 className="sec">替补（{bench.length} 人）</h3>
      <div className="league8-bench">
        {bench.length
          ? bench.map((p) => <button type="button" className="league8-bench-btn" key={p.id} onClick={() => bringOn(p)}>{p.name}（{p.pos} · 总评 {abilityOf(p)}{abilityMarkOf?.(p) ?? ''}）</button>)
          : <span>暂无替补</span>}
      </div>

      {formationOff && (
        <>
          <h3 className="sec">无球阵型图（{formationOff}）</h3>
          <div className="league8-pitch">
            <FormationPitch
              players={offFormationPlayers}
              color={team.color || '#2f6fed'}
              onPick={onOffPitchPick}
              onDropPlayer={swapOffSlots}
              onDropZone={onOffDropZone}
            />
          </div>
          <p className="note">
            {selectedOffSlot === null
              ? '无球阵型采用同一批 11 名首发。点击位置选中，再点另一名球员交换；拖动球员到 5×5 格子可指定无球时的站位。'
              : `已选中：${ROLE_GROUP_INFO[offSlots[selectedOffSlot]?.group ?? 'CM'].label}；点另一名球员交换，或拖到格子指定无球站位。`}
          </p>
          <h3 className="sec">无球职责</h3>
          <div className="league8-lineup-list">
            {offSlots.map((slot, i) => {
              const group = roleGroupForZone(slot.role, slot.group, offZones[i]);
              const info = ROLE_GROUP_INFO[group];
              const raw = offSlotRoles[i];
              const cur = raw && info.roles.includes(raw.role) && info.duties.includes(raw.duty)
                ? raw : { role: info.defaultRole, duty: info.defaultDuty };
              return <div className="league8-lineup-row" key={i}>
                <span className="league8-lineup-slot">{info.label}</span>
                <select value={offStarters[i] ?? ''} onChange={(e) => setOffStarterAt(i, e.target.value)}>
                  <option value="">未选</option>
                  {starters.filter(Boolean).map((id) => {
                    const p = byId.get(id);
                    return p ? <option key={id} value={id}>{p.name}（{p.pos} · 总评 {abilityOf(p)}{abilityMarkOf?.(p) ?? ''}）</option> : null;
                  })}
                </select>
                <select value={cur.role} onChange={(e) => setOffRoleAt(i, e.target.value as TacticRoleId, cur.duty)}>
                  {info.roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                </select>
                <select value={cur.duty} onChange={(e) => setOffRoleAt(i, cur.role, e.target.value as Duty)}>
                  {info.duties.map((d) => <option key={d} value={d}>{DUTY_LABEL[d]}</option>)}
                </select>
              </div>;
            })}
          </div>
        </>
      )}

      <h3 className="sec">球队战术（全部 18 项）</h3>
      <TacSlider label="心态" value={tactics.mentality} min={-2} max={2} step={1} text={mentalityLabel(tactics.mentality)} left="死守" right="压上" onChange={(v) => setTac('mentality', v)} />
      <TacSlider label="逼抢" value={tactics.pressing} min={0} max={1} step={0.05} text={`${Math.round(tactics.pressing * 100)}%`} left="不逼抢" right="全力逼抢" onChange={(v) => setTac('pressing', v)} />
      <TacSlider label="节奏" value={tactics.tempo} min={0} max={1} step={0.05} text={`${Math.round(tactics.tempo * 100)}%`} left="慢" right="快" onChange={(v) => setTac('tempo', v)} />
      <TacSlider label="宽度" value={tactics.width} min={0} max={1} step={0.25} text={five(tactics.width, WIDTH_LABELS)} left={WIDTH_LABELS[0]} right={WIDTH_LABELS[4]} onChange={(v) => setTac('width', v)} />
      <TacSlider label="防线" value={tactics.line} min={0} max={1} step={0.25} text={five(tactics.line, LINE_LABELS)} left={LINE_LABELS[0]} right={LINE_LABELS[4]} onChange={(v) => setTac('line', v)} />
      <TacSlider label="直传" value={tactics.directness} min={0} max={1} step={0.25} text={five(tactics.directness, DIRECT_LABELS)} left={DIRECT_LABELS[0]} right={DIRECT_LABELS[4]} onChange={(v) => setTac('directness', v)} />
      <TacSlider label="进攻转换" value={tactics.attackTransition} min={0} max={1} step={0.25} text={five(tactics.attackTransition, TRANSITION_LABELS)} left={TRANSITION_LABELS[0]} right={TRANSITION_LABELS[4]} onChange={(v) => setTac('attackTransition', v)} />
      <TacSlider label="传中风格" value={tactics.crossStyle} min={0} max={1} step={0.25} text={five(tactics.crossStyle, CROSS_LABELS)} left={CROSS_LABELS[0]} right={CROSS_LABELS[4]} onChange={(v) => setTac('crossStyle', v)} />
      <TacSlider label="远射" value={tactics.longShots} min={0} max={1} step={0.25} text={five(tactics.longShots, SHOT_LABELS)} left={SHOT_LABELS[0]} right={SHOT_LABELS[4]} onChange={(v) => setTac('longShots', v)} />
      <TacSlider label="盘带" value={tactics.dribbleStyle} min={0} max={1} step={0.25} text={five(tactics.dribbleStyle, DRIBBLE_LABELS)} left={DRIBBLE_LABELS[0]} right={DRIBBLE_LABELS[4]} onChange={(v) => setTac('dribbleStyle', v)} />
      <TacSlider label="门将出球" value={tactics.gkDistribution} min={0} max={1} step={0.25} text={five(tactics.gkDistribution, GK_LABELS)} left={GK_LABELS[0]} right={GK_LABELS[4]} onChange={(v) => setTac('gkDistribution', v)} />
      <TacSlider label="防守转换" value={tactics.defTransition} min={0} max={1} step={0.25} text={five(tactics.defTransition, DEF_TRANSITION_LABELS)} left={DEF_TRANSITION_LABELS[0]} right={DEF_TRANSITION_LABELS[4]} onChange={(v) => setTac('defTransition', v)} />
      <TacSlider label="压迫陷阱" value={tactics.pressingTrap} min={0} max={1} step={0.25} text={five(tactics.pressingTrap, TRAP_LABELS)} left={TRAP_LABELS[0]} right={TRAP_LABELS[4]} onChange={(v) => setTac('pressingTrap', v)} />
      <TacSlider label="防线行为" value={tactics.defLineBehavior} min={0} max={1} step={0.25} text={five(tactics.defLineBehavior, DEF_LINE_LABELS)} left={DEF_LINE_LABELS[0]} right={DEF_LINE_LABELS[4]} onChange={(v) => setTac('defLineBehavior', v)} />
      <TacSlider label="接球方式" value={tactics.passStyle} min={0} max={1} step={0.25} text={five(tactics.passStyle, PASS_STYLE_LABELS)} left={PASS_STYLE_LABELS[0]} right={PASS_STYLE_LABELS[4]} onChange={(v) => setTac('passStyle', v)} />
      <TacSlider label="推进通道" value={tactics.progChannel} min={0} max={1} step={0.25} text={five(tactics.progChannel, CHANNEL_LABELS)} left={CHANNEL_LABELS[0]} right={CHANNEL_LABELS[4]} onChange={(v) => setTac('progChannel', v)} />
      <TacSlider label="耐心" value={tactics.patience} min={0} max={1} step={0.25} text={five(tactics.patience, PATIENCE_LABELS)} left={PATIENCE_LABELS[0]} right={PATIENCE_LABELS[4]} onChange={(v) => setTac('patience', v)} />
      <TacSlider label="边路套上" value={tactics.overlap} min={0} max={1} step={0.25} text={five(tactics.overlap, OVERLAP_LABELS)} left={OVERLAP_LABELS[0]} right={OVERLAP_LABELS[4]} onChange={(v) => setTac('overlap', v)} />
    </div>
  );
}
