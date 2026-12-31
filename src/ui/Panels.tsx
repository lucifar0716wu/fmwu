import { TacticFeedback } from './TacticFeedback';
import { replacementFit } from '../engine/roleFit';
import { replacementOptions } from '../game/replacements';
import { useEffect, useMemo, useRef, useState } from 'react';
import { benchOf, CHANNEL_LABELS, CROSS_LABELS, DEF_LINE_LABELS, DEF_TRANSITION_LABELS, DRIBBLE_LABELS, FORMATION_NAMES, GK_LABELS, lineupOf, OVERLAP_LABELS, PASS_STYLE_LABELS, PATIENCE_LABELS, rating, ROLE_IDX, SHOT_LABELS, TRANSITION_LABELS, TRAP_LABELS, unavailableOf } from '../engine/engine';
import { mentalityLabel } from '../engine/tactics';
import type { CornerRoutine, MatchEvent, MatchState, Player, SetPieceKind, Side, Tactics } from '../engine/types';
import { useGame } from '../game/store';
import { fmtPeriodClock, ratingColor, ROLE_LABEL, staminaColor } from './format';
import { eventColor, eventTag, eventText, statRows } from './labels';
import { FormationPitch } from './FormationPitch';
import { RoleRow } from './RoleRow';

/** 进球、牌和换人按发生时的半场显示实际补时。 */
function evClock(e: MatchEvent): string {
  return fmtPeriodClock(e.clock,e.half);
}

function useMatch(): MatchState | null {
  // frame 每变一次就重绘一次（时钟、比分、统计都在变）
  useGame((g) => g.frame);
  return useGame((g) => g.match);
}

function Hint() {
  const hint = useGame((g) => g.hint);
  if (!hint) return null;
  return <p className="hint">{hint}</p>;
}

/* ───────────── 比赛：解说 ───────────── */

