# 高防线打身后代价与强弱机会质量差：预注册实验方案（2026-12-29）

本文档在改动默认参数与正式验收前写定。全部实验使用 `scripts/lib/fixtures.ts` 平衡夹具（同阵容正反、开球权独立平衡）、单变量、同种子配对、`pairedEstimate` 95% CI、种子 2026 与 8675309、`real` 与 `demo` 分开报告。禁止截断结果、压制球队或限制赛果；不达标按撤回线处理并记入 `DEVELOPMENT.md`。

## 2. 高防线打身后代价

- **现状（2026-12-28 `line-ab.json`）**：`line 0.85 vs 0.15` 防守态后卫平均 `u` 为 33.89 vs 22.01m（纵深差 11.88m，达标），但对手总 xG **−1.424 [−1.604, −1.245]**、射门 −14.81、越位 +6.75。高防线反而更安全，未呈现真实足球的被打身后代价。
- **根因假设**：`movement.ts:446-452` 把防线本体前移，同时 `offsideLineU`（`actions.ts:14`）随最靠后防守人前移抬高，只产生越位收益；没有给对手传球者提供「利用防线身后纵深」的直塞/长传通道与接球人跑位，也没有给前压防线回追速度代价。
- **机制改动（单变量 `highLineThroughK`）**：仅当防守方 `line > 0.5` 且球在进攻方前场/中场时，进攻方进球方向存在真实纵深通道：
  1. `bestPass` 对能落到防线身后（接球人 `mu` 超过倒数第二名防守人且身处前场）的向前穿透传球给予随 `lineSpan` 递增的权重；
  2. 接球人若能切入该通道，产生更高的单刀/射门 xG 机会，而不是被越位自动吹掉；
  3. 高防线回追距离变长，不额外人为压低防守能力。
- **主指标（配对 128 对/种子，real/demo × 两种子）**：`line 0.85 vs 0.15` 时对手 xG（`opponentXg`）、对手射门、对手大机会（dGoal<12 射门或 xG≥0.20）、越位、本方 xG、净 xG、总进球、分布带。
- **目标区间**：高防线对手 xG 相比低防线不再显著为负（点估计 ≥ −0.20，或 CI 下界 ≥ −0.45），且对手大机会或直塞推进指标显著增加；`lineDepth` 仍 ≥10m；`tactics-experiment moderate` 的 `line→lineDepth` 主方向仍为正。
- **撤回线**：若对手 xG 恶化 > +0.8 且净胜球显著下降（`PLAN 1B-2` 原撤回线），或 `offside-check` / `distribution-check` / `tactics-options-check` 任一失败，撤回并保留现状。

## 3. 强弱机会质量差（不抬高均值）

- **现状（2026-12-28 `strength.json`，500 场 real，seed 2026）**：strongerWin 46.0%、平局 32.0%、Q4 61.6%、corr 0.323；目标 48–56%、平局 ≤32%、Q4 ≥65%、corr ≥0.36。`skillGain=2.2` 独立扫描时达标（49.4% / 52.6%，Q4 69.6% / 73.6%），但为把 demo 拉回 `distribution-check` 硬带把 `shootThresh` 从 0.144 收到 0.16，抵消了强弱差。
- **根因假设**：`skillGain` 是全局放大器，同时抬高低能力队射门与总进球，逼迫全局 `shootThresh` 收紧。应改为**相对能力差**驱动的机会质量分化：强队球员相对对位球员的能力优势转化为更高的传球穿透、接球摆脱、对抗胜率与终结质量，弱队反之；对称中心为 0，使全场均值几乎不动而方差扩大。
- **机制改动（单变量 `matchupGain`）**：在 `passProb`、`takeBall`（接球控制）、`duels`（对抗胜率）与 `resolve.shoot`（终结质量）中，将「本方球员能力 − 最近对位防守/进攻球员能力」的差值按 `matchupGain` 放大，按能力高低符号对称作用，不读取比分、不改赛果。
- **主指标（500 场 real，种子 2026 与 8675309）**：`strongerWin`、平局、`Q4 strongerWin`、`strengthGapGoalDiffCorrelation`；同时 `distribution-check` 六组 500 场 goals/xG/shots/onTarget/conversion/越位/犯规/角球全在带内。
- **目标区间**：两独立种子均 strongerWin ≥48% 且 ≤56%、平局 ≤32%、Q4 ≥65%、corr ≥0.36，且 `distribution-check` 全绿。
- **撤回线**：若分布带任一越界，或两独立种子仅一种子达标（不重复），撤回该机制并记录负结果。

## 验收门禁

- 新增非零退出回归检查，覆盖两项机制的正向与反向场景（高防线纵深通道存在/不存在、强弱对位能力差放大方向）。
- 每次改 `src/`、`scripts/`、`package.json` 后重跑 `typecheck`、`build`、`verify-match -- quick <tag>`；发布用单一新 tag 按 quick→batch→experiments→samples→watch→browser 六阶段独立执行，生成 `REPORT.md`。
