import { BOX_DEPTH, BOX_HALF_W, CENTER_Y, PITCH_L, PITCH_W, TICK } from './consts';
import { clamp, toLocal } from './geom';
import { fallbackRoleGroup, ROLE_GROUP_INFO } from './roles';
import type { Duty, MatchState, TacticRoleId } from './types';

export const MAP_COLS = 15;
export const MAP_ROWS = 10;
export const SAMPLE_TICKS = Math.round(1 / TICK);
export type ActivityPhase = 'attack' | 'defence';
export type ActivityHalf = 0 | 1 | 2;

interface Totals {
  count: number;
  sumU: number;
  sumW: number;
  sumWidth: number;
  box: number;
  finalThird: number;
  tracking: number;
  press: number;
  cover: number;
  cells: number[];
}
export interface ActivitySegment extends Totals {
  role: TacticRoleId;
  duty: Duty;
  half: 1 | 2;
  phase: ActivityPhase;
}
export type ActivityLog = ActivitySegment[][];

function blank(): Totals {
  return {count:0, sumU:0, sumW:0, sumWidth:0, box:0, finalThird:0, tracking:0, press:0, cover:0,
    cells:Array<number>(MAP_COLS * MAP_ROWS).fill(0)};
}

/** Sample only live play, on the same clock and possession boundary as possTicks.
 * Bins are bounded by half, possession, role and duty. No mutable player is retained. */
export function recordActivity(s: MatchState): void {
  if (s.phase !== 'play' || s.matchTicks % SAMPLE_TICKS !== 0 || s.done) return;
  for (const p of s.players) {
    if (!p.onPitch || p.sentOff || p.needsReplacement) continue;
    const phase = p.side === s.possSide ? 'attack' : 'defence';
    const group = ROLE_GROUP_INFO[p.roleGroup ?? fallbackRoleGroup(p.slotRole)];
    const role = p.tacticRole ?? group.defaultRole;
    const duty = p.duty ?? group.defaultDuty;
    const parts = s.activity[p.id] ??= [];
    let part = parts.find(r => r.phase===phase && r.half===s.half && r.role===role && r.duty===duty);
    if (!part) {
      part = {...blank(), phase, half:s.half, role, duty};
      parts.push(part);
    }
    const [u,w] = toLocal(s,p.side,p.x,p.y);
    const col = clamp(Math.floor(u / PITCH_L * MAP_COLS),0,MAP_COLS-1);
    const row = clamp(Math.floor(w / PITCH_W * MAP_ROWS),0,MAP_ROWS-1);
    part.cells[row * MAP_COLS + col]++;
    part.count++;
    part.sumU += u;
    part.sumW += w;
    part.sumWidth += Math.abs(w-CENTER_Y);
    if (u >= PITCH_L*2/3) part.finalThird++;
    if (u >= PITCH_L-BOX_DEPTH && Math.abs(w-CENTER_Y)<=BOX_HALF_W) part.box++;
    if (phase === 'defence') {
      if (p.isPresser) part.press++;
      else if (p.isCover) part.cover++;
      else if (p.markId >= 0) part.tracking++;
    }
  }
}

export function activityBreakdown(log:ActivityLog, id:number, phase:ActivityPhase, half:ActivityHalf=0) {
  const parts = (log[id] ?? []).filter(r => r.phase===phase && (!half || r.half===half));
  const all = blank();
  const roles: {role:TacticRoleId; duty:Duty; count:number}[] = [];
  for (const part of parts) {
    for (const key of ['count','sumU','sumW','sumWidth','box','finalThird','tracking','press','cover'] as const)
      all[key] += part[key];
    for (let i=0;i<all.cells.length;i++) all.cells[i] += part.cells[i];
    const role = roles.find(r => r.role === part.role && r.duty === part.duty);
    if (role) role.count += part.count;
    else roles.push({role:part.role,duty:part.duty,count:part.count});
  }
  if (!all.count) return null;
  roles.sort((a,b)=>b.count-a.count);
  return {count:all.count, cells:all.cells, roles, averageU:all.sumU/all.count, averageW:all.sumW/all.count,
    width:all.sumWidth/all.count, box:all.box/all.count, finalThird:all.finalThird/all.count,
    press:all.press/all.count, cover:all.cover/all.count, tracking:all.tracking/all.count};
}
