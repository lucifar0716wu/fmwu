/**
 * 控球链诊断：一场比赛逐 tick 推进，把每一次控球（possSide 不变的一段）记下来，
 * 统计它怎么结束、持续多久、传了几脚、射门发生在第几脚之后。
 *
 * 用法：npx tsx scripts/chains.ts [场数=40] [--teams demo|real]
 */
import { existsSync, readFileSync } from 'node:fs';
import { createMatch, demoTeams, startMatch, advance, RNG, DEFAULT_PARAMS } from '../src/engine/engine';
import { TICK } from '../src/engine/consts';
import type { MatchState, Team } from '../src/engine/types';
import { MemoryRadarSource, type RadarProfile } from '../src/data/radar';
import { buildSquad, extraFromSource, type ExtraAttr } from '../src/data/sofascore';

const args = process.argv.slice(2);
const flag = (name: string): string | null => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : null;
};
const N = Number(args.find((a) => /^\d+$/.test(a)) ?? 40);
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

/** 能解释「这一段控球为什么结束」的事件 */
const LOSS = new Set(['interception', 'receptionDuel', 'recovery', 'clearance', 'block', 'save', 'miss', 'foul', 'offside']);
const DEAD = new Set(['corner', 'goalkick', 'throwin', 'freekick', 'penalty', 'goal']);

const ends = new Map<string, number>();
let chains = 0;
let chainDur = 0;
let chainPasses = 0;
let matches = 0;
const shotAfter = new Array(14).fill(0);
let shots = 0;
let chainEndedByShot = 0;
let liveTicks = 0;

function closeChain(reason: string, passes: number, dur: number): void {
  ends.set(reason, (ends.get(reason) ?? 0) + 1);
  chains++;
  chainPasses += passes;
  chainDur += dur;
}

for (let i = 0; i < N; i++) {
  const rng = new RNG(777 + i);
  let pair: [Team, Team];
  if (teams && teams.length >= 2) {
    const h = teams[i % teams.length];
    const aw = teams[(i + 1 + Math.floor(i / teams.length)) % teams.length];
    pair = [h, aw === h ? teams[(i + 2) % teams.length] : aw];
  } else {
    pair = demoTeams(rng);
  }
  const s: MatchState = createMatch(pair, 31337 + i, DEFAULT_PARAMS, (i % 2) as 0 | 1);
  startMatch(s);

  let seen = 0;
  let curSide = s.possSide;
  let curT = s.t;
  let curPasses = 0;
  let lastPassTotal = s.stats[0].passes + s.stats[1].passes;
  let lastReason = '';
  let guard = 0;
  while (!s.done && guard++ < 400000) {
    advance(s, TICK);
    if (s.phase === 'play') liveTicks++;
    const passTotal = s.stats[0].passes + s.stats[1].passes;
    curPasses += passTotal - lastPassTotal;
    lastPassTotal = passTotal;

    let shotHere = false;
    let deadHere = '';
    for (; seen < s.events.length; seen++) {
      const e = s.events[seen];
      if (e.type === 'shot') {
        shotHere = true;
        continue;
      }
      if (LOSS.has(e.type)) lastReason = e.type;
      else if (DEAD.has(e.type) && !deadHere) deadHere = e.type;
    }

    if (shotHere) {
      shots++;
      shotAfter[Math.min(shotAfter.length - 1, curPasses)]++;
      chainEndedByShot++;
      closeChain('shot', curPasses, s.t - curT);
      curT = s.t;
      curPasses = 0;
      lastReason = '';
    }
    if (s.possSide !== curSide) {
      closeChain(deadHere || lastReason || 'loose', curPasses, s.t - curT);
      curSide = s.possSide;
      curT = s.t;
      curPasses = 0;
      lastReason = '';
    } else if (deadHere && s.phase === 'dead') {
      closeChain(deadHere, curPasses, s.t - curT);
      curT = s.t;
      curPasses = 0;
      lastReason = '';
    }
  }
  matches++;
}

console.log(`${matches} 场，${teamMode}`);
console.log(
  `每场控球链 ${(chains / matches).toFixed(1)}  平均时长 ${(chainDur / Math.max(1, chains)).toFixed(1)}s  平均传球 ${(chainPasses / Math.max(1, chains)).toFixed(2)}  有效时间 ${(liveTicks / 10 / matches).toFixed(0)}s`,
);
console.log(
  `每场射门 ${(shots / matches).toFixed(1)}  以射门结束的控球链 ${((100 * chainEndedByShot) / Math.max(1, chains)).toFixed(1)}%`,
);
console.log('\n控球链结束原因（每场）：');
for (const [k, v] of [...ends.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${k.padEnd(13)} ${(v / matches).toFixed(2)}`);
}
console.log('\n射门发生在第几脚传球之后：');
for (let k = 0; k < shotAfter.length; k++) {
  if (shotAfter[k] === 0) continue;
  console.log(`  ${String(k).padStart(2)} 脚  ${((100 * shotAfter[k]) / Math.max(1, shots)).toFixed(1)}%`);
}
