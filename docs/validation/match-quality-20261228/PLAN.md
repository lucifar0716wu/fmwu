# 比赛质量与纯比赛指令改造：预注册实验方案（2026-12-28）

本文档在改动默认参数与正式验收前写定，规定假设、主指标、目标区间与撤回线。
所有批量实验使用 `scripts/lib/fixtures.ts` 平衡夹具（同阵容正反、开球权独立平衡），
单变量或预注册的机制组合、同种子配对、`pairedEstimate` 95% CI、至少两个独立种子
（默认 `2026`、`8675309`），`real` 与 `demo` 分开报告，样本规模默认每种子 128 对（256 场/组）起步。
禁止截断结果、压制球队或限制赛果。

## 1A. 小禁区起脚三处修正（urgentShot / recycle / closePass / firstTouch）

- 假设 H1a：`dGoal < urgentShotDist(9)` 且 `rawXg >= urgentShotMinXg(0.16)` 且未被 ≥2 名防守者堵死射门线路时，
  起脚 `take` 下限提高到 `urgentShotFloor`（候选 0.80 / 0.85），并辅以不射后累积意愿 `shotUrge`
  （`shotUrgeGain` 每次不射累加），能减少“小禁区犹豫传/带”而不抬高总射门失控。
- 主指标：小禁区（dGoal<9）射门数/场、小禁区非射即传后的丢球/再组织损失、全场 shots、xG、goals、onTarget。
- 撤回线：全场 shots 下降 >1.2/场（95% CI 上界 <0）或 xG 显著下降，或 goals 跌出分布带 [2.4,3.2]。
- H1b：`dGoal < smallBoxRecycleDist(10)` 时 `bestPass` 的 `recycle` 回传奖励归零或转负，
  `prepareFirstTouch` 对小禁区接球且前方射门通道无 ≥2 人封堵、非背身回传的情况给出 0.3–0.6s 抢点决策窗口。
  撤回线：角球/传球成功率崩塌导致 passesOk 显著下降且 goals 不升，或 `first-touch-check` 任一原有场景断言失败。
- H1c：`dGoal < 12` 时 `bestPass` 最小传球距离降至 `closePassMinDist(3)`，`finishChoice` 对 3–5m 倒三角最近包抄点放宽 `d<5` 过滤并减小 `layoff` 折价。
  主指标：cutbacks、包抄点接球射门转化、xG、goals。撤回线：cutbacks 或 xG 显著下降。

## 1B-1. 边路进攻闭环与肋部推进

- 根因修正：推进通道偏好（`progChannel` 高）不得只把低 `u` 本方半场边路传球算高；对 `u>60` 的前场边路持球人，
  提高向底线/肋部纵深推进与下底倒三角/传中的权重，同时让弱侧边锋/前锋增加禁区包抄跑位（`runFar`/`runBox` 目标落在
  点球点附近及远门柱 5–8m 区间），`progChannel` 0.35 vs 0.65 的 `widePasses` 主指标仍须为正（`tactics-experiment` 门禁）。
- 主指标：`u>60` 的前场边路传球占比、cutbacks、crosses、boxShots、xG、netXg。
- 目标区间（progChannel 0.65 vs 0.35，real/demo 各两种子）：
  - `widePasses` 增量为正（门禁 `ci95[0] > 0`），且 75m 后传球、cutbacks、crosses 不再显著下降；
  - `progChannel` 高 vs 低 xG delta > 0（目标 CI 下界 ≥ 0 或点估计 ≥ +0.12），cutbacks 或 crosses 至少一项显著提升。
- 撤回线：若高 `progChannel` 仍然只涨本方半场传球且 xG/crosses 显著恶化，撤回通道权重改动并保持 `progChannel=0.5` 默认，
  仅保留肋部斜插与底线包抄的机制修正。

## 1B-2. 防线滑块纵深（10–15m 真实纵深差）

- 假设：拉开 `line` 低（0.15）与高（0.85 / 1.0）时，防守阶段 `lineSamples` 平均 `lineDepth`（局部 u）差值达到 ≥10m
  （目标 10–15m，避免过度压上导致被打身后失球暴涨），且 `tactics-experiment` 中 `line`（0.35 vs 0.65）的 `lineDepth` 主指标 `ci95[0] > 0`。
- 撤回线：高防线相比低防线 xGA（对手 xG）恶化 > +0.8 且净胜球显著下降，或 `line` 主指标不显著。

## 1B-3. 强弱胜率差校准

- 现状基线（2026-12-28 前）：`strength-check` 强队胜率 42.6%、平局 33.0%、弱队胜率 24.4%，Q4（能力差 ~6.02）胜率 58.4%，相关系数 0.277。
- 假设：能力差距通过现有机制系数（`passSkill`/`recvSkill` 传球技术权重、传控/接球失误中的属性项、抢断 `tackleSkill`、
  射门 `xgFinishing` 与 `composure`、盘带成功率属性项）放大后可转化为稳定的机会与控球优势，而非直接改赛果。
