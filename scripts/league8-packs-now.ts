/** 收回未开的启动包/前两轮结果包，按当前积分榜立即发新一轮包。 */
import { existsSync, readFileSync } from 'node:fs';
import { openDb, initDb } from './league8-db';
import { awardStandingsPacksNow, recallPendingRewardPacks } from './league8-packs';

const passcards = existsSync('docs/validation/league8-passcards.local.json')
  ? JSON.parse(readFileSync('docs/validation/league8-passcards.local.json', 'utf8')) as { accounts: Record<string, string> }
  : { accounts: {} };
const db = openDb();
initDb(db, passcards.accounts);
const recalled = recallPendingRewardPacks(db);
const awarded = awardStandingsPacksNow(db);
console.log('recalled pending initial packs', recalled, 'awarded current-standings packs', awarded);
db.close();
