# 头像扩充验收报告

项目 1d6586614a2b88edbca60afe8a0f7dc519c2afbea07e603feb3779a46326e427，引擎 f63f176d71f1b3d520a15c032b5aed1580eb6f2c74d9b6f3bf0ac819bd248c5f，名单 400599bb93a4。比赛引擎逻辑与现役 96 队数据未改动。

## 结果
- 通过本机代理抓取 Transfermarkt 五大联赛 96 队完整阵容页，得到 **2,237 名**球员的头像链接与身价（`docs/validation/transfermarkt-clubs-raw.json`）。
- 按规范化姓名匹配本地 3,303 人名单，新增 1,754 个头像匹配、1,738 个 Transfermarkt 实测身价；现 **2,472 / 3,303 人有头像**（235 传奇/英雄 + 2,237 现役），2,222 人身价来自 Transfermarkt，其余 1,081 人按公式生成。
- 新增 1,826 张头像下载（0 失败），全部转为 160×160 WebP；图集升级为 `v3`（12×12 网格、18 张图集、4,706 个索引键、8.2 MB），ZIP 二进制上传避免转码损坏。
- 浏览器视觉实测 `portrait-visual-check`：Bruno Guimarães 头像元素截图正确显示人脸（[portrait-element.png](../20261230-drag/portrait-element.png)），图集解码通过。
- 剩余 831 人（主要是联赛补录/未匹配 Transfermarkt 的现役球员）显示姓名首字占位。

## 验收
- quick **56 项全绿**（[quick-run.json](quick-run.json)）。
- 线上 ship.page：`https://peat-brow-xdxz2.ship.place/`，JS `assets/index-D1A7W7mH.js` 与 `sheet-v3-2.webp`、`index-v3.json` 均与本地 `dist` 字节一致。
