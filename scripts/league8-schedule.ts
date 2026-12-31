/** 第一届：12-31 两轮 + 1-1 起三天四轮/天（11/14/17/20 北京时间）。 */
import { openDb } from './league8-db';

const db = openDb();
const slots = new Map<number, string>();
const first = Date.parse('2026-12-31T03:00:00.000Z');
const second = Date.parse('2026-12-31T06:00:00.000Z');
const start = Date.parse('2027-01-01T03:00:00.000Z');
for (let round = 1; round <= 14; round++) {
  const at = round === 1 ? first : round === 2 ? second
    : start + Math.floor((round - 3) / 4) * 86400_000 + ((round - 3) % 4) * 3 * 3600_000;
  slots.set(round, new Date(at).toISOString());
}
const update = db.prepare('UPDATE fixtures SET scheduled_at=? WHERE matchday=?');
let changed = 0;
db.exec('BEGIN');
try {
  for (const [round, at] of slots) changed += Number(update.run(at, round).changes);
  db.exec('COMMIT');
} catch (e) {
  db.exec('ROLLBACK');
  throw e;
}
console.log('fixture rows scheduled', changed);
for (const round of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]) {
  console.log(round, slots.get(round));
}
db.close();
