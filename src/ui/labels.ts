import { possession } from '../engine/engine';
import type { Attributes, EventType, MatchEvent, MatchState, RestartType, TeamStats } from '../engine/types';

/** 界面文案与配色。全部中文。 */

export const RESTART_LABEL: Record<RestartType, string> = {
  kickoff: '开球',
  throwin: '界外球',
  goalkick: '球门球',
  corner: '角球',
  freekick: '任意球',
  penalty: '点球',
};

export const EVENT_LABEL: Record<EventType, string> = {
  kickoff: '开球',
  pass: '传球',
  shot: '射门',
  goal: '进球',
  save: '扑救',
  post: '中柱',
  miss: '偏出',
  block: '封堵',
  corner: '角球',
  throwin: '界外球',
  goalkick: '球门球',
  freekick: '任意球',
  penalty: '点球',
  foul: '犯规',
  card: '红黄牌',
  offside: '越位',
  interception: '线路拦截',
  receptionDuel: '落点争抢',
  recovery: '回收误传',
  clearance: '解围',
  sub: '换人',
  tactic: '战术',
  injury: '伤病',
  var: 'VAR',
  advantage: '有利',
  half: '半场',
  full: '终场',
};

const EVENT_COLOR: Record<EventType, string> = {
  kickoff: '#e2e8f0',
  pass: '#64748b',
  shot: '#58a6ff',
  goal: '#f5c542',
  save: '#3fb950',
  post: '#ffcb68',
  miss: '#94a3b8',
  block: '#94a3b8',
  corner: '#a3b3c6',
  throwin: '#7c8ba1',
  goalkick: '#7c8ba1',
  freekick: '#a3b3c6',
  penalty: '#fb923c',
  foul: '#fdba74',
  card: '#facc15',
  offside: '#7c8ba1',
  interception: '#64748b',
  receptionDuel: '#64748b',
  recovery: '#64748b',
  clearance: '#64748b',
  sub: '#c084fc',
  tactic: '#22d3ee',
  injury: '#f87171',
  var: '#38bdf8',
  advantage: '#22c55e',
  half: '#ffffff',
  full: '#ffffff',
};

export function eventColor(e: MatchEvent): string {
  if (e.type === 'card') return e.card === 'red' ? '#f87171' : '#facc15';
  return EVENT_COLOR[e.type];
}

export function eventTag(e: MatchEvent): string {
  if (e.type === 'card') return e.card === 'red' ? '红牌' : '黄牌';
  return EVENT_LABEL[e.type];
}

/** 事件正文：射门 / 进球 / 扑救 / 偏出 / 封堵带 xG，其余用引擎给的 detail */
export function eventText(e: MatchEvent, s: MatchState): string {
  const pl = e.player >= 0 ? s.players[e.player] : undefined;
  const name = pl ? pl.name : '';
  switch (e.type) {
    case 'shot':
      return `${name} · xG ${e.xg.toFixed(2)}`;
    case 'goal': {
      const a = e.second >= 0 ? s.players[e.second] : undefined;
      return `${name}${a ? `（${a.name} 助攻）` : ''} · xG ${e.xg.toFixed(2)}`;
    }
    case 'save':
    case 'miss':
    case 'block':
      return `${e.detail} · xG ${e.xg.toFixed(2)}`;
    default:
      return e.detail;
  }
}

/** 死球时球场上的提示；比赛中返回 null */
export function phaseLabel(s: MatchState): string | null {
  if (s.phase === 'play') return null;
  if (s.phase === 'goal') return '进球！';
  if (s.phase === 'half') return '中场休息';
  if (s.phase === 'full') return '全场结束';
  if (s.restart) return RESTART_LABEL[s.restart.type];
  return '死球';
}

export const ATTR_LABEL: Record<keyof Attributes, string> = {
  pace: '速度',
  passing: '传球',
  finishing: '射门',
  dribbling: '盘带',
  defending: '防守',
  keeping: '门将',
  stamina: '体能',
  strength: '力量',
  offBall: '无球跑动',
  firstTouch: '停球',
  crossing: '传中',
  aerial: '争顶',
  composure: '镇定',
  vision: '视野',
  workRate: '积极性',
  anticipation: '预判',
};

export const ATTR_KEYS: (keyof Attributes)[] = [
  'pace',
  'passing',
  'finishing',
  'dribbling',
  'defending',
  'keeping',
  'stamina',
  'strength',
  'offBall',
  'firstTouch',
  'crossing',
  'aerial',
  'composure',
  'vision',
  'workRate',
  'anticipation',
];

export interface StatRow {
  label: string;
  a: string;
  b: string;
  /** 占比条（0..1） */
  af: number;
  bf: number;
}

type Fmt = '' | 'xg' | 'pct';

function fmt(v: number, f: Fmt): string {
  if (f === 'xg') return v.toFixed(2);
  if (f === 'pct') return `${Math.round(v)}%`;
  return String(Math.round(v));
}

/** 数据页：主队 / 客队对照 */
export function statRows(s: MatchState): StatRow[] {
  const [h, a] = s.stats;
  const acc = (t: TeamStats): number => (t.passes > 0 ? (t.passesOk / t.passes) * 100 : 0);
  const rows: [string, number, number, Fmt][] = [
    ['射门', h.shots, a.shots, ''],
    ['射正', h.onTarget, a.onTarget, ''],
    ['射门被封堵', h.blocked, a.blocked, ''],
    ['预期进球 xG', h.xg, a.xg, 'xg'],
    ['控球率', possession(s, 0) * 100, possession(s, 1) * 100, 'pct'],
    ['角球', h.corners, a.corners, ''],
    ['传球', h.passes, a.passes, ''],
    ['传球成功率', acc(h), acc(a), 'pct'],
    ['扑救', h.saves, a.saves, ''],
    ['抢断', h.tackles, a.tackles, ''],
    ['线路拦截', h.interceptions, a.interceptions, ''],
    ['落点争抢成功', h.receptionDuelsWon, a.receptionDuelsWon, ''],
    ['回收误传', h.recoveries, a.recoveries, ''],
    ['解围', h.clearances, a.clearances, ''],
    ['犯规', h.fouls, a.fouls, ''],
    ['黄牌', h.yellows, a.yellows, ''],
    ['红牌', h.reds, a.reds, ''],
    ['越位', h.offsides, a.offsides, ''],
    ['点球', h.penalties, a.penalties, ''],
  ];
  return rows.map(([label, hv, av, f]) => {
    const tot = hv + av;
    return {
      label,
      a: fmt(hv, f),
      b: fmt(av, f),
      af: tot > 0 ? hv / tot : 0.5,
      bf: tot > 0 ? av / tot : 0.5,
    };
  });
}
