/**
 * 诊断：无主球（loose）是从哪儿来的。
 * 用法：npx tsx scripts/loose.ts [场数=20] [--teams demo|real]
 */
import { existsSync, readFileSync } from 'node:fs';
import { createMatch, demoTeams, startMatch, advance, RNG, DEFAULT_PARAMS } from '../src/engine/engine';
import { TICK } from '../src/engine/consts';
import type { MatchState, Params, Team } from '../src/engine/types';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};
const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 20);
const teamMode = flag('teams') ?? 'demo';

function realTeams(): Team[] | null {
  const path = 'public/data/radar.json';
  if (!existsSync(path)) return null;
  const data = JSON.parse(readFileSync(path, 'utf8')) as {
    source: string;
    players: RadarProfile[];
    extras: Record<string, Record<string, number>>;
  };
  const source = new MemoryRadarSource(data.players, data.source, data.extras);
  return source.teams().map((name, i) => {
    const profiles = source.byTeam(name);
    const extras: Record<string, ExtraAttr> = {};
    for (const p of profiles) {
      const e = extraFromSource(source, p.id);
      if (e) extras[p.id] = e;
    }
    return buildSquad(profiles, {
      name,
      short: `T${i}`,
      color: '#888',
      color2: '#fff',
      formation: i % 2 === 0 ? '4-3-3' : '4-4-2',
      extras,
    }).team;
  });
}

const teams = teamMode === 'demo' ? null : realTeams();
const params: Params = { ...DEFAULT_PARAMS };

const src = new Map<string, number>();
const missD = new Map<string, number>();
let matches = 0;
let looseTotal = 0;
let passArrive = 0;
let passNoOne = 0;
let passMissD = 0;
let passMissSum = 0;

for (let i = 0; i < N; i++) {
  const rng = new RNG(9973 + i);
  let pair: [Team, Team];
  if (teams && teams.length >= 2) {
    const h = teams[i % teams.length];
    const aw = teams[(i + 1 + Math.floor(i / teams.length)) % teams.length];
    pair = [h, aw === h ? teams[(i + 2) % teams.length] : aw];
  } else {
    pair = demoTeams(rng);
  }
  const s: MatchState = createMatch(pair, 4242 + i, params, (i % 2) as 0 | 1);
  startMatch(s);
  let prevMode = s.ball.mode;
  let prevFlight = s.ball.flight ? { ...s.ball.flight } : null;
  let prevOwner = s.ball.owner;
  let guard = 0;
  while (!s.done && guard++ < 200000) {
    advance(s, TICK);
    const b = s.ball;
    // 传球落地那一刻，预定接球人离落点有多远
    if (prevMode === 'flight' && prevFlight && !prevFlight.shot && prevFlight.to >= 0 && b.mode !== 'flight') {
      const m = s.players[prevFlight.to];
      const d = Math.hypot(m.x - prevFlight.x1, m.y - prevFlight.y1);
      passArrive++;
      passMissSum += d;
      if (d > 1.5) {
        passNoOne++;
        missD.set(d.toFixed(0), (missD.get(d.toFixed(0)) ?? 0) + 1);
      }
    }
    if (b.mode === 'loose' && prevMode !== 'loose') {
      looseTotal++;
      let key: string;
      if (prevMode === 'flight' && prevFlight) {
        key = `flight:${prevFlight.action}:${prevFlight.passKind || '-'}`;
        if (prevFlight.miscontrol) key += ':miscontrol';
      } else if (prevMode === 'held') {
        key = `held:${s.players[prevOwner]?.role ?? '?'}`;
      } else {
        key = `${prevMode}->loose`;
      }
      src.set(key, (src.get(key) ?? 0) + 1);
    }
    prevMode = b.mode;
    prevFlight = b.flight ? { ...b.flight } : null;
    prevOwner = b.owner;
  }
  if (s.done) matches++;
  else {
    console.log(
      `  第 ${i} 场没踢完：phase=${s.phase} clock=${s.clock.toFixed(0)} halfEnd=${s.halfEndClock.toFixed(0)} t=${s.t.toFixed(0)} restart=${s.restart ? s.restart.type : 'null'} ball=${s.ball.mode} onPitch=${s.players.filter((q) => q.onPitch).length}`,
    );
  }
}

const per = (v: number): string => (v / Math.max(1, matches)).toFixed(2);
console.log(`${matches} 场，${teamMode}`);
console.log(`每场无主球 ${per(looseTotal)}`);
console.log('\n来源（每场）：');
for (const [k, v] of [...src.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${k.padEnd(28)} ${per(v)}`);
}
console.log(`\n传球到位时接球人离落点：平均 ${(passMissSum / Math.max(1, passArrive)).toFixed(2)}m，>1.5m 的占 ${((100 * passNoOne) / Math.max(1, passArrive)).toFixed(1)}%`);
const buckets = [...missD.entries()].sort((a, b) => Number(a[0]) - Number(b[0]));
console.log('  距离分布：' + buckets.map(([k, v]) => `${k}m:${((100 * v) / Math.max(1, passArrive)).toFixed(1)}%`).join('  '));
