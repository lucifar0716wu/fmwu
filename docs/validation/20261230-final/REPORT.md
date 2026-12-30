# 门前机会三轮实验与最终验收报告（2026-12-30）

项目 24b7901acae66a5f7fce44b6874ee4075af2dc0a04439029ec36d0801e48e519，引擎 e7e2b11a3b3677692d2661fb4a6dabd365a09f0efbe87c0b0d9cd47a533154f1，名单 400599bb93a4。默认参数与比赛机制保持基线，未合入任何未达标变量。

## 三轮实验结论（全部撤回）
按单变量、同种子配对、2 种子、`real`/`demo` 分开、95% CI 规则完成 6 个变量：
- 第一轮 [RESULT.md](../finishing-20261230/RESULT.md)：V1 `closeSquareK`、V2 `cutbackBoost` 撤回；V2 虽显著减少倒三角（-3.39～-5.18）但未改善门前终结。
- 第二轮 [RESULT-2.md](../finishing-20261230/RESULT-2.md)：V3 `runBoxRate`、V4 `openShotLateralPenalty` 撤回。
- 第三轮 [RESULT-3.md](../finishing-20261230/RESULT-3.md)：V5 `goalLineDribbleStop`、V6 `crowdedGoalLinePenalty` 撤回；V6 降低门线前硬挤射门后近门射门/ xG 反而显著下降，说明门线前终结在当前战术流里仍是最有效路径。

实测诊断（`finishing-diag.ts`，200 场）：场均射门 27.55、xG 3.005、进球 3.17；<11m 射门 16.81 次（61%），0–6m 封堵率 32.7%、转化率 16.1%。门前终结并无全局低效，用户观感更可能来自观赛镜头/回放中少量横传被放大，建议后续转向观赛镜头选择与事件描述优化。

## 验收
`quick` **57 项全绿**（[quick-run.json](quick-run.json)）；线上 ship.page `https://innate-scarer-6st58.ship.place/`，JS `assets/index-B_f0v8Be.js` 与图集字节一致。
