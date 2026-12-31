import { replacementOptions } from '../game/replacements';
import type { MatchState } from '../engine/types';
import { inAddedTime, useGame, WATCH_MODES, type Speed } from '../game/store';
import { fmtPeriodClock } from './format';
import { textOn } from './kit';

const SPEEDS: { v: Speed; label: string }[] = [
  { v: 0, label: '暂停' },
  { v: 1, label: '1×' },
  { v: 2, label: '2×' },
  { v: 4, label: '4×' },
  { v: 8, label: '8×' },
  { v: 16, label: '16×' },
];

function periodText(s: MatchState): string {
  if (s.phase === 'full' || s.done) return '全场结束';
  if (s.phase === 'half') return '中场休息';
  return s.half === 1 ? '上半场' : '下半场';
}

function Kit({ s, side }: { s: MatchState; side: 0 | 1 }) {
  const t = s.teams[side];
  return (
    <div className={`sb-team ${side === 0 ? 'home' : 'away'}`}>
      <span className="sb-kit" style={{ background: t.color, color: textOn(t.color) }}>
        {t.short}
      </span>
      <span className="sb-name">{t.name}</span>
      {s.stats[side].reds > 0 && <span className="sb-red">{s.stats[side].reds} 红</span>}
    </div>
  );
}

/** 顶部比分牌 + 播放控制 */
export function Scoreboard() {
  const s = useGame((g) => g.match);
  // 比赛数据每帧都在变，靠这个计数器触发重绘
  useGame((g) => g.frame);
  const speed = useGame((g) => g.speed);
  const skipping = useGame((g) => g.skipping);
  const simBusy = useGame((g) => g.simBusy);
  const controlled=useGame(g=>g.controlledSide);
  const muted = useGame((g) => g.muted);
  const setSpeed = useGame((g) => g.setSpeed);
  const watchMode = useGame((g) => g.watchMode);
  const setWatchMode = useGame((g) => g.setWatchMode);
  const skipToKey = useGame((g) => g.skipToKey);
  const skipToEnd = useGame((g) => g.skipToEnd);
  const toggleMute = useGame((g) => g.toggleMute);
  const backToSetup = useGame((g) => g.backToSetup);
  const openGuide = useGame((g) => g.openGuide);
  const liveMatch = useGame((g) => g.liveMatch);
  const officialMode = useGame((g) => g.officialMode);
  const roomMatch = useGame((g) => g.roomMatch);

  if (!s) return null;

  const added = inAddedTime(s) ? s.added[s.half - 1] : 0;
  const ended = s.done || s.phase === 'full';
  const live = !ended && !simBusy;
  const goalPhase = s.phase === 'goal';
  const vacancy=live?replacementOptions(s,controlled)[0]:undefined;

  return (
    <header className="sb">
      <div className="sb-row">
        <Kit s={s} side={0} />
        <div className="sb-score" aria-live="polite">
          <span className="sb-num">{s.stats[0].goals}</span>
          <span className="sb-sep">:</span>
          <span className="sb-num">{s.stats[1].goals}</span>
        </div>
        <Kit s={s} side={1} />
      </div>

      <div className="sb-row sb-clock">
        <span className="sb-period">{periodText(s)}</span>
        <span className="sb-time">
          {fmtPeriodClock(s.clock, s.half)}
        </span>
        {officialMode === 'replay' && <span className="sb-forced">官方录像</span>}
        {liveMatch && officialMode !== 'replay' && <span className="sb-forced">{roomMatch ? '房间对战' : '联赛直播'}</span>}
        {goalPhase && speed > 0 && <span className="sb-forced">庆祝 1×</span>}
        {added > 0 && <span className="sb-added" aria-label={`补时 ${added} 分钟`} title={`补时 ${added} 分钟`}>补 {added}′</span>}
      </div>

      <div className="sb-row sb-ctrl">
        <div className="sb-actions">
          <select className="watch-picker" aria-label="观看模式" value={watchMode} disabled={!live || liveMatch}
            onChange={event=>{
              const choice=WATCH_MODES.find(mode=>mode.key===event.currentTarget.value);
              if(choice)setWatchMode(choice.key);
            }}>
            {WATCH_MODES.map(mode=><option key={mode.key} value={mode.key}>{mode.label}</option>)}
          </select>
          <div className="watch-modes" role="group" aria-label="观看模式">
            {WATCH_MODES.map((mode) => (
              <button key={mode.key} className={`watch-btn ${watchMode === mode.key ? 'on' : ''}`} aria-pressed={watchMode === mode.key}
                disabled={!live || liveMatch} onClick={() => setWatchMode(mode.key)}>
                {mode.label}
              </button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="播放速度">
            {SPEEDS.map((o) => (
              <button
                key={o.v}
                className={`seg-btn ${!skipping && speed === o.v ? 'on' : ''}`}
                aria-pressed={!skipping && speed === o.v}
                onClick={() => setSpeed(o.v)}
                disabled={!live || liveMatch}
              >
                {o.v === 1 && speed === 0 && watchMode !== 'full' ? '继续' : o.label}
              </button>
            ))}
          </div>
          <button
            className={`btn ${skipping ? 'on' : ''}`}
            onClick={skipToKey}
            disabled={!live || liveMatch || skipping || goalPhase}
            title={goalPhase ? '进球庆祝固定 1×' : '快进到下一次射门、进球、得牌、点球、换人或半场/终场，然后回到 1×'}
          >
            {skipping ? '快进中…' : '下一镜头'}
          </button>
          <button className="btn" onClick={skipToEnd} disabled={!live || liveMatch}>
            {simBusy ? '模拟中…' : '跳过到终场'}
          </button>
        </div>
        <div className="sb-tools" role="group" aria-label="比赛工具">
          <button className="btn icon" onClick={toggleMute} title={muted ? '打开声音' : '静音'} aria-pressed={muted}>
            {muted ? '🔇' : '🔊'}
          </button>
          <button className="btn ghost" onClick={openGuide} title="查看16项属性说明">
            属性说明
          </button>
          <button className="btn ghost" onClick={backToSetup} title="回到选队页面">
            重选
          </button>
        </div>
      </div>
      {vacancy && <button type="button" className="injury-alert" onClick={()=>{
        const state=useGame.getState();
        state.setSpeed(0);
        state.setSquadSide(vacancy.off.side);
        state.setTab('players');
        requestAnimationFrame(()=>document.querySelector('.injury-list')?.scrollIntoView({block:'nearest'}));
      }}>
        <span>{vacancy.off.name} 伤退</span>
        <b>{speed===0?'选择替补':'暂停并补位'}</b>
      </button>}
    </header>
  );
}
