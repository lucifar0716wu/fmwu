# A1（袁神高手）最强首发、阵型与战术

已在 2026-12-30 20:41:27（UTC 12:41:27）应用到联赛 SQLite 的 T1（A1）；应用前数据库备份在 `data/backups/league8-20261230-204125-before-a1.db`。

## 最终设置
- 阵型：**4-3-3**
- 无球阵型：**4-3-3**（与持球一致，同一批 11 人、同一套角色/站位；不额外切换形状）
- 首发：
  - 门将：Edwin van der Sar
  - 后卫：Bixente Lizarazu（左后卫）、Rafael Márquez（中卫）、Alessandro Nesta（中卫）、Laurent Blanc（右后卫）
  - 中场：Daniele De Rossi（后腰）、Zinedine Zidane（中场）、David Beckham（中场）
  - 前锋：Garrincha（左边锋）、Harry Kane（中锋）、Karl-Heinz Rummenigge（右边锋）
- 替补：Joan García、Fabio Cannavaro、Andrés Iniesta、Toni Kroos、Gilberto Silva、Davor Šuker、Dimitar Berbatov
- 位置角色与职责：GK/防守、FB/策应、CB/防守、CB/防守、FB/策应、DM/防守、CM/策应、CM/策应、W/进攻、ST/进攻、W/进攻
- 站位：全部使用 4-3-3 默认格心；无额外 5×5 手动偏移。

## 战术
`mentality=1`（进攻），`pressing=0.80`，`tempo=0.65`，`width=0.60`，`line=0.65`，`directness=0.55`，`attackTransition=0.70`，`defTransition=0.65`，`crossStyle=0.50`，`longShots=0.40`，`dribbleStyle=0.60`，`gkDistribution=0.50`，`pressingTrap=0.60`，`defLineBehavior=0.60`，`passStyle=0.55`，`progChannel=0.50`，`patience=0.50`，`overlap=0.60`。

这是“高位逼抢 + 平衡传控”的思路：用 A1 的传奇中前场质量压住对手，同时不把防线压得过深。

## 依据
- `buildSquad` 按引擎角色分给 A1 的 18 人自动排首发，4-3-3 的首发平均角色分 15.87；Van der Sar（16.29）替代 Joan García（16.25），Kane（17.08）进入首发。
- 直接引擎模拟（A1 固定主队，A4/T4 为 AI 对手，20 场）：
  - 原 4-4-2 + 原战术：4 胜 8 平 8 负，进/失 0.45/1.35，xG 0.45/1.43
  - 4-3-3 + 新战术：11 胜 8 平 1 负，进/失 1.50/0.35，xG 0.96/0.33
- 对 A3/T3 的 30 场：4-3-3 + 新战术 19 胜 11 平 0 负，xG 1.36/0.46；原 4-4-2 + 原战术 4 胜 12 平 14 负。
- 上述是快速选型对照（非平衡夹具的正式发布实验），用于确认方向，不单独作为引擎参数结论。
- 注意：2026-12-30 后续把 FC27 总评接入了游戏内显示与排序；这份 A1 首发仍是按引擎角色分与模拟选出的，比赛引擎的 16 项属性没有重标。

## 文件
- `payload.json`：写入 T1 的阵型、战术、首发的完整 JSON。
- 该设置为**已生效**状态；用原账号登录 8 队联赛即可在“阵型战术”页看到。
