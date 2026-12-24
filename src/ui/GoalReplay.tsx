import { useEffect, useRef } from 'react';
import { CENTER_Y, PITCH_L, PITCH_W } from '../engine/consts';
import type { MatchState } from '../engine/types';
import { useGame, type GoalReplay as GoalReplayData, type ReplayFrame } from '../game/store';
import { fmtClock, fmtMatchMinute, shortName } from './format';
import { drawBall, drawPlayer, pitchLayer, PITCH_ASPECT } from './PitchCanvas';

const MX = 4;
const MY = 3;
const REPLAY_SPEED = 1.6;

function atTime(frames: ReplayFrame[], t: number): { a: ReplayFrame; b: ReplayFrame; alpha: number } {
  const first = frames[0];
  const last = frames[frames.length - 1];
  if (t <= first.t) return { a: first, b: first, alpha: 0 };
  if (t >= last.t) return { a: last, b: last, alpha: 0 };
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    if (t <= b.t) {
      return { a, b, alpha: b.t > a.t ? (t - a.t) / (b.t - a.t) : 0 };
    }
  }
  return { a: last, b: last, alpha: 0 };
}

/** 进球回放画布：用 store 录下的帧做插值，复用主球场的绘制函数 */
function ReplayCanvas({
  s,
  replay,
  paused,
  onDone,
}: {
  s: MatchState;
  replay: GoalReplayData;
  paused: boolean;
  onDone: () => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let w = 0;
    let h = 0;
    let dpr = 1;
    const measure = (): void => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      dpr = window.devicePixelRatio || 1;
      const tw = Math.round(w * dpr);
      const th = Math.round(h * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(canvas);
    window.addEventListener('resize', measure);
    const ctx = canvas.getContext('2d');
    const frames = replay.frames;
    const firstT = frames[0].t;
    const lastT = frames[frames.length - 1].t;
    const wallMs = Math.max(500, ((lastT - firstT) / REPLAY_SPEED) * 1000);
    const holdMs = 550;
    let elapsedMs = 0;
    let lastFrameMs = performance.now();
    let raf = 0;
    let finished = false;
    let alive = true;

    const draw = (): void => {
      if (!alive) return;
      raf = requestAnimationFrame(draw);
      if (!ctx || w <= 0 || h <= 0) return;
      const current = performance.now();
      if (!pausedRef.current) elapsedMs += Math.max(0, current - lastFrameMs);
      lastFrameMs = current;
      const elapsed = elapsedMs;
      const t = Math.min(lastT, firstT + (Math.min(1, elapsed / wallMs) * (lastT - firstT)) / 1);
      const { a, b, alpha } = atTime(frames, t);

      const k = Math.min(w / (PITCH_L + 2 * MX), h / (PITCH_W + 2 * MY));
      const ox = (w - PITCH_L * k) / 2;
      const oy = (h - PITCH_W * k) / 2;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(pitchLayer(w, h, dpr, k, ox, oy), 0, 0, w, h);

      const order: number[] = [];
      for (let i = 0; i < s.players.length; i++) {
        if (a.on[i] || b.on[i]) order.push(i);
      }
      const ys = new Map<number, number>();
      for (const i of order) {
        const y = oy + (a.y[i] + (b.y[i] - a.y[i]) * alpha) * k;
        ys.set(i, y);
      }
      order.sort((i, j) => (ys.get(i) ?? 0) - (ys.get(j) ?? 0));
      const r = Math.max(8, k * 1.3);
      const holder = a.holder >= 0 ? a.holder : b.holder;
      for (const i of order) {
        const p = s.players[i];
        if (!p) continue;
        const x = ox + (a.x[i] + (b.x[i] - a.x[i]) * alpha) * k;
        const y = oy + (a.y[i] + (b.y[i] - a.y[i]) * alpha) * k;
        const carrier = holder === i && (a.holder >= 0 || b.holder >= 0);
        drawPlayer(ctx, s, p, x, y, r, k, carrier, k >= 4.2 || carrier || i === replay.scorer);
      }
      const bx = ox + (a.bx + (b.bx - a.bx) * alpha) * k;
      const by = oy + (a.by + (b.by - a.by) * alpha) * k;
      const bz = a.bz + (b.bz - a.bz) * alpha;
      drawBall(ctx, bx, by, bz, k, holder >= 0);

      if (elapsed >= wallMs + holdMs && !finished) {
        finished = true;
        onDone();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [s, replay, onDone]);

  return <canvas ref={ref} className="replay-canvas" style={{ aspectRatio: `${PITCH_ASPECT}` }} />;
}

/** 进球回放弹层：自动播放，播完自动收起，也随时可以跳过 */
export function GoalReplay() {
  const s = useGame((g) => g.match);
  const replay = useGame((g) => g.replay);
  const skip = useGame((g) => g.skipReplay);
  const paused = useGame((g) => g.replayPaused);
  const toggleReplay = useGame((g) => g.toggleReplay);

  useEffect(() => {
    if (!replay) return;
    const on = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' || e.key === ' ') skip();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [replay, skip]);

  if (!s || !replay) return null;
  const side = replay.side;
  const team = s.teams[side];
  const home = s.teams[0];
  const away = s.teams[1];
  const scorer = s.players[replay.scorer];
  const minute = fmtMatchMinute(replay.clock, replay.half);

  return (
    <div className="modal replay-modal" onClick={skip}>
      <div
        className="sheet replay-sheet"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={replay.kind === 'event' ? '关键镜头回放' : '进球回放'}
      >
        <div className="replay-head">
          <div className="replay-title">
            <h2>
              <span className="replay-goal-dot" style={{ background: team.color }} />
              {replay.kind === 'event' ? '关键镜头' : '进球回放'}
            </h2>
            <p>
              {fmtClock(Math.min(replay.clock, 2 * 45 * 60))} · {replay.kind === 'event' ? replay.detail : scorer ? shortName(scorer.name) : ''} · {team.name}
            </p>
          </div>
          <div className="replay-score" aria-label="比分">
            <span>{home.short}</span>
            <b>{replay.score[0]}</b>
            <i>:</i>
            <b>{replay.score[1]}</b>
            <span>{away.short}</span>
          </div>
          <button className="sheet-x replay-x" onClick={skip} aria-label="跳过回放">
            ✕
          </button>
        </div>
        <div className="replay-body">
          <ReplayCanvas s={s} replay={replay} paused={paused} onDone={skip} />
        </div>
        <div className="replay-foot">
          <span className="replay-note">{paused ? '已暂停' : '自动播放'} · {minute} · 前 14 秒</span>
          <button className="btn ghost" onClick={toggleReplay} aria-pressed={paused}>
            {paused ? '继续' : '暂停'}
          </button>
          <button className="btn primary" onClick={skip}>
            跳过回放
          </button>
        </div>
      </div>
    </div>
  );
}
