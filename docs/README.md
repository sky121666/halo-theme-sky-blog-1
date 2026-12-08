# Sky Blog Theme 文档

本目录说明 3.x 的主题设置、插件功能与本地维护。已发布 2.x 版本的安装包和说明见 [v2.2.41 Release](https://github.com/sky121666/halo-theme-sky-blog-1/releases/tag/v2.2.41)。

- **从 2.2.x 升级**。先备份旧配置，升级后建议重置主题设置再重新配置。 [升级与迁移](./releases/upgrade-to-3.md)
- **查看 3.x 变化**。[最新发布](./releases/v3.0.6.md) · [3.x 重构详情](./releases/v3.0.2-details.md) · [界面截图](./releases/v3.0.2-gallery.md)
- **对照以往版本**。查看 [v3.0.5](./releases/v3.0.5.md)、[v3.0.4](./releases/v3.0.4.md)、[v3.0.3](./releases/v3.0.3.md)、[v3.0.2](./releases/v3.0.2.md)、[v2.2.41](./releases/v2.2.41.md)、[v2.2.40](./releases/v2.2.40.md)、[v2.2.39](./releases/v2.2.39.md) 与 [开发记录](./releases/unreleased.md)。

## 配置入口

1. 在 Halo Console 打开「外观 → 主题」，启用 Sky Blog Theme 并进入「主题设置」。
2. 在「视觉系统」配置配色、字体和页面背景，在「公共组件」配置顶部导航、侧边栏、悬浮栏、分享、文章列表和页脚。
3. 在「页面」配置首页横幅与模块、文章、分类、标签、归档、作者、关于页和登录外观。
4. 安装并启用需要的插件。插件功能本身在 Halo 的插件后台中配置，主题中的「插件 → 插件配置」用于设置页面展示。
5. 用桌面和手机打开首页、文章和已启用的插件页面，检查站内往返、菜单与明暗样式。

## 按功能查找

| 需要配置                                         | 文档                                                                                                             |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| 站点资料、配色、壁纸、字体、光晕、侧边栏和悬浮栏 | [主题设置](./theme/README.md)、[基础设置](./theme/base/general.md)                                               |
| 顶部菜单、子菜单、外站与整页跳转                 | [顶部导航](./theme/base/nav.md)                                                                                  |
| 底部信息、导航与社交链接                         | [页脚](./theme/base/footer.md)                                                                                   |
| 在线人数与访问统计                               | [在线统计](./theme/enhancements/online-stats.md)                                                                 |
| 横幅、首页模块、文章与瞬间等栏目                 | [首页](./content/core/index.md)                                                                                  |
| 正文、目录、上下篇、分享、评论与文章环境         | [文章页](./content/core/article.md)                                                                              |
| 独立页面的封面、标题和评论                       | [独立页面](./content/core/page.md)                                                                               |
| 文章列表规则和分类、标签、归档、作者             | [内容索引](./content/taxonomy/README.md)                                                                         |
| 关于页与自定义介绍                               | [关于页](./plugins/pages/about.md)                                                                               |
| 友链目录、申请与 RSS 动态                        | [友情链接](./plugins/content/links.md)                                                                           |
| 图库、瞬间与文档中心                             | [图库](./plugins/content/photos.md)、[瞬间](./plugins/content/moments.md)、[Docsme](./plugins/content/docsme.md) |
| 豆瓣、追番、Steam、装备                          | [收藏页](./plugins/collections/README.md)                                                                        |
| 网抑云音乐页、小播放器、侧栏与歌词胶囊           | [网抑云](./plugins/integration/ncm.md)                                                                           |
| 搜索、评论、灯箱和正文插件                       | [插件集成概览](./plugins/integration/overview.md)                                                                |
| 登录外观、Halo 认证及 Passkey                    | [登录认证](./system/auth/auth.md)                                                                                |
| 构建、页面生命周期、验收及发版                   | [开发说明](./system/development/dev.md)                                                                          |
| 插件契约、已测组合与历史证据                     | [插件适配](./system/adaptation/README.md)                                                                        |

主题依赖的插件入口找不到时，先确认插件已经安装并启用，再到「插件 → 设置入口管理」检查对应的主题设置入口是否可见。插件页的相对地址和自定义路由请以插件设置为准。
