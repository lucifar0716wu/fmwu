# A6（北境铁卫/T6）最强首发、阵型与战术

已在 2026-12-31 07:20（Asia/Shanghai）应用到联赛 SQLite 的 T6（A6）；应用前备份在 `data/backups/league8-20261231-072022-before-a6-tactics.db`。

## 最终设置
- 阵型：**4-3-3**
- 无球阵型：**4-3-3**（与持球一致）
- 首发（与 buildSquad 按引擎角色分排出的最优 11 人一致）：
  - 门将：Oliver Kahn
  - 后卫：Maicon（右后卫）、Giorgio Chiellini（中卫）、Carles Puyol（中卫）、Kolo Touré（左后卫）
  - 中场：Yaya Touré（后腰）、Marek Hamšík（中场）、Juan Sebastián Verón（中场）
  - 前锋：Francesco Totti（左边锋）、Wayne Rooney（中锋）、George Best（右边锋）
- 位置角色与职责：GK/防守、FB/策应、CB/防守、CB/防守、FB/策应、DM/防守、CM/策应、CM/策应、W/进攻、ST/进攻、W/进攻。
- 站位：全部使用 4-3-3 默认格心，无额外 5×5 手动偏移。

## 战术
采用与 A1 同一套高位逼抢 + 平衡传控：
`mentality=1`，`pressing=0.80`，`tempo=0.65`，`width=0.60`，`line=0.65`，`directness=0.55`，`attackTransition=0.70`，`defTransition=0.65`，`crossStyle=0.50`，`longShots=0.40`，`dribbleStyle=0.60`，`gkDistribution=0.50`，`pressingTrap=0.60`，`defLineBehavior=0.60`，`passStyle=0.55`，`progChannel=0.50`，`patience=0.50`，`overlap=0.60`。

## 依据
- 阵容：`buildSquad` 对 T6 的 18 人按 4-3-3 自动排出的首发，与 T6 原保存首发完全一致；本次没有替换首发，只统一了角色/职责和战术。
- 阵型：
  - 先做 6 个候选阵型 × 7 个联赛对手 × 4 个种子的快速扫描（28 场/阵型），3-5-2 一度领先。
  - 用 8 个新种子扩大到 56 场/阵型复核：**4-3-3 132 分、净胜 +97、xG 差 +79.76**；4-2-3-1 107 分、净胜 +23、xG 差 +23.05；3-5-2 103 分、净胜 +18、xG 差 +30.33。最终采用 4-3-3。
  - 56 场复核中，A6 原首发用 A1 战术与 buildSquad 最优首发结果完全相同（132 分，净胜 +97）。
- 战术：3-5-2 下对 5 套战术做 28 场扫描，A1 高位逼抢 62 分、净胜 +30，明显高于当前战术（25 分）和直接压迫/平衡/控球方案；因此采用 A1 战术，阵型最终定为 4-3-3。
- 以上是以联赛 7 个真实对手、主客场交替的快速选型对照；不是平衡夹具的正式引擎参数实验。

## 文件
- `payload.json`：写入 T6 的阵型、战术、首发完整 JSON。
- `study.json`：初扫、确认、阵容对比和最终选择的机器可读记录。
- 该设置已生效；A7 仍保持之前的 4-3-3 / 无球 4-3-3 设置，本次未改。
