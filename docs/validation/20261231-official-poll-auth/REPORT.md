# 2026-12-31 官方直播/房间卡在首帧修复

## 根因
生产环境设置了 `LEAGUE8_TOKEN`，服务端对所有已登录 API 统一要求 `X-Admin-Token`。
客户端只有初始请求 `api()` 带了这个头；官方模式后续的：

- `GET /api/room/frames`
- `GET /api/fixture/frames`
- `POST /api/room/action`
- `POST /api/fixture/action`

没有带 `X-Admin-Token`，生产环境返回 401，官方帧轮询停止，画面停在首帧。临时调试服务器未设置 `LEAGUE8_TOKEN`，所以之前测试全部正常，掩盖了问题。

## 修复
- `src/game/store.ts` 的 `officialHeaders()` 同时带上：
  - `Authorization: Bearer <session>`
  - `X-Admin-Token: <localStorage fm-league8-admin>`
- 官方直播/房间轮询和动作发送统一使用该头。

## 验证
- 线上复现：A2 建房、A3 加入，修复前 `00:06 → 00:06`，帧停止。
- 线上复现：修复后 `00:05 → 01:21`，帧正常推进，房间官方模式恢复。
- 生产服务端没有重启，只更新了静态 JS；线上 JS `assets/index-CARgr-tV.js`。
- 同时修正联赛官方直播/录像动作同步在生产环境缺少管理员头的同一问题。
