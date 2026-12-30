# FM 项目工作约定

先读 [DEVELOPMENT.md](DEVELOPMENT.md) 的“后续改进路线”和最近验证记录。

## 基本流程

- 改代码前先查证：读实现、跑现有脚本复现，再下结论；区分“实测”与“推断”。
- 每次改完：`npm run typecheck`、`npm run build`、`npm run verify-match -- quick <tag>`；涉及发布时按六阶段流程执行。
- 提交前检查 `git status`；与 FM 无关的本地目录（如 `zywjy/`、`astra-local-audit-*/`）不提交。
- 改动 `src/`、`scripts/`、`package.json` 或 `public/data/radar.json` 后，`verify-match` 的源码指纹会失效：必须重跑对应阶段并重新生成 `docs/validation/<tag>/REPORT.md`。
- 每次代码改动完成后：commit 并推送 GitHub `main`，同步重新部署到 ship.page 并核对线上 JS 资源哈希；GitHub Pages 发布门禁包含 `verify-match -- quick`（当前 58 项）。

## 测量与实验规则

- 批量实验必须使用 `scripts/lib/fixtures.ts` 的平衡夹具（同阵容正反、开球权独立平衡），不要临时手写随机配对。
- 新建比赛一律 `createMatch` 后调用 `startMatch`（漏掉会让比赛停在 `dead`，曾造成死球占比误报）。
- 参数实验：单变量、同种子配对、报告 95% CI（统一使用 `scripts/lib/stats.ts` 的 `pairedEstimate`）、至少两个种子、`real` 与 `demo` 分开；先写清假设、指标、目标区间和撤回线；不达标就撤回，并把负结果记入 `DEVELOPMENT.md` 与 `docs/validation/`。
- 禁止用截断结果、压制球队或限制赛果让 KPI 达标。
- 优先修机制（几何、状态机、概率逻辑），不要用参数掩盖机制 bug。
- 每个 bug 配一个以后能抓住它的检查；检查失败必须非零退出（`process.exitCode=1` 或 `throw`/`assert`），不能只打印 PASS/FAIL。

## 统计口径速查（2026-12-28 核定）

- `passes`/`passesOk`/`passMetres`/`widePasses`/`switches`/`cutbacks` **不含界外球**；`switches` 要求起止点分处中轴两侧、各距中轴 ≥17m 且横向位移 ≥34m。
- `crosses` 为运动战/开放局面传中（不含角球与任意球吊传）；`counters` 为中后场（u<60m）夺回后 8 秒内推进至前场（u≥70m 且净推进 ≥20m）的次数，与战术反击窗口 `counterWindows` 不同。
- 球员评分系数为工程经验标定值（非外部数据拟合），详见 `src/engine/ratings.ts` 顶部注释。

## 已知限制（截至 2026-12-28）

- 名单：能力快照 `2026-12-17T06:38:51Z`；45 名本地球员未匹配官方名单而标为“名单待核”（部分是同名/译名差异，不能强配）；327 名 `league-estimate` 补录球员按同位置样本中位数估算能力，只作候补储备，不自动进入首发/替补。UI 与 `roster-pool-check` 已做标注和隔离。离线无法核实转会归属与补录个人真实能力，不编造 `apps`/`rating`。
- 边路推进：双独立种子平衡实验确认宽路传球增加（+36~39 次/场）但主要来自本方半场分边，传中、射门、xG 无改善甚至显著下降。末段衰减参数补丁已否决；默认 `progChannel=0.5` 保持不变。详见 `DEVELOPMENT.md` 与 `docs/validation/wide-channel-{real,demo}-64.json`。
- 并行脚本注意：`parallel.ts` 子进程按 `argv` 重跑脚本顶部代码；同一脚本内若需多组 `parallel`，应合并为一次 `parallel` 并在索引中编码分组/种子，切勿顺序调用两次依赖外层局部变量的 `parallel`。

## 提交与部署

- 代码改动推送 `main` 后 GitHub Pages 自动部署；按用户约定同步用 `dist` 重新上传 ship.page，并核对线上 JS 哈希。
- 不要把验证数据和临时目录混进无关提交；`docs/validation/` 的验证产物按发布流程保留。

## 2026-12-28 增补：纯比赛模块与 quick 门禁

- `verify-match -- quick` 现为 **58 项**（新增 `six-yard-check`、`match-extras-check`、`matchup-check`、`legends-check`、`league8-check`、`match-replay-check`、`league8-api-check`、`drag-zone-check`、`unified-zone-check`、`watch-camera-check`），新增脚本须同步注册 npm script。
- 针对性指令与定位球设置只改比赛态，不触碰 `s.tactics` 或转会/联赛数据；半场训话零 RNG，生效窗口为下半场 `clock-2700 ∈ [0,durationSec)`。
- 观赛回放样本由 `verify-match -- samples` 生成（`probe-browser-injury` 固定种子 15400），`watch`/`browser` 阶段须传入 `FM_WATCH_CASES`、`FM_AERIAL_CASES`、`FM_INJURY_CASES`。
