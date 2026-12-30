# 换人/换位与负责区域整合验收报告

项目 423b47ae27c67be42765c428917d5fced04b505d2d709cac008fc0de3b8b91c4，引擎 b46389d451720df0a2a46900c536e6b6df3900c33fb531db31742b6abfe2afb5，名单 400599bb93a4。比赛引擎与阵型未改动。

## 结果
- `src/ui/LineupEditor.tsx`（赛前）与 `src/ui/Panels.tsx`（赛中球员页）移除「换人 / 换位」与「负责区域」切换按钮，合并为同一画面：
  - 点/拖一名首发：再点另一名首发换位、点替补换人、点/拖 5×5 格子设负责区域；
  - 「恢复初始站位」按钮常驻，点已选球员恢复单人，未选恢复全队。
- 新增非零退出检查 `unified-zone-check`；浏览器实测 `zone-ui-check`：点击换位、统一画面点格子、真实指针拖到「前场深处·左路（5-1）」全部通过，控制台错误 0。
- `quick` **57 项全绿**（[quick-run.json](quick-run.json)）。
- 线上 ship.page：`https://jazzy-search-f84go.ship.place/`，JS `assets/index-ud8tT8vG.js` 与图集字节一致；本地 SQLite 服务 `http://127.0.0.1:4173` 已同步。
