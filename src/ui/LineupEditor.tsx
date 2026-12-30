import { MatchSquad } from './MatchSquad';
import { replacementFit } from '../engine/roleFit';
import { useEffect, useState } from 'react';
import { zoneCode, zoneLabel } from '../engine/zones';
import type { PlayerDef, Side } from '../engine/types';
import { useGame } from '../game/store';
import { ROLE_LABEL } from './format';
import { FormationPitch } from './FormationPitch';
import { PrePlayerDetail } from './PrePlayerDetail';
import { RoleRow } from './RoleRow';

function DefRow({
  target,
  p,
  color,
  selected,
  onTap,
  onInfo,
}: {
  target?: PlayerDef;
  p: PlayerDef;
  color: string;
  selected: boolean;
  onTap: () => void;
  onInfo: () => void;
}) {
  const fit=target ? replacementFit(p,target) : NaN;
  return (
    <div className={`prow ${selected ? 'on' : ''}`}>
      <button className="prow-main" onClick={onTap} title={p.name}>
        <span className="pnum" style={{ borderColor: color }}>
          {p.number}
        </span>
        <span className="pname">{p.name}</span>
        <span className="prole">{ROLE_LABEL[p.slotRole ?? p.role]}
          {Number.isFinite(fit)&&<small className="fit-option">选人 {Math.max(0,fit).toFixed(1)}</small>}
        </span>
      </button>
      <button className="pinfo" onClick={onInfo} title="查看球员属性">
        属性
      </button>
    </div>
  );
}

/**
 * 赛前阵型/首发编辑区：直接嵌在阵型与首发页面里。
 * 点两名首发 = 互换阵型位置；点一名首发再点替补 = 换人。
 * 整个页面没有单独的「首发」按钮入口。
 */
