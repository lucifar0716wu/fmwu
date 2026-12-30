# 联赛阵型页布局、5-2-3 与 AI 对手指定验收报告

项目 34687ca6a7fb00186fb608ac8f3a54a38dd4b822ad832ea3e8fb50dd8d772299，引擎 021d58b05e8fd20fdc84e61bd2049d74ea1f50830e3e6bdaa50197dd46a9d02b，名单 400599bb93a4。

## 本轮改动
- **首发/替补区上移**：`首发 11 人` 与 `替补` 两块从无球阵型之后移到持球阵型图正下方；顺序现在是：持球阵型图 → 首发 11 人 → 替补 → 无球阵型图 → 无球职责 → 18 项战术。
- **新增 5-2-3**：5 后卫（WB、CB、CB、CB、WB）+ 2 中场（CM、CM）+ 3 前锋（WIDE、ST、WIDE）。阵型总数变为 16。
- **AI 试阵可指定对手**：阵型战术页的试阵操作栏新增「AI 对手」下拉，默认「随机」，列出 96 支可选球队；选择后「与AI试阵」会使用指定对手，不再只能随机。

## 验收
- `verify-match -- quick` **58 项全绿**（[quick-run.json](quick-run.json)）。
- `formation-grid-check` 包含 5-2-3，全部阵型站位格子检查通过。
- `league8-ui-check` 已增加 AI 对手下拉存在性校验，并重新通过；实际浏览器检查覆盖了新的首发/替补顺序、无球职责和试阵入口。
- 线上入口 `https://fm.yuan.party/`；本次 ship 备份 `https://brawny-pump-5btdb.ship.place/`（JS `assets/index-CVVYydmQ.js` 校验一致）。
