/**
 * 诊断：射门是怎么来的——接球后多久起脚、身边有没有防守人、是不是接传球直接打。
 * 用法：npx tsx scripts/shotctx.ts [场数=20] [--teams demo|real]
 */
import { existsSync, readFileSync } from 'node:fs';
import { createMatch, demoTeams, startMatch, RNG, DEFAULT_PARAMS } from '../src/engine/engine';
import { PITCH_L, PITCH_W, TICK } from '../src/engine/consts';
import { advance } from '../src/engine/engine';
import { dist } from '../src/engine/geom';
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

interface Rec {
  d: number;
  xg: number;
  hold: number;
  fromPass: boolean;
  oneTouch: boolean;
  opp3: number;
  opp6: number;
  role: string;
  kind: string;
}

const recs: Rec[] = [];
let matches = 0;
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
  let seen = 0;
  let owner = -1;
  let ownerSince = 0;
  let guard = 0;
  while (!s.done && guard++ < 200000) {
    advance(s, TICK);
    const b = s.ball;
    if (b.mode === 'held' && b.owner !== owner) {
      owner = b.owner;
      ownerSince = s.t;
    } else if (b.mode !== 'held') {
      owner = -1;
    }
    while (seen < s.events.length) {
      const e = s.events[seen++];
      if (e.type !== 'shot' || e.player < 0) continue;
      const sh = s.players[e.player];
      const gx = (e.side === 0 ? 1 : -1) * (e.half === 1 ? 1 : -1) > 0 ? PITCH_L : 0;
      const d = Math.hypot(gx - e.x, PITCH_W / 2 - e.y);
      let o3 = 0;
      let o6 = 0;
      for (const o of s.players) {
        if (o.side === e.side || !o.onPitch || o.role === 'GK') continue;
        const dd = dist(o.x, o.y, sh.x, sh.y);
        if (dd < 3) o3++;
        else if (dd < 6) o6++;
      }
      const fromPass = s.lastPassTo === e.player && s.t - s.lastPassT < 4;
      recs.push({
        d,
        xg: e.xg,
        hold: Math.max(0, s.t - ownerSince),
        fromPass,
        oneTouch: fromPass && s.t - s.lastPassT < 0.9,
        opp3: o3,
        opp6: o6,
        role: sh.slotRole,
        kind: 'open',
      });
    }
  }
  if (s.done) matches++;
}

const n = recs.length;
const avg = (f: (r: Rec) => number): string => (recs.reduce((a, r) => a + f(r), 0) / Math.max(1, n)).toFixed(3);
const pct = (f: (r: Rec) => boolean): string => ((100 * recs.filter(f).length) / Math.max(1, n)).toFixed(1);
console.log(`${matches} 场，${teamMode}，射门 ${(n / Math.max(1, matches)).toFixed(1)}/场`);
console.log(`平均距离 ${avg((r) => r.d)} m  平均 xG ${avg((r) => r.xg)}  平均持球时长 ${avg((r) => r.hold)} s`);
console.log(`接传球后射门 ${pct((r) => r.fromPass)}%  其中一脚触球 ${pct((r) => r.oneTouch)}%`);
console.log(`3 米内有防守人 ${pct((r) => r.opp3 > 0)}%  3-6 米 ${pct((r) => r.opp3 === 0 && r.opp6 > 0)}%  6 米内无人 ${pct((r) => r.opp3 + r.opp6 === 0)}%`);
console.log(`持球 <0.5s ${pct((r) => r.hold < 0.5)}%  0.5-2s ${pct((r) => r.hold >= 0.5 && r.hold < 2)}%  2-5s ${pct((r) => r.hold >= 2 && r.hold < 5)}%  >5s ${pct((r) => r.hold >= 5)}%`);
for (const role of ['DEF', 'MID', 'FWD', 'GK']) {
  const k = recs.filter((r) => r.role === role);
  console.log(`  ${role} ${((100 * k.length) / Math.max(1, n)).toFixed(1)}%  平均距离 ${(k.reduce((a, r) => a + r.d, 0) / Math.max(1, k.length)).toFixed(1)} m`);
}
const buckets = [0, 6, 11, 16.5, 22, 30, 200];
console.log('按距离分组的来源：');
for (let b = 0; b < buckets.length - 1; b++) {
  const k = recs.filter((r) => r.d >= buckets[b] && r.d < buckets[b + 1]);
  if (!k.length) continue;
  const hi = buckets[b + 1] > 100 ? `${buckets[b]}m+` : `${buckets[b]}-${buckets[b + 1]}m`;
  console.log(
    `  ${hi.padEnd(9)} ${((100 * k.length) / n).toFixed(1).padStart(5)}%  接传球 ${((100 * k.filter((r) => r.fromPass).length) / k.length).toFixed(0)}%  持球均值 ${(k.reduce((a, r) => a + r.hold, 0) / k.length).toFixed(2)}s  无人逼抢 ${((100 * k.filter((r) => r.opp3 + r.opp6 === 0).length) / k.length).toFixed(0)}%`,
  );
}
