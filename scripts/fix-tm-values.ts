/** 修正 Transfermarkt 原始抓取中省略 M 后缀的身价数值（220 => 220,000,000）。 */
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2] ?? 'docs/validation/transfermarkt-raw.json';
const data = JSON.parse(readFileSync(file, 'utf8')) as {
  rows: Array<{ name: string; marketValueEur: number }>;
};
let fixed = 0;
for (const r of data.rows) {
  if (r.marketValueEur > 0 && r.marketValueEur < 1000) {
    r.marketValueEur = Math.round(r.marketValueEur * 1e6);
    fixed++;
  }
}
writeFileSync(file, JSON.stringify(data));
console.log('fixed', fixed, 'rows; min', Math.min(...data.rows.map((r) => r.marketValueEur)), 'max', Math.max(...data.rows.map((r) => r.marketValueEur)));
