/** 非零退出：赛前与赛中球员编辑页必须整合为统一画面（无模式切换按钮）。 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const editor = readFileSync('src/ui/LineupEditor.tsx', 'utf8');
const panels = readFileSync('src/ui/Panels.tsx', 'utf8');
assert.ok(!editor.includes('换人 / 换位') && !editor.includes('负责区域模式'), 'pre-match mode switch removed');
assert.ok(!panels.includes('换人 / 换位') && !panels.includes('区域模式'), 'in-match mode switch removed');
assert.ok(editor.includes('zoneMode') && editor.includes('onZonePick'), 'pre-match 5x5 zones always interactive');
assert.ok(panels.includes('onZonePick') && panels.includes('onDropZone'), 'in-match 5x5 zones always interactive');
console.log('unified-zone-check: 换人/换位与负责区域已合并为统一画面');
