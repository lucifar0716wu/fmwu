/**
 * 验证 5×5「负责区域」是否真的会影响跑位：
 * 同一场比赛、同一随机种子，把一名后卫的区域改成前场右肋，90 秒后他的平均站位应明显前移；
 * 同时门将不能被改区域。
 * 用法：npx tsx scripts/zone-check.ts
 */
import { readFileSync } from 'node:fs';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { advance, createMatch, DEFAULT_PARAMS, setPlayerZone, startMatch } from '../src/engine/engine';
import { toLocal } from '../src/engine/geom';
import { buildTeams } from '../src/ui/squads';

const data = JSON.parse(readFileSync('public/data/radar.json', 'utf8')) as {
  source: string;
  players: RadarProfile[];
  extras: Record<string, Record<string, number>>;
};
const source = new MemoryRadarSource(data.players, data.source, data.extras);

function makeMatch() {
  const teams = buildTeams(source, 'Arsenal', 'Chelsea', 1).teams;
  const match = createMatch(teams, 12345, DEFAULT_PARAMS, 0);
  startMatch(match);
  return match;
}

const baseline = makeMatch();
const zoned = makeMatch();
const defender = baseline.players.find((p) => p.side === 0 && p.slotRole === 'DEF');
const gk = baseline.players.find((p) => p.side === 0 && p.role === 'GK');
if (!defender || !gk) throw new Error('找不到测试球员');

setPlayerZone(zoned, defender.id, 4, 1);
const gkRejected = !setPlayerZone(zoned, gk.id, 4, 1);

let baselineU = 0;
let zonedU = 0;
let samples = 0;
for (let i = 0; i < 900; i++) {
  advance(baseline, 0.1);
  advance(zoned, 0.1);
  if (i < 50) continue;
  const a = baseline.players[defender.id];
  const b = zoned.players[defender.id];
  baselineU += toLocal(baseline, 0, a.x, a.y)[0];
  zonedU += toLocal(zoned, 0, b.x, b.y)[0];
  samples++;
}

const result = {
  player: defender.name,
  gkRejected,
  baselineAvgU: Math.round((baselineU / samples) * 10) / 10,
  zonedAvgU: Math.round((zonedU / samples) * 10) / 10,
};
console.log(JSON.stringify(result, null, 2));
if (!gkRejected || zonedU / samples < baselineU / samples + 10) process.exit(1);
