import { HALF_SEC } from '../engine/consts';
import type { MatchState } from '../engine/types';
import { inAddedTime, useGame, WATCH_MODES, type Speed } from '../game/store';
import { fmtClock } from './format';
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
  const muted = useGame((g) => g.muted);
  const setSpeed = useGame((g) => g.setSpeed);
  const watchMode = useGame((g) => g.watchMode);
  const setWatchMode = useGame((g) => g.setWatchMode);
  const skipToKey = useGame((g) => g.skipToKey);
  const skipToEnd = useGame((g) => g.skipToEnd);
  const toggleMute = useGame((g) => g.toggleMute);
  const backToSetup = useGame((g) => g.backToSetup);
  const openGuide = useGame((g) => g.openGuide);

  if (!s) return null;

  const added = inAddedTime(s) ? s.added[s.half - 1] : 0;
  const ended = s.done || s.phase === 'full';
  const live = !ended && !simBusy;
  const goalPhase = s.phase === 'goal';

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
          {fmtClock(Math.min(s.clock, s.half === 1 ? HALF_SEC : 2 * HALF_SEC))}
        </span>
        {added > 0 && <span className="sb-added" aria-label={`补时 ${added} 分钟`} title={`补时 ${added} 分钟`}>+{added}</span>}
      </div>

      <div className="sb-row sb-ctrl">
        <div className="watch-modes" role="group" aria-label="观看模式">
          {WATCH_MODES.map((mode) => (
            <button key={mode.key} className={`watch-btn ${watchMode === mode.key ? 'on' : ''}`}
              disabled={!live} onClick={() => setWatchMode(mode.key)}>
              {mode.label}
            </button>
          ))}
        </div>
        <div className="seg" role="group" aria-label="播放速度">
          {SPEEDS.map((o) => (
            <button
              key={o.v}
              className={`seg-btn ${!skipping && speed === o.v ? 'on' : ''}`}
              onClick={() => setSpeed(o.v)}
              disabled={!live}
            >
              {o.label}
            </button>
          ))}
        </div>
        {goalPhase && speed > 0 && <span className="sb-forced">庆祝 1×</span>}
        <button
          className={`btn ${skipping ? 'on' : ''}`}
          onClick={skipToKey}
          disabled={!live || skipping || goalPhase}
          title={goalPhase ? '进球庆祝固定 1×' : '快进到下一次射门、进球、得牌、点球、换人或半场/终场，然后回到 1×'}
        >
          {skipping ? '快进中…' : '关键镜头'}
        </button>
        <button className="btn" onClick={skipToEnd} disabled={!live}>
          {simBusy ? '模拟中…' : '跳过到终场'}
        </button>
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
    </header>
  );
}
