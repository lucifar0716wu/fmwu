/**
 * 验证四个阵型的默认站位全部精确落在 5×5 负责区域格子中心。
 * 用法：npx tsx scripts/formation-grid-check.ts
 */
import { FORMATIONS } from '../src/engine/formations';
import { zoneCenter, zoneOf } from '../src/engine/zones';

let fail = 0;
const centers = new Set<string>();
for (let col = 0; col < 5; col++) {
  for (let row = 0; row < 5; row++) {
    const [u, w] = zoneCenter(col, row);
    centers.add(`${u.toFixed(2)}:${w.toFixed(2)}`);
  }
}

for (const [name, slots] of Object.entries(FORMATIONS)) {
  let teamFail = 0;
  for (const sl of slots) {
    const onCenter = centers.has(`${sl.u.toFixed(2)}:${sl.w.toFixed(2)}`);
    const cell = zoneOf(sl.u, sl.w);
    const [cu, cw] = zoneCenter(cell.col, cell.row);
    const exact = Math.abs(sl.u - cu) < 1e-9 && Math.abs(sl.w - cw) < 1e-9;
    if (!onCenter || !exact) {
      teamFail++;
      console.log(`FAIL ${name} ${sl.role} (${sl.u},${sl.w}) 不在格心，格心=(${cu},${cw})`);
    }
  }
  if (teamFail === 0) {
    console.log(`PASS ${name}: 11 人全部对齐格心（列 u=${[...new Set(slots.map((s) => s.u))].join(',')}）`);
  } else {
    fail += teamFail;
  }
}
console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
if (fail > 0) process.exit(1);
