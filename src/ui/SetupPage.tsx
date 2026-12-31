import { useEffect, useMemo, useRef, useState } from 'react';
import type { Side } from '../engine/types';
import { useGame } from '../game/store';
import { textOn } from './kit';
import { PreMatchPrep, PreMatchReady } from './PreMatchPrep';
import {
  DEMO_KEY,
  LEAGUE_LABEL,
  LEAGUE_ORDER,
  SEASON_LABEL,
  type TeamInfo,
  type TeamLeague,
} from './teamCatalog';

const DEMO_TEAM: TeamInfo = {
  key: DEMO_KEY,
  name: '演示球队',
  short: 'DEM',
  color: '#d6453d',
  color2: '#ffffff',
  formation: '4-3-3',
  league: 'DEMO',
};

const STEPS = ['选择球队', '阵型与首发', '确认开赛'];

function TeamPicker({ side }: { side: 0 | 1 }) {
  const infos = useGame((s) => s.infos);
  const key = useGame((s) => (side === 0 ? s.homeKey : s.awayKey));
  const other = useGame((s) => (side === 0 ? s.awayKey : s.homeKey));
  const pick = useGame((s) => s.pick);
  const dataStatus = useGame((s) => s.dataStatus);
  const cur = key === DEMO_KEY ? DEMO_TEAM : (infos.find((t) => t.key === key) ?? infos[0] ?? DEMO_TEAM);
  const [league, setLeague] = useState<TeamLeague>(cur.league);

  // 换边或切换球队后，把联赛标签跟着切到该球队所在联赛
  useEffect(() => {
    const info = key === DEMO_KEY ? DEMO_TEAM : infos.find((t) => t.key === key);
    if (info) setLeague(info.league);
  }, [key, infos]);

  const tabs = useMemo<TeamLeague[]>(() => {
    const out: TeamLeague[] = [...LEAGUE_ORDER];
    if (infos.some((t) => t.league === 'OTHER')) out.push('OTHER');
    if (infos.some((t) => t.league === 'ICON')) out.push('ICON');
    out.push('DEMO');
    return out;
  }, [infos]);

  const options = useMemo<TeamInfo[]>(
    () => (league === 'DEMO' ? [DEMO_TEAM] : infos.filter((t) => t.league === league)),
    [infos, league],
  );

  return (
    <div className="picker">
      <div className="picker-head">
        <span className="picker-role">{side === 0 ? '主场' : '客场'}</span>
        <span className="picker-name">{cur.name}</span>
        <span className="chip" style={{ background: cur.color, color: textOn(cur.color) }}>
          {cur.short}
        </span>
      </div>
      <div className="league-tabs" role="tablist" aria-label="联赛筛选">
        {tabs.map((l) => (
          <button
            key={l}
            type="button"
            role="tab"
            aria-selected={league === l}
            className={`league-tab ${league === l ? 'on' : ''}`}
            onClick={() => setLeague(l)}
          >
            {LEAGUE_LABEL[l]}
          </button>
        ))}
      </div>
      <div className="picker-list" role="listbox" aria-label={side === 0 ? '选择主队' : '选择客队'}>
        {options.map((t) => {
          const dup = t.key !== DEMO_KEY && t.key === other;
          return (
            <button
              key={t.key}
              role="option"
              aria-selected={t.key === key}
              className={`team ${t.key === key ? 'on' : ''} ${dup ? 'dup' : ''}`}
              onClick={() => pick(side, t.key)}
            >
              <i className="dot" style={{ background: t.color }} />
              {t.name}
              {dup && <em>同队</em>}
            </button>
          );
        })}
      </div>
      {dataStatus === 'failed' && (
        <p className="note">
          真实球队名单没载入（<code>./data/radar.json</code>），这一边会直接用演示球队。
        </p>
      )}
    </div>
  );
}

function SquadSources({home,away}:{home:string;away:string}) {
  const source=useGame(s=>s.source);
  const infos=useGame(s=>s.infos);
  const info=source?.rosterReview;
  if(!info)return null;
  const sides=[...new Set([home,away])].filter(k=>info.teams[k]);
  if(!sides.length)return null;
  return <details className="squad-sources">
    <summary>能力资料 {info.built.slice(0,10)} · 名单核对情况</summary>
    {sides.map(team=>{
      const {date,matched,total,pending}=info.teams[team];
      const added=source.byTeam(team).filter(p=>p.source==='league-estimate').length;
      return <p key={team}><b>{infos.find(t=>t.key===team)?.name??team}</b> · {date}<br/>联赛列出 {total} 人，已核对 {matched} 人{added?'，补录 '+added+' 人':''}{pending.length?'，另有 '+pending.length+' 名本地球员待核对':''}。</p>;
    })}
    <p>补录球员按同位置样本估算能力，可在全队名单搜索“补录”后手动选入。球员详情可查看资料来源。</p>
  </details>;
}