export function MatchPanel() {
  const s = useMatch();
  const feed = useGame((g) => g.feed);
  const box = useRef<HTMLDivElement | null>(null);
  const stick = useRef(true);

  useEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [feed]);

  if (!s) return null;
  const last = feed.length ? feed[feed.length - 1].e.id : -1;

  return (
    <div className="feed-wrap">
      <Hint />
      <div
        className="feed"
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {feed.length === 0 && <p className="empty">比赛还没开始。</p>}
        {feed.map(({ id, e }) => (
          <div key={id} className={`ev ${e.type} ${id === last ? 'latest' : ''}`}>
            <span className="ev-clock">{evClock(e)}</span>
            <span className="ev-tag" style={{ background: eventColor(e) }}>
              {eventTag(e)}
            </span>
            <span className="ev-text">{eventText(e, s)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ───────────── 数据 ───────────── */

export function StatsPanel() {
  const s = useMatch();
  if (!s) return null;
  const rows = statRows(s);
  const [h, a] = s.teams;
  return (
    <div className="stats">
      <div className="stats-head">
        <span className="stats-team">
          <i className="dot" style={{ background: h.color }} />
          {h.name}
        </span>
        <span className="stats-team right">
          {a.name}
          <i className="dot" style={{ background: a.color }} />
        </span>
      </div>
      {rows.map((r) => (
        <div className="stat" key={r.label}>
          <div className="stat-line">
            <span className={`stat-v ${r.af >= r.bf ? 'lead' : ''}`}>{r.a}</span>
            <span className="stat-l">{r.label}</span>
            <span className={`stat-v right ${r.bf > r.af ? 'lead' : ''}`}>{r.b}</span>
          </div>
          <div className="stat-bar">
            <i style={{ width: `${r.af * 100}%`, background: h.color }} />
            <i style={{ width: `${r.bf * 100}%`, background: a.color }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/* ───────────── 球员（换人） ───────────── */

function canSub(s: MatchState, off: Player | undefined, on: Player): { ok: boolean; why: string } {
  if (!off) return { ok: false, why: '先点一名场上球员' };
  if (s.subsUsed[on.side] >= s.maxSubs) return { ok: false, why: `换人名额已用完（${s.subsUsed[on.side]}/${s.maxSubs}）` };
  if ((off.role === 'GK') !== (on.role === 'GK')) {
    return { ok: false, why: off.role === 'GK' ? '门将只能换门将' : '外场球员不能换门将' };
  }
  return { ok: true, why: '' };
}

function Row({
  target,
  p,
  s,
  selected,
  onTap,
  why,
}: {
  target?: Player;
  p: Player;
  s: MatchState;
  selected: boolean;
  onTap: () => void;
  why: string;
}) {
  const openDetail = useGame((g) => g.openDetail);
  const rt = s.done ? p.st.rating : p.played ? rating(p) : 0;
  return (
    <div className={`prow ${selected ? 'on' : ''} ${why ? 'dis' : ''}`}>
      <button className="prow-main" onClick={onTap} title={why || undefined}>
        <span className="pnum" style={{ borderColor: s.teams[p.side].color }}>
          {p.number}
        </span>
        <span className="pname">{p.name}</span>
        <span className="prole">{ROLE_LABEL[p.slotRole]}
          {target&&<small className="fit-option">选人 {Math.max(0,replacementFit(p,target)).toFixed(1)}</small>}
        </span>
        <span className="pstam">
          <i style={{ width: `${Math.max(2, p.stamina * 100)}%`, background: staminaColor(p.stamina) }} />
        </span>
        <span className="prate" style={{ color: ratingColor(rt) }}>
          {rt ? rt.toFixed(1) : '—'}
        </span>
        {p.st.yellows > 0 && <span className="pcard y" />}
        {p.sentOff && <span className="pcard r" />}
        {(p.injury === 'knock' || p.injury === 'out') && (
          <span className="pcard inj" title={p.injury === 'knock' ? '轻伤坚持' : '伤退'} />
        )}
      </button>
      <button className="pinfo" onClick={() => openDetail(p.id)} title="球员详情">
        详情
      </button>
    </div>
  );
}

export function PlayersPanel() {
  const s = useMatch();
  const side = useGame((g) => g.squadSide);
  const setSquadSide = useGame((g) => g.setSquadSide);
  const officialMode = useGame((g) => g.officialMode);
  const controlledSide = useGame((g) => g.controlledSide);
  const selOff = useGame((g) => g.selOff);
  const selectOff = useGame((g) => g.selectOff);
  const sub = useGame((g) => g.sub);
  const swapPos = useGame((g) => g.swapPos);
  const setZone = useGame((g) => g.setZone);
  const resetZone = useGame((g) => g.resetZone);
  const flash = useGame((g) => g.flash);


  if (!s) return null;
  const lineup = lineupOf(s, side);
  const bench = benchOf(s, side);
  const off = selOff >= 0 ? s.players[selOff] : undefined;
  const used = s.subsUsed[side];
  const quota = used >= s.maxSubs;
  const sentOff = s.players.filter((p) => p.side === side && p.sentOff);
  const pending=replacementOptions(s,side);
  const offPlayers=unavailableOf(s,side).filter(p=>!p.sentOff&&!pending.some(t=>t.off.id===p.id));

  const pickOnPitch = (key: string | number): void => {
    const id = Number(key);
    if (selOff < 0) {
      selectOff(id);
      return;
    }
    if (selOff === id) {
      selectOff(-1);
      return;
    }
    const a = s.players[selOff];
    const b = s.players[id];
    if (!a || !b) { flash('该球员已不在场上'); return; }
    if (a.role === 'GK' || b.role === 'GK') {
      flash('门将不能和外场球员换位');
      return;
    }
    if (!swapPos(a.id, b.id)) flash('换位失败');
    selectOff(-1);
  };

  const onZonePick = (col: number, row: number, id = selOff): void => {
    if (id < 0) {
      flash('先点一名场上球员，再点 5×5 格子');
      return;
    }
    const p = s.players[id];
    if (p?.role === 'GK') {
      flash('门将不能调整负责区域');
      return;
    }
    setZone(id, col, row);
    selectOff(-1);
  };

  return (
    <div className="players">
      <div className="side-switch">
        {([0, 1] as Side[]).map((sd) => (
          <button key={sd} className={side === sd ? 'on' : ''}
            disabled={officialMode === 'live' && sd !== controlledSide}
            onClick={() => setSquadSide(sd)}>
            <i className="dot" style={{ background: s.teams[sd].color }} />
            {s.teams[sd].name}
          </button>
        ))}
      </div>
      {pending.length>0&&<section className="injury-list" aria-label="伤退补位">
        {pending.map(({off:injured,choices})=><div key={injured.id} className="injury-slot">
          <b>{injured.number} 号 {injured.name} 已伤退</b>
          <p>选择替补接替{ROLE_LABEL[injured.slotRole]}位置，剩余 {s.maxSubs-used} 个换人名额。</p>
          <div className="injury-choices">
            {choices.map(candidate=><button type="button" key={candidate.id} className="btn ghost"
              onClick={()=>{
                if(!sub(injured.id,candidate.id))flash('无法补位，请检查换人名额和球员位置');
              }}>
              <span>{candidate.number} · {candidate.name}</span><small>{ROLE_LABEL[candidate.role]} · 选人 {Math.max(0,replacementFit(candidate,injured)).toFixed(1)}</small>
            </button>)}
          </div>
        </div>)}
      </section>}
      <div className="sub-bar">
        <span>
          换人 <b>{used}</b>/{s.maxSubs}
        </span>
        <span className="sub-tip">
          {quota && !off
            ? '换人名额已用完（仍可点两名场上球员换位或调区域）'
            : off
              ? `已选 ${off.number} 号 ${off.name}：点另一名首发换位 / 点替补换人 / 点 5×5 格子设区域`
              : '点两名场上球员换位；点一名场上球员再点替补换人；点球员再点格子设区域'}
        </span>
      </div>
      <div className="zone-bar">
        <span className="zone-tip">点 / 拖球员换位 · 点替补换人 · 点 / 拖格子设区域</span>
        <button
          className="reset-zone-btn"
          onClick={() => resetZone(selOff)}
        >
          恢复初始站位{selOff >= 0 ? '' : '（全队）'}
        </button>
      </div>
      <Hint />

      <h3 className="sec">场上阵型（{lineup.length}）</h3>
      <FormationPitch
        title={s.formation[side]}
        color={s.teams[side].color}
        onPick={pickOnPitch}
        zoneMode
        onZonePick={(col, row) => onZonePick(col, row)}
        onDropZone={(key, col, row) => onZonePick(col, row, Number(key))}
        onDropPlayer={(key, targetKey) => {
          const i = Number(key), j = Number(targetKey);
          if (i !== j) {
            selectOff(i);
            pickOnPitch(j);
          }
        }}
        players={lineup.map((p) => ({
          key: p.id,
          name: p.name,
          number: p.number,
          role: p.slotRole,
          u: p.slotU,
          w: p.slotW,
          selected: p.id === selOff,
        }))}
      />
      <h3 className="sec">场上球员（{lineup.length}）</h3>
      <div className="plist">
        {lineup.map((p) => (
          <Row key={p.id} p={p} s={s} selected={p.id === selOff} why="" onTap={() => pickOnPitch(p.id)} />
        ))}
      </div>

      <h3 className="sec">替补席（{bench.length}）</h3>
      {off && <p className="note">接替 {off.name} · 选人分按目标角色、职责与常用位置计算，满分 20。</p>}
      <div className="plist">
        {bench.length === 0 && <p className="empty">替补席空了。</p>}
        {bench.map((p) => {
          const c = canSub(s, off, p);
          return (
            <Row
              key={p.id}
              p={p}
              s={s}
              selected={false}
              target={c.ok ? off : undefined}
              why={c.ok ? '' : c.why}
              onTap={() => {
                if (!c.ok) {
                  flash(c.why);
                  return;
                }
                if (off) sub(off.id, p.id);
              }}
            />
          );
        })}
      </div>

      {sentOff.length > 0 && (
        <>
          <h3 className="sec">已罚下</h3>
          <div className="plist">
            {sentOff.map((p) => (
              <Row key={p.id} p={p} s={s} selected={false} why="已被罚下" onTap={() => flash('已被罚下，不能换人')} />
            ))}
          </div>
        </>
      )}

      {offPlayers.length > 0 && (
        <>
          <h3 className="sec">已换下 / 伤退</h3>
          <div className="plist">
            {offPlayers.map((p) => {
              const why = p.injury === 'out' ? '伤退，本场不能继续' : '已换下，本场不能重新上场';
              return (
                <Row
                  key={p.id}
                  p={p}
                  s={s}
                  selected={false}
                  why={why}
                  onTap={() => flash(why)}
                />
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/* ───────────── 战术 ───────────── */

const SLIDER_ENDS: Record<string, [string, string]> = {
  '心态': ['死守', '压上'],
  '逼抢': ['不逼抢', '全力逼抢'],
  '节奏': ['慢', '快'],
  '宽度': ['收缩', '拉开'],
  '防线': ['很低', '很高'],
  '直传': ['短传', '直传'],
  '进攻转换': ['保持阵型', '快速反击'],
  '传中风格': ['高球', '低平球'],
  '远射': ['抑制', '鼓励'],
  '盘带': ['少盘带', '多盘带'],
  '门将出球': ['短传', '长传'],
  '防守转换': ['退回站位', '就地反抢'],
  '压迫陷阱': ['堵内赶边', '堵外赶中'],
  '防线行为': ['回收', '造越位'],
  '接球方式': ['传脚下', '传空间'],
  '推进通道': ['走中路', '走边路'],
  '耐心': ['快速直传', '耐心渗透'],
  '边路套上': ['内套', '套上'],
};

function Slider({
  label,
  value,
  min,
  max,
  step,
  text,
  left,
  right,
  disabled,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  text: string;
  left?: string;
  right?: string;
  disabled: boolean;
  onCommit: (v: number) => void;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = (): void => {
    if (v !== value) onCommit(v);
  };
  const ends = (left || right) ? [left, right] : (SLIDER_ENDS[label] ?? [undefined, undefined]);
  return (
    <label className={`slider ${disabled ? 'dis' : ''}`}>
      <span className="slider-l">
        {label}
        <b>{text}</b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={v}
        disabled={disabled}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      {(ends[0] || ends[1]) && (
        <span className="slider-ends"><span>{ends[0]}</span><span>{ends[1]}</span></span>
      )}
    </label>
  );
}

export function TacticsPanel() {
  const s = useMatch();
  const side = useGame((g) => g.tacticSide);
  const setTacticSide = useGame((g) => g.setTacticSide);
  const officialMode = useGame((g) => g.officialMode);
  const controlledSide = useGame((g) => g.controlledSide);
  const formation = useGame((g) => g.formation);
  const dualFormation = useGame((g) => g.dualFormation);
  const tactics = useGame((g) => g.tactics);
  const openDetail = useGame((g) => g.openDetail);
  const setPlayerRole = useGame((g) => g.setPlayerRole);
  const setOpposition = useGame((g) => g.setOpposition);
  const clearOpposition = useGame((g) => g.clearOpposition);
  const setTaker = useGame((g) => g.setTaker);
  const setRoutine = useGame((g) => g.setRoutine);

  const cur = useMemo(
    () => (s ? s.tactics[side] : null),
    [
      s,
      side,
      s?.tactics[side].mentality,
      s?.tactics[side].pressing,
      s?.tactics[side].tempo,
      s?.tactics[side].width,
      s?.tactics[side].line,
      s?.tactics[side].directness,
      s?.tactics[side].attackTransition,
      s?.tactics[side].defTransition,
      s?.tactics[side].crossStyle,
      s?.tactics[side].longShots,
      s?.tactics[side].dribbleStyle,
      s?.tactics[side].gkDistribution,
      s?.tactics[side].pressingTrap,
      s?.tactics[side].defLineBehavior,
      s?.tactics[side].passStyle,
      s?.tactics[side].progChannel,
      s?.tactics[side].patience,
      s?.tactics[side].overlap,
      s?.formationOff[side],
      s?.slotPhase[side],
      s?.setPieces[side].penaltyTaker,
      s?.setPieces[side].cornerTaker,
      s?.setPieces[side].freekickTaker,
      s?.setPieces[side].cornerRoutine,
    ],
  );

  const oppSide = (side + 1) % 2 as Side;
  const oppTargets = s ? lineupOf(s, oppSide).filter((p) => p.role !== 'GK') : [];
  const [pickedTarget, setPickedTarget] = useState<number | null>(null);
  useEffect(() => {
    if (pickedTarget !== null && oppTargets.some((p) => p.id === pickedTarget)) return;
    setPickedTarget(oppTargets[0]?.id ?? null);
  }, [pickedTarget, oppTargets]);

  if (!s || !cur) return null;
  const ended = s.done;
  const patch = (p: Partial<Tactics>): void => tactics(side, p);
  const lineup = lineupOf(s, side)
    .slice()
    .sort((a, b) => ROLE_IDX[a.slotRole] - ROLE_IDX[b.slotRole] || a.slotW - b.slotW);
  const outfield = lineup.filter((p) => p.role !== 'GK');
  const oppOutfield = oppTargets
    .slice()
    .sort((a, b) => ROLE_IDX[a.slotRole] - ROLE_IDX[b.slotRole]);
  const activeTarget = pickedTarget !== null && oppOutfield.some((p) => p.id === pickedTarget)
    ? pickedTarget
    : (oppOutfield[0]?.id ?? -1);
  const sp = s.setPieces[side];
  const takerRows: { kind: SetPieceKind; label: string; value: number }[] = [
    { kind: 'penalty', label: '点球主罚', value: sp.penaltyTaker },
    { kind: 'corner', label: '角球主罚', value: sp.cornerTaker },
    { kind: 'freekick', label: '任意球主罚', value: sp.freekickTaker },
  ];
  const routines: { key: CornerRoutine; label: string }[] = [
    { key: 'balanced', label: '均衡' },
    { key: 'near', label: '前点' },
    { key: 'far', label: '后点' },
    { key: 'spot', label: '点球点' },
    { key: 'short', label: '短角球' },
  ];

  return (
    <div className="tactics">
      <div className="side-switch">
        {([0, 1] as Side[]).map((sd) => (
          <button key={sd} className={side === sd ? 'on' : ''}
            disabled={officialMode === 'live' && sd !== controlledSide}
            onClick={() => setTacticSide(sd)}>
            <i className="dot" style={{ background: s.teams[sd].color }} />
            {s.teams[sd].name}
          </button>
        ))}
      </div>
      <Hint />
      <TacticFeedback s={s} side={side} />

      <h3 className="sec">阵型</h3>
      <div className="forms">
        {FORMATION_NAMES.map((name) => (
          <button
            key={name}
            className={`form ${s.formation[side] === name ? 'on' : ''}`}
            disabled={ended}
            onClick={() => formation(side, name)}
          >
            {name}
          </button>
        ))}
      </div>
      <p className="note">换阵型会按新阵型重排并重置负责区域；5×5 负责区域可在「球员」页的阵型图上调整。</p>

      <h3 className="sec">无球阵型</h3>
      <div className="forms">
        <button
          className={`form ${!s.formationOff[side] ? 'on' : ''}`}
          disabled={ended}
          onClick={() => dualFormation(side, '')}
        >
          同持球
        </button>
        {FORMATION_NAMES.map((name) => (
          <button
            key={name}
            className={`form ${s.formationOff[side] === name ? 'on' : ''}`}
            disabled={ended}
            onClick={() => dualFormation(side, name)}
          >
            {name}
          </button>
        ))}
      </div>
      <p className="note">
        {s.formationOff[side]
          ? `持球用 ${s.formation[side]}，无球用 ${s.formationOff[side]}。球权切换时自动变换站位。`
          : '未设置时无球沿用持球阵型。设置后，球队丢球会自动切到无球站位，夺回球权切回。'}
      </p>

      <h3 className="sec">球队指令</h3>
      <Slider
        label="心态"
        value={cur.mentality}
        min={-2}
        max={2}
        step={1}
        text={mentalityLabel(cur.mentality)}
        disabled={ended}
        onCommit={(v) => patch({ mentality: v })}
      />
      <Slider
        label="逼抢"
        value={cur.pressing}
        min={0}
        max={1}
        step={0.05}
        text={`${Math.round(cur.pressing * 100)}%`}
        disabled={ended}
        onCommit={(v) => patch({ pressing: v })}
      />
      <Slider
        label="节奏"
        value={cur.tempo}
        min={0}
        max={1}
        step={0.05}
        text={`${Math.round(cur.tempo * 100)}%`}
        disabled={ended}
        onCommit={(v) => patch({ tempo: v })}
      />
      <Slider
        label="宽度"
        value={cur.width}
        min={0}
        max={1}
        step={0.25}
        text={['收缩', '偏窄', '均衡', '偏宽', '拉开'][Math.round(cur.width * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ width: v })}
      />
      <Slider
        label="防线"
        value={cur.line}
        min={0}
        max={1}
        step={0.25}
        text={['很低', '偏低', '均衡', '偏高', '很高'][Math.round(cur.line * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ line: v })}
      />
      <Slider
        label="直传"
        value={cur.directness}
        min={0}
        max={1}
        step={0.25}
        text={['短传', '偏短', '均衡', '偏直', '直传'][Math.round(cur.directness * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ directness: v })}
      />

      <h3 className="sec">阶段指令 · 进攻</h3>
      <Slider
        label="进攻转换"
        value={cur.attackTransition}
        min={0}
        max={1}
        step={0.25}
        text={TRANSITION_LABELS[Math.round(cur.attackTransition * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ attackTransition: v })}
      />
      <Slider
        label="传中风格"
        value={cur.crossStyle}
        min={0}
        max={1}
        step={0.25}
        text={CROSS_LABELS[Math.round(cur.crossStyle * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ crossStyle: v })}
      />
      <Slider
        label="远射"
        value={cur.longShots}
        min={0}
        max={1}
        step={0.25}
        text={SHOT_LABELS[Math.round(cur.longShots * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ longShots: v })}
      />
      <Slider
        label="盘带"
        value={cur.dribbleStyle}
        min={0}
        max={1}
        step={0.25}
        text={DRIBBLE_LABELS[Math.round(cur.dribbleStyle * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ dribbleStyle: v })}
      />
      <Slider
        label="门将出球"
        value={cur.gkDistribution}
        min={0}
        max={1}
        step={0.25}
        text={GK_LABELS[Math.round(cur.gkDistribution * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ gkDistribution: v })}
      />

      <h3 className="sec">阶段指令 · 防守</h3>
      <Slider
        label="防守转换"
        value={cur.defTransition}
        min={0}
        max={1}
        step={0.25}
        text={DEF_TRANSITION_LABELS[Math.round(cur.defTransition * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ defTransition: v })}
      />
      <Slider
        label="压迫陷阱"
        value={cur.pressingTrap}
        min={0}
        max={1}
        step={0.25}
        text={TRAP_LABELS[Math.round(cur.pressingTrap * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ pressingTrap: v })}
      />
      <Slider
        label="防线行为"
        value={cur.defLineBehavior}
        min={0}
        max={1}
        step={0.25}
        text={DEF_LINE_LABELS[Math.round(cur.defLineBehavior * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ defLineBehavior: v })}
      />

      <h3 className="sec">传跑细节</h3>
      <Slider
        label="接球方式"
        value={cur.passStyle}
        min={0}
        max={1}
        step={0.25}
        text={PASS_STYLE_LABELS[Math.round(cur.passStyle * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ passStyle: v })}
      />
      <Slider
        label="推进通道"
        value={cur.progChannel}
        min={0}
        max={1}
        step={0.25}
        text={CHANNEL_LABELS[Math.round(cur.progChannel * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ progChannel: v })}
      />
      <Slider
        label="耐心"
        value={cur.patience}
        min={0}
        max={1}
        step={0.25}
        text={PATIENCE_LABELS[Math.round(cur.patience * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ patience: v })}
      />
      <Slider
        label="边路套上"
        value={cur.overlap}
        min={0}
        max={1}
        step={0.25}
        text={OVERLAP_LABELS[Math.round(cur.overlap * 4)]}
        disabled={ended}
        onCommit={(v) => patch({ overlap: v })}
      />

      <h3 className="sec">位置角色</h3>
      <p className="note">
        角色属于阵型位置，换位时随位置交换；替补上场会继承该位置的角色。改角色/职责不占换人名额；点「属性」查看球员能力。
      </p>
      <div className="role-list">
        {lineup.map((p) => (
          <RoleRow
            key={p.id}
            p={p}
            color={s.teams[side].color}
            disabled={ended}
            onChange={(role, duty) => setPlayerRole(p.id, { role, duty })}
            onInfo={() => openDetail(p.id)}
          />
        ))}
      </div>
      <p className="note">调整后下一 tick 生效，解说里会记一条战术变化。</p>

      <h3 className="sec">针对性指令</h3>
      <div className="mx-opp-head">
        <label className="mx-opp-pick">
          <span>针对对方球员</span>
          <select
            value={activeTarget}
            disabled={ended || oppOutfield.length === 0}
            onChange={(e) => setPickedTarget(Number(e.target.value))}
          >
            {oppOutfield.length === 0 && <option value={-1}>暂无可针对球员</option>}
            {oppOutfield.map((p) => (
              <option key={p.id} value={p.id}>
                {p.number} 号 {p.name}（{ROLE_LABEL[p.slotRole]}）
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="mx-mini-btn"
          disabled={ended}
          onClick={() => clearOpposition(-1)}
        >
          清空全队针对性指令
        </button>
      </div>
      <div className="mx-opp-list">
        {outfield.map((p) => {
          const curInst = s.opposition[side][p.id];
          const onTarget = curInst?.targetId === activeTarget;
          const otherTarget = !onTarget && curInst ? s.players[curInst.targetId]?.name : undefined;
          const toggle = (key: 'tightMark' | 'tackleHard' | 'showOutside'): void => {
            const base = onTarget && curInst ? curInst : undefined;
            setOpposition(p.id, activeTarget, { [key]: !(base ? base[key] : false) });
          };
          return (
            <div className="mx-opp-row" key={p.id}>
              <div className="mx-opp-player">
                <span className="mx-opp-name">{p.number} {p.name}</span>
                {otherTarget && <span className="mx-opp-tag">→ 当前针对 {otherTarget}</span>}
              </div>
              <div className="mx-opp-toggles">
                <button
                  type="button"
                  className={`mx-toggle ${onTarget && curInst?.tightMark ? 'on' : ''}`}
                  disabled={ended || activeTarget < 0}
                  onClick={() => toggle('tightMark')}
                >
                  贴身
                </button>
                <button
                  type="button"
                  className={`mx-toggle ${onTarget && curInst?.tackleHard ? 'on' : ''}`}
                  disabled={ended || activeTarget < 0}
                  onClick={() => toggle('tackleHard')}
                >
                  凶狠
                </button>
                <button
                  type="button"
                  className={`mx-toggle ${onTarget && curInst?.showOutside ? 'on' : ''}`}
                  disabled={ended || activeTarget < 0}
                  onClick={() => toggle('showOutside')}
                >
                  逼边
                </button>
                <button
                  type="button"
                  className="mx-mini-btn"
                  disabled={ended || !curInst}
                  onClick={() => clearOpposition(p.id)}
                >
                  清除
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="note">贴身=优先盯防并拉近距离；凶狠=下脚更勤、抢断略强但犯规风险上升；逼向外线=站位外倾放边路、压缩内切空间。</p>

      <h3 className="sec">定位球主罚与套路</h3>
      <div className="mx-sp-list">
        {takerRows.map((row) => {
          const chosen = row.value >= 0 ? s.players[row.value] : undefined;
          const offPitch = row.value >= 0 && (!chosen || !chosen.onPitch || chosen.sentOff);
          return (
            <div className="mx-sp-row" key={row.kind}>
              <label className="mx-sp-field">
                <span>{row.label}</span>
                <select
                  value={row.value}
                  disabled={ended}
                  onChange={(e) => setTaker(row.kind, Number(e.target.value))}
                >
                  <option value={-1}>自动（按属性）</option>
                  {outfield.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.number} 号 {p.name}（{ROLE_LABEL[p.slotRole]}）
                    </option>
                  ))}
                  {offPitch && chosen && (
                    <option value={chosen.id}>{chosen.number} 号 {chosen.name}（已离场）</option>
                  )}
                </select>
              </label>
              {offPitch && <small className="mx-sp-warn">已离场，暂由自动人选主罚</small>}
            </div>
          );
        })}
      </div>
      <p className="note">角球落点套路</p>
      <div className="forms mx-routines">
        {routines.map((r) => (
          <button
            key={r.key}
            type="button"
            className={`form ${sp.cornerRoutine === r.key ? 'on' : ''}`}
            disabled={ended}
            onClick={() => setRoutine(r.key)}
          >
            {r.label}
          </button>
        ))}
      </div>
    </div>
  );
}
