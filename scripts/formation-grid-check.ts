/**
 * 验证四个阵型的默认站位全部落在 5×5 负责区域：
 * - 除中卫外，所有人精确对齐格心；
 * - 中卫在各自格子内向中路内收（避免两个中卫隔着整条中路格、间距过大），但必须仍属于同一格子；
 * - 4 后卫阵型的两名中卫间距应明显小于格心间距（27.2 米）。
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
    const cell = zoneOf(sl.u, sl.w);
    const [cu, cw] = zoneCenter(cell.col, cell.row);
    const onCenter = centers.has(`${sl.u.toFixed(2)}:${sl.w.toFixed(2)}`);
    const exact = Math.abs(sl.u - cu) < 1e-9 && Math.abs(sl.w - cw) < 1e-9;
    if (sl.group === 'CB') {
      // 中卫：允许在格子内偏移，但不能跨格
      const inCell =
        sl.u >= cell.col * 21 && sl.u < (cell.col + 1) * 21 &&
        sl.w >= cell.row * 13.6 && sl.w < (cell.row + 1) * 13.6;
      if (!inCell) {
        teamFail++;
        console.log(`FAIL ${name} ${sl.role} CB (${sl.u},${sl.w}) 跑出格子 ${cell.col + 1}-${cell.row + 1}`);
      }
    } else if (!onCenter || !exact) {
      teamFail++;
      console.log(`FAIL ${name} ${sl.role} (${sl.u},${sl.w}) 不在格心，格心=(${cu},${cw})`);
    }
  }
  // 4 后卫阵型：两名中卫间距应小于格心间距 27.2 米
  const cbs = slots.filter((s) => s.group === 'CB');
  if (cbs.length === 2) {
    const gap = Math.abs(cbs[0].w - cbs[1].w);
    if (gap >= 27.2 - 0.01) {
      teamFail++;
      console.log(`FAIL ${name} 两名中卫间距仍为 ${gap.toFixed(1)} 米（未内收）`);
    } else {
      console.log(`INFO ${name} 中卫间距 ${gap.toFixed(1)} 米（原 27.2 米）`);
    }
  }
  if (teamFail === 0) {
    console.log(`PASS ${name}: 站位全部在正确格子内（中卫内收，其余精确格心）`);
  } else {
    fail += teamFail;
  }
}
console.log(fail === 0 ? '\nALL PASS' : `\n${fail} FAILED`);
if (fail > 0) process.exit(1);
