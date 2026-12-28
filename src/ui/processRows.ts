import type { processWindow } from '../engine/process';

type Window = NonNullable<ReturnType<typeof processWindow>>;
const distance=(value:number|null)=>value===null?'—':value.toFixed(1)+' 米';
const share=(value:number|null)=>value===null?'—':Math.round(value*100)+'%';

/** 计数按发生时间归入时段。跨时段的启动、接球和射门不强行配成一次进攻。 */
export const processRows:readonly (readonly [string,(v:Window)=>string|number])[]=[
  ['传球次数',v=>v.passes],
  ['平均传球距离',v=>distance(v.passLength)],
  ['传向边路',v=>share(v.wideShare)],
  ['高位逼抢占比',v=>share(v.pressure)],
  ['后卫距本方球门',v=>distance(v.line)],
  ['前场夺回球权',v=>v.highWins],
  ['套边启动',v=>v.overlaps],
  ['套边接球',v=>v.overlapReceives],
  ['传中',v=>v.crosses],
  ['倒三角传球',v=>v.cutbacks],
  ['反击推进',v=>v.counters],
  ['反击射门',v=>v.counterShots],
];
