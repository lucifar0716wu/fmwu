/** 非零退出：终场面板必须提供本场录像列表，且能手动打开任一进球回放。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const full = readFileSync('src/ui/FullTime.tsx', 'utf8');
const store = readFileSync('src/game/store.ts', 'utf8');
const replay = readFileSync('src/ui/GoalReplay.tsx', 'utf8');

assert.ok(full.includes('matchReplays'), 'FullTime must read matchReplays');
assert.ok(full.includes('openMatchReplay'), 'FullTime must open archived replays');
assert.ok(full.includes('比赛回放'), 'FullTime must show archived replay list');
assert.ok(store.includes('matchReplays.push'), 'store must record every captured replay');
assert.ok(store.includes('matchReplays.length = 0'), 'store must clear replays on new match');
assert.ok(store.includes('openMatchReplay:'), 'store must expose openMatchReplay');
assert.ok(replay.includes('s.done ? \'关闭回放\' : \'跳过回放\''), 'replay modal must support closing after full time');
console.log('match-replay-check: 终场回放列表、录制、清空与手动打开全部通过');
