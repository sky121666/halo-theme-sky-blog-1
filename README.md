# Sky Blog Theme

Halo `2.28.0+` 博客主题（按 Halo Pro `2.28.1` 核对）。Swup 4 局部切页、35 套 daisyUI 明暗配色、适配主流内容/收藏插件与 Halo 商城版。

[![Halo](https://img.shields.io/badge/Halo-2.28.0+-blue)](https://halo.run)
[![License](https://img.shields.io/badge/License-GPL--3.0-green)](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/LICENSE)

[在线演示](https://5ee.net) · [Halo 应用市场](https://www.halo.run/store/apps/app-squauk4h) · [Releases](https://github.com/sky121666/halo-theme-sky-blog-1/releases) · [文档](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/README.md) · [在线手册](https://5ee.net/docs/halo-theme-sky-blog-1/jianjie)

![Sky Blog Theme 3.x 首页](https://raw.githubusercontent.com/sky121666/halo-theme-sky-blog-1/main/docs/assets/showcase/v3.0.2/home-banner.webp)

| 友链目录 | 豆瓣展馆 |
| --- | --- |
| ![友链目录](https://raw.githubusercontent.com/sky121666/halo-theme-sky-blog-1/main/docs/assets/showcase/v3.0.2/links-desktop.webp) | ![豆瓣展馆](https://raw.githubusercontent.com/sky121666/halo-theme-sky-blog-1/main/docs/assets/showcase/v3.0.2/douban-exhibit.webp) |

[v3.0.11 更新说明](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/releases/v3.0.11.md) · [完整截图](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/releases/v3.0.2-gallery.md) · [3.x 架构说明](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/releases/v3.0.2-details.md)

## 安装

| 依赖 | 最低版本 | 说明 |
| --- | --- | --- |
| Halo | `2.28.0+` | 已按 Halo Pro `2.28.1` 核对 |
| Halo 商城版 | `2.28.0+` | 仅商城页面需要，普通版不受影响 |

1. 在「外观 → 主题」从应用市场安装，或上传 [Releases](https://github.com/sky121666/halo-theme-sky-blog-1/releases) 中的 ZIP。
2. 在「视觉系统」配置配色、壁纸、字体与光晕。
3. 在「公共组件」与「页面 → 首页」配置导航、列表样式、侧栏与模块顺序。

> 从 **2.x** 升级含破坏性变更：先备份，再重置重配或使用迁移脚本 / AI 提示词。[升级指南](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/releases/upgrade-to-3.md) · [v2.2.41](https://github.com/sky121666/halo-theme-sky-blog-1/releases/tag/v2.2.41)

## 核心特性

| 模块 | 核心能力 |
| --- | --- |
| Halo 2.28 适配 | 注册协议（`agreementPages`）、独立深色 Logo（`site.darkLogo`）、Passkey 2.0 满宽入口与降级、Console 2.28 设置数组兼容 |
| 全站图片懒加载 | 文章、单页、Docsme、关于页、商品详情、瞬间（全位置）与维护页 SSR + Swup 原生懒加载；文章 / 文档 / 单页首图保持立即加载 |
| 首页与天气微世界 | 模块按需开关与拖拽排序；4 套列表与导航规则；单画布懒加载 V5 天气微世界与离线天文推演 |
| 视觉与配色 | 35 套 daisyUI 明暗主题 WCAG AA 对比度校准、全站/分页面壁纸、统一光晕与按需异步字体 |
| 公共组件与切页 | 顶部导航、侧边栏、悬浮 Dock、分享与页脚支持按页面类型覆盖；桌面侧边栏双向粘滞滚动；Swup 4 按页分包 |
| 阅读与文档 | 通栏封面、自适应表格与折行排版；Docsme 独立按钮折叠文档树与目录页；分屏/居中认证页 |

## 插件与扩展

[插件文档](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/plugins/README.md) · [适配矩阵](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/system/adaptation/plugin-adaptation.md)

| 模块 | 能力 | 文档 |
| --- | --- | --- |
| 商城 | 目录、详情、购物车/结算/订单外壳、悬停多图画廊、首页 Bento 橱窗与侧栏小卡 | [商城](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/plugins/integration/shop.md) |
| 友情链接 | 五套目录布局、分组、RSS 动态与访客申请 | [友链](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/plugins/content/links.md) |
| 内容插件 | 瞬间发布、GLightbox 瀑布流图库、Docsme 文档树与目录 | [内容](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/plugins/content/README.md) |
| 收藏插件 | 豆瓣展馆、双面 3D 装备卡、追番海报、Steam 热力图 | [收藏](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/plugins/collections/README.md) |
| 网抑云 | `/music` 独立页、悬浮黑胶、歌词胶囊、侧栏播放控制 | [网抑云](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/plugins/integration/ncm.md) |
| 在线统计 | 三套访客卡片、在线会话与热门页面 | [在线统计](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/theme/enhancements/online-stats.md) |
| 正文与集成 | 搜索、评论 `3.6.0`、Shiki、KaTeX `3.0.0`、联系表单 `2.1.2`、AI 摘要、受限阅读 | [总览](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/plugins/integration/overview.md) |

## 开发

环境：Node.js `>=24.18.0 <25`、pnpm `12.25.1`。技术栈：Thymeleaf · Alpine.js · Swup 4 · Tailwind CSS 4 · daisyUI 5 · Vite 8。

```bash
pnpm install --frozen-lockfile
pnpm dev          # 监听构建前台资源
pnpm lint         # ESLint (--max-warnings 0)
pnpm build-only   # 类型、属性测试与前后台构建
pnpm build        # 完整构建并打包 dist/*.zip
```

PR 前必跑：`pnpm lint`、`pnpm format:check`、`pnpm build-only`；提交遵循 Conventional Commits。[开发与发版](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/system/development/dev.md) · [Issues](https://github.com/sky121666/halo-theme-sky-blog-1/issues)

## 交流

| 企业微信（备注进群） | QQ 群 |
| --- | --- |
| <img alt="企业微信" width="180" src="https://api.minio.yyds.pink/kunkunyu/files/2025/02/%E5%BE%AE%E4%BF%A1%E5%9B%BE%E7%89%87_20250212142105-pbceif.jpg" /> | <img alt="QQ 群" width="180" src="https://api.minio.yyds.pink/kunkunyu/files/2025/05/qq-708998089-iqowsh.webp" /> |

[GPL-3.0](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/LICENSE)