export function LineupBoard({ side }: { side: Side }) {
  const preview = useGame((g) => g.preview);
  const preSub = useGame((g) => g.preSub);
  const preSwap = useGame((g) => g.preSwap);
  const preRole = useGame((g) => g.preRole);
  const preZone = useGame((g) => g.preZone);
  const preResetZone = useGame((g) => g.preResetZone);
  const [sel, setSel] = useState(-1);
  const [zoneMode, setZoneMode] = useState(false);
  const [info, setInfo] = useState<{ kind: 'starter' | 'bench'; idx: number } | null>(null);
  const [msg, setMsg] = useState('');

  const team = preview?.teams[side];

  useEffect(() => {
    setSel(-1);
    setZoneMode(false);
    setInfo(null);
    setMsg('');
  }, [side, team?.formation]);

  useEffect(() => {
    const on = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && info) setInfo(null);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [info]);

  if (!team) return null;

  const onStarter = (key: string | number): void => {
    const i = Number(key);
    const p = team.players[i];
    if (zoneMode) {
      if ((p.slotRole ?? p.role) === 'GK') {
        setMsg('门将不能调整负责区域');
        return;
      }
      if (sel === i) {
        setSel(-1);
        setMsg('');
      } else {
        setSel(i);
        setMsg(`已选 ${p.number} 号 ${p.name}：点 5×5 格子设置负责区域`);
      }
      return;
    }
    if (sel < 0) {
      setSel(i);
      setMsg(`已选 ${p.number} 号 ${p.name}：再点一名首发换位，或点一名替补换人`);
      return;
    }
    if (sel === i) {
      setSel(-1);
      setMsg('');
      return;
    }
    const a = team.players[sel];
    const b = team.players[i];
    if (!preSwap(side, sel, i)) {
      setMsg(a.role === 'GK' || b.role === 'GK' ? '门将不能和外场球员换位' : '换位失败');
      return;
    }
    setInfo(null);
    setSel(-1);
    setMsg(`${a.name} 与 ${b.name} 已互换位置`);
  };

  const onBench = (j: number): void => {
    if (zoneMode) {
      setMsg('先关闭“负责区域”模式，再换人');
      return;
    }
    if (sel < 0) {
      setMsg('先点一名场上球员，再点替补');
      return;
    }
    const off = team.players[sel];
    const on = team.subs[j];
    if (!off || !on) { setMsg('换人失败：球员不存在'); return; }
    if (!preSub(side, sel, j)) {
      setMsg((off.role === 'GK') !== (on.role === 'GK') ? '门将只能换门将' : '换人失败');
      return;
    }
    setInfo(null);
    setSel(-1);
    setMsg(`${on.name} 换上，${off.name} 回到替补席`);
  };

  const onZone = (col: number, row: number): void => {
    if (!zoneMode) return;
    if (sel < 0) {
      setMsg('先点一名场上球员，再点 5×5 格子设置负责区域');
      return;
    }
    const p = team.players[sel];
    if ((p.slotRole ?? p.role) === 'GK') {
      setMsg('门将不能调整负责区域');
      return;
    }
    if (!preZone(side, sel, col, row)) {
      setMsg('负责区域调整失败');
      return;
    }
    setMsg(`${p.name} 负责区域：${zoneLabel(col, row)}（${zoneCode(col, row)}）`);
  };

  const setMode = (next: boolean): void => {
    if (zoneMode === next) return;
    setZoneMode(next);
    setSel(-1);
    setInfo(null);
    setMsg('');
  };

  return (
    <>
      <p className="note">
        {zoneMode
          ? '负责区域模式：先点一名场上球员，再点 5×5 格子。5 列按进攻方向从后场到前场，5 路从上到下为左路到右路；门将不能调整。'
          : '点两名场上球员或互相拖拽可互换位置；点一名场上球员再点替补即可换人。赛前调整不占比赛中的 5 个换人名额。位置角色属于阵型槽位，换位时角色随位置一起交换。'}
      </p>
      <MatchSquad side={side} team={team} onChange={text=>{setInfo(null);setSel(-1);setMsg(text);}} />
      <div className="zone-bar">
        <div className="seg" role="group" aria-label="阵型调整模式">
          <button className={`seg-btn ${!zoneMode ? 'on' : ''}`} onClick={() => setMode(false)}>
            换人 / 换位
          </button>
          <button className={`seg-btn ${zoneMode ? 'on' : ''}`} onClick={() => setMode(true)}>
            负责区域
          </button>
        </div>
        <span className="zone-tip">{zoneMode ? '点球员 → 点格子 / 拖球员到格子' : '点或拖球员换位 / 点替补换人'}</span>
        {zoneMode && (
          <button
            className="reset-zone-btn"
            onClick={() => {
              if (preResetZone(side, sel)) {
                setSel(-1);
                setMsg('负责区域已恢复阵型初始站位');
              } else {
                setMsg(sel < 0 ? '先点一名球员，或直接恢复全队' : '该球员没有可恢复的区域调整');
              }
            }}
          >
            恢复初始站位{sel >= 0 ? '' : '（全队）'}
          </button>
        )}
      </div>
      <p className="pre-msg">{msg || (sel >= 0 ? `已选 ${team.players[sel].number} 号 ${team.players[sel].name}` : ' ') }</p>

      <h3 className="sec">首发阵型（{team.players.length}）</h3>
      <FormationPitch
        title={team.formation}
        color={team.color}
        onPick={onStarter}
        zoneMode={zoneMode}
        onZonePick={onZone}
        onDropZone={(key, col, row) => {
          const i = Number(key);
          if (zoneMode) {
            setSel(i);
            onZone(col, row);
          } else {
            setSel(i);
            onStarter(i);
            setMsg('拖到格子需在「负责区域」模式下设置；已切换为点击换位');
          }
        }}
        onDropPlayer={(key, targetKey) => {
          const i = Number(key), j = Number(targetKey);
          if (zoneMode) {
            setMsg('负责区域模式下不能拖着球员换位；点「换人 / 换位」后再拖');
            return;
          }
          if (i !== j) {
            setSel(i);
            onStarter(j);
          }
        }}
        players={team.players.map((p, i) => ({
          key: i,
          name: p.name,
          number: p.number,
          role: p.slotRole ?? p.role,
          u: p.slotU,
          w: p.slotW,
          selected: i === sel,
        }))}
      />

      <h3 className="sec">
        位置角色
        <small>点击「属性」查看该球员各项能力</small>
      </h3>
      <div className="role-list">
        {team.players.map((p, i) => (
          <RoleRow
            key={`r-${i}-${p.name}`}
            p={p}
            color={team.color}
            onChange={(role, duty) => preRole(side, i, { role, duty })}
            onInfo={() => setInfo({ kind: 'starter', idx: i })}
          />
        ))}
      </div>

      <h3 className="sec">替补席（{team.subs.length}）</h3>
      {!zoneMode && sel>=0 && <p className="note">接替 {team.players[sel]?.name} · 选人分按目标角色、职责与常用位置计算，满分 20。</p>}
      <div className="plist">
        {team.subs.map((p, j) => (
          <DefRow
            target={!zoneMode && sel>=0 ? team.players[sel] : undefined}
            key={`b-${p.name}-${p.number}-${j}`}
            p={p}
            color={team.color}
            selected={false}
            onTap={() => onBench(j)}
            onInfo={() => setInfo({ kind: 'bench', idx: j })}
          />
        ))}
      </div>

      {info && (
        <PrePlayerDetail
          team={team}
          player={info.kind === 'starter' ? team.players[info.idx] : team.subs[info.idx]}
          onClose={() => setInfo(null)}
        />
      )}
    </>
  );
}
