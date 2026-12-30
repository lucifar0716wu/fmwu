import { useEffect, useRef, useState } from 'react';
import { BORDER_X as MX, BORDER_Y as MY, cameraFrame, cameraPath } from '../game/camera';
import type { MatchState } from '../engine/types';
import { useGame, type GoalReplay as GoalReplayData, type ReplayFrame } from '../game/store';
import { fmtPeriodClock, fmtMatchMinute, shortName } from './format';
import { drawSquads, projectCue, pitchLayer, PITCH_ASPECT, type ScreenPlayer } from './PitchCanvas';
import { turnAngle } from '../game/view';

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
  closeUp,
  onDone,
}: {
  s: MatchState;
  replay: GoalReplayData;
  paused: boolean;
  closeUp: boolean;
  onDone: () => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const slider = useRef<HTMLInputElement | null>(null);
  const readout = useRef<HTMLOutputElement | null>(null);
  const duration = replay.frames.at(-1)!.t - replay.frames[0].t;
  const zoomRef = useRef(closeUp);
  zoomRef.current = closeUp;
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
    const path=cameraPath(frames);
    const firstT = frames[0].t;
    const lastT = frames[frames.length - 1].t;
    const wallMs = Math.max(500, ((lastT - firstT) / REPLAY_SPEED) * 1000);
    const holdMs = 550;
    let elapsedMs = 0;
    let lastFrameMs = performance.now();
    const input = slider.current!;
    const output = readout.current!;
    const scrub = () => {
      elapsedMs = input.valueAsNumber * wallMs / (lastT - firstT);
      lastFrameMs = performance.now();
      if (!pausedRef.current) {
        pausedRef.current = true;
        useGame.getState().toggleReplay();
      }
    };
    input.addEventListener('input',scrub);
    let raf = 0;
    let finished = false;
    let alive = true;

    const draw = (): void => {
      if (!alive) return;
      raf = requestAnimationFrame(draw);
      if (!ctx || w <= 0 || h <= 0) return;
      const current = performance.now();
      if (!pausedRef.current && !document.hidden) elapsedMs += Math.min(120,Math.max(0, current - lastFrameMs));
      lastFrameMs = current;
      const elapsed = elapsedMs;
      const t = Math.min(lastT, firstT + Math.min(1, elapsed / wallMs) * (lastT - firstT));
      const { a, b, alpha } = atTime(frames, t);
      input.value = String(t-firstT);
      const display = (t-firstT).toFixed(1)+' / '+(lastT-firstT).toFixed(1)+' 秒';
      if (output.value !== display) {
        output.value = display;
        input.setAttribute('aria-valuetext',display);
      }

      const lerp=(u:number,v:number)=>u+(v-u)*alpha;
      const bx=lerp(a.bx,b.bx),by=lerp(a.by,b.by),bz=lerp(a.bz,b.bz);
      const ca=path[frames.indexOf(a)], cb=path[frames.indexOf(b)];
      const focus=zoomRef.current?{x:lerp(ca.x,cb.x),y:lerp(ca.y,cb.y)}:null;
      const {k,ox,oy,layerW,layerH}=cameraFrame(w,h,focus,bx,by,bz);
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.fillStyle='#1d4a26';
      ctx.fillRect(0,0,w,h);
      const pitch=pitchLayer(layerW,layerH,dpr,k,MX*k,MY*k,'replay');
      ctx.drawImage(pitch,ox-MX*k,oy-MY*k,layerW,layerH);
      const holder=alpha<.5?a.holder:b.holder;
      const points:ScreenPlayer[]=[];
      for(let i=0;i<s.players.length;i++){
        if (!(alpha<.5?a.on[i]:b.on[i])) continue;
        points.push({id:i,x:ox+lerp(a.x[i],b.x[i])*k,y:oy+lerp(a.y[i],b.y[i])*k,
          facing:turnAngle(a.facing[i],b.facing[i],alpha)});
      }
      const cue=projectCue((alpha<.5?a:b).aerial,k,ox,oy);
      drawSquads(ctx,s,w,h,k,points,holder,{x:ox+bx*k,y:oy+by*k,z:bz,cue},replay.scorer,true);

      if (!pausedRef.current && elapsed >= wallMs + holdMs && !finished) {
        finished = true;
        onDone();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      alive = false;
      input.removeEventListener('input',scrub);
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [s, replay, onDone]);

  return <>
    <canvas ref={ref} className="replay-canvas" style={{ aspectRatio: `${PITCH_ASPECT}` }} />
    <div className="replay-progress">
      <input type="range" ref={slider} aria-label="回放进度，拖动后暂停" min={0} max={duration} step="any" defaultValue={0} />
      <output ref={readout} aria-live="off" />
    </div>
  </>;
}

/** 进球回放弹层：自动播放，播完自动收起，也随时可以跳过 */
export function GoalReplay() {
  const [closeUp,setCloseUp]=useState(true);
  const s = useGame((g) => g.match);
  const replay = useGame((g) => g.replay);
  const skip = useGame((g) => g.skipReplay);
  const paused = useGame((g) => g.replayPaused);
  const toggleReplay = useGame((g) => g.toggleReplay);

  useEffect(() => {
    if (!replay) return;
    const on = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') skip();
      if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        if (!e.repeat) toggleReplay();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [replay, skip, toggleReplay]);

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
        <p className="replay-caption">
          {fmtPeriodClock(replay.clock, replay.half)} · {replay.kind === 'event' ? replay.detail : scorer ? shortName(scorer.name) : ''} · {team.name}
        </p>
        <div className="replay-body">
          <ReplayCanvas s={s} replay={replay} paused={paused} closeUp={closeUp} onDone={skip} />
        </div>
        <div className="replay-foot">
          <span className="replay-note">{paused ? '已暂停' : '自动播放'} · {minute} · {REPLAY_SPEED}×</span>
          <button className="btn ghost replay-zoom" onClick={()=>setCloseUp(v=>!v)} aria-label={closeUp?'切换至全景':'切换至近景'}>
            {closeUp?'看全景':'看近景'}
          </button>
          <button className="btn ghost" onClick={toggleReplay} aria-pressed={paused}>
            {paused ? '继续' : '暂停'}
          </button>
          <button className="btn primary" onClick={skip}>
            {s.done ? '关闭回放' : '跳过回放'}
          </button>
        </div>
      </div>
    </div>
  );
}
