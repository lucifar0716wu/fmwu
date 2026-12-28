# FM 项目工作约定

先读 [DEVELOPMENT.md](DEVELOPMENT.md) 的“后续改进路线”和最近验证记录。

## 基本流程

- 改代码前先查证：读实现、跑现有脚本复现，再下结论；区分“实测”与“推断”。
- 每次改完：`npm run typecheck`、`npm run build`、`npm run verify-match -- quick <tag>`；涉及发布时按六阶段流程执行。
- 提交前检查 `git status`；与 FM 无关的本地目录（如 `zywjy/`、`astra-local-audit-*/`）不提交。
- 改动 `src/`、`scripts/`、`package.json` 或 `public/data/radar.json` 后，`verify-match` 的源码指纹会失效：必须重跑对应阶段并重新生成 `docs/validation/<tag>/REPORT.md`。

## 测量与实验规则

- 批量实验必须使用 `scripts/lib/fixtures.ts` 的平衡夹具（同阵容正反、开球权独立平衡），不要临时手写随机配对。
- 新建比赛一律 `createMatch` 后调用 `startMatch`（漏掉会让比赛停在 `dead`，曾造成死球占比误报）。
- 参数实验：单变量、同种子配对、报告 95% CI、至少两个种子、`real` 与 `demo` 分开；先写清假设、指标、目标区间和撤回线；不达标就撤回，并把负结果记入 `DEVELOPMENT.md` 与 `docs/validation/`。
- 禁止用截断结果、压制球队或限制赛果让 KPI 达标。
- 优先修机制（几何、状态机、概率逻辑），不要用参数掩盖机制 bug。
- 每个 bug 配一个以后能抓住它的检查；检查失败必须非零退出（`process.exitCode=1` 或 `throw`/`assert`），不能只打印 PASS/FAIL。

## 已知限制（截至 2026-12-28）

- 名单：45 名本地球员待核；能力快照仍是 2026-12-17；部分球员能力为估算，缺个人出场/外部评分。
- 边路推进：宽路传球增加尚未稳定带来更多射门/xG；候选衰减方案已否决。
- 统计：传球、反击、传球转移的定义仍需核验；球员评分系数为经验值。
- 5 个检查脚本（`carry-check`、`corner-check`、`dribble-check`、`five-league-check`、`prematch-formation-check`）仍无失败退出信号；修改它们需要重跑验证指纹。

## 提交与部署

- 代码改动推送 `main` 后 GitHub Pages 自动部署；按用户约定同步用 `dist` 重新上传 ship.page，并核对线上 JS 哈希。
- 不要把验证数据和临时目录混进无关提交；`docs/validation/` 的验证产物按发布流程保留。
