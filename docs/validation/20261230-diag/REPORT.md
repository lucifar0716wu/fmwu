# 门前机会第二轮实验与诊断验收报告

项目 23f34f01f6f064eedb4f2890eaa92c7e119f99404caff2a5b43c54a64b05100a，引擎 51f2ab439563b8818e946931fa65682a4e692ab928b6e5ff85c96ceb1e96f341，名单 400599bb93a4。默认参数保持基线。

## 结论
按 [PLAN-2.md](../finishing-20261230/PLAN-2.md) 完成 V3（`runBoxRate` 0.003→0.0055）和 V4（`openShotLateralPenalty` 0→0.18）两轮单变量配对实验，核心指标全部跨 0，按撤回线**全部撤回**（详见 [RESULT-2.md](../finishing-20261230/RESULT-2.md)）。

`finishing-diag.ts` 200 场实测诊断显示：<11m 射门 16.81 次/场（占全部射门 61%），其中 0–6m 4.77 次/场、封堵率 32.7%、射正率 37.3%。门前不缺射门，问题集中在**门线前挤射与封堵**，后续应从「避免在门线前硬挤、优先 6–9m 清晰窗口」的几何机制入手。

## 验收
`quick` **57 项全绿**（[quick-run.json](quick-run.json)）；线上 ship.page `https://charmed-hallway-wmy1g.ship.place/`，JS `assets/index-D-VQDtaO.js` 与图集字节一致。
