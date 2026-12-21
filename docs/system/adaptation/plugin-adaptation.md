# 插件适配状态

记录主题与 Halo 插件的契约基线与验收命令。当前运行态按 Halo Pro `2.28.1` 和当前已安装插件版本审查。Halo `2.28.0` 仍是主题与相关插件的最低支持版本。本轮只给出最新版运行结论，不包含旧版降级兼容结论。历史 2.2.x / 早期运行态原始 JSON 与阶段报告归档于 `v3.0.6` 及更早 Git 标签。

## 适配原则

| 原则               | 说明                                                                         |
| ------------------ | ---------------------------------------------------------------------------- |
| 优先使用官方契约   | 消费插件页面模型、Finder、片段与公开 API，不重写后端                         |
| 遵守 Swup 生命周期 | 主题页声明 `#swup[data-page]` 与 `#swup-page-extras`，离页取消请求并销毁实例 |
| 独立应用整页导航   | `/dishes`、`/schedule-calendar` 等独立 SPA 走整页跳转                        |
| 配置归属插件后台   | 灯箱 selector、图片代理、API Key、支付与权限均由插件管理                     |

## 本轮重新适配结果

本轮按当前插件资源、组件标签和切页生命周期逐项复核，处理了以下主题侧契约缺口与版本同步项。表中“已实现”只表示主题静态契约或公开页面边界，不替代插件业务验收。

| 插件                        | 补齐内容                                                                                                                                                   | 结果                                          |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `plugin-katex 3.0.0`        | 正文和文档共用官方 KaTeX 资源，站内切换后重新渲染 `math-inline` / `math-display`                                                                           | 已实现，真实公式页、切页与构建通过            |
| `PluginContactForm 2.1.2`   | 离页清理新版 floating、popup、trigger、single、legacy 全局宿主                                                                                             | 已实现静态适配，插件禁用，运行态待验          |
| `restricted-reading 1.9.4`  | 暗色同步和离页清理覆盖 answer、mp、pay、base、loading、toast 宿主                                                                                          | 已实现，真实 separator 与匿名口令解锁通过     |
| `ai-assistant 3.1.0`        | 仅保留摘要宿主与资源加载静态适配（未实现 RAG 路径离页清理）                                                                                                | 插件已移出本轮范围（Halo 2.28.1 启动失败） |
| `PluginCommentWidget 3.6.0` | 桥接 `--halo-cw-mark-bg-color` 高亮背景变量，保留 `comment-page` 分页参数并在带参时立即挂载评论宿主                                                        | 已实现，契约升级至 `3.6.0`                    |
| `plugin-ncm 1.0.7`          | Swup 切页保留 `card.js` 的 `data-music-page-enabled` 降级属性（关闭独立 `/music` 页时不产生 404 链接）                                                     | 已实现，基线 `1.0.6`，`1.0.7` 实测通过       |
| Halo `2.28.1`               | 注册页兼容原生 `agreementPages` 勾选框、安全外链与校验提示（#48）；跨版本安全适配 `site.darkLogo`；长图文 SSR + Swup 非首屏图片原生懒加载与灯箱协同（#47） | 已实现，构建与核心兼容测试通过                |
| `ai-page-builder 1.3.0`     | `templates/layout.html` 保留 `layout :: html(head, content)` 签名并对 `plugin:ai-page-builder:ai-page-builder` 放开通栏宽度限制                            | 未安装静态预留，不计入 33 项已装主题契约与 47 项站点库存 |

其余版本增量经核对属于前台契约未变化、插件内部修复或后台能力。主题不重复实现插件自身逻辑，也不修改官方插件 JAR。

## 契约矩阵

- `confirmed`：源码契约已核对，待补全完整运行态回归。
- `compatible-tested`：`testedVersion` 有真实站点回归记录（不代表自动覆盖新版或后台写入）。
- `inferred`：已按新契约实现，需真站补验。

