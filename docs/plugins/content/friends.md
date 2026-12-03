# 朋友圈功能退役记录

主题自 2026-09-23 起停止适配独立 `plugin-friends`。3.x 的对应功能是 PluginLinks 提供的友链动态，路径为 `/links?view=friends`。旧菜单或正文仍指向 `/friends` 时，可将地址改为该路径，并按友链指南启用公开动态。[友链页面](./links.md#页面路由)

## 2026-09-23 退役记录

| 项目         | 当时状态                                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------------- |
| 本地安装     | 当时 Console 清单中不存在；9 月 22 日快照为 `1.4.6 / DISABLED`，本轮未执行卸载                                 |
| 官方稳定版   | [1.4.6](https://www.halo.run/store/apps/app-yISsV/releases/app-release-nc8mxddx)，2026-05-22；最低 Halo 2.22.0 |
| 主题计划支持 | 不适用；从当前契约矩阵移除                                                                                     |
| 替代功能     | `PluginLinks 2.3.0` 的 `/links?view=friends`；当时本地 Halo Pro 2.26.1                                         |
| 独立路由     | `/friends` 不再由主题提供模板；旧菜单项在主题中改指向 Links                                                    |

当时记录的首页栏目顺序仍留有 `friends` 值，主题会过滤该项。退役工作保留了原有配置数据。Friends 首页 Tab、Finder、单页模板和设置组已从当前主题代码移除。退役批次保留了站点菜单数据及插件状态。

旧版 `plugin-friends 1.4.6 + PluginLinks 2.0.0` 的运行结果和后来启用失败的类加载日志，仍保留在[主运行审计](../../system/adaptation/main-halo-runtime-audit.md)与[补充验收](../../system/adaptation/plugin-runtime-followup.md)中，可按对应版本查阅历史结果。
