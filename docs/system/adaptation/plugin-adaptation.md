# 插件适配状态

唯一支持基线为 Halo Pro `2.28.1` 与下表插件契约版本，不兼容旧版。历史 2.2.x / 早期运行态原始 JSON 与阶段报告归档于 `v3.0.6` 及更早 Git 标签。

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
| `auth-passkey 3.0.0`        | 契约升至 `3.0.0`，补齐 `#passkey-error`/`#passkey-warn` 钩子、移除 `2.0.0` 绕过并对齐 `@layer halo-plugins.auth-passkey`（`gap: 0.5rem`），补充控制台独立启用提供者说明 | 本机 `3.0.0` 实页双入口与模拟取消点击通过（真凭据未配置） |
| `lottery 1.1.1`             | 确认零消费 `sourceToken`/`drawSource` 与 `/recover`；保留 `<lottery-card>` 宿主与明暗变量                                                                 | 本机 `1.1.1` 实页空态与明暗变量通过（未触发参与/验证码/开奖） |
| `text-diagram 1.6.0`        | 同步 `data-theme` 优先判定、`prepareTextDiagramSources` `WeakMap`、防双渲染、先加载后替换 SVG、原子串行队列与显式 `light` 对称判定                      | 本机 `1.6.0`（Mermaid 13.x）实页动态重绘、独立页注入与 RSS 边界通过 |
| `plugin-docsme 1.13.0`      | 全量 template/finder/fragment 契约与门槛升至 `1.13.0`；项目卡片链接补齐 `data-multilingual-ignore`，`doc.js` 加固多语言版本切换基路径匹配 | 已实现静态契约与门控对齐；`testedVersion` 维持 `1.12.0`（多语言实站待验） |
| `plugin-katex 3.1.1`        | 契约与印章升至 `3.1.1`（`3.1.1` 修复 `inline_selector` 默认尾引号缺陷），保留预渲染 `span.katex-inline` / `div.katex-block` 内联间距 `style` 与 MathML | 本机 `3.1.1` 资源与夹具通过；`testedVersion` 维持 `3.0.0` |
| `restricted-reading 1.10.0` | 契约与印章升至 `1.10.0`，确认 7 类 `body > content-restrict-*` 宿主与 `.color-scheme-dark` 类同步未变                                                     | 本机 `1.10.0` 资源与暗色同步通过；`testedVersion` 维持 `1.9.4` |
| `plugin-ncm 1.0.13`         | 契约/门槛/印章升至 `1.0.13`（`1.0.13` 为 57 项内部稳定性修复与 161 项死代码清理，前台与接口零变更）；延续零轮询公开只读接口与代理封面 `?ticket=` 保留 | 已实现静态契约与门控对齐；`testedVersion` 维持 `1.0.10` |
| `PluginMoments 1.20.1`      | 契约/门槛/印章升至 `1.20.1`（`1.20.1` 为纯控制台更新：仪表盘「发布瞬间」小组件与行内评论 Vue Query 缓存隔离，前台零变更）；延续 `1.20.0` `extras.html` `th:text` 渲染 `spec.emotion`/`spec.followUps` 与多语言链接 | 已实现静态契约与门控对齐；`testedVersion` 维持 `1.19.0` |
| `PluginPhotos 2.2.1`        | 契约/门槛/印章升至 `2.2.1`（`2.2.1` 为纯控制台修复：外链缩略图 `@error` 回退原图与 `VTag` 尺寸调整，前台零变更）；延续 `2.2.0` `group` 模型消费、同名覆写与 EXIF 判空 | 已实现静态契约与门控对齐；`testedVersion` 维持 `2.1.2` |
| `PluginSitemap 1.5.0`       | 契约与印章升至 `1.5.0`（`1.5.0` 新增 Halo 商城版内置 `sitemap-products-source` / `/sitemaps/products-{page}.xml` 并将 `plugin-sdk` 保留名扩至 6 个，主题 `/sitemap.xml` 与 `/robots.txt` 零变更） | 已实现静态契约对齐，运行态业务未验 |
| `plugin-bilibili-bangumi 1.5.1` | 契约/门槛/印章升至 `1.5.1`，保留 `referrerpolicy="no-referrer"` 与 SQLite 缓存路由消费，按 `>=1.5.1` 门控展示可选 `myScore`/`myRemark`               | 已实现静态契约与门控对齐；`testedVersion` 维持 `1.4.1` |
| `PluginContactForm 2.2.0`   | 契约与印章升至 `2.2.0`，补强双代 CSS 变量与 `color-scheme` 未分层优先级（保留 `--halo-contact-form-stack-offset` 继承），离页清理全部 10 类全局宿主     | 已实现静态适配，插件当前禁用，Halo 2.28 语义主题色与运行态待验 |
| `ai-assistant 3.1.0`        | 仅保留摘要宿主与资源加载静态适配（未实现 RAG 路径离页清理）                                                                                                | 插件当前禁用，未纳入本轮运行态验收 |
| `seo-tools 1.12.1`          | 契约/门控/印章升至 `1.12.1`（`1.12.1` 为控制台页面边距对齐与 FreeBSD SQLite 修复，前台 Head 协议未声明变更，闭源发行须人工复核）                         | 已实现静态契约与门控对齐；`testedVersion` 维持 `1.12.0` |
| `PluginCommentWidget 3.6.0` | 桥接 `--halo-cw-mark-bg-color` 高亮背景变量，保留 `comment-page` 分页参数并在带参时立即挂载评论宿主                                                        | 已实现，契约与实测均为 `3.6.0`                |
| Halo `2.28.1` / `2.28.2`    | 最低核心维持 `>=2.28.1`；注册页兼容原生 `agreementPages`（#48），直读 `site.darkLogo`，长图文非首屏懒加载（#47）；静态核对 `2.28.2` `HaloTrackerProcessor` 属性转义与预览权限加固对主题零破坏 | 已实现，构建与核心兼容测试通过（`2.28.2` 待真机复核） |
| `ai-page-builder 1.3.0`     | `templates/layout.html` 保留 `layout :: html(head, content)` 签名并对 `plugin:ai-page-builder:ai-page-builder` 放开通栏宽度限制                            | 未安装静态预留，不计入 33 项已装主题契约与 47 项站点库存 |

