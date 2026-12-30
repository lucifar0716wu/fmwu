# 8 队联赛与 8 账号自建队方案（2026-12-30）

## 需求确认
- 不做房间对战；改为固定 **8 支球队的联赛**。
- 提供 **8 个账号**，每个账号对应 1 支球队，成员自己登录后建队、改阵型、改首发、改战术。
- 本地优先：先做可离线运行的单机版 + 导入/导出，账号以口令/本地身份区分，不接云端。
- 球员照片显示在属性页；现役按 Transfermarkt 身价，传奇/英雄按公式生成身价。
- 后续接每日定时比赛与交易预算。

## 已实测数据
- Transfermarkt 五大联赛公开身价页匿名可抓前 100 名/联赛，共 500 人（`docs/validation/transfermarkt-raw.json`），含姓名、年龄、俱乐部、身价（欧元）、头像链接。
- FC27 传奇/英雄 235 人头像全部下载成功（`public/data/portraits/legends`，235/235，0 失败）。
- 现役头像 `img.a.transfermarkt.technology` 直连可下载（进行中，322+）。

## 架构
### 数据与身份
- `public/data/league8.json` 保存 8 队联赛状态：
  - `schemaVersion`, `season`, `poolVersion`, `accounts[8]`, `teams[8]`, `fixtures`, `standings`, `transfers`, `updatedAt`
  - 每账号：`id` (`A1..A8`), `name`, `passcodeHash`（本地 SHA-256 + 盐，不存明文）, `teamId`
  - 每球队：`id`, `name`, `short`, `color`, `ownerAccountId`, `budget`, `playerIds[]`, `formation`, `formationOff`, `lineup`, `subs`, `tactics`
- 球员池：现役官方名单 + 5 大联赛补录 + 传奇/英雄 235 人；每人唯一归属一支球队或待选池。
- 球员身价：现役优先 Transfermarkt 实测欧元值；未覆盖者与传奇/英雄按公开公式生成，标注 `source: 'tm' | 'formula'`。

### 单机流程
1. 首次启动：8 个账号预置（账号名/口令由管理员设定或生成并交付），8 支球队空名单。
2. 成员选择账号 → 输入口令 → 进入自己的球队页。
3. 建队阶段：从待选池按预算选人（或蛇形轮选）；每人全联赛唯一归属。
4. 选完阶段：各自设置阵型、无球阵型、首发 11 人、替补 7 人、战术参数。
5. 管理员（本地导出/导入）汇总 8 份状态 → `league8.json` → 运行赛程脚本与积分榜。
6. 交易：后续增加，按预算与身价原子校验。

### 验证
- `scripts/league8-check.ts`（非零退出）：8 账号/8 球队一一对应、口令哈希无明文、球员全局唯一归属、预算非负、阵型/首发合法、导入导出一致、赛程无重复。
- `verify-match -- quick` 纳入。
