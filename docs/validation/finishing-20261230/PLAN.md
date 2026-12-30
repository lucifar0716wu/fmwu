# 门前选择与横传倾向：单变量预注册实验方案（2026-12-30）

## 观察与假设
用户反馈「门前不射门、依然横传」。当前引擎已有 `urgentShotFloor=0.72`（小禁区且 xG≥0.16 时起脚概率下限）和 `finishChoice`（`src/engine/actions.ts:356-384`）的横传/回做倾向；但 `finishChoice` 在近距离（dGoal<11）时 `closeSquare=0.68` 仍会压低射门意愿，且 `bestPass` 的 `cutback`（+0.39）与 `crossBoost`（+0.15）偏向横向/倒三角传球。

**候选机制（单变量一次只改一个）**：
- V1 `finishChoice` 近距离系数 `closeSquare` 从 0.68 降到 0.45（更敢在门前直接起脚）
- V2 `bestPass` 的 `cutback` 加分从 0.39 降到 0.25（减少门前横传/倒三角）
- V3 结合 V1+V2（双变量，仅当 V1/V2 各自有正向且无副作用时再考虑）

## 指标与目标带
每变量使用 `scripts/lib/fixtures.ts` 平衡夹具，2 个独立种子（2026、8675309），`real` 与 `demo` 分开，每组 200 场配对，95% CI 用 `pairedEstimate`。
- **核心指标**：近距离射门（open dGoal<11）次数提升、xG 提升、进球提升；横传/倒三角占比下降。
- **硬约束**：`distribution-check` 全部 8 项硬带不变（goals 2.4–3.2、shots 22–30、onTarget 7–11、corners 8–13、fouls 18–30、offsides 2–6、xG 2.2–3.2、conversion 8%–14%），且 `strength-check` 强弱机会质量差目标带不退化。
- **撤回线**：任一核心指标 95% CI 跨 0 或负向，或任一硬约束出带，即撤回该变量，不写入默认参数。

## 实现口径
新参数放入 `Params`（如 `closeSquareK`、`cutbackBoost`），默认取当前值（0.68 / 0.39），实验脚本用 `s.p` 覆盖单变量，不改 `DEFAULT_PARAMS`，确保负结果可撤回且不影响既有验收。
