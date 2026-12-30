/**
 * 生成 8 队联赛的默认状态与 8 个账号口令卡。
 *
 * 用法：npx tsx scripts/build-league8.ts [out.json] [passcards.json]
 * 口令卡只输出到独立文件，不写入版本库；league8.json 仅存 SHA-256 哈希。
 */
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { buildDoubleRoundRobin, createLeague8, LEAGUE8_IDS } from '../src/data/league8';

const out = process.argv[2] ?? 'public/data/league8.json';
const passcards = process.argv[3] ?? 'docs/validation/league8-passcards.local.json';
const salt = process.env.LEAGUE8_SALT || 'fm-league8-v1';
const passcodes = Object.fromEntries(LEAGUE8_IDS.map((id) => [id, randomBytes(6).toString('hex').slice(0, 8)]));
const state = await createLeague8(passcodes, salt);
state.fixtures = buildDoubleRoundRobin(state.teams.map((t) => t.id), 2026);
writeFileSync(out, JSON.stringify(state, null, 2));
writeFileSync(passcards, JSON.stringify({ salt, accounts: passcodes }, null, 2));
console.log('written', out, 'accounts', state.accounts.length, 'teams', state.teams.length, 'fixtures', state.fixtures.length);
console.log('passcards', passcards, '(do NOT commit)');
