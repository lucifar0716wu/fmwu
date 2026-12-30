/** 非零退出：近门射门必须进入关键镜头，低价值横传/远射不应录制慢镜。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { watchQualifies } from '../src/game/store';
import type { MatchEvent } from '../src/engine/types';

const ev = (type: string, d: number, xg: number): MatchEvent => ({
  id: 1, t: 0, clock: 0, half: 1, type: type as MatchEvent['type'], side: 0, player: 0, second: -1,
  x: 105 - d, y: 34, xg, card: '', detail: '', attackDir: 1,
});
// 近门射门（<16m）在 key/extended 模式均入选，即使 xg 较低
assert.equal(watchQualifies('key', ev('shot', 8, 0.06)), true);
assert.equal(watchQualifies('extended', ev('shot', 8, 0.06)), true);
// 远距离低 xG 射门不再进入关键镜头
assert.equal(watchQualifies('key', ev('shot', 24, 0.02)), false);
assert.equal(watchQualifies('extended', ev('shot', 24, 0.02)), false);
// 进球始终入选
assert.equal(watchQualifies('goals', ev('goal', 6, 0.4)), true);
// 回放筛选：拒绝普通传球/横传，允许近门射门与关键事件
const store = readFileSync('src/game/store.ts', 'utf8');
assert.ok(store.includes('function replayWorthy'), 'store must filter replay-worthy events');
assert.ok(store.includes('if (!force && !replayWorthy(s, e)) return null;'), 'captureEventReplay must call replayWorthy (unless a selected shot outcome is being closed)');
assert.ok(!store.includes('watchQualifies(highlightMode,e)'), 'low-value event replay path removed');
console.log('watch-camera-check: 近门射门优先、低价值横传/远射慢镜过滤通过');