| 插件                      | 适配面                                                                                             | 契约版本 | 实测版本 | 状态                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------- | -------- | -------- | ---------------------------------------------------------- |
| `Halo 商城版`             | 目录、详情、购物车、结算、收银台、订单与首页 Bento / 侧栏小卡                                      | `2.28.0` | -        | `confirmed`，2.28.1 模板/边界已复验，历史 2.27.4 完整建单，游客下单和第三方支付回调待验 |
| `PluginLinks`             | 五套目录布局、RSS 动态、访客申请、留言与状态                                                       | `2.3.0`  | `2.6.0`  | `compatible-tested`，2.28.1 公开接口复验                   |
| `PluginPhotos`            | 图库瀑布流、无限滚动、详情与 GLightbox                                                             | `2.1.1`  | `2.1.2`  | `compatible-tested`                                        |
| `PluginMoments`           | 列表/详情、媒体、作者降级与前台发布（UC API 创建/公开读取/清理已验，前台发布弹窗交互待验）                                            | `1.16.1` | `1.19.0` | `compatible-tested`                                        |
| `plugin-docsme`           | 文档中心、目录、正文与 `DocTree` 评论主体                                                          | `1.7.0`  | `1.11.0` | `compatible-tested`，2.28.1 列表与详情复验                 |
| `plugin-bilibili-bangumi` | 追番页与侧栏卡片                                                                                   | `1.4.0`  | `1.4.1`  | `compatible-tested`                                        |
| `plugin-douban`           | 展馆/目录、筛选与历史恢复（兼容扁平/旧 DTO）                                                       | `1.2.6`  | `1.2.7`  | `compatible-tested`                                        |
| `equipment`               | 官方分组/分页与双面 3D 卡片（无装备评论）                                                          | `1.1.1`  | -        | `confirmed`                                                |
| `steam`                   | 游戏库、热力图、空封面与 `delisted` 状态                                                           | `1.0.0`  | -        | `inferred`                                                 |
| `seo-tools`               | Head 单一所有权与 SSR 降级                                                                         | `1.10.1` | `1.12.0` | `compatible-tested`，2.28.1 Head 复验                      |
| `PluginFeed`              | RSS 自动发现与 `/feed.xml`                                                                         | `1.5.0`  | `1.5.0`  | `compatible-tested`                                        |
| `PluginSearchWidget`      | 顶部导航搜索入口                                                                                   | `1.7.1`  | `1.8.0`  | `compatible-tested`                                        |
| `PluginCommentWidget`     | `halo:comment` 宿主、3.6 配色变量（含 `--halo-cw-mark-bg-color`）、`comment-page` 分页同步与懒挂载 | `3.6.0`  | `3.6.0`  | `compatible-tested`                                        |
| `shiki`                   | 代码高亮、simple/mac 变体、换行、明暗切换与切页归一化                                              | `1.3.1`  | `1.5.2`  | `compatible-tested`                                        |
| `PluginLightGallery`      | 文章、图库、瞬间、文档图片灯箱（GLightbox 接管）                                                   | `1.2.1`  | `1.2.1`  | `compatible-tested`                                        |
| `auth-passkey`            | 登录页 Passkey 2.0 入口与认证选项接口（真实凭据未配置）                                                      | `2.0.0`  | -        | `confirmed`                                                |
| `online`                  | 侧栏在线统计与离页取消                                                                             | `1.0.5`  | -        | `confirmed`                                                |
| `vote`                    | 正文投票块配色变量                                                                                 | `1.1.3`  | -        | `confirmed`                                                |
| `text-diagram`            | Mermaid / PlantUML 容器与暗色重绘                                                                  | `1.5.2`  | -        | `confirmed`                                                |
| `PluginContactForm`       | 正文宿主、Shadow DOM、embed/loader 与新版全局浮层离页清理（插件禁用）                         | `2.1.2`  | -        | `confirmed`，插件当前禁用                                  |
| `ai-assistant`            | 文章摘要宿主、RAG UI 官方模块与既有摘要读取（RAG 离页清理未实现）                                      | `3.1.0`  | -        | `unconfirmed`，Halo 2.28.1 下插件启动缺少 AI Foundation 类 |
| `editor-hyperlink-card`   | 块级/行内超链接卡片宿主                                                                            | `1.9.2`  | -        | `confirmed`                                                |
| `plugin-katex`            | 正文/文档行内与块级公式、官方资源和切页重执行                                                      | `3.0.0`  | `3.0.0`  | `compatible-tested`                                        |
| `lottery`                 | `<lottery-card>` 宿主布局                                                                          | `1.0.2`  | `1.1.0`  | `compatible-tested`，无效活动空态通过                       |
| `restricted-reading`      | answer/mp/pay/base/loading/toast 弹层暗色与离页清理（匿名口令解锁已验）                                | `1.9.4`  | `1.9.4`  | `compatible-tested`                                        |
| `dishes`                  | `/dishes` 独立 SPA（整页导航）                                                                     | `1.0.3`  | `1.0.5`  | `compatible-tested`                                        |
| `schedule-calendar`       | `/schedule-calendar` 独立页（整页导航）                                                            | `3.3.0`  | `3.5.0`  | `compatible-tested`                                        |
| `plugin-ncm`              | 新旧音乐卡片、播放器脚本、歌词胶囊、播放队列和 Swup 交接                                      | `1.0.6`  | `1.0.7`  | `compatible-tested`                                        |
| `maintenance`             | 独立维护页模板                                                                                     | `1.1.0`  | -        | `confirmed`                                                |
| `PluginLive2d`            | 全局看板娘层级、fixed 定位与移动端悬浮控件避让                                                     | `2.2.0`  | `2.2.0`  | `compatible-tested`                                        |
| `PluginSitemap`           | `/sitemap.xml`、`/robots.txt` 与 SEO Head 入口                                                     | `1.3.0`  | -        | `confirmed`，静态契约已登记，运行态业务未验                |
| `plugin-ldap-login`       | 认证网关动态登录表单与主题外壳                                                                     | `1.3.0`  | -        | `confirmed`                                                |
| `plugin-oauth2`           | OAuth2 回跳提示与认证网关外壳                                                                      | `1.7.2`  | -        | `confirmed`                                                |
| `plugin-social-login`     | 社交登录提供方、remember-me 转发与认证网关外壳                                                     | `1.7.0`  | -        | `confirmed`                                                |

