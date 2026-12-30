# 8 队联赛本地 SQLite 服务验收报告

项目指纹见 [quick-run.json](quick-run.json)。本次把 8 队联赛从静态 JSON 升级为本地 SQLite 数据库 + 本地 HTTP 服务，支持 8 人各自登录改密、改队名、预算内自由签约与阵型战术设置。现役 96 队、比赛引擎与回放机制未改动。

## 实现
- `scripts/league8-db.ts`：Node 内置 `node:sqlite`（无需额外安装）建立 `data/league8.db`（已加入 `.gitignore`），表 `accounts/teams/picks/fixtures/transfers`；口令只存 `SHA-256(salt:口令)` 哈希，默认每队预算 €500M。
- `scripts/league8-server.ts`：同时托管 `dist` 静态文件与 `/api/*`。接口：`/api/config`、`/api/state`、`/api/login`、`/api/password`、`/api/team`、`/api/pick`、`/api/tactics`。服务端校验登录会话、预算上限、球员全联赛唯一归属、阵型合法性。公网部署时设置 `LEAGUE8_TOKEN`，写操作需 `X-Admin-Token`（登录本身仍按账号口令）。
- `src/ui/League8Page.tsx`：增加登录、改口令、改队名/简称、球员池搜索/位置筛选、签约/移出、阵型/无球阵型、积分榜；预算与已归属实时显示。

## 验收
- quick **55 项**全绿（新增 `league8-api-check` 非零退出端到端检查：错口令拒绝、未登录拒写、改密、改队名、预算内签约、唯一归属、超预算拒绝、阵型合法性、SQLite 哈希持久化）。
- 浏览器实测 `league8-ui-check`：登录 → 改队名 → 选球员 → 刷新持久化通过，控制台错误 0，截图 `league8-ui.png`。
- 本地服务已启动：`http://127.0.0.1:4173`（PID 见运行时日志 `data/league8-server.log`）。
