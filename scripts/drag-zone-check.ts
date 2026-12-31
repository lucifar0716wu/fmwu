/** 非零退出：赛前站位图必须支持拖拽到 5×5 格子与拖拽换位。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roleGroupForZone } from '../src/engine/lineupGroups';

const pitch = readFileSync('src/ui/FormationPitch.tsx', 'utf8');
const editor = readFileSync('src/ui/LineupEditor.tsx', 'utf8');
const css = readFileSync('src/styles.css', 'utf8');
assert.ok(pitch.includes('onPointerDown') && pitch.includes('window.addEventListener(\'pointermove\''), 'pointer drag handlers');
assert.ok(pitch.includes('elementFromPoint') && pitch.includes('.fv-zone') && pitch.includes('.fv-p'), 'drop targets');
assert.ok(editor.includes('onDropZone') && editor.includes('onDropPlayer'), 'editor drop callbacks');
assert.ok(css.includes('touch-action: none') && css.includes('.fv-drag-ghost'), 'touch drag and ghost');
// 最前线中间三格都必须是前锋组，才能手动拖出双前锋；最外侧两格仍是边锋。
for (const row of [1, 2, 3]) {
  assert.equal(roleGroupForZone('FWD', 'WIDE', { col: 4, row }), 'ST', `front row ${row} must be ST`);
}
for (const row of [0, 4]) {
  assert.equal(roleGroupForZone('FWD', 'WIDE', { col: 4, row }), 'WIDE', `front outer ${row} must stay WIDE`);
}
console.log('drag-zone-check: 5×5 拖拽设区域与拖拽换位已接线；最前线中间三格可组双前锋');
