# 8 队联赛、头像、身价、回放与拖拽验收报告

项目 762ae4a8bc5736db90e6f24b58a64cba874d08a0fb942037989c78adb41a0e0d，引擎 8beec4209cfb3182728495387ea169e045aac5210b4fae60bb87a8ca2929365f，名单 400599bb93a4。现役 96 队、比赛引擎逻辑与分布未改动。

## 本次交付
- **本地 SQLite 8 队联赛服务**：`data/league8.db` + `scripts/league8-server.ts`，8 账号登录/改密、改队名/简称、€500M 预算内选人（唯一归属）、阵型设置、积分榜与导入导出；公网可配 `LEAGUE8_TOKEN` 保护写接口。
- **头像**：718 名有头像球员（235 传奇/英雄 + 483 Transfermarkt 匹配现役）打包为 8 张 WebP 图集（`sheet-v2-*.webp`）+ `index-v2.json`，索引同时按 `RadarProfile.id` 与 `tm:<id>` 命中；部署脚本改为 ZIP 上传，避免 WebP 二进制被 UTF-8 转码损坏。浏览器实测 Bruno Guimarães 头像元素截图已正确显示人脸。
- **身价与 Excel**：3,303 人身价表（`public/data/market-values.json`），484 人 Transfermarkt 实测、其余公式生成；Excel `docs/validation/FC27-球员能力总表.xlsx` 3,303 行 × 33 列。
- **赛后回放**：终场面板提供本场录制的进球/关键镜头回放列表；即时结果快进也逐帧录制。
- **5×5 拖拽**：`src/ui/FormationPitch.tsx` 增加 Pointer Events 拖拽（鼠标与触屏），负责区域模式下拖到 5×5 格子设置区域，换人/换位模式下拖到另一名首发换位；原有点击操作保留。

## 验收
| 阶段 | 项数 | 结果 |
| --- | ---: | --- |
| quick | 56 | [全部通过](quick-run.json) |

新增非零退出检查：`league8-api-check`、`drag-zone-check`。浏览器实测：`zone-ui-check`（点击换位/点格子/真实指针拖到 5-1 格子通过）、`portrait-visual-check`（头像元素截图与图集解码通过）、`league8-ui-check`、`match-replay-ui-check`、`portrait-ui-check`。

线上 ship.page：`https://lucky-quality-165vh.ship.place/`，JS `assets/index-vPMapqx5.js`、图集 `sheet-v2-2.webp`、索引 `index-v2.json` 均与本地 `dist` 字节一致。