其余版本增量经核对属于前台契约未变化、插件内部修复或后台能力。主题不重复实现插件自身逻辑，也不修改官方插件 JAR。

## 契约矩阵

- `confirmed`：源码契约已核对，待补全完整运行态回归。
- `compatible-tested`：`testedVersion` 有真实站点回归记录（不代表自动覆盖新版或后台写入）。
- `inferred`：已按新契约实现，需真站补验。

| 插件                      | 适配面                                                                                             | 契约版本 | 实测版本 | 状态                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------- | -------- | -------- | ---------------------------------------------------------- |
| `Halo 商城版`             | 目录、详情、购物车、结算、收银台、订单与首页 Bento / 侧栏小卡                                      | `2.28.1` | -        | `confirmed`，2.28.1 模板/边界已复验，历史 2.27.4 完整建单，游客下单和第三方支付回调待验 |
| `PluginLinks`             | 五套目录布局、RSS 动态、访客申请、留言与状态                                                       | `2.6.0`  | `2.6.0`  | `compatible-tested`，2.28.1 公开接口复验                   |
| `PluginPhotos`            | 图库瀑布流、无限滚动、详情（含 `core.halo.run/Photo` 评论区）与 GLightbox                             | `2.2.1`  | `2.1.2`  | `compatible-tested`                                        |
| `PluginMoments`           | 列表/详情、可选 `emotion`/`followUps`、多语言链接、媒体、作者降级与前台发布（UC API 创建/公开读取/清理已验，前台发布弹窗交互待验） | `1.20.1` | `1.19.0` | `compatible-tested`                                        |
| `plugin-docsme`           | 文档中心（项目卡片 `data-multilingual-ignore`）、目录、正文、`DocTree` 评论主体与站点地图来源（`/sitemaps/docsme-1.xml`） | `1.13.0` | `1.12.0` | `compatible-tested`，`1.12.0` 列表/目录/详情与 sitemap 复验 |
| `plugin-bilibili-bangumi` | 追番页（含 `>=1.5.1` 门控 `myScore`/`myRemark` 展示）与侧栏卡片                                    | `1.5.1`  | `1.4.1`  | `compatible-tested`                                        |
| `plugin-douban`           | 展馆/目录、筛选与历史恢复（扁平 DTO）                                                       | `1.2.7`  | `1.2.7`  | `compatible-tested`                                        |
| `equipment`               | 官方分组/分页与双面 3D 卡片（无装备评论）                                                          | `1.1.1`  | -        | `confirmed`                                                |
| `steam`                   | 游戏库、热力图、空封面与 `delisted` 状态                                                           | `1.0.0`  | -        | `inferred`                                                 |
| `seo-tools`               | Head 单一所有权与 SSR 降级                                                                         | `1.12.1` | `1.12.0` | `compatible-tested`，`1.12.0` 2.28.1 Head 复验，`1.12.1` 静态对齐 |
| `PluginFeed`              | RSS 自动发现与 `/feed.xml`                                                                         | `1.5.0`  | `1.5.0`  | `compatible-tested`                                        |
| `PluginSearchWidget`      | 顶部导航搜索入口                                                                                   | `1.8.0`  | `1.8.0`  | `compatible-tested`                                        |
| `PluginCommentWidget`     | `halo:comment` 宿主、3.6 配色变量（含 `--halo-cw-mark-bg-color`）、`comment-page` 分页同步与懒挂载 | `3.6.0`  | `3.6.0`  | `compatible-tested`                                        |
| `shiki`                   | 代码高亮、simple/mac 变体、换行、明暗切换与切页归一化                                              | `1.5.2`  | `1.5.2`  | `compatible-tested`                                        |
| `PluginLightGallery`      | 文章、图库、瞬间、文档图片灯箱（GLightbox 接管）                                                   | `1.2.1`  | `1.2.1`  | `compatible-tested`                                        |
| `auth-passkey`            | 登录页原页 Passkey 链接与 `?method=passkey` 双入口、`.halo-form`/`.pill-items`/`#passkey-warn`/`#passkey-error` 钩子、`@layer` 样式对齐与 OIDC/`remember-me` 保留 | `3.0.0`  | -        | `confirmed`，`3.0.0` 实页双入口与模拟取消点击通过（真凭据未配置） |
| `online`                  | 侧栏在线统计与离页取消                                                                             | `1.0.5`  | -        | `confirmed`                                                |
| `vote`                    | 正文投票块配色变量                                                                                 | `1.1.3`  | -        | `confirmed`                                                |
| `text-diagram`            | 文章、独立页与文档 Mermaid 13.x / PlantUML 容器、`data-theme` 优先暗色判定与动态重绘               | `1.6.0`  | `1.6.0`  | `compatible-tested`，2.28.1 实页动态重绘与独立页注入通过   |
| `PluginContactForm`       | 正文宿主、Shadow DOM 双代变量与 `color-scheme`、embed/loader 及全部 10 类全局浮层离页清理（插件禁用，本地已装 `2.1.2`） | `2.2.0`  | -        | `confirmed`，插件当前禁用                                  |
| `ai-assistant`            | 文章摘要宿主、RAG UI 官方模块与既有摘要读取（RAG 离页清理未实现）                                      | `3.1.0`  | -        | `unconfirmed`，Halo 2.28.1 下插件启动缺少 AI Foundation 类 |
| `editor-hyperlink-card`   | 块级/行内超链接卡片宿主                                                                            | `1.10.0` | -        | `confirmed`                                                |
| `plugin-katex`            | 正文/文档行内与块级公式（含 `3.1.0+` 预渲染内联间距 `style` 与 MathML）、官方资源和切页重执行        | `3.1.1`  | `3.0.0`  | `compatible-tested`，`3.1.1` 资源与夹具通过                |
| `lottery`                 | `<lottery-card>` 宿主布局（`1.1.1` 无自定义 API/`recover` 消费）                                   | `1.1.1`  | `1.1.1`  | `compatible-tested`，`1.1.1` 无效活动空态与明暗变量通过    |
| `restricted-reading`      | answer/mp/pay/base/loading/toast 弹层暗色与离页清理（`1.9.4` 匿名口令解锁已验）                    | `1.10.0` | `1.9.4`  | `compatible-tested`，`1.10.0` 资源与暗色同步通过           |
| `dishes`                  | `/dishes` 独立 SPA（整页导航）                                                                     | `1.0.5`  | `1.0.5`  | `compatible-tested`                                        |
| `schedule-calendar`       | `/schedule-calendar` 独立页（整页导航）                                                            | `3.6.0`  | `3.6.0`  | `compatible-tested`                                        |
| `plugin-ncm`              | 音乐卡片（统一 `.music-card[data-music-card]`）、播放器脚本、歌词胶囊、播放队列和 Swup 交接         | `1.0.13` | `1.0.10` | `compatible-tested`                                        |
| `maintenance`             | 独立维护页模板                                                                                     | `1.1.0`  | -        | `confirmed`                                                |
| `PluginLive2d`            | 全局看板娘层级、fixed 定位与移动端悬浮控件避让                                                     | `2.2.0`  | `2.2.0`  | `compatible-tested`                                        |
| `PluginSitemap`           | `/sitemap.xml`、`/robots.txt` 与 SEO Head 入口                                                     | `1.5.0`  | -        | `confirmed`，静态契约已登记，运行态业务未验                |
| `plugin-ldap-login`       | 认证网关动态登录表单与主题外壳                                                                     | `1.3.0`  | -        | `confirmed`                                                |
| `plugin-oauth2`           | OAuth2 回跳提示与认证网关外壳                                                                      | `1.7.2`  | -        | `confirmed`                                                |
| `plugin-social-login`     | 社交登录提供方、remember-me 转发与认证网关外壳                                                     | `1.7.0`  | -        | `confirmed`                                                |

