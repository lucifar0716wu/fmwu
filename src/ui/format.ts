import type { Role } from '../engine/types';
import { HALF_SEC } from '../engine/consts';

/** 比赛时钟 → mm:ss */
export function fmtClock(sec: number): string {
  const t = Math.max(0, Math.floor(sec + 1e-6));
  const m = Math.floor(t / 60);
  const s = t % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** 比赛事件时钟 → 常见的 1′–90′ 与补时分钟记法。 */
export function fmtMatchMinute(clock: number, half: 1 | 2): string {
  const elapsed = Math.max(0, Math.floor((clock - (half === 2 ? HALF_SEC : 0) + 1e-6) / 60));
  const regularStart = half === 2 ? 45 : 0;
  const stoppageBase = half === 2 ? 90 : 45;
  return elapsed >= 45
    ? `${stoppageBase}+${elapsed - 44}′`
    : `${regularStart + elapsed + 1}′`;
}

/** 计时牌同时展示常规时间和实际已走过的补时。 */
export function fmtPeriodClock(clock: number, half: 1 | 2): string {
  const end = half * HALF_SEC;
  return clock < end ? fmtClock(clock) : fmtClock(end) + ' +' + fmtClock(clock - end);
}

export const ROLE_LABEL: Record<Role, string> = { GK: '门将', DEF: '后卫', MID: '中场', FWD: '前锋' };

/** 五维数据来源的显示名；原始 source 同时用于数据排查。 */
export function radarSourceLabel(source: string): string {
  const labels: Record<string, string> = {
    'attr+rating': '26/27 五维资料与评分',
    attr: '26/27 五维资料',
    fc27: 'FC27卡面',
    'fc27-icon': 'FC27 传奇卡',
    'fc27-hero': 'FC27 英雄卡',
    estimated: '位置估算',
    official: '官方',
    data_driven: '数据推导',
  };
  return labels[source] ?? source;
}

/** 球场标记下面的名字：只留姓（虚构球员留「·」后面的部分） */
export function shortName(name: string): string {
  const i = name.indexOf('·');
  let out = i >= 0 ? name.slice(i + 1) : (name.split(' ').pop() ?? name);
  if (out.length > 10) out = `${out.slice(0, 9)}…`;
  return out;
}

export function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}

export function ratingColor(r: number): string {
  return r >= 7.5 ? '#22c55e' : r >= 6.8 ? '#86efac' : r >= 6 ? '#e2e8f0' : '#f87171';
}

export function staminaColor(v: number): string {
  return v > 0.6 ? '#4ade80' : v > 0.35 ? '#facc15' : '#f87171';
}
