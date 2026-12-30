# 阵型扩充验收报告

项目 8090d8d562afebab271ea70d4bed68a76bf2b11f21a05aa48142452e3d72a062，引擎 b46389d451720df0a2a46900c536e6b6df3900c33fb531db31742b6abfe2afb5，名单 400599bb93a4。原有 4 个阵型与比赛规则未改。

## 结果
- `src/engine/formations.ts` 从 **4 个阵型扩充到 15 个**：
  - 原有：4-4-2、4-3-3、4-2-3-1、3-5-2
  - 新增：4-1-4-1、4-4-1-1、4-2-2-2、4-2-4、4-1-2-1-2、3-4-3、3-4-2-1、3-3-4、5-3-2、5-4-1
- 全部默认站位对齐 5×5 负责区域格心，中卫在各自格子内收至 17 米间距；`formation-grid-check` 15/15 PASS；`formation-matrix` 与 `prematch-formation-check` 通过。
- `quick` **56 项全绿**（[quick-run.json](quick-run.json)），赛前选阵、无球阵型、8 队联赛阵型保存均自动可用。
- 线上 ship.page：`https://cherry-sort-91y6v.ship.place/`，JS `assets/index-C6oTIKy4.js` 与图集均字节一致。
