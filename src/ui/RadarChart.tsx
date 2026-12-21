import { useEffect, useRef } from 'react';
import type { RadarAxis } from '../data/radar';
import { drawRadar, type RadarStyle } from './radarRenderer';

export interface RadarChartProps {
  axes: readonly RadarAxis[];
  color: string;
  size?: number;
  showValues?: boolean;
  className?: string;
}

const POS_COLOR: Record<string, string> = { G: '#d29922', D: '#3fb950', M: '#58a6ff', F: '#f85149' };

/** 位置 → 颜色，和 `球员能力图.html` 保持一致 */
export function posColor(pos: string | undefined): string {
  return (pos && POS_COLOR[pos]) || '#58a6ff';
}

export function RadarChart({ axes, color, size = 320, showValues = true, className }: RadarChartProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const style: RadarStyle = { color, showValues };
    drawRadar(ref.current, axes, style);
  }, [axes, color, showValues, size]);

  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: '100%', maxWidth: size, aspectRatio: '1 / 1', display: 'block' }}
    />
  );
}