## Halo 2.28 适配结论

| 项目         | 结论                                                                                                                                                                                                  |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 核心版本     | 本地 Halo Pro `2.28.1` 已启动，主题页面与公开插件页面按当前运行态复验；已补齐 Halo `2.28.0` 注册协议勾选与校验（#48）及 `site.darkLogo` 跨版本安全探测                                                |
| 主题设置数组 | `/console/theme/settings/components` 已确认 2.28 的 `拖拽图标 + button + 删除 button` 结构，主题增强已兼容数组项编辑、删除标记和焦点回收                                                              |
| 主题侧改动   | 主题使用 SSR 模板、公开插件 API 与 Web Component 宿主，没有直接依赖 Halo Console 的 `VDropdown`、`VTooltip`、`VPageHeader` 等组件，本轮无需改官方插件包                                               |
| Console UI   | `ui-plugin` 使用当前可用的 `@halo-dev/ui-plugin-bundler-kit 2.28.0`，构建输出使用 Halo 2.28 host snapshot。未发现还需迁移的 Console API。Halo 2.28 的 CSS layer、设计令牌和组件行为变化由插件自身负责 |
| 版本声明     | 当前结论针对 Halo Pro `2.28.1`，不对旧版 Halo 做兼容承诺                                                                                                                                              |

## 版本增量与适配状态

本节只记录“上一版本 → 当前版本”的新增或变化，以及这些变化是否需要主题跟进。主题已有能力不在这里重复罗列。版本结论只针对当前 Halo Pro `2.28.1` 和当前安装版本，不包含旧版降级兼容结论。

