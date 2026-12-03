# 插件配置与前台入口

本指南说明 Sky Blog Theme 3.x 的插件接入与配置。已发布 2.x 站点升级前请查看 [3.x 升级与迁移](../../releases/upgrade-to-3.md)。

## 从主题设置找到插件

在 Halo 的「外观 → 主题」打开主题设置，进入「插件 → 插件配置」选择友链、图库、瞬间、文档、豆瓣、追番、装备或网抑云。找不到入口时，在「插件 → 设置入口管理」打开对应项（`plugins.visible_modules`）。该开关的作用范围是主题后台的设置入口。安装、启用和管理插件数据请到 Halo 的「插件」及该插件提供的控制台入口。

独立路由由插件注册。启用插件之后可直接打开对应地址，需要导航入口时，再到 Halo 菜单添加链接。插件提供路由与数据，主题按插件能力、展示开关和数据状态渲染内容。

### 网抑云悬浮播放器

音乐页、悬浮样式和侧栏播放器各有设置入口。安装步骤和启用条件见专页。[网抑云音乐与播放器](./ncm.md)

### 首页模块

在「页面 → 首页 → 内容模块」选择要展示的内容。「文章与瞬间」是一个模块，内部的「文章」和「瞬间」可分别开关，并可选择「默认打开的栏目」。横幅内的瞬间由「页面 → 首页 → 横幅」的「显示横幅瞬间」单独控制。

| 首页功能 | 主题展示设置 | 模板读取数据的条件 |
| --- | --- | --- |
| 图库 | 「显示图库模块」 | `PluginPhotos >= 2.1.1` |
| 友链 | 「显示友链模块」 | `PluginLinks >= 2.2.1` |
| 文档中心 | 「文档中心 · Docsme」中的「显示模块」 | `plugin-docsme >= 1.4.0`，由项目 Finder 读取 |
| 瞬间栏目 | 「文章与瞬间」中的「显示瞬间」 | `PluginMoments >= 1.16.1` 且瞬间 Finder 可用 |
| 横幅瞬间 | 横幅内的「显示横幅瞬间」 | 有首页横幅且 `PluginMoments >= 1.16.1` |

在「页面 → 首页 → 模块布局」开启「自定义模块布局」，用「显示的模块与顺序」选择并排列模块。**清单与功能开关共同决定展示**。例如，打开「显示图库模块」后，还须把「图库」加入清单。此布局下，图库和友链按清单顺序进入正文列。关闭自定义布局后，两者恢复在主内容区下方各占一行，已保存的清单和顺序会保留。

### 公共组件与页面类型

「公共组件」有侧边栏、悬浮栏、分享方式、文章列表与导航、顶部导航、页脚六项。前四项提供「按页面类型设置」。多个页面类型需要相同设置时，添加「多类型共用规则」并选择「适用页面类型」。只需调整一种页面类型时，添加「单类型覆盖规则」。

每一项设置独立取值。先取单类型覆盖规则中明确设置的值，再从上到下取第一条匹配该页面类型且为该项提供值的共用规则，最后取全站默认。例如，友链页可以单独指定侧边栏在左侧，同时沿用共用规则中的小工具清单。

在「公共组件 → 侧边栏」的「小工具与顺序」中排列侧边栏小工具，如「欢迎卡片（天气）」「分类目录」「追番卡片」和「Steam 卡片」。在规则中开启「调整小工具列表」会使用该规则的清单，清空后该页不显示侧边栏。模板会过滤不可用的小工具，清单过滤后为空时也会隐藏侧边栏。首页等页面的模板还会按屏幕宽度决定侧边栏是否显示。

