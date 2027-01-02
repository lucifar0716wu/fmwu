import { useEffect, useMemo, useState } from 'react';
import type { RadarProfile } from '../data/radar';
import {
  DEFAULT_TACTICS, FORMATION_NAMES, FORMATIONS, CHANNEL_LABELS, CROSS_LABELS,
  DEF_LINE_LABELS, DEF_TRANSITION_LABELS, DRIBBLE_LABELS, GK_LABELS, OVERLAP_LABELS,
  PASS_STYLE_LABELS, PATIENCE_LABELS, SHOT_LABELS, TRANSITION_LABELS, TRAP_LABELS,
} from '../engine/engine';
import { mentalityLabel } from '../engine/tactics';
import { DUTY_LABEL, ROLE_GROUP_INFO, ROLE_LABEL } from '../engine/roles';
import { roleGroupForZone } from '../engine/lineupGroups';
import { zoneCenter } from '../engine/zones';
import { toAttributes } from '../data/sofascore';
import type { Duty, TacticRoleId, Tactics } from '../engine/types';
import type { CareerSave } from '../game/career';
import { trainedAttributes } from '../game/career';
import {
  assignSlotsFromPlayers, autoStarters, defaultRolesForLineup, type CareerLineup,
} from '../game/careerLineup';
import { FormationPitch, type FormationPlayer } from './FormationPitch';
import { RoleRow } from './RoleRow';
import { bestPosition } from './playerRating';
import { PrePlayerDetail } from './PrePlayerDetail';
import { buildCareerUserTeam } from '../game/careerTeam';

function TacSlider({
  label, value, min, max, step, text, left, right, onChange,
}: {
  label: string; value: number; min: number; max: number; step: number; text: string;
  left?: string; right?: string; onChange: (v: number) => void;
}) {
  return (
    <label className="slider">
      <span className="slider-l">{label}<b>{text}</b></span>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {(left || right) && <span className="slider-ends"><span>{left}</span><span>{right}</span></span>}
    </label>
  );
}

const WIDTH_LABELS = ['收缩', '偏窄', '均衡', '偏宽', '拉开'];
const LINE_LABELS = ['很低', '偏低', '均衡', '偏高', '很高'];
const DIRECT_LABELS = ['短传', '偏短', '均衡', '偏直', '直传'];

function five(v: number, names: readonly string[]): string {
  return names[Math.round(v * 4)] ?? '';
}