export function SetupPage({ onLeague8, onPacks, onCareer }: { onLeague8: () => void; onPacks: () => void; onCareer: () => void }) {
  const swapSides = useGame((s) => s.swapSides);
  const dataStatus = useGame((s) => s.dataStatus);
  const homeKey = useGame((s) => s.homeKey);
  const awayKey = useGame((s) => s.awayKey);
  const controlledSide = useGame((s) => s.controlledSide);
  const setControlledSide = useGame((s) => s.setControlledSide);
  const infos = useGame((s) => s.infos);
  const preview = useGame((s) => s.preview);
  const openGuide = useGame((s) => s.openGuide);
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    rootRef.current?.scrollTo({ top: 0 });
  }, [step]);

  const nameOf = (k: string): string =>
    k === DEMO_KEY ? '演示球队' : (infos.find((t) => t.key === k)?.name ?? '演示球队');
  const same = homeKey === awayKey && homeKey !== DEMO_KEY;

  return (
    <div className="app setup" ref={rootRef}>
      <header className="setup-head">
        <div className="setup-head-row">
          <h1>比赛日</h1>
          <button className="btn ghost" onClick={openGuide}>
            16项属性说明
          </button>
          <button className="btn ghost" onClick={onLeague8}>
            8队联赛
          </button>
          <button className="btn ghost" onClick={onPacks}>
            开包展示
          </button>
          <button className="btn primary" onClick={onCareer}>
            单机生涯
          </button>
        </div>
        <p>
          {dataStatus === 'loading' && '正在载入球队名单…'}
          {dataStatus === 'ok' && `已载入 ${infos.length} 支真实球队（${SEASON_LABEL} 五大联赛），也可以用演示球队。`}
          {dataStatus === 'failed' && '真实球队名单没载入，这场会用两支演示球队。'}
          {dataStatus === 'idle' && ' '}
        </p>
        {step===0&&<SquadSources home={homeKey} away={awayKey} />}
        <ol className="setup-steps" aria-label="赛前流程">
          {STEPS.map((label, i) => (
            <li
              key={label}
              className={`${i === step ? 'on' : ''} ${i < step ? 'done' : ''}`}
              aria-current={i === step ? 'step' : undefined}
            >
              <b>{i + 1}</b>
              <span>{label}</span>
            </li>
          ))}
        </ol>
      </header>

      {step === 0 && (
        <>
          <div className="pickers">
            <TeamPicker side={0} />
            <div className="vs">
              <button className="btn ghost" onClick={swapSides} title="主客对调">
                ⇄ 换边
              </button>
            </div>
            <TeamPicker side={1} />
          </div>
          <div className="control-side-pick">
            <span className="control-side-label">你控制</span>
            <button
              className={`btn ${controlledSide === 0 ? 'primary' : 'ghost'}`}
              onClick={() => setControlledSide(0)}
            >
              {nameOf(homeKey)}（主）
            </button>
            <button
              className={`btn ${controlledSide === 1 ? 'primary' : 'ghost'}`}
              onClick={() => setControlledSide(1)}
            >
              {nameOf(awayKey)}（客）
            </button>
            <span className="control-side-note">另一队由 AI 自动换人/变阵</span>
          </div>
          <div className="setup-foot">
            {same && <p className="note warn-note">主客选了同一支球队，两边会是同一套名单。</p>}
            <button className="btn primary big" onClick={() => setStep(1)} disabled={!preview}>
              下一步：阵型与首发
            </button>
            <p className="note">
              {nameOf(homeKey)} vs {nameOf(awayKey)} · 选完主客队后，先在阵型与首发页调整，再到确认页开球。
            </p>
          </div>
        </>
      )}

      {step === 1 && <PreMatchPrep onBack={() => setStep(0)} onNext={() => setStep(2)} />}
      {step === 2 && <PreMatchReady onBack={() => setStep(1)} />}
    </div>
  );
}