| 插件小工具 | 生效条件 |
| --- | --- |
| 追番卡片 | `plugin-bilibili-bangumi >= 1.4.0`，所选类型及观看状态有数据 |
| Steam 卡片 | Halo 插件 ID `steam` 可用，版本 `>= 1.0.0` |
| 在线统计 | Halo 插件 ID `online` 可用，版本 `>= 1.0.5` |
| 网抑云播放器 | 启用 `plugin-ncm`，并按网抑云指南启用侧栏播放控制。[启用条件](./ncm.md#启用条件) |

插件适配页中，友链、瞬间列表和装备使用「侧边栏」页面类型规则。图库、豆瓣、追番和 Steam 的独立页面没有可添加这些小工具的侧边栏。文档的「文档树」和「正文目录」由 Docsme 模板及悬浮栏控制。

| 全站默认设置 | 保存位置 |
| --- | --- |
| 侧边栏的位置、小工具与顺序 | `components.sidebar_settings` 下的 `position`、`widgets` |
| 悬浮栏的启用、摆放位置、菜单、返回顶部按钮 | `components.floating_dock` 下的 `enable_dock`、`dock_style`、`dock_menu`、`enable_back_to_top` |
| 分享方式与顺序 | `components.share_settings.share_item_ids` |

## Halo 基础设置

| 设置位置         | 配置项       | 作用                             |
| ---------------- | ------------ | -------------------------------- |
| 设置 -> 基本设置 | 站点标题     | 页面标题、导航和 SEO 的回退名称  |
| 设置 -> 基本设置 | 站点副标题   | 自动追加到页面 `<title>` 后面    |
| 设置 -> 基本设置 | 站点 Logo    | 导航栏和页脚的回退 Logo          |
| 设置 -> 基本设置 | Favicon      | 浏览器标签图标                   |
| 设置 -> 文章设置 | 每页文章数量 | 影响首页、分类、标签、归档等列表 |

## 图标配置

| 位置                     | 字段   | 用途               |
| ------------------------ | ------ | ------------------ |
| 菜单 -> 菜单项 -> 元数据 | `icon` | 顶部导航、悬浮栏、页脚 |
| 文章 -> 分类 -> 元数据   | `icon` | 「分类目录」小工具、分类卡片和分类列表 |
| 文章 -> 标签 -> 元数据   | `icon` | 标签卡片、标签列表 |

建议使用 Iconify 名称，例如 `heroicons:home`。不建议直接写大段 SVG。

## 插件总览

| 插件                    | 用途                             | 入口                           | 说明                                                 |
| ----------------------- | -------------------------------- | ------------------------------ | ---------------------------------------------------- |
| PluginLinks             | 友情链接、RSS 动态、申请入口     | `/links`、`/links?view=friends` | [友情链接](../content/links.md)                      |
| PluginPhotos            | 图库列表、照片详情、EXIF         | `/photos`、`/photos/{name}`    | [图库页面](../content/photos.md)                     |
| PluginMoments           | 瞬间、媒体、点赞、评论、前端发布 | `/moments`、`/moments/{name}`  | [瞬间页面](../content/moments.md)                    |
| plugin-docsme           | 文档中心、目录、正文             | `/docs`、`/docs/**`            | [文档页面](../content/docsme.md)                     |
| plugin-douban           | 豆瓣收藏记录                     | `/douban`                      | [豆瓣页面](../collections/douban.md)                 |
| plugin-bilibili-bangumi | Bilibili 追番记录                | `/bangumis`                    | [追番页面](../collections/bangumi.md)                |
| halo-plugin-steam       | Steam 资料、游戏库、热力图       | `/steam`                       | [Steam 页面](../collections/steam.md)                |
| plugin-equipment        | 装备、工具、好物展示             | `/equipments`                  | [装备页面](../collections/equipment.md)              |
| plugin-ncm              | 独立音乐页、悬浮黑胶、歌词胶囊和侧栏控制 | `/music`、`/music?view=lyrics`、`/music/library` | [网抑云音乐与播放器](./ncm.md) |
| PluginLightGallery      | 图片灯箱                         | 文章、图库、瞬间、文档正文     | 本页下方说明                                         |
| PluginCommentWidget     | 评论组件                         | 文章、页面、插件页评论区       | 插件后台配置                                         |
| PluginSearchWidget      | 搜索组件                         | 导航搜索入口                   | 在「公共组件 → 顶部导航 → 搜索与账号」打开「搜索按钮」，并启用 `PluginSearchWidget >= 1.7.1`。[顶部导航](../../theme/base/nav.md) |
| plugin-online           | 在线访客统计                     | 侧边栏小工具                   | [在线统计](../../theme/enhancements/online-stats.md) |
| vote                    | 正文投票块                       | 文章、页面和文档正文           | 1.1.3 主题变量；交互需实站回归                       |
| text-diagram            | Mermaid/PlantUML 文本绘图        | 文章、页面和文档正文           | 1.5.2 绘图容器与暗色 selector                        |
| PluginContactForm       | 联系表单                         | 正文、单页、贴边按钮和页面弹窗 | 接入 `2.1.0` 的嵌入、触发和自动展示契约，Swup 离页时清理弹层。[运行记录与覆盖范围](../../system/adaptation/current-plugin-results.md) |
| ai-assistant            | AI 总结小部件                    | 文章顶部                       | 当前版本与验证范围见插件适配状态                     |
| seo-tools               | canonical、社交标签及结构化数据 | 全站 Head                     | 插件拥有输出；主题仅按明确设置或插件不可用时兜底      |
| PluginFeed              | RSS 自动发现与订阅              | Head、`/feed.xml`             | RSS 内容由插件提供                                  |
| shiki                   | 代码高亮、折叠与主题切换        | 文章、文档代码块              | 沿用官方组件与插件配置，支持 Swup 站内切换 |
| auth-passkey            | 通行密钥登录入口                | `/login`                      | 交由官方认证流程；用户手测与自动验收证据分开记录      |
| editor-hyperlink-card   | 块级及行内超链接卡片            | 正文内容                      | 消费官方宿主，约束布局并保留插件配色                 |
| plugin-katex            | 行内和块级数学公式              | 文章、单页、文档正文          | 优先使用插件输出的 HTML/MathML，切页时按需补渲染 |
| lottery                 | 抽奖卡片展示                    | 正文内容                      | 目前只验实际空态，参与与开奖不计作通过               |
| restricted-reading      | 受限内容提示及官方弹窗接入      | 文章、单页正文                | answer 样本已验，mp 仅隔离回归；不代替服务端解锁      |
| dishes                  | 在线点菜独立页面                | `/dishes`                     | 由插件提供完整页面，整页打开 |
| schedule-calendar       | 日程独立页面                    | `/schedule-calendar`          | 由插件提供完整页面，整页打开 |
| maintenance             | 独立维护模板                    | `/maintenance`                | 整页打开，维护状态由插件控制。[运行记录与覆盖范围](../../system/adaptation/current-plugin-results.md) |

插件版本和实测范围按对应记录的日期、版本与环境查阅。3.x 工作区的配置、路由与接入说明依据当前实现编写。既有运行记录仍按原测试批次引用。[主题适配矩阵](../../system/adaptation/plugin-adaptation.md) · [逐插件运行结果](../../system/adaptation/current-plugin-results.md) · [3.x 开发记录](../../releases/unreleased.md)

旧 `plugin-friends` 菜单可改用 PluginLinks 的友链动态。[朋友圈退役记录](../content/friends.md)

## 图片灯箱

继续在 `PluginLightGallery` 后台配置路由、匹配区域及图片选择器。3.x 主题读取插件在页面上输出的匹配规则，用 GLightbox 打开匹配的图片。在主题接管的容器中，图库追加照片时会更新可浏览图片，离开页面时销毁该页灯箱。独立插件页面上的灯箱由其页面处理。

可在插件后台为下列主题页面配置匹配区域。

| 页面     | 路由匹配       | 匹配区域               |
| -------- | -------------- | ---------------------- |
| 瞬间列表 | `/moments`     | `.moment-media`        |
| 瞬间详情 | `/moments/**`  | `.moment-media`        |
| 图库列表 | `/photos`      | `#photo-grid`          |
| 图库详情 | `/photos/**`   | `.photo-detail-viewer` |
| 文档正文 | `/docs/**`     | `#article-content`     |
| 文章正文 | `/archives/**` | `#article-content`     |

下列页面的图片主要承担卡片入口，可保留默认点击行为。

| 页面          | 原因                       |
| ------------- | -------------------------- |
| `/links`      | 主要是站点 Logo 或头像     |
| `/douban`     | 海报点击通常应进入条目     |
| `/bangumis`   | 封面是条目卡片             |
| `/steam`      | 图片是头像、徽章或游戏封面 |
| `/equipments` | 图片是设备卡片             |

灯箱不生效时，按下列顺序排查。

1. 路由是否匹配，详情页通常需要 `/**`。
2. 匹配区域是否存在。图库详情使用 `.photo-detail-viewer`，图库列表使用 `#photo-grid`。
3. 图片是否在匹配区域内。
4. 插件配置是否保存并生效。

## 附件存储策略

瞬间前端发布需要附件上传能力：

| 存储策略  | 图片   | 视频   | 音频   | 建议               |
| --------- | ------ | ------ | ------ | ------------------ |
| 本地存储  | 支持   | 支持   | 支持   | 小站点首选         |
| S3/OSS    | 支持   | 支持   | 支持   | 生产环境推荐       |
| Lsky 图床 | 支持   | 不支持 | 不支持 | 只适合图片         |
| Alist     | 不建议 | 不建议 | 不建议 | 不作为瞬间发布后端 |

如果需要发视频或音频，优先使用本地存储或 S3/OSS。

## 版本与历史运行记录

下表保留以往批次的适配基线、实装版本和覆盖范围。具体日期、主题身份与环境见各自的适配记录。3.x 的改动和对应验证见开发记录。[适配状态](../../system/adaptation/plugin-adaptation.md) · [3.x 开发记录](../../releases/unreleased.md)

| 插件组合                | 注意事项                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------- |
| PluginLinks             | 当时实装和稳定目标 `2.5.0`，该批次沿用分组、公开 RSS 与 `2.3.0` 访客申请契约；申请/审核写入仍待验证 |
| PluginPhotos            | `2.1.2` 列表、详情、PJAX、20→40→46 张无限滚动灯箱与 46 个唯一详情路由均通过                             |
| plugin-bilibili-bangumi | `1.4.1` 在当时通过数值越界 404、文本参数回退及真实页面切换，模板契约基线为 `1.4.0`                    |
| plugin-shiki            | 当时实装 `1.5.1`；主题代码块换行与 26 个代码块的代表文章已验证，完整插件结果见适配状态                 |
| plugin-docsme           | 当时实装与目标版本、验证范围见适配状态；主题保留文档中心模板契约                                      |
| plugin-douban           | 图片代理在插件后台配置，主题只做失败占位                                                                |
| halo-plugin-steam       | Steam 资料需要 API Key、SteamID 和公开隐私设置                                                          |
| Passkey                 | 主题负责登录入口；认证完成情况与用户手动验收记录见适配状态                                               |
| ai-assistant            | 当时实装 `3.1.0` + Foundation `1.3.0`，主题采用 `3.0.0` 摘要宿主契约；前阶段既有摘要读取、390px 展示及 PJAX 离页清理已验，模型生成与自动注入未验，精确组合见[适配状态](../../system/adaptation/plugin-adaptation.md) |

## 验证命令

本地 Halo 在 `http://localhost:8090` 启动后，可检查插件路由及响应标记。

```bash
pnpm verify:plugins
```

复查首页插件模块、Docsme、评论、搜索、灯箱和作者页瞬间时，可使用深度检查。

```bash
pnpm verify:plugins:deep
```

也可指定有投票、绘图、联系表单或 AI 摘要的样例地址，检查服务端输出的对应标记。

```bash
VOTE_PAGE_URL=/archives/{post} \
TEXT_DIAGRAM_PAGE_URL=/archives/{post} \
CONTACT_FORM_PAGE_URL=/archives/{post} \
AI_SUMMARY_PAGE_URL=/archives/{post} \
pnpm verify:plugins
```

这些脚本检查路由响应和服务端标记。实际交互、评论提交、灯箱操作和移动端布局需在对应页面另行验证。