export function CareerLineupEditor({
  save, byId, onSave, onCancel, onTest,
}: {
  save: CareerSave;
  byId: Map<string, RadarProfile>;
  onSave: (patch: { formation: string; formationOff: string; tactics: Tactics; lineup: CareerLineup }) => void;
  onCancel?: () => void;
  onTest?: () => void;
}) {
  const [formation, setFormation] = useState(save.formation || '4-3-3');
  const [formationOff, setFormationOff] = useState(save.formationOff || '');
  const [starters, setStarters] = useState<string[]>(save.lineup.starters.slice());
  const [roles, setRoles] = useState(save.lineup.roles.slice());
  const [zones, setZones] = useState(save.lineup.zones.slice());
  const [offStarters, setOffStarters] = useState(save.lineup.offStarters.slice());
  const [offRoles, setOffRoles] = useState(save.lineup.offRoles.slice());
  const [offZones, setOffZones] = useState(save.lineup.offZones.slice());
  const [tactics, setTactics] = useState<Tactics>({ ...DEFAULT_TACTICS, ...save.tactics });
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [selectedBench, setSelectedBench] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ starter: boolean; index: number } | null>(null);
  const [msg, setMsg] = useState('');

  const reset = () => {
    setFormation(save.formation || '4-3-3');
    setFormationOff(save.formationOff || '');
    setStarters(save.lineup.starters.slice());
    setRoles(save.lineup.roles.slice());
    setZones(save.lineup.zones.slice());
    setOffStarters(save.lineup.offStarters.slice());
    setOffRoles(save.lineup.offRoles.slice());
    setOffZones(save.lineup.offZones.slice());
    setTactics({ ...DEFAULT_TACTICS, ...save.tactics });
    setSelectedSlot(null);
    setSelectedBench(null);
    setMsg('');
  };

  // 切换存档/赛季时重置编辑区。
  useEffect(() => {
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save.id, save.season]);

  const slots = FORMATIONS[formation] ?? FORMATIONS['4-3-3'];
  const offSlots = formationOff ? (FORMATIONS[formationOff] ?? []) : [];
  const source = useMemo(
    () => ({ squad: save.squad, injuries: save.injuries, attrDeltas: save.attrDeltas }),
    [save.squad, save.injuries, save.attrDeltas],
  );
  const healthySquad = useMemo(
    () => save.squad.filter((id) => byId.has(id) && !save.injuries.some((i) => i.playerId === id)),
    [save.squad, save.injuries, byId],
  );
  const injuredIds = useMemo(() => new Set(save.injuries.map((i) => i.playerId)), [save.injuries]);
  const bench = healthySquad.filter((id) => !starters.includes(id));

  const setFormationName = (next: string) => {
    if (!FORMATION_NAMES.includes(next)) return;
    setFormation(next);
    const assigned = autoStarters(source, byId, next);
    setStarters(assigned);
    setZones(assigned.map(() => null));
    setRoles(defaultRolesForLineup(next, assigned.map(() => null)));
    setSelectedSlot(null);
    setSelectedBench(null);
    setMsg('已按新阵型自动重排首发');
  };

  const setOffFormationName = (next: string) => {
    if (next && !FORMATION_NAMES.includes(next)) return;
    setFormationOff(next);
    if (!next) {
      setOffStarters([]);
      setOffRoles([]);
      setOffZones([]);
      return;
    }
    const assigned = assignSlotsFromPlayers(starters.filter(Boolean), source, byId, next);
    setOffStarters(assigned);
    setOffZones(assigned.map(() => null));
    setOffRoles(defaultRolesForLineup(next, assigned.map(() => null)));
  };

  const swapStarters = (a: number, b: number) => {
    setStarters((prev) => {
      const next = prev.slice();
      const t = next[a] ?? '';
      next[a] = next[b] ?? '';
      next[b] = t;
      return next;
    });
    setSelectedSlot(null);
  };

  const putBenchIn = (slotIndex: number, id: string) => {
    setStarters((prev) => {
      const next = prev.slice();
      const old = next[slotIndex] ?? '';
      const j = next.indexOf(id);
      if (j >= 0) next[j] = old;
      next[slotIndex] = id;
      return next;
    });
    setSelectedSlot(null);
    setSelectedBench(null);
  };

  const onPitchPick = (key: string | number) => {
    const idx = Number(key);
    if (selectedBench) { putBenchIn(idx, selectedBench); return; }
    if (selectedSlot === null) { setSelectedSlot(idx); return; }
    if (selectedSlot === idx) { setSelectedSlot(null); return; }
    swapStarters(selectedSlot, idx);
  };

  const onStarterRow = (i: number) => {
    if (selectedBench) { putBenchIn(i, selectedBench); return; }
    if (selectedSlot === null) { setSelectedSlot(i); return; }
    if (selectedSlot === i) { setSelectedSlot(null); return; }
    swapStarters(selectedSlot, i);
  };

  const autoFill = () => {
    const assigned = autoStarters(source, byId, formation);
    setStarters(assigned);
    setZones(assigned.map(() => null));
    setRoles(defaultRolesForLineup(formation, assigned.map(() => null)));
    setSelectedSlot(null);
    setSelectedBench(null);
    setMsg('已自动排好健康球员的首发');
  };

  const saveNow = () => {
    const normalizedSlots = slots.map((slot, i) => {
      const group = roleGroupForZone(slot.role, slot.group, zones[i]);
      const info = ROLE_GROUP_INFO[group];
      const r = roles[i];
      return r && info.roles.includes(r.role) && info.duties.includes(r.duty)
        ? r : { role: info.defaultRole, duty: info.defaultDuty };
    });
    const normalizedOff = offSlots.map((slot, i) => {
      const group = roleGroupForZone(slot.role, slot.group, offZones[i]);
      const info = ROLE_GROUP_INFO[group];
      const r = offRoles[i];
      return r && info.roles.includes(r.role) && info.duties.includes(r.duty)
        ? r : { role: info.defaultRole, duty: info.defaultDuty };
    });
    onSave({
      formation, formationOff, tactics,
      lineup: {
        starters, roles: normalizedSlots, zones,
        offStarters: formationOff ? offStarters : [],
        offRoles: formationOff ? normalizedOff : [],
        offZones: formationOff ? offZones : [],
      },
    });
    setMsg('首发、阵型与战术已保存');
  };

  const complete = starters.length === slots.length && starters.every(Boolean);
  const previewTeam = useMemo(() => {
    try { return buildCareerUserTeam({ ...save, formation, formationOff, lineup: { starters, roles, zones, offStarters, offRoles, offZones }, tactics }, byId); }
    catch { return null; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save, formation, formationOff, starters, roles, zones, offStarters, offRoles, offZones, tactics, byId]);

  const formationPlayers: FormationPlayer[] = slots.map((slot, i) => {
    const p = starters[i] ? byId.get(starters[i]) : undefined;
    const z = zones[i];
    const [u, w] = z ? zoneCenter(z.col, z.row) : [slot.u, slot.w];
    return { key: i, name: p?.name ?? '未选', number: i + 1, role: slot.role, u, w, selected: selectedSlot === i };
  });

  return (
    <div className="career-lineup">
      <div className="career-lineup-head">
        <div>
          <h2>首发、阵型与战术</h2>
          <p className="note">持球 {formation} · {formationOff ? `无球 ${formationOff}` : '无球 同持球'} · 伤病球员不会进入首发。</p>
        </div>
        <div className="career-lineup-actions">
          <button type="button" className="btn ghost" onClick={autoFill}>自动排首发</button>
          {onTest && <button type="button" className="btn ghost" disabled={!complete} onClick={onTest}>与 AI 试阵（不计成绩）</button>}
          {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>取消</button>}
          <button type="button" className="btn primary" disabled={!complete} onClick={saveNow}>保存首发与战术</button>
        </div>
      </div>
      {msg && <p className="career-msg">{msg}</p>}
      {!complete && <p className="latest-note">首发未满 11 人：点右侧或下方替补，再点球场上的空位即可换入。</p>}

      <div className="career-lineup-grid">
        <div className="career-lineup-left">
          <div className="career-lineup-formrow">
            <label>持球阵型
              <select value={formation} onChange={(e) => setFormationName(e.target.value)}>
                {FORMATION_NAMES.map((f) => <option key={f}>{f}</option>)}
              </select>
            </label>
            <label>无球阵型
              <select value={formationOff} onChange={(e) => setOffFormationName(e.target.value)}>
                <option value="">同持球</option>
                {FORMATION_NAMES.map((f) => <option key={f}>{f}</option>)}
              </select>
            </label>
          </div>
          <FormationPitch players={formationPlayers} color={previewTeam?.color ?? '#c9a65c'} onPick={onPitchPick} title={formation} />
          <p className="note">
            {selectedBench
              ? `已选替补：${byId.get(selectedBench)?.name ?? ''}；点球场空位换入。`
              : selectedSlot !== null
                ? `已选：${ROLE_GROUP_INFO[slots[selectedSlot]?.group ?? 'CM'].label}${starters[selectedSlot] ? ` · ${byId.get(starters[selectedSlot])?.name ?? ''}` : ''}；点另一名首发换位，或点替补换上。`
                : '点一名首发再点另一名首发可换位；点替补再点球场位置可换上。'}
          </p>

          <h3 className="sec">首发 11 人</h3>
          <div className="league8-lineup-list">
            {slots.map((slot, i) => {
              const group = roleGroupForZone(slot.role, slot.group, zones[i]);
              const info = ROLE_GROUP_INFO[group];
              const p = starters[i] ? byId.get(starters[i]) : undefined;
              return (
                <div
                  key={i}
                  className={`league8-lineup-row is-clickable ${selectedSlot === i ? 'selected' : ''}`}
                  onClick={() => onStarterRow(i)}
                  title="点击选中 / 换位"
                >
                  <span className="league8-lineup-slot">{info.label}</span>
                  <b className="league8-lineup-player">{p?.name ?? '未选'}</b>
                  <span className="league8-lineup-meta">{p ? `${bestPosition(toAttributes(p)).label} · 能力 ${trainedAbility(p, save.attrDeltas?.[p.id])}` : ''}</span>
                </div>
              );
            })}
          </div>
          <div className="career-role-list">
            {slots.map((slot, i) => {
              const p = starters[i] ? byId.get(starters[i]) : undefined;
              if (!p) return null;
              const z = zones[i];
              const group = roleGroupForZone(slot.role, slot.group, z);
              const info = ROLE_GROUP_INFO[group];
              const r = roles[i] && info.roles.includes(roles[i].role) && info.duties.includes(roles[i].duty)
                ? roles[i] : { role: info.defaultRole, duty: info.defaultDuty };
              const attr = trainedAttributes(p, save.attrDeltas?.[p.id]);
              return (
                <RoleRow
                  key={i}
                  p={{
                    attr, name: p.name, number: i + 1, roleGroup: group,
                    tacticRole: r.role, duty: r.duty,
                  }}
                  color={previewTeam?.color ?? '#c9a65c'}
                  onChange={(role: TacticRoleId, duty: Duty) => {
                    setRoles((prev) => { const next = prev.slice(); next[i] = { role, duty }; return next; });
                  }}
                  onInfo={() => setDetail({ starter: true, index: i })}
                />
              );
            })}
          </div>

          <h3 className="sec">替补（{bench.length} 人健康可用）</h3>
          <div className="career-bench-list">
            {bench.length === 0 && <p className="note">没有健康替补，请签下新球员或等伤员恢复。</p>}
            {bench.map((id) => {
              const p = byId.get(id);
              if (!p) return null;
              return (
                <button
                  type="button"
                  key={id}
                  className={`career-bench-btn ${selectedBench === id ? 'selected' : ''}`}
                  onClick={() => {
                    if (selectedSlot !== null && selectedBench === null) { putBenchIn(selectedSlot, id); return; }
                    setSelectedBench(selectedBench === id ? null : id);
                  }}
                >
                  <b>{p.name}</b>
                  <span>{bestPosition(toAttributes(p)).label} · 能力 {trainedAbility(p, save.attrDeltas?.[p.id])}</span>
                </button>
              );
            })}
          </div>
          {injuredIds.size > 0 && (
            <>
              <h3 className="sec">伤病名单（{injuredIds.size}）</h3>
              <div className="career-injury-list">
                {save.injuries.map((inj) => (
                  <div key={inj.playerId} className="career-injury">
                    {byId.get(inj.playerId)?.name ?? inj.playerId} · {inj.type} · 预计 {inj.daysLeft} 天
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="career-lineup-right">
          <h3 className="sec">无球阵型与站位</h3>
          {formationOff ? (
            <>
              <FormationPitch
                players={offSlots.map((slot, i) => {
                  const p = offStarters[i] ? byId.get(offStarters[i]) : undefined;
                  const z = offZones[i];
                  const [u, w] = z ? zoneCenter(z.col, z.row) : [slot.u, slot.w];
                  return { key: i, name: p?.name ?? '未选', number: i + 1, role: slot.role, u, w, selected: false };
                })}
                color={previewTeam?.color ?? '#c9a65c'}
                onPick={() => setMsg('无球阵型沿用持球首发的 11 人；如需调整站位，可在下方点击「按同一批球员重排」。')}
                title={formationOff}
              />
              <button
                type="button"
                className="btn ghost"
                onClick={() => {
                  const assigned = assignSlotsFromPlayers(starters.filter(Boolean), source, byId, formationOff);
                  setOffStarters(assigned);
                  setOffZones(assigned.map(() => null));
                  setOffRoles(defaultRolesForLineup(formationOff, assigned.map(() => null)));
                  setMsg('已按无球阵型重排站位');
                }}
              >
                按同一批球员重排无球站位
              </button>
            </>
          ) : (
            <p className="note">未设置无球阵型，比赛中有球/无球都沿用持球阵型与站位。</p>
          )}

          <h3 className="sec">战术指示</h3>
          <p className="note">18 项都会在比赛中生效；保存后下一场开始使用。</p>
          <TacSlider label="心态" value={tactics.mentality} min={-2} max={2} step={1} text={mentalityLabel(tactics.mentality)} left="死守" right="压上" onChange={(v) => setTactics((p) => ({ ...p, mentality: v }))} />
          <TacSlider label="逼抢" value={tactics.pressing} min={0} max={1} step={0.05} text={`${Math.round(tactics.pressing * 100)}%`} left="不逼抢" right="全力逼抢" onChange={(v) => setTactics((p) => ({ ...p, pressing: v }))} />
          <TacSlider label="节奏" value={tactics.tempo} min={0} max={1} step={0.05} text={`${Math.round(tactics.tempo * 100)}%`} left="慢" right="快" onChange={(v) => setTactics((p) => ({ ...p, tempo: v }))} />
          <TacSlider label="宽度" value={tactics.width} min={0} max={1} step={0.25} text={five(tactics.width, WIDTH_LABELS)} left={WIDTH_LABELS[0]} right={WIDTH_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, width: v }))} />
          <TacSlider label="防线" value={tactics.line} min={0} max={1} step={0.25} text={five(tactics.line, LINE_LABELS)} left={LINE_LABELS[0]} right={LINE_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, line: v }))} />
          <TacSlider label="直传" value={tactics.directness} min={0} max={1} step={0.25} text={five(tactics.directness, DIRECT_LABELS)} left={DIRECT_LABELS[0]} right={DIRECT_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, directness: v }))} />
          <TacSlider label="进攻转换" value={tactics.attackTransition} min={0} max={1} step={0.25} text={five(tactics.attackTransition, TRANSITION_LABELS)} left={TRANSITION_LABELS[0]} right={TRANSITION_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, attackTransition: v }))} />
          <TacSlider label="传中风格" value={tactics.crossStyle} min={0} max={1} step={0.25} text={five(tactics.crossStyle, CROSS_LABELS)} left={CROSS_LABELS[0]} right={CROSS_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, crossStyle: v }))} />
          <TacSlider label="远射" value={tactics.longShots} min={0} max={1} step={0.25} text={five(tactics.longShots, SHOT_LABELS)} left={SHOT_LABELS[0]} right={SHOT_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, longShots: v }))} />
          <TacSlider label="盘带" value={tactics.dribbleStyle} min={0} max={1} step={0.25} text={five(tactics.dribbleStyle, DRIBBLE_LABELS)} left={DRIBBLE_LABELS[0]} right={DRIBBLE_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, dribbleStyle: v }))} />
          <TacSlider label="门将出球" value={tactics.gkDistribution} min={0} max={1} step={0.25} text={five(tactics.gkDistribution, GK_LABELS)} left={GK_LABELS[0]} right={GK_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, gkDistribution: v }))} />
          <TacSlider label="防守转换" value={tactics.defTransition} min={0} max={1} step={0.25} text={five(tactics.defTransition, DEF_TRANSITION_LABELS)} left={DEF_TRANSITION_LABELS[0]} right={DEF_TRANSITION_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, defTransition: v }))} />
          <TacSlider label="压迫陷阱" value={tactics.pressingTrap} min={0} max={1} step={0.25} text={five(tactics.pressingTrap, TRAP_LABELS)} left={TRAP_LABELS[0]} right={TRAP_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, pressingTrap: v }))} />
          <TacSlider label="防线行为" value={tactics.defLineBehavior} min={0} max={1} step={0.25} text={five(tactics.defLineBehavior, DEF_LINE_LABELS)} left={DEF_LINE_LABELS[0]} right={DEF_LINE_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, defLineBehavior: v }))} />
          <TacSlider label="接球方式" value={tactics.passStyle} min={0} max={1} step={0.25} text={five(tactics.passStyle, PASS_STYLE_LABELS)} left={PASS_STYLE_LABELS[0]} right={PASS_STYLE_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, passStyle: v }))} />
          <TacSlider label="推进通道" value={tactics.progChannel} min={0} max={1} step={0.25} text={five(tactics.progChannel, CHANNEL_LABELS)} left={CHANNEL_LABELS[0]} right={CHANNEL_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, progChannel: v }))} />
          <TacSlider label="耐心" value={tactics.patience} min={0} max={1} step={0.25} text={five(tactics.patience, PATIENCE_LABELS)} left={PATIENCE_LABELS[0]} right={PATIENCE_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, patience: v }))} />
          <TacSlider label="边路套上" value={tactics.overlap} min={0} max={1} step={0.25} text={five(tactics.overlap, OVERLAP_LABELS)} left={OVERLAP_LABELS[0]} right={OVERLAP_LABELS[4]} onChange={(v) => setTactics((p) => ({ ...p, overlap: v }))} />
        </div>
      </div>

      {detail && previewTeam && (
        <PrePlayerDetail
          team={previewTeam}
          player={detail.starter ? previewTeam.players[detail.index] : (previewTeam.subs[detail.index] ?? previewTeam.players[0])}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}

function trainedAbility(p: RadarProfile, delta?: Record<string, number>): number {
  const a = trainedAttributes(p, delta as never);
  return Object.values(a).reduce((s, v) => s + v, 0);
}
