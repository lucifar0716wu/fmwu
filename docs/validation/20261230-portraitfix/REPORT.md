# 头像裁切修复验收报告

项目 ed385f04fb6bd43d1d97f6bd7d4b7897b64bc7d89fd4619b7931a1f6e2c2c3c4，引擎 5a84d70f6d92cb2bfb941686656625fa77e56ff5743ad9cb9d9a644ed7aef13d，名单 400599bb93a4。

## 修复
`src/data/market.ts` 的 `atlasBackground` 原先以 1920px 原尺寸铺背景，54×54 头像框只显示每格左上角约 1/3（用户反馈「只有脸的一角」）。改为 CSS 百分比精灵定位：背景尺寸 `cols*100% × rows*100%`，位置 `col/(cols-1)*100%` 与 `row/(rows-1)*100%`，使每个 160×160 格完整缩放进 54×54 框。

`scripts/league8-check.ts` 增加百分比定位断言，防止回退。

## 实测
浏览器 `portrait-visual-check` 截图 [portrait-element.png](../20261230-drag/portrait-element.png) 显示完整人脸；`quick` **57 项全绿**（[quick-run.json](quick-run.json)）；线上 ship.page `https://glowing-verdict-lq1ky.ship.place/`，JS `assets/index-Bqkieshn.js` 与图集字节一致。
