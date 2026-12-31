/** 为已经踢完但还没有卡包奖励的联赛场次补发卡包。可重复执行。 */
import { openDb, initDb } from './league8-db';
import { backfillPacks, grantLaunchPacks, migrateLegacyReserve, reserveSeasonCards } from './league8-packs';
import { readFileSync, existsSync } from 'node:fs';

const passcards = existsSync('docs/validation/league8-passcards.local.json')
  ? JSON.parse(readFileSync('docs/validation/league8-passcards.local.json', 'utf8')) as { accounts: Record<string, string> }
  : { accounts: {} };
const db = openDb();
initDb(db, passcards.accounts);
migrateLegacyReserve(db);
reserveSeasonCards(db);
const launched = grantLaunchPacks(db);
const awarded = backfillPacks(db);
console.log('launch packs', launched, 'backfilled', awarded);
db.close();