| 插件                         | 版本增量                                    | 新版变化对主题的影响                                                                                                    | 适配状态                                                      |
| ---------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Halo                         | `2.27 → 2.28`                               | 主题设置数组改为拖拽图标、`button` 和删除按钮结构                                                                       | 已适配，编辑、删除和焦点回收通过                              |
| `PluginLinks`                | `2.5.0 → 2.6.0`                             | Console 迁移 Halo 2.28 组件，样式改用 Cascade Layers 和 Halo 设计令牌，前台目录契约保持不变                             | 主题契约未变，2.28.1 页面、动态和验证码接口已复验             |
| `PluginMoments`              | `1.18.0 → 1.19.0`                           | 新增发布时间选择器、日期筛选预设和按名称删除瞬间的 MCP 工具，前台数据契约保持不变                                       | 已适配，列表、详情、作者入口和真实发布通过                  |
| `plugin-docsme`              | `1.10.3 → 1.11.0`                           | 控制台与移动端修复，前台接口未声明变化，闭源发行需人工复核                                                              | 2.28.1 目录与深层详情通过，未覆盖授权模式                     |
| `PluginCommentWidget`        | `3.5.2 → 3.6.0`                             | 新增 `[data-theme="dark"]` 与 `--halo-cw-mark-bg-color`，`3.5.1+` 同步 `comment-page` 查询参数；修复 Halo 2.28 深色样式 | 已适配，契约升至 `3.6.0`，已桥接变量与分页守卫                |
| `shiki`                      | `1.5.1 → 1.5.2`                             | 升级 Shiki 4.6.0，保留 `shiki-code` 并提供 simple/mac 变体                                                              | 已适配，真实代码文章通过                                      |
| `plugin-ncm`                 | `1.0.6 → 1.0.7`                             | 共享技能暂无 1.0.7 增量说明，实际校验新版资源、播放器、歌词胶囊、队列和 Swup 交接                 | 已适配，1.0.7 实际播放通过；第三方歌词服务错误单独记录                    |
| `plugin-douban`              | `1.2.6 → 1.2.7`                             | DTO、类型接口和题材接口                                                                                                 | 已适配，列表和筛选通过                                        |
| `plugin-katex`               | `2.3.1 → 3.0.0`                             | 公式配置和资源注入方式变化，旧文章仍需按插件说明迁移                                                                    | 真实公式页、正文/文档切页渲染通过；扫描 56 篇文章和 3 个单页，无需重写 |
| `restricted-reading`         | `1.9.3 → 1.9.4`                             | 受限内容宿主、answer/mp/pay 弹窗和暗色切换                                                                              | 真实 separator 与匿名口令解锁已通过；登录、支付和微信授权仍属独立业务验收 |
| `seo-tools`                  | `1.10.1 → 1.12.0`                           | 重定向大小写匹配和控制台适配，前台 Head 注入未声明变化                                                                  | Head 契约已登记；微信／QQ 分享属于外部平台业务验收            |
| `PluginPhotos`               | `2.1.1 → 2.1.2`                             | 修复特定条件下图库页面渲染异常                                                                                          | 已适配                                                        |
| `PluginSearchWidget`         | `1.7.1 → 1.8.0`                             | 修复搜索框打开时页面抖动和关闭后的焦点归还                                                                              | 已适配                                                        |
| `plugin-bilibili-bangumi`    | `1.4.0 → 1.4.1`                             | 追番页面和侧栏卡片入口                                                                                                  | 已适配                                                        |
| `schedule-calendar`          | `3.3.0 → 3.5.0`                             | 独立页面入口和整页导航                                                                                                  | 已适配                                                        |
| `PluginContactForm`          | `2.1.1 → 2.1.2`                             | 复选框校验、选项数量校验和现代表单浮层组件                                                                              | 主题生命周期已适配；插件当前禁用，无已发布表单，提交与上传不适用 |
| `dishes`                     | `1.0.3 → 1.0.5`                             | 公开 API、CSRF 重试、域名白名单、数据备份和前端标题能力在 1.0.4 增加，1.0.5 修复 HTML 误当 JSON                         | 主题入口已适配，插件 Logo 路径自身 404                        |
| `PluginLive2d`               | `2.1.0 → 2.2.0`                             | AI 对话结果支持 Markdown，支持移动端展示并优化右侧工具栏                                                                | 主题层级和移动端 Web Component 已适配，插件提示 JSON 自身 404 |
| `ai-assistant`               | `3.0.0 → 3.1.0`                             | 主题消费摘要宿主与官方 RAG UI；本地 Halo 2.28.1 启动时缺少 `JsonSchema$Builder`                                         | 主题契约已登记；插件启动阻塞不归因于主题适配                  |
| `PluginSitemap`              | `1.3.0 → 1.3.0`                             | `/sitemap.xml`、`/robots.txt` 与 Head 入口未见前台契约变化                                                              | 首次纳入当前矩阵；静态契约已登记，运行态业务未验              |
| `plugin-ldap-login`          | `1.3.0 → 1.3.0`                             | 认证网关外壳和动态登录表单未见前台契约变化                                                                              | 主题外壳已适配；本地无 LDAP source，真实登录不适用            |
| `plugin-oauth2`              | `1.7.1 → 1.7.2`                             | OAuth2 入口与回跳提示保持认证网关外壳                                                                                   | 主题外壳已适配；本地未配置 client secret，真实回调不适用     |
| `plugin-social-login`        | `1.7.0 → 1.7.0`                             | 社交提供方列表与 remember-me 参数转发未见主题契约变化                                                                   | 主题外壳已适配；本地未配置提供方凭据，真实登录不适用            |
| `mcp-server`                 | `1.3.2 → 1.5.0`（技能证据至 1.3.3）         | 1.3.3 默认新内容 `rawType=html`，更新工具复用已有 `rawType`；当前版本超出共享增量证据                                   | 仅登记后台版本；无主题前台契约，不写成主题适配                |
| `backup-improved`            | `1.5.1 → 1.7.0`                             | 远端备份与同步能力，未取得当前共享 SOURCE 增量证据                                                                      | 仅登记后台版本；无主题前台契约，不写成主题适配                |
| `content-tools`              | `1.8.0 → 1.10.0`（技能证据至 1.9.0）        | 1.9.0 可复用内容片段、检索和权限；插入内容仍是正文快照，当前版本超出共享增量证据                                        | 仅登记后台/编辑器版本；无主题专属运行时                       |
| `app-store-integration`      | `1.19.0 → 1.20.0`                           | 应用市场与发布链路，未取得当前共享 SOURCE 增量证据                                                                      | 仅登记后台版本；无主题前台契约，不写成主题适配                |
| `data-studio`                | `1.0.0-alpha.9 → 1.1.0`（技能证据至 1.0.0） | 1.0.0 增加 JSON/树模式、模型校验、草稿保留和导入提示；当前版本超出共享增量证据                                          | 仅登记后台版本；无主题页面，不写成主题适配                    |
| `ai-foundation`              | `1.4.0 → 1.5.0`                             | AI 基础依赖与 SDK 能力，当前启动依赖问题记录在运行态证据中                                                              | 仅登记后台依赖；不把依赖启动问题写成主题适配缺口              |
| `PluginBytemd`               | `1.9.0 → 1.11.0`（技能证据至 1.10.0）       | 1.10.0 标题自定义 ID 与附件替代文本；当前版本超出共享增量证据                                                           | 仅登记编辑器版本；无主题专属运行时                            |
| `alist-integration`（AList） | `1.2.0 → 1.2.0`                             | 附件存储后端；未取得当前共享 SOURCE 增量证据                                                                            | 仅登记存储版本；AList 后台行为不属于主题适配                  |
| `PluginS3ObjectStorage`      | `1.17.0 → 1.17.0`                           | S3 协议附件存储后端；未取得当前共享 SOURCE 增量证据                                                                     | 仅登记存储版本；无主题页面，不写成主题适配                    |
| `chenhe-lsky-pro`            | `1.1.2 → 1.1.2`                             | 兰空图床附件存储后端；未取得当前共享 SOURCE 增量证据                                                                    | 仅登记存储版本；无主题页面，不写成主题适配                    |
| `editor-emoji`               | `1.1.0 → 1.2.0`                             | 编辑器扩展；未取得当前共享 SOURCE 增量证据                                                                              | 仅登记编辑器版本；前台沿用正文渲染                            |
| `hybrid-edit-block`          | `1.7.0 → 1.8.0`                             | Markdown/HTML 内容块编辑器；未取得当前共享 SOURCE 增量证据                                                              | 仅登记编辑器版本；不增加主题入口                              |
| `log-viewer`                 | `1.3.1 → 1.4.0`                             | 后台日志查看；未取得当前共享 SOURCE 增量证据                                                                            | 仅登记后台版本；无主题页面                                    |
| `page-cache`                 | `1.6.0 → 1.6.0`                             | 页面缓存基础设施；未取得当前共享 SOURCE 增量证据                                                                        | 仅登记后台版本；不等同于主题缓存兼容验收                      |

