/** 为已经踢完但还没有卡包奖励的联赛场次补发卡包。可重复执行。 */
import { openDb, initDb } from './league8-db';
import { backfillPacks, migrateLegacyReserve } from './league8-packs';
import { readFileSync, existsSync } from 'node:fs';

const passcards = existsSync('docs/validation/league8-passcards.local.json')
  ? JSON.parse(readFileSync('docs/validation/league8-passcards.local.json', 'utf8')) as { accounts: Record<string, string> }
  : { accounts: {} };
const db = openDb();
initDb(db, passcards.accounts);
migrateLegacyReserve(db);
const awarded = backfillPacks(db);
console.log('backfilled', awarded);
db.close();
