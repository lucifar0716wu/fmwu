# 观赛镜头优化验收报告

项目 8e49b8b9ad77ed1006924c5ea0913bc25bdfcf5b1ed649102d087c4d7009505e，引擎 5a84d70f6d92cb2bfb941686656625fa77e56ff5743ad9cb9d9a644ed7aef13d，名单 400599bb93a4。比赛引擎与默认参数未改动。

## 改动
- `src/game/store.ts`：新增 `NEAR_GOAL_M=16` 与 `nearGoalShot(e)`；`watchQualifies` 在关键镜头/扩展镜头模式下让 <16m 近门射门优先入选，远距离低 xG 射门仍按门槛过滤；进球始终入选。
- 新增 `replayWorthy(s, e)` 过滤自动录像：普通传球/横传/回做不再录制慢镜，只保留进球、近门射门、高 xG 射门、扑救、门柱、封堵、点球、红黄牌、伤病、VAR、越位等关键事件。`captureEventReplay` 与 `drain` 均改用该筛选。
- 新增 `scripts/watch-camera-check.ts`（非零退出）：断言近门低 xG 射门入选、远距低 xG 射门落选、低价值横传录像路径已移除。

## 验收
`quick` **58 项全绿**（[quick-run.json](quick-run.json)）；线上 ship.page `https://savory-wedge-g2tqq.ship.place/`，JS `assets/index-DrjYY7EF.js` 与图集字节一致；本地 SQLite 服务 `http://127.0.0.1:4173` 已重启。