## Halo Pro 2.28.1 适配结论

| 项目         | 结论                                                                                                                                                                                                  |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 核心版本     | 本地 Halo Pro `2.28.1` 已启动，主题页面与公开插件页面按当前运行态复验；支持注册协议校验（#48）、独立深色 Logo 与 ALTCHA 3.2.3                                                |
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
| `PluginMoments`              | `1.20.0 → 1.20.1`                           | 纯控制台更新：新增仪表盘「发布瞬间」小组件（#214）与按瞬间隔离行内评论/回复 Vue Query 缓存（#217）；前台路由、模板、`momentFinder`、公开 REST API、RSS 与 Sitemap 零变化 | 契约/门槛/印章升至 `1.20.1`，前台无需改动；延续 `1.20.0` `extras.html` 与多语言适配，`testedVersion` 维持 `1.19.0` |
| `plugin-docsme`              | `1.10.3 → 1.11.0`                           | 控制台与移动端修复，前台接口未声明变化，闭源发行需人工复核                                                              | 2.28.1 目录与深层详情通过，未覆盖授权模式                     |
| `PluginCommentWidget`        | `3.5.2 → 3.6.0`                             | 新增 `[data-theme="dark"]` 与 `--halo-cw-mark-bg-color`，`3.5.1+` 同步 `comment-page` 查询参数；修复 Halo 2.28 深色样式 | 已适配，契约升至 `3.6.0`，已桥接变量与分页守卫                |
| `shiki`                      | `1.5.1 → 1.5.2`                             | 升级 Shiki 4.6.0，保留 `shiki-code` 并提供 simple/mac 变体                                                              | 已适配，真实代码文章通过                                      |
| `plugin-ncm`                 | `1.0.7 → 1.0.9`                             | 新增网易云 Cookie 导入与免解绑更新、五音源失效原生通知（`plugin-ncm-binding-expired`）及 `/music/v1/providers` `effective` 绑定元数据；前台切面零破坏变更 | 主题不消费 `providers.effective` 保持零侵入；`1.0.9` 双全局 API、Swup 续播与文章卡片亮暗/降级回归通过 |
| `plugin-douban`              | `1.2.6 → 1.2.7`                             | DTO、类型接口和题材接口                                                                                                 | 已适配，列表和筛选通过                                        |
| `plugin-katex`               | `2.3.1 → 3.0.0`                             | 公式配置和资源注入方式变化，旧文章仍需按插件说明迁移                                                                    | 真实公式页、正文/文档切页渲染通过；扫描 56 篇文章和 3 个单页，无需重写 |
| `restricted-reading`         | `1.9.3 → 1.9.4`                             | 受限内容宿主、answer/mp/pay 弹窗和暗色切换                                                                              | 真实 separator 与匿名口令解锁已通过；登录、支付和微信授权仍属独立业务验收 |
| `seo-tools`                  | `1.12.0 → 1.12.1`                           | `requiresHalo >=2.28.0`；控制台页面边距对齐 Halo 规范与 FreeBSD SQLite 原生库加载修复；闭源发行未声明前台 Head/重定向/微信分享协议变更                  | 契约/门控/印章升至 `1.12.1`，闭源前台与微信/QQ 分享待真机复核；`testedVersion` 维持 `1.12.0` |
| `PluginPhotos`               | `2.2.0 → 2.2.1`                             | 纯控制台界面修复：图库网格/列表为外部图片缩略图补充 `@error` 失败回退原图（#95）并将列表 `VTag` 尺寸由 `xs` 调至 `md`（#94）；前台路由、模板、`group` 上下文、`photoFinder` 与公开 REST API 零变化 | 契约/门槛/印章升至 `2.2.1`，前台无需改动；`testedVersion` 维持 `2.1.2`    |
| `PluginSearchWidget`         | `1.7.1 → 1.8.0`                             | 修复搜索框打开时页面抖动和关闭后的焦点归还                                                                              | 已适配                                                        |
| `plugin-bilibili-bangumi`    | `1.4.1 → 1.5.1`                             | `/bangumis` 路由切换至只读本地 SQLite 缓存并自动排除隐藏条目，条目新增可选 `myScore`/`myRemark` 字段                   | 契约/门槛/印章已升至 `1.5.1` 并接入 `myScore`/`myRemark`；`testedVersion` 维持 `1.4.1` |
| `schedule-calendar`          | `3.5.0 → 3.6.0`                             | 独立页面入口和整页导航；前台路由契约保持不变                                                                            | 契约升至 `3.6.0`，整页导航已适配                              |
| `PluginContactForm`          | `2.1.3 → 2.2.0`                             | `requiresHalo >=2.28.0`（应用市场插件 `>=1.19.0`）；自动投放弹窗、内联触发按钮和公开表单改用 Halo 语义主题色并调整 CSS layer 适配 | 契约与印章升至 `2.2.0`，未分层双代变量与 `color-scheme` 覆盖亮/暗/自动三态并清理全部 10 类 `body > halo-contact-form*` 宿主；本地插件禁用（已装 `2.1.2`），闭源运行态待实站复核 |
| `dishes`                     | `1.0.3 → 1.0.5`                             | 公开 API、CSRF 重试、域名白名单、数据备份和前端标题能力在 1.0.4 增加，1.0.5 修复 HTML 误当 JSON                         | 主题入口已适配，插件 Logo 路径自身 404                        |
| `PluginLive2d`               | `2.1.0 → 2.2.0`                             | AI 对话结果支持 Markdown，支持移动端展示并优化右侧工具栏                                                                | 主题层级和移动端 Web Component 已适配，插件提示 JSON 自身 404 |
| `ai-assistant`               | `3.0.0 → 3.1.0`                             | 主题消费摘要宿主与官方 RAG UI；本地 Halo 2.28.1 启动时缺少 `JsonSchema$Builder`                                         | 主题契约已登记；插件启动阻塞不归因于主题适配                  |
| `PluginSitemap`              | `1.4.0 → 1.5.0`                             | 新增第 6 个内置数据源 `sitemap-products-source`（`products`，对应 `/sitemaps/products-{page}.xml`，读取 Halo 商城版 `LocalizableDataSource`，社区版安全返回空页），`plugin-sdk` 保留名扩至 6 个；主题 `/sitemap.xml` 与 `/robots.txt` 路由无破坏性变更 | 契约与印章升至 `1.5.0`，确认主题无硬编码子 sitemap 路径，运行态业务未验              |
| `editor-hyperlink-card`      | `1.9.2 → 1.10.0`                            | 块级/行内超链接卡片宿主与暗色变量契约同步                                                                               | 契约升至 `1.10.0`，静态契约已对齐                             |
| `auth-passkey`               | `2.0.0 → 3.0.0`                             | `requiresHalo >=2.28.0`；修复 `?method=passkey` 提交按钮事件绑定；`login_passkey.html` 内联 `<style>` 迁入 `@layer halo-plugins.auth-passkey`（`form:has(#passkey-error) button[type="submit"]` `gap: 0.5rem`）；新增必保 `#passkey-error`；说明插件启动不等于认证提供者已启用 | 已适配 `3.0.0` 契约与 DOM 钩子，本机 `3.0.0` 双入口与模拟取消点击通过（真凭据未配置） |
| `lottery`                    | `1.1.0 → 1.1.1`                             | `requiresHalo >=2.28.0`；`GET /lotteries/{name}` 中奖者脱敏为 `PublicWinner`（剥离 `sourceToken`/`drawSource`）；`POST /recover` 强制校验 `verificationCode`；用户中心 `page>=1`/`size<=100`；前台卡片与样式零变更 | 已复核全仓零消费脱敏字段或 `/recover`；本机 `1.1.1` 实页空态与明暗变量通过（未触发参与/开奖） |
| `text-diagram`               | `1.5.2 → 1.6.0`                             | `requiresHalo >=2.28.0`；Mermaid 升至 `^13.0.0`；新增独立页 `DefaultSinglePageContentHandler`；`JSInjector.java` 改为根元素 `data-theme="dark"\|"light"` 优先判定；`mermaid.min.js` 仍无 `?version=` 强缓存刷新参数 | 已适配并经本机 `1.6.0`（Mermaid 13.x）实页动态重绘、独立页注入与 RSS 边界通过 |
| `plugin-docsme`              | `1.12.0 → 1.13.0`                           | `requiresHalo >=2.28.0`；可选集成 `plugin-multilingual`，要求自定义项目列表卡片链接声明 `data-multilingual-ignore`（闭源发行无源码 diff） | 契约/门槛/印章升至 `1.13.0`，`docs-content.html` 与 `widgets/docs.html` 补齐 `data-multilingual-ignore` 且 `doc.js` 加固多语言基路径匹配；`testedVersion` 维持 `1.12.0` |
| `plugin-katex`               | `3.1.0 → 3.1.1`                             | `requiresHalo >=2.28.0`；修复 `settings.yaml` `inline_selector` 默认值尾引号缺陷（#46）；其余 MathML 预渲染、内联间距 `style` 与资源注入零变更        | 契约/印章/夹具升至 `3.1.1`；从 `<=3.1.0` 升级且保存过设置的站点仍须清理持久化旧值；`testedVersion` 维持 `3.0.0` |
| `restricted-reading`         | `1.9.4 → 1.10.0`                            | `requiresHalo >=2.28.0`；Console 迁至 Halo 2.28；7 类 `body > content-restrict-*` 宿主与 `.color-scheme-dark` 类同步机制未变 | 契约/印章升至 `1.10.0`、本机资源与暗色同步通过；`testedVersion` 维持 `1.9.4` |
| `plugin-ncm`                 | `1.0.12 → 1.0.13`                           | `requiresHalo >=2.28.1`；57 项内部缺陷修复（含 10 项 P1）与 161 项死代码清理；前台路由、`musicFinder`、小播放器、文章卡片与公开 API 零契约变更         | 契约/门槛/印章/单测夹具升至 `1.0.13`，前台无须改造；`testedVersion` 维持 `1.0.10` |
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
| [`PluginMoments 1.20.0`](https://github.com/halo-sigs/plugin-moments/releases/tag/v1.20.0)                     | 新增可选 `spec.emotion`（心情/天气/位置与 Open-Meteo 来源）、`spec.followUps` 纯文本后续记录、多语言投影与站点地图源 | 主题新增 `extras.html` 纯文本 `th:text` 渲染并兼容本地化分页/标签链接；`1.20.0` 实站待补验 |
| [`PluginCommentWidget 3.6.0`](https://github.com/halo-dev/plugin-comment-widget/releases/tag/v3.6.0)           | 修复 Halo 2.28 深色模式下评论内容、高亮、回复编辑和表情选择器样式                                | 继续使用官方初始化和 CSS 变量，已复验                                 |
| [`shiki 1.5.2`](https://github.com/halo-sigs/plugin-shiki/releases/tag/v1.5.2)                                 | 升级 Shiki 到 4.6.0，提供 `shiki-code` 的 simple/mac 变体                                        | 继续使用官方 `<shiki-code>` 入口，已复验                              |
| [`PluginSearchWidget 1.8.0`](https://github.com/halo-dev/plugin-search-widget/releases/tag/v1.8.0)             | 修复搜索框打开时页面抖动，关闭后焦点回不到触发按钮的问题                                         | 主题保留搜索入口和触发按钮，插件内部交互修复直接生效                  |
| [`plugin-katex 3.0.0`](https://github.com/halo-sigs/plugin-katex/releases/tag/v3.0.0)                          | 公式配置和资源注入方式变化，旧内容需要按插件说明调整配置                                         | 主题正文/文档切页渲染已适配，旧文章迁移仍由插件配置负责               |
| [`schedule-calendar 3.5.0`](https://github.com/sunnyhmz7010/halo-plugin-schedule-calendar/releases/tag/v3.5.0) | 公开页面改由 Thymeleaf 模板委托，移除公开页开关，增加站点 favicon 继承                           | 主题独立路由和整页导航已适配                                          |
| [`PluginContactForm 2.2.0`](https://www.halo.run/store/apps/app-gSebd/releases/app-release-7nalqi0f)            | 自动投放弹窗、内联触发按钮和公开表单改用 Halo 2.28 语义主题色并调整 CSS layer 适配 | 未分层双代变量、`color-scheme` 与 10 类全局宿主离页清理已对齐 `2.2.0` 静态契约；本地已装 `2.1.2` 且禁用，待 `2.2.0` 实站复核 |
| [`dishes 1.0.5`](https://github.com/Avrinbai/halo-plugin-dishes/releases/tag/v1.0.5)                           | 修复收到 HTML 而非 JSON 的问题                                                                   | `/dishes` SPA 可挂载，Logo 404 属于插件资源问题                       |
| [`PluginLive2d 2.2.0`](https://github.com/LIlGG/plugin-live2d/releases/tag/v2.2.0)                             | AI 对话结果支持 Markdown，支持移动端展示，优化右侧工具栏                                         | 主题层级和移动端 Web Component 已适配，提示 JSON 404 属于插件资源问题 |

## 增量完整性结论

- **版本登记完整性**：47 个已安装项均已盘点，33 个进入主题契约，14 个属于后台、存储或编辑器范围。主题契约唯一定义来源见 [`scripts/plugin-contracts.mjs`](../../../scripts/plugin-contracts.mjs)（`verify:plugin-versions` 动态对照站点实际安装清单）。
- **主题适配完整性**：已覆盖本轮识别出的主题可见增量，并将插件自身 404 与未验证业务单独标出。当前不能把全部插件功能或全部业务流程标为完成。
- **插件新增功能范围**：文档只把官方发行说明中确认的功能列为新增。后台、存储、编辑器和权限功能归插件负责，不写成主题已实现。
- **插件自身问题**：`dishes 1.0.5` 的 `dishes-frontend/logo.png` 和 `PluginLive2d 2.2.0` 的 `live2d-tips.json` 返回 404，主题不修改官方插件包。

## 新版本标记规则

| 字段 | 更新规则 |
| --- | --- |
| `contractVersion` | 采用当前运行态版本，同步模板标记、版本门槛、页面检查与契约矩阵 |
| `testedVersion` | 仅记录有实际回归证据的版本，历史记录保留原版本 |
| `status` | 按源码核对和运行证据标记，禁用或未验业务单列 |

升级时先运行 `pnpm run verify:plugin-versions`，核对路由、资源、API、组件和切页行为，再运行 `pnpm run verify:plugins:deep` 并补充浏览器回归。页面门槛与契约一致，如 `PluginLinks>=2.6.0`、`PluginMoments>=1.20.1`。

## 运行态审计（历史证据）

以下数字来自本轮 Halo 2.28.1 API 读取和页面复验。

- 已登记插件 `47` 个，其中 `43` 个已启动，`4` 个禁用，未发现运行态失败阶段。
- `PluginContactForm 2.1.2`、`dishes 1.0.5`、`PluginLive2d 2.2.0`、`ai-assistant 3.1.0` 当前禁用，因此不计入前台通过数。
- 本轮核心兼容 `29/29`，站点属性 `37/37`，高风险检查 `runtimePassed=36`、`staticPassed=12`、`1` 项跳过、`0` 项失败。Contact Form 仅完成静态生命周期检查，未发现已发布表单。详情页渲染通过不等于真实提交、支付、解锁或登录业务通过。
- 临时启用当前禁用插件做前台边界复验后，`dishes 1.0.5` 的 `/dishes` 应用、`PluginLive2d 2.2.0` 的看板娘 Web Component 可挂载，`PluginContactForm 2.1.2` 的 loader 可加载，但测试站没有已发布表单。`PluginLive2d` 使用带查询参数的独立请求规避既有页面缓存，复验结束后三者均恢复禁用。浏览器同时记录到插件自身资源 `/plugins/dishes/assets/dishes-frontend/logo.png` 与 `/plugins/PluginLive2d/assets/static/live2d-tips.json` 返回 404，这两项均属于插件资源路径问题，主题不修改插件包。
- Halo 2.28 后台主题设置页面已实际打开「公共组件」，规则项编辑弹窗可打开并取消，11 组数组容器中已渲染的项均带有编辑和删除增强标记。保存写入未执行，避免改变当前主题配置。
- 4 个本地 JAR 未被 Halo 注册：`flow-post 1.1.4`、`plugin-mail-template 1.1.6`、`plugin-thyuu-embed 1.1.4`、`static-pages 1.0.0-alpha.7`。它们属于本地插件目录清理项，本轮不修改、不升级，也不纳入主题适配结论。
- 本轮已补齐详情页、投票、文本图表、Shiki、超链接卡片、Lottery 组件和维护页的本地默认测试目标，并完成真实瞬间发布、KaTeX 公式页、KaTeX 全量迁移扫描和限制阅读 separator/匿名口令解锁。主题侧没有剩余可直接补齐项。Lottery 参与、Passkey/WebAuthn、限制阅读登录/微信/付费授权、支付回调属于真实账号、验证码、凭据或第三方沙箱依赖。LDAP、OAuth2、社交登录和联系表单因本地未配置或已禁用，标记为不适用。NCM 1.0.9 已完成实际播放、歌词胶囊、队列入口与文章卡片亮暗/降级复验。
- 本轮追加 Chromium 与 WebKit 浏览器回归新增 4 项/浏览器（覆盖长文懒加载与灯箱、KaTeX 首屏/切页、联系表单与限制阅读新版全局宿主清理、`?comment-page=` 首屏立即挂载且滚动防重），全量 `verify:browser` 含瞬间/性能/回归套件合计 `38 passed / 0 failed`。另已完成临时瞬间发布读取清理与 KaTeX 全量内容格式扫描（一次性本地脚本已移除）。

## 后台与编辑器插件登记

以下插件已登记，但没有独立前台路由、主题 Web Component 或主题专属样式入口。它们按“无需主题适配”登记，是否启用和运行以站点盘点为准，功能由 Halo 后台或插件自身负责。

| 插件                    | 版本     | 登记结论                           |
| ----------------------- | -------- | ---------------------------------- |
| `ai-foundation`         | `1.5.0`  | AI 基础能力与插件依赖，无主题页面  |
| `alist-integration`     | `1.2.0`  | 附件存储后端，无主题页面           |
| `app-store-integration` | `1.20.0` | 后台应用市场与发布链路，无主题页面 |
| `backup-improved`       | `1.8.0`  | 后台备份与远端同步，无主题页面     |
| `chenhe-lsky-pro`       | `1.1.4`  | 附件存储后端，无主题页面           |
| `content-tools`         | `1.10.0` | 后台内容处理，无主题专属运行时     |
| `data-studio`           | `1.1.0`  | 后台数据管理，无主题页面           |
| `editor-emoji`          | `1.2.0`  | 编辑器扩展，无主题前台入口         |
| `hybrid-edit-block`     | `1.8.0`  | 编辑器内容块，前台沿用通用正文渲染 |
| `log-viewer`            | `1.4.0`  | 后台日志查看，无主题页面           |
| `mcp-server`            | `1.6.0`  | MCP API 服务，无主题页面           |
| `page-cache`            | `1.6.1`  | 页面缓存基础设施，不提供主题界面   |
| `PluginBytemd`          | `1.11.0` | 编辑器实现，无主题专属运行时       |
| `PluginS3ObjectStorage` | `1.18.0` | 附件存储后端，无主题页面           |

`PluginLive2d` 与 `dishes` 虽然当前禁用，已完成一次临时启用的前台挂载验收。`PluginContactForm` 当前禁用且没有已发布表单，主题侧生命周期已核对，提交与上传不适用。认证三插件当前按通用认证网关契约接入，LDAP source 为空，OAuth2/社交提供方未配置有效凭据，主题侧无需新增适配。瞬间已通过 UC API 完成一次临时创建、公开读取、列表检出并清理；前台发布弹窗交互仍待单独实测。详情页由 `verify:plugins` 运行时自动发现首个公开实体（`MAINTENANCE_PAGE_URL` 默认 `/maintenance`）；投票、文本图表、Shiki、超链接卡片、Lottery、联系表单、AI 摘要与限制阅读依赖对应环境变量指定样例页，未配置时如实输出 `NOT-COVERED`。限制阅读已使用临时文章完成 separator、口令组件和匿名解锁实测并自动清理（一次性本地脚本已移除）。

### 共享技能 SOURCE.md 边界

当前 33 项主题契约中有 25 项能在最新共享技能 `SOURCE.md` 找到对应文档基线（另 4 项后台/编辑器插件仅有旧版增量证据，见下文）。`sourceVersion` 只表示技能文档版本，不能替代 `contractVersion`、`testedVersion` 或站点运行态。8 个主题契约（`dishes`、`schedule-calendar`、`maintenance`、`PluginLive2d`、`PluginSitemap`、`plugin-ldap-login`、`plugin-oauth2`、`plugin-social-login`）没有专属活跃 SOURCE，本地登记已补齐并明确为静态契约，不能标记为共享 SOURCE 已覆盖。技能索引中另有 6 项尚未安装，分别为 `ai-page-builder`（模板层保留静态预留，不计入 33 项已装主题契约）、`plugin-friends`、`PluginHighlightJS`、`link-submit`、`steamview`、`PluginUmami`，均不计入 47 项站点库存。

`mcp-server`、`content-tools`、`data-studio` 和 `PluginBytemd` 的共享增量证据分别只覆盖到 `1.3.3`、`1.9.0`、`1.0.0` 和 `1.10.0`，当前登记版本更高。这里保留“证据范围”和“已装版本”的差异，不把未核查的后续版本写成主题适配结论。

`lottery` 的共享技能基线、主题契约与本机已装版本均已对齐至 `1.1.1`（`requiresHalo >= 2.28.0`）；上游 `1.1.1` 仅收紧公开详情 `PublicWinner` 脱敏（剥离 `sourceToken`/`drawSource`）、`POST /lotteries/{name}/recover` 强制 `verificationCode` 校验及用户中心 `page>=1`/`size<=100` 边界，前台卡片与样式零变更。主题未消费上述接口或字段，本机 `8090` 已验证 `1.1.1` 资源、`<lottery-card>` 宿主升级和明暗变量（`testedVersion: "1.1.1"`）。真实活动的匿名参与会进入邮箱验证码分支，因此不伪造参与成功。

`PluginContactForm` 的 `SOURCE.md` 与主题静态契约 `contractVersion` 均已对齐至 `2.2.0`（覆盖双代 Shadow DOM 变量、`color-scheme` 未分层优先级与全部 10 类 `body > halo-contact-form*` 全局宿主清理）；本地测试站已装 `2.1.2` 且当前禁用、无已发布表单，状态维持 `confirmed`，Halo 2.28 语义主题色运行态、提交与上传待实站人工复核。

> `halo:footer`、`halo:captcha` 与 `pluginFinder.available(...)` 为平台扩展点，不单列版本契约。详细源码引用见 [plugin-contracts.mjs](../../../scripts/plugin-contracts.mjs)。

## 商城验证边界

- **已核验**（历史 Halo Pro `2.27.4` 记录）：目录筛选/排序/分页、全出血悬停画廊与开关、后台宽高比/列数/`page_size`、首页 Bento 与侧栏小卡（`?skyShopShowcase=1|card`）、详情页与 3D 环视、购物车、会员建单、订单明细、虚拟交付下载与确认收货（含 15s 超时恢复）。
- **待验**：**游客下单**与**第三方支付渠道回调**（测试站关闭游客结算且无第三方沙箱），矩阵保留 `confirmed`。

## 重点兼容点

| 插件 / 能力                    | 关键约束                                                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `PluginLinks`                  | 列表、RSS 和访客申请需 `>= 2.6.0`，申请还需开启 `linkApplicationEnabled`。旧 `plugin-friends` 已退役，改用 `/links?view=friends`。 |
| `PluginMoments`                | 已删除作者可能为空，模板须降级；`followUps[].content` 与 `emotion` 字段必须使用 `th:text` 纯文本转义；作者页调用前检查 `>= 1.20.1`。 |
| `plugin-docsme`                | 评论主体为 `doc.halo.run/DocTree/{docTree.name}`；项目卡片链接声明 `data-multilingual-ignore` 以兼容可选 `plugin-multilingual`。 |
| `plugin-douban`                | 封面防盗链需在插件后台配置图片代理。                                                                                                    |
| `auth-passkey`                 | 须保留 `.halo-form`、`.pill-items`、`#passkey-warn`、`#passkey-error` 四个 DOM 钩子并保留密码登录回退；`3.0.0` 已修复 `?method=passkey` 提交按钮事件绑定，未分层 `.halo-form button[type="submit"]` 与 `@layer halo-plugins.auth-passkey`（`gap: 0.5rem`）对齐；**插件启动不等于认证提供者已启用，安装后须在 Halo 控制台身份认证设置中独立启用通行密钥提供者并保留密码登录回退**；OIDC 回跳参数与 `remember-me` 由官方登录脚本保留。 |
| `text-diagram`                 | `1.6.0`（`requiresHalo >=2.28.0`，Mermaid `^13.0.0`）新增独立页 `DefaultSinglePageContentHandler`；`JSInjector.java` 优先读取根元素 `data-theme="dark"\|"light"`（`data-theme="light"` 会覆写 `dark_class_selector` 命中）；推荐 `dark_class_selector` 使用不含单引号 `'` 的选择器（如 `html[class~=dark],html[data-color-scheme=dark]`）；`/plugins/text-diagram/assets/static/mermaid.min.js` 仍无 `?version=` 强缓存刷新参数；Swup 软切换与 RSS 正文输出边界需按实际内容核查。 |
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
