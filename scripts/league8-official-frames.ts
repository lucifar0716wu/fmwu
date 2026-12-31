/**
 * 用服务器保存的赛前快照为已结束比赛生成服务器权威 2D 帧。
 * 结果必须与已落库比分一致，否则不覆盖；生成后客户端只播放这些帧。
 */
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createMatch, DEFAULT_PARAMS, advance, FORMATIONS, setDualFormation, startMatch } from '../src/engine/engine';
import { captureOfficialFrame, type OfficialFrame } from '../src/engine/official';
import { roleGroupForZone } from '../src/engine/lineupGroups';
import { effectiveRoleMods } from '../src/engine/roles';
import { zoneCenter } from '../src/engine/zones';
import type { Duty, MatchState, Side, TacticRoleId, Team } from '../src/engine/types';

const FRAME_GAP = 1.6;
type Off = { starters: string[]; zones: Array<{ col: number; row: number } | null>; roles: Array<{ role: TacticRoleId; duty: Duty }> };

function applyOff(s: MatchState, side: Side, off: Off | undefined): void {
  if (!off || !s.formationOff[side]) return;
  const slots = FORMATIONS[s.formationOff[side]];
  if (!slots) return;
  off.starters.forEach((radarId, i) => {
    const p = s.players.find((q) => q.side === side && q.meta?.radarId === radarId);
    const slot = slots[i];
    if (!p || !slot) return;
    const snap = s.offSlots[side][p.id];
    if (!snap) return;
    const z = off.zones[i];
    const [u, w] = z ? zoneCenter(z.col, z.row) : [slot.u, slot.w];
    const group = roleGroupForZone(slot.role, slot.group, z);
    const savedRole = off.roles[i];
    s.offSlots[side][p.id] = {
      ...snap, slotU: u, slotW: w, homeU: slot.u, homeW: slot.w,
      slotRole: slot.role, roleGroup: group,
      ...(savedRole ? {
        tacticRole: savedRole.role, duty: savedRole.duty,
        roleMods: effectiveRoleMods(group, savedRole.role, savedRole.duty, slot.role),
      } : {}),
    };
  });
}

function generate(db: DatabaseSync, row: { id: number; home_goals: number; away_goals: number; replay_json: string }): OfficialFrame[] {
  const snap = JSON.parse(row.replay_json);
  const s = createMatch([snap.home as Team, snap.away as Team], Number(snap.seed), DEFAULT_PARAMS, 0);
  s.aiSides = [true, true];
  s.aiTactics = [false, false];
  s.aiSubs = [true, true];
  s.tactics[0] = { ...s.tactics[0], ...(snap.homeTactics || {}) };
  s.tactics[1] = { ...s.tactics[1], ...(snap.awayTactics || {}) };
  startMatch(s);
  for (const side of [0, 1] as Side[]) {
    if (s.formationOff[side]) setDualFormation(s, side, s.formationOff[side]);
  }
  applyOff(s, 0, snap.homeOff);
  applyOff(s, 1, snap.awayOff);
  const frames: OfficialFrame[] = [captureOfficialFrame(s, true)];
  let last = s.t;
  while (!s.done) {
    advance(s, FRAME_GAP);
    if (s.t - last >= FRAME_GAP || s.done) {
      frames.push(captureOfficialFrame(s, frames.length % 10 === 0));
      last = s.t;
    }
  }
  if (s.stats[0].goals !== row.home_goals || s.stats[1].goals !== row.away_goals) {
    throw new Error(`frame replay mismatch for fixture ${row.id}: ${s.stats[0].goals}-${s.stats[1].goals} vs ${row.home_goals}-${row.away_goals}`);
  }
  return frames;
}

const db = new DatabaseSync('data/league8.db');
const rows = db.prepare('SELECT id,home_goals,away_goals,replay_json,frames_json FROM fixtures WHERE played=1 ORDER BY id').all() as Array<{
  id: number; home_goals: number; away_goals: number; replay_json: string; frames_json: string;
}>;
for (const row of rows) {
  if (JSON.parse(row.frames_json || '[]').length > 0) {
    console.log('keep', row.id, 'frames', JSON.parse(row.frames_json).length);
    continue;
  }
  if (!row.replay_json) { console.log('skip no replay', row.id); continue; }
  const frames = generate(db, row);
  db.prepare('UPDATE fixtures SET frames_json=? WHERE id=?').run(JSON.stringify(frames), row.id);
  console.log('wrote', row.id, 'frames', frames.length, 'bytes', JSON.stringify(frames).length);
}
db.close();
