# 岁寒三友 · Winter Trio (Komari 移植版)

[![Release](https://img.shields.io/github/v/release/Rem-nm/komari-theme-winter-trio?style=flat-square&color=b5382a)](https://github.com/Rem-nm/komari-theme-winter-trio/releases/latest)
[![License](https://img.shields.io/github/license/Rem-nm/komari-theme-winter-trio?style=flat-square&color=4a6b4e)](LICENSE)
[![Komari](https://img.shields.io/badge/Komari-%E6%8E%A2%E9%92%88%E4%B8%BB%E9%A2%98-3d6478?style=flat-square)](https://github.com/komari-monitor/komari)

[Komari Monitor](https://github.com/komari-monitor/komari) 写意水墨主题，宣纸玄墨双色，竹 · 梅 · 松三境自由切换。

> **移植声明**：本项目基于 **[52Lxcloud/monitor-winter-trio](https://github.com/52Lxcloud/monitor-winter-trio)**（原作者：**凉心**，原为 [monitor-probe/monitor](https://github.com/monitor-probe/monitor) 开发的主题）移植适配至 Komari Monitor，保留原有全部水墨画景引擎与 UI 设计，仅重写了数据适配层、主题配置清单与打包脚本。

![岁寒三友](screenshots/cover.png)

## 岁寒三友

| 形态 | 画景与夜月 | 右侧内容 |
|---|---|---|
| **竹 · 墨竹手卷** | 浓淡墨竹、微风落叶 · 满月 | 留白赏画与竖排题跋 |
| **梅 · 红梅舆图** | 四隅红梅、孤舟渔火 · 钩月 | 全球平铺水墨舆图（点按朱砂印筛选） |
| **松 · 苍松态势** | 中峰孤松、云海仙鹤 · 弦月寒星 | 集群水位弧环、三网晴雨与负荷前沿 |

| 宣纸 | 玄墨 |
|---|---|
| ![墨竹宣纸](screenshots/cover.png) | ![墨竹玄墨](screenshots/scene-bamboo-dark.png) |
| ![红梅宣纸](screenshots/scene-plum.png) | ![红梅玄墨](screenshots/scene-plum-dark.png) |
| ![苍松宣纸](screenshots/scene-pine.png) | ![苍松玄墨](screenshots/scene-pine-dark.png) |

## 安装

- **GitHub 远程导入（推荐）**：在 Komari 后台「设置」→「主题管理」中导入本仓库地址：
  ```text
  https://github.com/Rem-nm/komari-theme-winter-trio
  ```
- **手动上传安装**：从 [Releases](https://github.com/Rem-nm/komari-theme-winter-trio/releases/latest) 下载 `komari-theme-winter-trio.zip`，在 Komari 后台「主题管理」上传并启用。

## Komari 适配特性

- **实时状态与自动降级**：节点基础信息拉取 `/api/nodes`，实时指标优先走 WebSocket `/api/clients`，不支持 WS 时自动降级至 `/api/rpc2`（`common:getNodesLatestStatus`）。
- **国旗与舆图自动识别**：自动将 Komari 的地区 Emoji（如 `🇺🇸`、`🇭🇰`、`🇨🇦`）转换为 ISO 3166-1 alpha-2 代码，完整支持红梅舆图与地区筛选。
- **费用与到期日适配**：自动归一化货币符号（`¥` / `$` / `CA$` 等）与账单天数；自动过滤长期/永久占位到期日（≥ 50 年），避免拉爆剩余价值。
- **延迟与负载图表**：详情页资源曲线对接 `/api/records/load`（支持 `/api/recent/:uuid` 兜底）；三网延迟色块与曲线对接 `/api/records/ping` 与 `/api/task/ping`。
- **后台可视化主题设置**：完整支持 Komari 的 `komari-theme.json` 配置面板（公告、默认配色、默认三境形态、竹影疏密、画卷题跋、主货币、探测点筛选等）。

## 本地开发与打包

```bash
npm ci
npm run build && npm run lint && npm test
npm run pack   # 生成 komari-theme-winter-trio.zip 与 sha256
```

## 开源许可与致谢

- 本项目基于原仓库的 [MIT License](LICENSE) 开源。
- **原作者与原仓库**：凉心 · [52Lxcloud/monitor-winter-trio](https://github.com/52Lxcloud/monitor-winter-trio)
- **原项目参考**：[Ethan2258/monitor-theme-Glyphscape](https://github.com/Ethan2258/monitor-theme-Glyphscape)
- 第三方许可声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
