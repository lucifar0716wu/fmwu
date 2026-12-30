# FC27 基础卡能力基准对照

生成时间：2026-12-30；FC27 数据抓取：2026-12-30T11:37:25Z（futgg FC27 players API，100 页、9,993 张卡）。

## 基准
现役使用 **Rare 基础卡**，传奇/英雄使用 **Base Icon / Base Hero**，统一取卡面 `overall`（0–100）作为“建议新能力”。不再用 16 项属性之和直接当总评。

## 覆盖
- 现役 3,068 人：**2,118 人匹配到 FC27 基础卡**（69.0%），950 人没有 Rare 基础卡，0 人待核对。
- 传奇/英雄 206 人：全部有 FC27 基础卡总评。
- 按来源匹配率：`attr+rating` 1,456/1,626（89.5%）、`attr` 375/516（72.7%）、`fc27` 218/435（50.1%）、`estimated` 21/164（12.8%）、`league-estimate` 48/327（14.7%）。
- 抓取到的 Rare 卡中排除了女足球员（按联赛/俱乐部名称过滤 936 张），保留 7,773 张现役男足基础卡。

没有 Rare 基础卡的现役球员，在“全量对照”中 FC27 总评留空，并列入“未匹配与待核对”工作表；不拿特殊卡或别的来源硬凑。

## 匹配规则
1. 姓名完全一致（去重音、忽略大小写和标点）。
2. 姓名片段是现役姓名的子集（如 `Fermín` ↔ `Fermín López`、`Bartra` ↔ `Marc Bartra`、`Gabriel` ↔ `Gabriel Magalhães`），要求俱乐部吻合。
3. 昵称/前缀（如 `Vini Jr.` ↔ `Vinícius Júnior`、`Savinho` ↔ `Sávio`），要求俱乐部吻合。
4. 俱乐部名做常见缩写归一（Man Utd/Manchester United、Nott'm Forest/Nottingham Forest、PSG/Paris Saint-Germain、OM/Marseille 等）；联赛/位置作为辅助。
5. 同名多卡只接受同俱乐部、同位置，取最高总评；无法确认的不硬配。

## 重点对照（当前 16 项和 → FC27 基础卡总评）
| 球员 | 当前能力 | FC27 基础卡 | 当前角色分(0–20) |
|---|---:|---:|---:|
| Lamine Yamal | 236 | 90 | 18.83 |
| Erling Haaland | 186 | 91 | 14.54 |
| Kylian Mbappé | 218 | 91 | 17.46 |
| Jude Bellingham | 206 | 90 | 15.04 |
| Virgil van Dijk | 165 | 88 | 14.13 |
| Alisson | 177 | 87 | 14.17 |
| Zinedine Zidane | 241 | 94 | 17.63 |
| Pelé | 233 | 95 | 17.58 |
| Edwin van der Sar | 176 | 88 | 16.29 |
| Oliver Kahn | 177 | 91 | 16.75 |

## 文件
- `FC27能力基准对照表.xlsx`：说明、全量对照、重点球员、未匹配与待核对、统计、当前 8 队名单。
- `ability-comparison.json`：全量机器可读数据与统计。
- `fc27-active-base.json`：本次匹配使用的现役 Rare 基础卡原始投影。
- `public/data/player-overalls.json`：游戏内曾使用的总评表（匹配到卡面的用 `overall`，未匹配的用位置拟合估算并标 `estimate`）；**现在只保留作研究数据，不再用于 UI 显示/排序**。
- `scripts/build-player-overalls.ts`、`scripts/apply-player-overalls.ts`：生成并合入总评数据；`npm run build-overalls`。
- 本次没有修改 `public/data/radar.json`、`fc27-legends.json` 或数据库选人数据。

## 游戏显示口径已撤回
- 用户明确要求：FC 总评不能直接拿来当游戏主能力，真正要调整的是引擎使用的那 16 项小属性。因此 8 队联赛的“总评”显示已撤回，球员列表、我的阵容、阵型页、球员详情重新显示原来的 16 项属性之和“能力值”。
- 选秀分组、A1 首发/战术、比赛引擎的 16 项属性、默认参数和比赛行为都没有改动。
- `player-overalls.json`、market-values 里的 overall 字段仅保留作后续“FC 卡面 → 16 项属性”研究的对照数据；UI 不再读取。
- 下一步需要把 FC 卡面的 6 项数据（或门将 6 项）映射/推导到 16 项引擎属性，而不是只改一个总评；完整方案见 `docs/validation/fc27-16attr-plan/README.md`。

## 结论
- 用 FC27 基础卡总评作基准后，哈兰德/姆巴佩回到 91，范德萨 88，亚马尔 90，齐达内 94，贝利 95，和用户直觉一致。
- 旧的 16 项属性之和仍保留在表里作对照；它现在更适合被理解为“16 项属性总和”，不是总评。
- 要把这个基准落到比赛引擎，需要另做一步：把 FC 卡面映射回 16 项属性（或重建选秀分组/梯队），并跑比赛分布回归。当前只回退了总评显示，不改比赛。
