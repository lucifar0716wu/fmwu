# 门前选择实验与撤回记录（2026-12-30）

项目 f336b6b1178bdbfeece53185ff64d3562240e18c928c7a89ec7561d0778c3738，引擎 2569c97d7968889a8617bea61a7e6784d5b8b194694e63a04f7e99c82d736659，名单 400599bb93a4。默认参数保持基线（`closeSquareK=0.68`、`cutbackBoost=0.39`），比赛分布与此前验收一致。

## 实验与撤回
按 [预注册方案](../finishing-20261230/PLAN.md) 与 [完整结果](../finishing-20261230/RESULT.md) 执行两个单变量配对实验（200 场/组、2 种子、`real`/`demo` 分开、95% CI）：
- **V1 `closeSquareK 0.68→0.45` 撤回**：近门射门与近门 xG 全部跨 0，real 两组近门射门为 -0.12 / -0.64。
- **V2 `cutbackBoost 0.39→0.25` 撤回**：8 组倒三角显著下降（-3.39～-5.18，CI 全负），但近门射门、近门 xG、进球、总 xG 全部跨 0，未改善门前终结。

结论：门前横传并非单个选择系数造成，需从空间几何/跑位与射门窗口入手；两个实验开关保留在 `Params` 但默认值不变，未合入任何机制改动。

## 验收
`quick` **57 项全绿**（[quick-run.json](quick-run.json)）；线上 ship.page `https://azure-guan-mctro.ship.place/`，JS `assets/index-CFNmqwRY.js` 与图集字节一致。
