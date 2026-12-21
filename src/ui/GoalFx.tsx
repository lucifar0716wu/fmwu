import { useEffect, useRef } from 'react';
import { useGame } from '../game/store';

const FIREWORK_COLORS = ['#ffd166', '#fff7d6', '#ff7a59', '#63d2ff', '#c084fc'];

function rand(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

interface Burst {
  x: number;
  y: number;
  start: number;
  color: string;
}

/**
 * 进球烟花：直接叠在球场画布上，不占用比赛状态，也不参与模拟。
 * 以引擎时间 s.t 为准，回放/暂停时烟花也会跟着停。
 */
export function GoalFx() {
  const ref = useRef<HTMLCanvasElement | null>(null);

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
    let raf = 0;

    const draw = (): void => {
      raf = requestAnimationFrame(draw);
      if (!ctx || w <= 0 || h <= 0) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const s = useGame.getState().match;
      if (!s || s.phase !== 'goal') return;
      const since = s.t - (s.phaseUntil - s.p.goalPause);
      if (since < 0 || since > 5.5) return;

      const side = s.ball.lastTouchSide;
      const team = s.teams[side];
      const colors = [team.color, team.color2, ...FIREWORK_COLORS];
      const bursts: Burst[] = [
        { x: 0.16, y: 0.26, start: 0.05, color: colors[0] },
        { x: 0.82, y: 0.22, start: 0.3, color: colors[2] },
        { x: 0.58, y: 0.18, start: 0.55, color: colors[1] },
        { x: 0.3, y: 0.44, start: 0.82, color: colors[3] },
        { x: 0.73, y: 0.4, start: 1.08, color: colors[0] },
        { x: 0.47, y: 0.12, start: 1.34, color: colors[2] },
        { x: 0.9, y: 0.56, start: 1.62, color: colors[3] },
        { x: 0.11, y: 0.54, start: 1.9, color: colors[0] },
      ];

      const base = Math.min(w, h);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      // 开场一层很淡的球队色闪光
      if (since < 0.55) {
        const a = (1 - since / 0.55) * 0.13;
        ctx.globalAlpha = a;
        ctx.fillStyle = team.color;
        ctx.fillRect(0, 0, w, h);
        ctx.globalAlpha = 1;
      }

      bursts.forEach((b, bi) => {
        const age = since - b.start;
        if (age < 0 || age > 1.35) return;
        const cx = b.x * w;
        const cy = b.y * h;
        const radius = base * 0.26;
        const p = Math.min(1, age / 1.35);
        const spread = 1 - Math.pow(1 - p, 2.4);
        const alpha = Math.pow(1 - p, 1.35);

        // 花心闪光
        if (age < 0.22) {
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius * 0.55);
          g.addColorStop(0, 'rgba(255,248,220,0.95)');
          g.addColorStop(0.35, b.color);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = (1 - age / 0.22) * 0.7;
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(cx, cy, radius * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }

        const count = 34;
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 + rand(bi * 17 + 1) * Math.PI;
          const speed = 0.55 + rand(bi * 31 + i * 3.3) * 0.55;
          const dist = radius * speed * spread;
          const x1 = cx + Math.cos(a) * dist;
          const y1 = cy + Math.sin(a) * dist + age * age * base * 0.03;
          const x0 = cx + Math.cos(a) * dist * 0.72;
          const y0 = cy + Math.sin(a) * dist * 0.72 + age * age * base * 0.03;
          const color = i % 5 === 0 ? colors[4] : i % 3 === 0 ? colors[2] : i % 7 === 0 ? b.color : '#fff3bf';
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = color;
          ctx.lineWidth = Math.max(1, base * 0.006);
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(x1, y1, Math.max(1, base * 0.008), 0, Math.PI * 2);
          ctx.fill();
        }
      });
      ctx.restore();
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return <canvas ref={ref} className="goal-fx" aria-hidden="true" />;
}
