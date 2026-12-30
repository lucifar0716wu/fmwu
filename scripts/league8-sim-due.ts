/** 手动推进所有已到 scheduled_at 的未赛比赛（用于本地验收/补赛）。 */
import { openDb } from './league8-db';
import { loadLeagueMatchProfiles, simulateDueFixtures } from './league8-runner';

const db = openDb();
const n = simulateDueFixtures(db, loadLeagueMatchProfiles());
db.close();
console.log('simulated due fixtures', n);