- 目标区间（`strength-check` 默认 500 场 real）：`strongerWin` 48%–56%，平局 ≤ 32%，Q4（最高四分位能力差组）胜率 ≥ 65%（目标 68%–78%），
  能力相关 `corr` ≥ 0.36；同时 `distribution-check` 的 goals/xG/shots/onTarget/conversion 等全部保持在硬性分布带内。
- 撤回线：若整体均值进球/xG 跌出 `[2.4,3.2]` / `[2.2,3.2]`，或平局/红牌/越位/犯规出带，先回调系数组合，不达标不合并默认值。

## 2. 针对性指令与定位球设置（纯比赛模块）

- 机制定义与验收（功能/机制测试 `match-extras-check.ts`，非零退出断言）：
  - `tightMark`：目标球员无球时被分配专属盯防者的 tick 占比显著高于无指令对照（目标 +25 个百分点以上），且两人距离中位数缩短。
  - `tackleHard`：被点名盯防者对目标的 `duelAttempts` 次数上升、抢断 `pWin` 小幅上升且 `pFoul` 按倍率上升（防过度犯规设封顶）。
  - `showOutside`：防守站位相比普通盯防向球门内侧/靠中路偏移 `w`（放边堵中），被盯目标沿底线方向内切成功率或内切传球比例下降。
  - 定位球：`setSetPieceTaker` 指定合法在场球员后，角球/点球/前场任意球主罚者 100% 为该球员；该球员被换下或罚下后自动回退到属性最佳者且不报错不卡死。
    角球套路 `near/far/spot` 落点均值分别显著偏向对应区域，`short` 走短传而非吊入禁区。
- 战术隔离断言：`setOppositionInstruction` 等不得修改 `s.tactics`（满足 `tactics-experiment` 单字段断言）。

## 3. 半场训话（4 种语气 + 士气/专注动态）

- 语气：`calm`（冷静鼓励）、`demand`（严格要求）、`inspire`（激情鼓舞）、`tactical`（战术提点）。
- 生效窗口：下半场开球后 `clock - 2700 ∈ [0, durationSec)`，`durationSec` 分别为 720 / 600 / 780 / 900 秒（10–15 分钟）。
- 正反两面（预声明）：
  - calm：duelMod +0.024、foulMod ×0.90、passMod +0.018，但 pressMod ×0.96、tackleTryMod ×0.97（压迫略收）。
  - demand：duelMod +0.04、tackleTryMod ×1.16、pressMod ×1.12，但 foulMod ×1.20、passMod -0.011；净胜球 ≤ -2 时反噬（morale 负、focus 0.88、passMod -0.026、foulMod ×1.32）。
  - inspire：duelMod +0.045~0.055、shootMod ×1.15，但 foulMod ×1.26、passMod -0.019、focus 0.94。
  - tactical：passMod +0.034、focus 1.2、foulMod ×0.84，但 duelMod -0.012、tackleTryMod ×0.90、shootMod ×0.90。
- 零 RNG 约束：训话选择与结算不调用 `s.rng`；`watch-store-check`（5 种观赛模式状态 JSON 完全一致）必须通过。
- 机制断言：有效窗口内 `activeTeamTalk` 非空且对应修正生效于 duels/passProb/decide；窗口外恢复中性；`applyTeamTalk` 在中场和宽限期外拒绝修改。

## 4. 角色跑位签名（AM/AP、IF、ST vs TM）与远射占比复核

- 目标：
  - AM/AP（前腰/组织核心）：在 `u ∈ [78, 96]`、`|w-34| ∈ [8, 20]`（肋部口袋）发起斜插，2D 平均目标点落在肋部而非边线或回撤线。
  - IF（内切边锋）：持球/无球时从 `|w-34| > 14` 向肋部/弧顶内侧（目标 `|w-34| ∈ [5, 14]`，`u ∈ [85, 100]`）斜插，区别于 W 的直线套边/下底。
  - ST（抢点中锋） vs TM（支点中锋）：ST 在禁区（`u ≥ 88`）内点/近点/后点包抄跑位频率与平均纵深 `u` 明显高于 TM；TM 更多回撤接应（`drop`/`link`）。
  - 量化签名检验：在 `match-extras-check` 或专项测量中，相同场景下三类角色的平均无球目标 `(u, |w-34|)` 两两欧氏距离 ≥ 6m（或角色专属意图计数显著分化），2D 站位一眼可分。
- 远射占比复核：统计 200+ 场 real/demo 中 `dGoal > 22`（以及 `dGoal > 25`）的射门占比与进球占比。
  - 若远射进球占比显著高于顶级联赛常见区间（现实远射进球约占总进球 12%–18%，远射进球/远射 xG 转化不宜过高），
    优先通过提高 `longShotRange` 外的射门决策门槛（而非粗暴删射门）或微调远射 `conversion`/`precision` 收敛至 ~10%–18% 区间，
    同时保持 `tactics-options-check` 中 `longShots` 滑块方向性检查通过（该检查针对 >17m 射门数而非 >22m 占比）。