### 已确认的上游新增功能

以下内容来自插件官方发行说明，专门区分“插件新增功能”和“主题是否需要改动”。

| 插件版本                                                                                                       | 上游新增或修复                                                                                   | 主题处理                                                              |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| [`PluginLinks 2.6.0`](https://github.com/halo-sigs/plugin-links/releases/tag/v2.6.0)                           | Console 迁移 Halo 2.28 组件，最低 Halo 版本提升到 2.28，样式改用 Cascade Layers 和 Halo 设计令牌 | 主题前台契约未变，Halo 2.28 设置数组单独完成适配                      |
| [`PluginMoments 1.19.0`](https://github.com/halo-sigs/plugin-moments/releases/tag/v1.19.0)                     | 新增发布时间选择器、按名称删除瞬间的 MCP 工具，日期筛选增加预设                                  | 主题消费的列表、作者和媒体结构未变，已复验                            |
| [`PluginCommentWidget 3.6.0`](https://github.com/halo-dev/plugin-comment-widget/releases/tag/v3.6.0)           | 修复 Halo 2.28 深色模式下评论内容、高亮、回复编辑和表情选择器样式                                | 继续使用官方初始化和 CSS 变量，已复验                                 |
| [`shiki 1.5.2`](https://github.com/halo-sigs/plugin-shiki/releases/tag/v1.5.2)                                 | 升级 Shiki 到 4.6.0，提供 `shiki-code` 的 simple/mac 变体                                        | 继续使用官方 `<shiki-code>` 入口，已复验                              |
| [`PluginSearchWidget 1.8.0`](https://github.com/halo-dev/plugin-search-widget/releases/tag/v1.8.0)             | 修复搜索框打开时页面抖动，关闭后焦点回不到触发按钮的问题                                         | 主题保留搜索入口和触发按钮，插件内部交互修复直接生效                  |
| [`plugin-katex 3.0.0`](https://github.com/halo-sigs/plugin-katex/releases/tag/v3.0.0)                          | 公式配置和资源注入方式变化，旧内容需要按插件说明调整配置                                         | 主题正文/文档切页渲染已适配，旧文章迁移仍由插件配置负责               |
| [`schedule-calendar 3.5.0`](https://github.com/sunnyhmz7010/halo-plugin-schedule-calendar/releases/tag/v3.5.0) | 公开页面改由 Thymeleaf 模板委托，移除公开页开关，增加站点 favicon 继承                           | 主题独立路由和整页导航已适配                                          |
| [`PluginContactForm 2.1.2`](https://www.halo.run/store/apps/app-gSebd/releases)                                | 收件箱新增提交者 ID 复制，修复复选框提交条件和选项数量验证，更新现代表单浮层组件                 | embed、loader、浮层宿主和离页清理已核对，当前无公开表单配置           |
| [`dishes 1.0.5`](https://github.com/Avrinbai/halo-plugin-dishes/releases/tag/v1.0.5)                           | 修复收到 HTML 而非 JSON 的问题                                                                   | `/dishes` SPA 可挂载，Logo 404 属于插件资源问题                       |
| [`PluginLive2d 2.2.0`](https://github.com/LIlGG/plugin-live2d/releases/tag/v2.2.0)                             | AI 对话结果支持 Markdown，支持移动端展示，优化右侧工具栏                                         | 主题层级和移动端 Web Component 已适配，提示 JSON 404 属于插件资源问题 |

## 增量完整性结论

- **版本登记完整性**：47 个已安装项均已盘点，33 个进入主题契约，14 个属于后台、存储或编辑器范围。主题契约唯一定义来源见 [`scripts/plugin-contracts.mjs`](../../../scripts/plugin-contracts.mjs)（`verify:plugin-versions` 动态对照站点实际安装清单）。
- **主题适配完整性**：已覆盖本轮识别出的主题可见增量，并将插件自身 404 与未验证业务单独标出。当前不能把全部插件功能或全部业务流程标为完成。
- **插件新增功能范围**：文档只把官方发行说明中确认的功能列为新增。后台、存储、编辑器和权限功能归插件负责，不写成主题已实现。
- **插件自身问题**：`dishes 1.0.5` 的 `dishes-frontend/logo.png` 和 `PluginLive2d 2.2.0` 的 `live2d-tips.json` 返回 404，主题不修改官方插件包。

## 新版本标记规则

项目插件技能要求把“接口基线”和“实际回归版本”分开记录。

| 字段              | 含义                   | 新版更新时的处理                                                                                                           |
| ----------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `contractVersion` | 主题依赖的最低接口基线 | 只有插件接口、路由、Finder、Web Component 或公开变量变化时才更新                                                           |
| `testedVersion`   | 已实际回归的插件版本   | 新版本完成冒烟和浏览器回归后更新                                                                                           |
| `status`          | 契约完成度             | `compatible-tested` 表示当前 `testedVersion` 有运行证据，`confirmed` 表示只有源码契约证据，`inferred` 表示需要继续实机确认 |

标准流程如下：

1. 先运行 `pnpm run verify:plugin-versions`。
2. 输出 `newer` 时，先核对新版路由、资源、API、Web Component 和切页生命周期。
3. 跑 `pnpm run verify:plugins:deep`，必要时补真实浏览器回归。
4. 通过后更新 [plugin-contracts.mjs](../../../scripts/plugin-contracts.mjs) 的 `testedVersion` 和 `status`。
5. 接口基线发生变化时，再同步更新模板契约标记和 `contractVersion`。
6. 最后同步 [verify-plugin-pages.mjs](../../../scripts/verify-plugin-pages.mjs)、运行审计和本文件。

模板标记沿用以下格式：

```html
<!-- plugin-contract: PluginId; contract-version: X.Y.Z; tested-version: A.B.C; status: compatible-tested; source: docs/system/adaptation/plugin-adaptation.md -->
```

页面根元素也可以使用 `data-plugin-*-contract`。标记的是主题消费的接口契约，不是简单把插件安装版本写进每个页面。安装版本统一以 `testedVersion` 和版本巡检结果为准。

### 是否每次升级都要改页面标记

不需要把安装版本机械地写进所有页面。页面标记只回答“主题依赖哪个插件接口”，版本巡检和 `testedVersion` 才回答“当前安装版本是否已经实际回归”。

- 只有接口、路由、Finder、Web Component 或公开 CSS 变量发生变化时，才提高 `contractVersion`，并同步受影响模板的契约标记。
- 只有插件版本提高且完成当前版本回归时，才更新 `testedVersion` 和 `status`。
- 仅后台功能新增，且没有主题前台入口时，只登记版本，不增加模板标记。
- `PluginLinks>=2.2.1`、`PluginMoments>=1.16.1` 这类页面属性是单个能力的最低版本门槛，可以低于插件整体的 `contractVersion`。

## 当前运行态审计

以下数字来自本轮 Halo 2.28.1 API 读取和页面复验。

- 已登记插件 `47` 个，其中 `43` 个已启动，`4` 个禁用，未发现运行态失败阶段。
- `PluginContactForm 2.1.2`、`dishes 1.0.5`、`PluginLive2d 2.2.0`、`ai-assistant 3.1.0` 当前禁用，因此不计入前台通过数。
- 本轮核心兼容 `29/29`，站点属性 `37/37`，高风险检查 `runtimePassed=36`、`staticPassed=12`、`1` 项跳过、`0` 项失败。Contact Form 仅完成静态生命周期检查，未发现已发布表单。详情页渲染通过不等于真实提交、支付、解锁或登录业务通过。
- 临时启用当前禁用插件做前台边界复验后，`dishes 1.0.5` 的 `/dishes` 应用、`PluginLive2d 2.2.0` 的看板娘 Web Component 可挂载，`PluginContactForm 2.1.2` 的 loader 可加载，但测试站没有已发布表单。`PluginLive2d` 使用带查询参数的独立请求规避既有页面缓存，复验结束后三者均恢复禁用。浏览器同时记录到插件自身资源 `/plugins/dishes/assets/dishes-frontend/logo.png` 与 `/plugins/PluginLive2d/assets/static/live2d-tips.json` 返回 404，这两项均属于插件资源路径问题，主题不修改插件包。
- Halo 2.28 后台主题设置页面已实际打开「公共组件」，规则项编辑弹窗可打开并取消，11 组数组容器中已渲染的项均带有编辑和删除增强标记。保存写入未执行，避免改变当前主题配置。
- 4 个本地 JAR 未被 Halo 注册：`flow-post 1.1.4`、`plugin-mail-template 1.1.6`、`plugin-thyuu-embed 1.1.4`、`static-pages 1.0.0-alpha.7`。它们属于本地插件目录清理项，本轮不修改、不升级，也不纳入主题适配结论。
- 本轮已补齐详情页、投票、文本图表、Shiki、超链接卡片、Lottery 组件和维护页的本地默认测试目标，并完成真实瞬间发布、KaTeX 公式页、KaTeX 全量迁移扫描和限制阅读 separator/匿名口令解锁。主题侧没有剩余可直接补齐项。Lottery 参与、Passkey/WebAuthn、限制阅读登录/微信/付费授权、支付回调属于真实账号、验证码、凭据或第三方沙箱依赖。LDAP、OAuth2、社交登录和联系表单因本地未配置或已禁用，标记为不适用。NCM 1.0.7 已完成实际播放、歌词胶囊和队列入口复验。
- 本轮追加 Chromium 与 WebKit 浏览器回归新增 4 项/浏览器（覆盖长文懒加载与灯箱、KaTeX 首屏/切页、联系表单与限制阅读新版全局宿主清理、`?comment-page=` 首屏立即挂载且滚动防重），全量 `verify:browser` 含瞬间/性能/回归套件合计 `38 passed / 0 failed`。另已完成临时瞬间发布读取清理与 KaTeX 全量内容格式扫描（一次性本地脚本已移除）。

## 后台与编辑器插件登记

以下插件已登记，但没有独立前台路由、主题 Web Component 或主题专属样式入口。它们按“无需主题适配”登记，是否启用和运行以站点盘点为准，功能由 Halo 后台或插件自身负责。

| 插件                    | 版本     | 登记结论                           |
| ----------------------- | -------- | ---------------------------------- |
| `ai-foundation`         | `1.5.0`  | AI 基础能力与插件依赖，无主题页面  |
| `alist-integration`     | `1.2.0`  | 附件存储后端，无主题页面           |
| `app-store-integration` | `1.20.0` | 后台应用市场与发布链路，无主题页面 |
| `backup-improved`       | `1.7.0`  | 后台备份与远端同步，无主题页面     |
| `chenhe-lsky-pro`       | `1.1.2`  | 附件存储后端，无主题页面           |
| `content-tools`         | `1.10.0` | 后台内容处理，无主题专属运行时     |
| `data-studio`           | `1.1.0`  | 后台数据管理，无主题页面           |
| `editor-emoji`          | `1.2.0`  | 编辑器扩展，无主题前台入口         |
| `hybrid-edit-block`     | `1.8.0`  | 编辑器内容块，前台沿用通用正文渲染 |
| `log-viewer`            | `1.4.0`  | 后台日志查看，无主题页面           |
| `mcp-server`            | `1.5.0`  | MCP API 服务，无主题页面           |
| `page-cache`            | `1.6.0`  | 页面缓存基础设施，不提供主题界面   |
| `PluginBytemd`          | `1.11.0` | 编辑器实现，无主题专属运行时       |
| `PluginS3ObjectStorage` | `1.17.0` | 附件存储后端，无主题页面           |

`PluginLive2d` 与 `dishes` 虽然当前禁用，已完成一次临时启用的前台挂载验收。`PluginContactForm` 当前禁用且没有已发布表单，主题侧生命周期已核对，提交与上传不适用。认证三插件当前按通用认证网关契约接入，LDAP source 为空，OAuth2/社交提供方未配置有效凭据，主题侧无需新增适配。瞬间已通过 UC API 完成一次临时创建、公开读取、列表检出并清理；前台发布弹窗交互仍待单独实测。详情页由 `verify:plugins` 运行时自动发现首个公开实体（`MAINTENANCE_PAGE_URL` 默认 `/maintenance`）；投票、文本图表、Shiki、超链接卡片、Lottery、联系表单、AI 摘要与限制阅读依赖对应环境变量指定样例页，未配置时如实输出 `NOT-COVERED`。限制阅读已使用临时文章完成 separator、口令组件和匿名解锁实测并自动清理（一次性本地脚本已移除）。

### 共享技能 SOURCE.md 边界

当前 47 项中有 26 项能在最新共享技能 `SOURCE.md` 找到对应文档基线。`sourceVersion` 只表示技能文档版本，不能替代 `contractVersion`、`testedVersion` 或站点运行态。8 个主题契约（`dishes`、`schedule-calendar`、`maintenance`、`PluginLive2d`、`PluginSitemap`、`plugin-ldap-login`、`plugin-oauth2`、`plugin-social-login`）没有专属活跃 SOURCE，本地登记已补齐并明确为静态契约，不能标记为共享 SOURCE 已覆盖。技能索引中另有 6 项尚未安装，分别为 `ai-page-builder`（模板层保留静态预留，不计入 33 项已装主题契约）、`plugin-friends`、`PluginHighlightJS`、`link-submit`、`steamview`、`PluginUmami`，均不计入 47 项站点库存。

`mcp-server`、`content-tools`、`data-studio` 和 `PluginBytemd` 的共享增量证据分别只覆盖到 `1.3.3`、`1.9.0`、`1.0.0` 和 `1.10.0`，当前登记版本更高。这里保留“证据范围”和“已装版本”的差异，不把未核查的后续版本写成主题适配结论。

`lottery` 的已装版本为 `1.1.0`，共享技能当前基线为 `1.0.2`。本轮已验证 1.1.0 资源、`<lottery-card>` 宿主和无效活动空态。真实活动的匿名参与会进入邮箱验证码分支，当前测试站启用了邮箱验证，没有可安全复用的验证码，因此不伪造参与成功。

`PluginContactForm` 的 SOURCE/current 与主题静态契约 `contractVersion` 均已对齐至 `2.1.2`（覆盖新版全局浮层宿主与 Shadow DOM 变量）；插件当前禁用，站点没有已发布表单，状态维持 `confirmed`，提交与上传不适用。

> `halo:footer`、`halo:captcha` 与 `pluginFinder.available(...)` 为平台扩展点，不单列版本契约。详细源码引用见 [plugin-contracts.mjs](../../../scripts/plugin-contracts.mjs)。

## 商城验证边界

- **已核验**（历史 Halo Pro `2.27.4` 记录）：目录筛选/排序/分页、全出血悬停画廊与开关、后台宽高比/列数/`page_size`、首页 Bento 与侧栏小卡（`?skyShopShowcase=1|card`）、详情页与 3D 环视、购物车、会员建单、订单明细、虚拟交付下载与确认收货（含 15s 超时恢复）。
- **待验**：**游客下单**与**第三方支付渠道回调**（测试站关闭游客结算且无第三方沙箱），矩阵保留 `confirmed`。

## 重点兼容点

| 插件 / 能力                    | 关键约束                                                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `PluginLinks`                  | 列表/RSS 需 `>= 2.2.1`；访客申请需 `>= 2.3.0` 且开启 `linkApplicationEnabled`。旧 `plugin-friends` 已退役，改用 `/links?view=friends`。 |
| `PluginMoments`                | 已删除作者可能为空，模板须降级；作者页调用前检查 `>= 1.16.1`。                                                                          |
| `plugin-docsme`                | 评论主体为 `doc.halo.run/DocTree/{docTree.name}`。                                                                                      |
| `plugin-douban`                | 封面防盗链需在插件后台配置图片代理。                                                                                                    |
| `auth-passkey`                 | 登录表单须保留 `.halo-form` 与插件认证片段。                                                                                            |
| `dishes` / `schedule-calendar` | 自定义路由的菜单项须加 `data-no-swup`。                                                                                                 |
| `AList`                        | 不作为瞬间前端发布存储后端。                                                                                                            |

## 推荐灯箱配置（LightGallery）

| 路径匹配                                         | 选择器                 |
| ------------------------------------------------ | ---------------------- |
| `/photos`                                        | `#photo-grid`          |
| `/photos/**`                                     | `.photo-detail-viewer` |
| `/moments`、`/moments/**`                        | `.moment-media`        |
| `/archives/**`、`/docs/**`、`/about`、`/privacy` | `#article-content`     |

## 验证命令

```bash
pnpm run verify:plugin-versions         # 核对站点插件版本（严格模式加 -- --strict）
pnpm lint && pnpm build-only            # 静态检查、属性测试与构建
pnpm verify:plugins                     # 核心插件页只读冒烟
pnpm verify:plugins:deep                # 深度页面与公开 API 冒烟
```

可选环境变量：`PHOTO_DETAIL_URL`、`MOMENT_DETAIL_URL`、`DOC_DETAIL_URL`、`VOTE_PAGE_URL`、`TEXT_DIAGRAM_PAGE_URL`、`CONTACT_FORM_PAGE_URL`、`AI_SUMMARY_PAGE_URL`、`SHIKI_PAGE_URL`、`HYPERLINK_CARD_PAGE_URL`、`LOTTERY_PAGE_URL`、`RESTRICTED_READING_PAGE_URL`、`BANGUMI_VALIDATE_INVALID=1`。
