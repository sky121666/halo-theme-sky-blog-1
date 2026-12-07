# Sky Blog Theme

用于 Halo 的博客主题，支持自定义首页、文章列表和全站外观，并可通过插件展示图库、友链、文档和收藏。

[![Halo](https://img.shields.io/badge/Halo-2.27.0+-blue)](https://halo.run)
[![License](https://img.shields.io/badge/License-GPL--3.0-green)](LICENSE)

[在线演示](https://5ee.net) · [Halo 应用市场](https://www.halo.run/store/apps/app-squauk4h) · [GitHub Releases](https://github.com/sky121666/halo-theme-sky-blog-1/releases) · [3.x 文档](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/README.md)

## 从 2.2.x 升级

**3.x 包含多项破坏性变更。** 建议先备份站点和旧主题设置，升级后重置 Sky Blog Theme 的主题设置并重新配置。首页、分类和标签的旧列表与导航样式需要重新设置。保留较多定制时，可选择性迁移，也可使用指南里的提示词交给 AI 执行。 [升级与迁移](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/releases/upgrade-to-3.md)

[最新发布](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/releases/v3.0.5.md) · [3.x 重构详情](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/releases/v3.0.2-details.md) · [2.x 最后一个正式版](https://github.com/sky121666/halo-theme-sky-blog-1/releases/tag/v2.2.41)

## 安装与配置

主题要求 **Halo 2.27.0 或更高版本**。

商城页面（`/shop/products`、`/shop/products/{handle}` 等）需要 **Halo 商城版 2.27 及以上**；普通 Halo 版本不启用商城时不受影响。

1. 在 Halo Console 打开「外观 → 主题 → 主题管理」，从应用市场安装 **Sky Blog Theme**，或者上传从 GitHub Releases 下载的主题 ZIP。
2. 选择已安装的主题并启用，在「视觉系统」配置浅色、深色、壁纸和光晕。
3. 在「公共组件」设置菜单、文章列表、侧边栏和悬浮栏，在「页面 → 首页」配置横幅与模块。 [3.x 配置文档](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/README.md) · [在线手册](https://5ee.net/docs/halo-theme-sky-blog-1/jianjie)

## 界面预览

![Sky Blog Theme 3.x 首页横幅与顶部导航](https://raw.githubusercontent.com/sky121666/halo-theme-sky-blog-1/main/docs/assets/showcase/v3.0.2/home-banner.webp)

| 友链目录                                                                                                                                       | 豆瓣展馆                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![友链目录的分组与搜索](https://raw.githubusercontent.com/sky121666/halo-theme-sky-blog-1/main/docs/assets/showcase/v3.0.2/links-desktop.webp) | ![豆瓣展馆的筛选与作品海报](https://raw.githubusercontent.com/sky121666/halo-theme-sky-blog-1/main/docs/assets/showcase/v3.0.2/douban-exhibit.webp) |

[查看完整截图](https://github.com/sky121666/halo-theme-sky-blog-1/blob/main/docs/releases/v3.0.2-gallery.md)

## 主要功能

- **首页与文章列表**支持按需启用和排序首页模块。首页、分类和标签共用四种文章列表样式、页内导航和替代封面规则。
- **全站外观**可分别设置浅色与深色配色，配置全站壁纸和组件光晕。文章、友链和豆瓣可单独设置背景，首页横幅支持波浪或柔焦过渡。
- **公共组件**支持全站默认和页面类型规则。侧边栏可排列小工具，悬浮栏可显示目录、分享、评论及当前页面的其他快捷操作。
- **阅读与导航**支持文章目录、独立页面通栏封面、按年月归档和作者页。站内切页基于 Swup 4，按页加载所需资源。
- **登录外观**可选系统默认、分屏布局或居中卡片。分屏布局可使用动态插画。

## 可选插件

按站点需要安装并启用对应插件。插件的设置和兼容范围见 [插件文档](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/plugins/README.md) 与 [适配矩阵](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/system/adaptation/plugin-adaptation.md)。

| 功能                    | 主题提供的界面与配置                                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 友情链接                | 五种目录布局、分组、站点资料、RSS 动态筛选与访客申请。 [友链指南](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/plugins/content/links.md)                            |
| 瞬间、图库、文档        | 瞬间发布与上传、带 GLightbox 的瀑布流图库、Docsme 文档树与正文目录。 [内容插件](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/plugins/content/README.md)             |
| 豆瓣、装备、追番、Steam | 豆瓣展馆与目录、双面 3D 装备卡、追番海报与侧边栏片单、Steam 游戏与热力图。 [收藏类插件](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/plugins/collections/README.md) |
| 网抑云                  | 独立音乐页 `/music`，可选悬浮黑胶、歌词胶囊和侧栏播放控制。 [网抑云配置](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/plugins/integration/ncm.md)                   |
| 搜索、评论与正文组件    | 支持搜索、评论、代码高亮、联系表单和受限阅读，按灯箱插件的规则匹配图片。 [集成概览](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/plugins/integration/overview.md)   |

## 开发

使用 Node.js `>=24.18.0 <25` 和 pnpm `12.25.1`。本地版本文件与 CI 使用 Node.js `24.23.0`。主题前台使用 Thymeleaf、Alpine.js、Swup 4、Tailwind CSS 4 和 daisyUI 5。

```bash
pnpm install --frozen-lockfile
pnpm dev
pnpm lint
pnpm build
```

`src/` 包含前端源码，`templates/` 包含 Halo 模板，`settings.yaml` 定义后台设置，`ui-plugin/` 构建 Console 设置扩展。构建后的主题 ZIP 位于 `dist/`。 [开发与发版说明](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v3.0.5/docs/system/development/dev.md)

## 反馈与贡献

欢迎提交问题和 PR。提交信息遵循 Conventional Commits。提交代码前运行 `pnpm lint`、`pnpm verify:plugin-contracts` 和 `pnpm build-only`。 [GitHub Issues](https://github.com/sky121666/halo-theme-sky-blog-1/issues)

| 企业微信（备注进群）                                                                                                                                                 | QQ 群                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| <img alt="企业微信进群二维码" width="200" src="https://api.minio.yyds.pink/kunkunyu/files/2025/02/%E5%BE%AE%E4%BF%A1%E5%9B%BE%E7%89%87_20250212142105-pbceif.jpg" /> | <img alt="QQ 群二维码" width="200" src="https://api.minio.yyds.pink/kunkunyu/files/2025/05/qq-708998089-iqowsh.webp" /> |

采用 [GPL-3.0](LICENSE) 许可证。感谢 Halo、Tailwind CSS、daisyUI、Alpine.js、Swup 和 Vite 等开源项目。
