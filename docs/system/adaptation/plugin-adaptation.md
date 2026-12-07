# 插件适配状态

这份文档记录主题和 Halo 插件的适配边界、版本基线和本地验收方式。各插件的具体配置见对应功能文档。主题候选版本及最低 Halo 要求见 [主题声明](../../../theme.yaml)。历史测试记录仅适用于各自标明的版本与场景。3.x 期间的 2.27.3 实装及口令、联系表单专项见 [阶段验收](./current-plugin-results.md)。

`2.2.41` 的[独立界面验收](./evidence/2026-10-27/v2.2.41-acceptance.json)记录Halo Pro2.27.1、最终源码指纹、33项插件读取、114路由、48组桌面/手机显示检查与装备页最终六档补验，并保留作者页中断WARN、外部资源失败及业务未验范围；各阶段证据按实际指纹分别记录。

主题 `2.2.40` 已将 `spec.requires` 提高到 `>=2.26.0`。本地 Halo Pro `2.26.1` 已完成元数据 Reload/READY 检查，并临时激活主题 1 做过页面、PJAX 和插件读取复测；测试后恢复主题 2。2026-09-25 无例外冻结安装及再次运行复核见 [依赖适配记录](../development/dependency-upgrade-2026-09-24.md#2026-09-25-发布前复核)。下文提到的 `2.2.39` 与 `>=2.23.0` 是当时的历史快照。

2026-10-27 的历史升级组合为 Halo Pro **2.27.1**，MCP/OAuth2分别为1.3.2/1.7.2；当时46个插件中45个有稳定目标且全部匹配，Data Studio当时只有alpha，Live2d保持停用。**2026-11-01 当时复核出现 4 个新稳定目标，42 项匹配，4 项未安装新版，Data Studio 已有 1.0.0 稳定版。** 该轮活动主题为 Sky Blog 3，通过 `preview-theme=theme-sky-blog-1` 验收本主题。详细版本、发布日期、最低 Halo、技能基线与验证范围见[当前结果](./current-plugin-results.md)。评论、Passkey、联系表单因真实契约变化分别更新为 3.4.0、2.0.0、2.1.0；它们此前测试仍保留在历史记录，不冒充新契约通过。

2026-10-27 补充阶段的精确组合为 Halo Pro `2.27.0`、主题 `2.2.40` 未发布工作区、源码指纹 `1ff4c506300189de5945d3f5f0423a409864b4a1ce3538ec4d053b90caefd0fe`。该阶段修复Shiki不可拆包嵌套循环和KaTeX3 MathML长公式滚动；构建、33插件读取、114路由及内容组件浏览器验证见[补充证据](./evidence/2026-10-27/followup-runtime.json)。下文“10月27补充阶段”均指此组合，不代表 `2.2.41` 或后台业务全量验收。

同日最终界面验收继续修复手机登录品牌区、文档导航断点和目录页初始化/抽屉默认值。最终源码e1bedbdd的14个桌面/手机页面组合、6档断点、33插件读取和114路由结果见[最终UI证据](./evidence/2026-10-27/final-ui-acceptance.json)；没有把旧内容组件专项记录改写为最终版本全量测试。

后续最新版升级阶段源码为eeeca3ec：新增ALTCHA2.26/2.27官方资源分支及核心缓存键，补齐OAuth失败返回提示；完整构建、12项认证回归、33项插件读取、114路由和14组真浏览器视口检查通过，实际验证码挑战verified，未提交登录。Halo2.27.1的实装制品、重启、AI助手一次启动异常恢复、缓存和未验业务见[本轮升级证据](./evidence/2026-10-27/latest-runtime-upgrade.json)。

## 适配原则

| 原则               | 说明                                                                |
| ------------------ | ------------------------------------------------------------------- |
| 优先使用插件路由   | 主题消费插件已经提供的页面模型、Finder、片段或公开 API              |
| 不重写插件后端     | 同步、抓取、管理、权限由插件负责                                    |
| 遵守 Swup 页面契约 | 主题页面声明 `#swup[data-page]` 和 `#swup-page-extras`；独立应用使用整页导航 |
| 管理页面生命周期   | 使用页面模块初始化，离开时取消请求并释放实例 |
| 集成现有组件       | 复用搜索、评论、代码高亮的插件组件；灯箱由主题按插件 selector 挂载 |
| 配置放插件后台     | 灯箱 selector、豆瓣图片代理、Steam API 等交给插件配置               |

## 当前适配矩阵

`contractVersion` 是主题实现所采用的插件契约；`testedVersion` 只在真实站点回归通过后填写，并且只是关联记录的历史摘要。插件最新版和站点安装版本不写入本表。3.x 阶段证据见 [逐插件结果](./current-plugin-results.md)，2.x 阶段见 [11 月 1 日补查](./plugin-coverage-followup-2026-11-01.md) 与 [10 月 28 日修复记录](./plugin-contract-repairs-2026-10-28.md)。`testedVersion` 保留历史读取/页面范围，不能据此把新UC发布记为真实业务已验。矩阵只覆盖主题主动消费或明确适配的插件，未列出的插件不能因为能通过 `halo:footer` 注入资源就自动视为兼容。Steam、Equipment、Shiki 的主键现使用 manifest ID；仓库别名保留在脚本 aliases 中。

2026-09-23 当时的运行组合为 Halo Pro 2.26.1 / 主题 2.2.39 未提交工作区 / **45 个安装插件**；当时的代码指纹、逐插件结果和剩余问题见[2026-09-23 结果](./current-plugin-results.md)，精确 HTTP/API 与页面验证见[当时收口审计](./main-halo-runtime-audit.md)。此前 47 项插件的安装构建、官方稳定目标、发布日期、最低 Halo、技能基线和逐项结果仍保留在[9 月 22 日快照](./evidence/2026-09-22/version-audit.json)。当时测试不能用 HEAD 或单个 `testedVersion` 替代；旧记录中缺少的环境信息保持未知，不倒填。

| Plugin | Surface | Contract version | Tested version | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| `PluginLinks` | 五种友链目录、RSS、验证码申请与后台审核、留言和 AI 状态 | `2.3.0` | `2.5.0` | `compatible-tested` | `templates/links.html`、`templates/modules/links`、`src/apps/links/runtime.js`、`templates/modules/index/content.html`、`templates/modules/widgets/links.html`、`settings.yaml`、`scripts/verify-plugin-pages.mjs`、`scripts/verify-links-runtime.mjs`、`docs/system/adaptation/main-halo-runtime-audit.md`、`src/apps/links/application.js`、`scripts/verify-plugin-upgrades.mjs` |
| `PluginPhotos` | 图库列表、无限滚动、照片详情和灯箱生命周期 | `2.1.1` | `2.1.2` | `compatible-tested` | `templates/photos.html`、`templates/photo.html`、`templates/modules/photos/content.html`、`src/pages/photos/photos.js` |
| `PluginMoments` | 瞬间列表/详情、媒体与作者降级；前台发布按官方UC权限/审核契约，真实发布待验 | `1.16.1` | `1.19.0` | `compatible-tested` | `templates/moments.html`、`templates/moment.html`、`templates/modules/moments`、`src/pages/moments/moment-publish.js`、`scripts/verify-moments-post-actions.mjs`、`docs/system/adaptation/main-halo-runtime-audit.md` |
| `seo-tools` | Head 单一所有权及 SSR 降级；历史测试限制：关闭插件 canonical 后，独立 /dishes、/schedule-calendar 丢失 canonical，未作为支持组合 | `1.9.5` | `1.10.1` | `compatible-tested` | `templates/modules/seo-head.html`、`scripts/verify-seo-contracts.mjs`、`docs/system/adaptation/main-halo-runtime-audit.md` |
| `PluginFeed` | Head 中的 RSS 自动发现链接与 /feed.xml 路由 | `1.5.0` | `1.5.0` | `compatible-tested` | `templates/modules/seo-head.html`、`scripts/verify-plugin-pages.mjs`、`docs/system/adaptation/main-halo-runtime-audit.md` |
| `plugin-docsme` | 文档中心、目录、正文、DocTree 评论 subject | `1.7.0` | `1.10.0` | `compatible-tested` | `templates/docs.html`、`templates/doc.html`、`templates/modules/doc-content.html`、`docs/system/adaptation/main-halo-runtime-audit.md` |
| `plugin-bilibili-bangumi` | 追番页面和侧边栏卡片 | `1.4.0` | `1.4.1` | `compatible-tested` | `templates/bangumis.html`、`templates/modules/widgets/bangumi-card.html` |
| `steam` | Steam 页面、侧边栏可用性门控、空封面和下架状态 | `1.0.0` | - | `inferred` | `templates/steam.html`、`templates/modules/steam/content.html`、`templates/modules/widgets/sidebar.html`、`src/pages/steam/steam.js` |
| `equipment` | 装备官方分组/分页路由与展示；不提供无官方主体的装备评论 | `1.1.1` | - | `confirmed` | `templates/equipments.html`、`templates/modules/equipments` |
| `plugin-douban` | 豆瓣扁平 DTO 与旧格式兼容、海报网格、类型/题材筛选及历史恢复 | `1.2.6` | `1.2.6` | `compatible-tested` | `templates/douban.html`、`src/pages/douban/douban.js`、`docs/system/adaptation/main-halo-runtime-audit.md`、`src/apps/douban/model.js`、`scripts/verify-plugin-upgrades.mjs` |
| `PluginSearchWidget` | 导航搜索入口 | `1.7.1` | - | `confirmed` | `templates/modules/nav.html` |
| `PluginCommentWidget` | halo:comment 宿主、3.4 公开配色变量、懒挂载与评论主体；发布和私密回复未验 | `3.4.0` | - | `confirmed` | `templates/modules/post/article-footer.html`、`templates/modules/moments`、`templates/modules/doc-content.html`、`docs/system/adaptation/main-halo-runtime-audit.md` |
| `shiki` | 文章与文档高亮、原生代码换行、明暗与切页后正文高亮 | `1.3.1` | `1.5.1` | `compatible-tested` | `src/static/css/article-content.css`、`src/common/js/plugin-page.js`、`docs/system/adaptation/main-halo-runtime-audit.md` |
| `PluginLightGallery` | 文章、图库、瞬间和文档图片灯箱 | `1.2.1` | `1.2.1` | `compatible-tested` | `src/common/js/plugin-page.js`、`src/pages/photos/photos.js`、`templates/modules/photos/content.html`、`docs/system/adaptation/plugin-adaptation.md` |
| `auth-passkey` | 登录页原页 Passkey 入口、pill-items 和登录上下文；真实 WebAuthn 待验 | `2.0.0` | - | `confirmed` | `templates/login.html`、`templates/gateway_fragments/login.html` |
| `online` | 在线统计侧边栏小工具和离页请求取消 | `1.0.5` | - | `confirmed` | `templates/modules/widgets/online-stats.html`、`src/common/js/alpine-modules.js` |
| `vote` | 文章和页面内投票块的主题配色 | `1.1.3` | - | `confirmed` | `src/static/css/article-content.css` |
| `text-diagram` | 文章和文档内 Mermaid/PlantUML 文本绘图及暗色模式 | `1.5.2` | - | `confirmed` | `templates/modules/theme-script.html`、`src/static/css/article-content.css`、`src/static/js/article-content.js` |
| `PluginContactForm` | form-name 正文宿主、Shadow DOM、embed 按需加载及 Swup 离页清理；提交和上传待验 | `2.1.1` | `2.1.1` | `compatible-tested` | `src/common/css/base.css`、`src/common/js/plugin-page.js`、`docs/system/adaptation/plugin-adaptation.md` |
| `ai-assistant` | 真实文章自动注入摘要宿主、既有摘要读取、打字效果及 Swup 离页清理 | `3.1.0` | `3.1.0` | `compatible-tested` | `src/pages/post/post.css`、`src/common/js/plugin-page.js`、`docs/system/adaptation/main-halo-runtime-audit.md`、`docs/system/adaptation/plugin-adaptation.md` |
| `editor-hyperlink-card` | 正文块级与行内超链接卡片的宿主布局、暗色和资源生命周期 | `1.9.2` | - | `confirmed` | `src/static/css/article-content.css`、`src/common/js/plugin-page.js` |
| `plugin-katex` | 正文行内与块级数学公式及横向阅读 | `3.0.0` | - | `confirmed` | `src/static/css/article-content.css`、`src/static/js/article-content.js` |
| `lottery` | 正文抽奖卡片宿主布局 | `1.0.2` | - | `confirmed` | `src/static/css/article-content.css` |
| `restricted-reading` | answer 弹窗暗色、Swup 离页关闭和 body 宿主清理；mp/pay 与解锁流程未验 | `1.9.4` | `1.9.4` | `compatible-tested` | `src/static/css/article-content.css`、`templates/modules/post/article-footer.html`、`templates/modules/page/content.html`、`src/common/js/plugin-page.js`、`scripts/verify-restricted-reading-lifecycle.mjs`、`docs/system/adaptation/plugin-adaptation.md` |
| `dishes` | 独立 /dishes SPA 使用整页导航 | `1.0.3` | - | `confirmed` | `src/common/js/navigation-policy.js`、`scripts/verify-plugin-pages.mjs` |
| `schedule-calendar` | 独立 /schedule-calendar 使用整页导航 | `3.3.0` | - | `confirmed` | `src/common/js/navigation-policy.js`、`scripts/verify-plugin-pages.mjs` |
| `maintenance` | 独立维护页的主题模板、标题、富文本说明和返回入口 | `1.1.0` | - | `confirmed` | `templates/maintenance.html` |
| `Halo Commerce Edition storefront` | 商品列表、商品详情、购物车、结算、支付、订单六个内容模块与页面外壳覆盖；主题 SEO/noindex、导航购物车入口与实时角标、结算优惠券、订单进度；交易写操作沿用官方路由与 CSRF 契约 | `2.27.3` | - | `confirmed` | `templates/shop/modules/custom-styles.html`、`templates/shop/modules/products.html`、`templates/shop/modules/product.html`、`templates/shop/modules/cart.html`、`templates/shop/modules/checkout.html`、`templates/shop/modules/payments.html`、`templates/shop/modules/order.html`、`templates/shop/checkout-success.html`、`templates/shop/products.html`、`templates/shop/product.html`、`templates/shop/cart.html`、`templates/shop/checkout.html`、`templates/shop/payments.html`、`templates/shop/order.html`、`settings.yaml`、`src/pages/shop/shop.js`、`src/pages/shop/shop.css`、`src/pages/shop/catalog.js`、`src/pages/shop/gallery.js`、`src/pages/shop/detail.js`、`src/pages/shop/catalog-query.js`、`src/pages/shop/mobile-purchase.js`、`src/pages/shop/trade-bridge.js`、`src/common/js/navigation-policy.js`、`src/common/js/shop-cart-indicator.ts`、`src/pages/shop-cart/shop-cart.js`、`src/pages/shop-cart/shop-cart.css`、`templates/modules/nav.html`、`scripts/verify-shop-templates.mjs` |

状态含义：`confirmed` 表示仓库实现契约已核对；`compatible-tested` 表示 `testedVersion` 已有真实站点测试记录，它可以等于或高于 `contractVersion`；`inferred` 表示源码已经采用新契约，但仍需在真实 Halo 站点补充运行态证据后才能填写 `testedVersion`。三种状态都不能替代当前目标站点的安装版本检查；只有非空 `testedVersion` 才代表该版本存在运行态测试记录。

商城本地只读验收（2026-12-06，商城资源 `2.27.3`）：目录历史与筛选、详情购买定位、图库及购物车展示已复验；`320px` 下目录、详情、购物车无横向溢出。完成页、收银台和订单状态已核对主题模板契约；真实结算、支付回调、退款与数字交付未计入通过范围，因此商城项仍保留 `confirmed`，`testedVersion` 留空。

商城官方文档复核于 `2026-12-06` 完成。官网标注最近更新 `2026-10-16`，文档基线为商城版 `2.27`。`GET /shop/products` 使用 `page`、`size`、`sort`、`keyword`、`categoryId`、`minPrice`、`maxPrice`，`size` 上限为 `100`，默认按 `id` 降序。主题目录提供 `minPrice,asc`、`minPrice,desc`、`title,asc`。`productFinder.list` 的 `size` 范围为 `1–999`，`sort` 接收字符串列表。交易主题沿用预设组件、同源会话和官方 CSRF 契约。项目 `contractVersion` 采用已核对的商城资源 `2.27.3`。 [目录与路由](https://docs.halo.run/developer-guide/shop/theme/pages-and-variables) · [Finder](https://docs.halo.run/developer-guide/shop/theme/finder-apis) · [预设组件](https://docs.halo.run/developer-guide/shop/theme/components) · [商城前台 API](https://docs.halo.run/developer-guide/shop/theme/storefront-api)

同日补验使用本地 Halo `2.27.3` 与主题 `3.0.3` 工作区构建。真实目录确认默认排序与 `id,desc` 一致，价格双向排序和后台筛选布局选项通过核对；顶部模式的浮层交互由渲染夹具与浏览器验证。商城检查覆盖 9 项状态测试，Thymeleaf 数据检查 1062 项通过（离线 Java 夹具已迁出 Git，现改由纯 Node 契约与本地 Halo 实测护航）。完整交易验收范围沿用上文记录。 [目录查询实现](../../../src/pages/shop/catalog-query.js) · [商城状态检查](../../../scripts/verify-shop-ui-state.mjs) · [全站不变量检查](../../../scripts/verify-site-properties.mjs)

`2026-12-07` 补核官方 `release/2.27` 固定提交，确认商品永久链接、预设组件属性、访客订单分支和金额字段。项目的 `shop/checkout-success.html` 按订单提交确认处理，本次在 `main` 开发快照中核实了同名上游模板。目标构建的实际渲染入口和完整支付结果仍待验。既有实现版本与运行证据见上文。 [2.27 固定模板](https://github.com/lxware-dev/shop-templates/tree/2e03340ca650595b3f3d98a12c6b6be3cc764607/templates/shop) · [开发快照的提交成功模板](https://github.com/lxware-dev/shop-templates/blob/836fb81441b2b5d796392b0357a1c91e6b78aed6/templates/shop/checkout-success.html) · [页面与变量](https://docs.halo.run/developer-guide/shop/theme/pages-and-variables)

`2026-12-07` 本地 `8090` 升级到 Halo Pro `2.27.4`，沿用主题 `3.0.3` 工作区、原有挂载和 MySQL 数据库。就绪接口返回 `UP`，首页、登录、商城目录和商品详情完成只读烟测。Chromium 在 `127.0.0.1` 上加载 `2.27.4` 的验证码脚本，ALTCHA 组件完成初始化。目录「仅免费」筛选实际提交 `minPrice=0`、`maxPrice=0` 后更新结果。该轮验收覆盖读取和上述浏览器交互，商城完整交易链仍待验。 [Halo Pro 2.27.4 发布说明](https://releases.halo.run/releases/halo-pro/v2.27.4)

同日基于提交基线 `bd303f3`、主题 `3.0.5` 开发工作区与本地 `8090`（Halo Pro `2.27.4`）完成商城四项修复与实单核验（商城状态测试 `12/12`、模板数据检查 `1255/1255` 通过）：（1）通用页 `GET /shop/checkout/success` 与真实建单分开验收——模板补齐路由未显式传入 `authenticated` 时按 `#authentication` 判定登录态的渲染夹具，实站匿名直访 `302` 至 `/login`、已登录无提交上下文 `302` 至 `/shop/cart`；会员从商品页正常提交 `POST /shop/checkout/{contextId}/submit` 时，待付单（`¥1.00` 测试虚拟资源商品）首个 `Location` 跳 `/shop/order/{orderCode}/payments`，零元已付单首个 `Location` 跳 `/uc/shop/orders/{orderCode}`（服务端回读 `PAID`，无虚拟交付配置时保持 `PROCESSING` 且隐藏收货入口）。（2）订单详情依序展示商品小计、运费（免邮显示 `¥0.00`）、活动优惠、优惠券减免、应付、实付及退款状态，结算上下文与订单回读 `payableAmount` 一致，桌面、`390px` 与 `320px` 数值右对齐且无横向溢出。（3）确认收货仅在 `authenticated + OPEN + PAID + FULFILLED` 下开放，单次操作仅发 1 个 POST，15 秒未响应自动中止并显示「刷新订单」、恢复关闭与 `Esc`；测试单经手动入账并完成虚拟资源履约后，实页刷新并确认收货，服务端回读转为 `ARCHIVED`、收货入口消失。（4）首页精选在 `templates/shop/products.html` 外层按单值 `skyShopShowcase=1` 分发片段，四卡固定样本响应由 `209,691` 字节降至 `5,843` 字节，普通 `/shop/products`（`203,898` 字节）及非单值参数不再输出隐藏精选模板，Console 保存重开与自定义首页排序复核通过并已恢复原配置。因当前站点关闭游客结算（`guestCheckoutEnabled=false`，匿名 `GET /shop/cart` 返回 `302 /login`、`POST /shop/checkout/prepare` 返回 `403`）且仅配置收款码与手动收款、无第三方支付沙箱，**游客下单**与**第三方支付渠道回调**仍记为待验，矩阵维持 `confirmed`、`testedVersion` 留空。

`halo:footer`、`halo:captcha` 和通用 `pluginFinder.available(...)` 是 Halo 平台扩展点，不对应单一插件版本，因此不单列版本契约；实际提供这些扩展点的插件仍需独立回归。

9 月 22 日的主实例 47 项是历史快照；2026-09-23 Console 清单为 45 项，其中 27 项有显式主题契约、18 项在矩阵外。`plugin-friends` 与 `link-submit` 现已不在安装清单，本轮未卸载它们；此前禁用安装及 Friends 启动失败只作为历史记录。版本脚本会同时打印矩阵外插件清单；矩阵外插件可能无需主题契约，也可能是尚未完成适配的缺口，必须按运行审计分类判断。

`2.2.39` 原有的 37 项读取型页面/API 检查及 Friends 跳过记录属于停用前快照；更新后的脚本检查 `/links?view=friends`。九条真实页面的原 PJAX 记录不能自动证明这次模板变更。无样本或未执行的写入流程不填写新的 `testedVersion`。旧 `2.2.37` 的 11/31 项检查、AI Assistant 2.2.4 摘要回归仍保存在运行审计的历史节；3.0 本次恢复启动及临时挂载证据单独记录。

## 历史版本核对（2026-09-23，非当前组合）

原 47 项安装快照的版本、正式发布来源、影响分析和验证边界见[全量运行态审计](./main-halo-runtime-audit.md)及[当天 47 项市场版本复核](./evidence/2026-09-23/version-refresh.json)；当时本地安装仅 45 项。Bangumi 市场版本落后于 GitHub 正式 Release；Data Studio 只有预发布，二者均已单列。9 月 23 日复核发现 AI Assistant 的稳定目标已升至 **3.1.0**；版本复核时安装 3.0.0，之后本地已安装并启动 **3.1.0**。旧版浏览器结果不能记作新版通过。

当时 45 项的最终分类为：24 项已验证表中限定的主题表面、2 项代码适配完成但关键运行流程待验、17 项与主题无专属契约、2 项受环境或上游阻塞；[逐项结果的9月23日历史节](./current-plugin-results.md)列明当时缺口。AList 由用户明确排除本项目修复范围，归入无主题专属契约。Friends 的旧启动失败保留为历史诊断，不再是主题交付的待验项。未执行的写入、缺样本与禁用组合逐项保留，不把“启动成功”标作主题测试通过。当时主题基础最低 Halo 为 2.23；该阶段插件组合要求 Halo 至少 2.26，当时 2.26.1 满足，该阶段未执行站点升级。

版本比较脚本现在输出 `version-match` / `versionMatches`，仅表示安装号匹配历史记录，不能作为当前组合通过的结论。页面脚本可用 `--report=/tmp/halo-plugin-http-tests.json` 保存环境、插件和代码指纹；写入报告自身不会改变指纹，源码或未跟踪实现文件变更会改变指纹。

该阶段主题采用 Links 2.3 访客申请与豆瓣 1.2.6 数据结构，评论资源按当时安装版本校验，提供 Halo 2.26 公共布局。其余字段未变化的插件保留有效契约基线，只在真实回归后提高 testedVersion，不能把“版本号相同”当作通过。

AI Assistant 3.0 在 AI Foundation 1.1.0 可用后经授权重启恢复；官方组件临时挂载、读取既有摘要及明暗/移动端展示通过。官方 3.1.0 的摘要 JS/CSS 和摘要后端类与 3.0.0 相同，故矩阵保留实际使用的 `contractVersion=3.0.0`，该阶段项目支持目标为 3.1.0；3.1.0 的授权/编辑器变化不属于主题摘要宿主。当时 3.1.0 实装制品与官方 SHA256 一致，启动、摘要资源 HTTP 读取和当时代码的 33/33 深度烟测通过。先前使用旧 `deepseek-chat` 凭据的单次生成返回 401，测试专用 Foundation 配置已回滚；随后用户设置 `deepseek-flash` 并报告手测通过。该阶段只读核对到新生成的 Flash 摘要内容、token 统计及匿名/管理员摘要接口 200，没有重复调用模型。该阶段自动摘要关闭，服务端自动注入待验证；不把组件读回抬升为完整的 `testedVersion`。禁用插件、缺少完整运行证据或未执行的写入流程均不抬升 testedVersion。

## 重点兼容点

| 功能           | 注意事项                                                                                                                                        |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Links | 2026-12-01 实装为 2.5.0，主题 Finder/API 契约为 2.3.0；基础列表/RSS 保留 >=2.2.1 门控；访客申请还需 >=2.3 且 linkApplicationEnabled=true。使用官方无 Cookie API，验证码每次尝试后刷新；关闭时保留留言降级。 |
| Photos         | 列表与追加项共用图片地址和键盘入口。打开的灯箱追加新图片，详情页使用 `.photo-detail-viewer` |
| Moments        | 1.16.1 的已删除作者可能为空；模板必须降级，作者页调用 `momentFinder` 前必须确认 `PluginMoments >=1.16.1` 可用；单图/多图统一按稳定锚点重绑灯箱  |
| Docsme         | 评论 subject 使用 `doc.halo.run/DocTree/{docTree.name}`，不是 Doc 资源                                                                          |
| Bangumi        | 侧边栏 Finder 必须门控；轮播销毁时清理计时器且尊重 reduced-motion；页面背景位于 `#swup-page-extras`                                             |
| Douban | 1.2.6 扁平 DTO 与旧 spec/faves 统一归一化；URL 筛选、历史恢复、独立请求取消及背景 extras 保持有效。 |
| Steam          | 空封面和 `delisted` 状态按 1.0.0；游戏背景与 Alpine 状态位于 extras；侧栏异步请求在组件销毁时取消，浅色模式使用专属背景选择器                   |
| Passkey        | 登录表单必须保留 `.halo-form` 和插件认证片段                                                                                                    |
| Vote           | 主题覆盖 1.1.3 的 25 个公开变量；2026-09-23 专用单选、多选、PK 真实提交为历史证据，不能替代当前组合；重复限制、结束态和用户弹窗待验。 |
| Text Diagram   | 主实例 `mermaid_selector` 为默认 `<text-diagram>`；10月27补充阶段已验证 Mermaid SVG、两轮同文档 PJAX 返回及明暗重绘；PlantUML 和非默认 selector 未验，自定义 selector 不在当前契约内。 |
| Shiki | 1.5.1 的 26 个真实高亮块及 PJAX 归一化已检查；原生 pre code 继承 pre 空白规则。1.5.1 本身要求 Halo >=2.26，不能把旧契约当作最新版的 Halo 最低要求。 |
| LightGallery   | 文章、Moments 单图/多图及 PJAX 返回均保持单实例；后台 selector 覆盖 moments、photos、docs、archives、about、privacy 路由                        |
| Contact Form | 2.1.1 的真实正文 `<halo-contact-form form-name>` 宿主、Shadow DOM、单一 embed 引导与 Swup 离页清理已验；提交、上传、多步表单和文件字段仍未验。组件在 Swup 插入时会触发 attribute/connected 两次 `by-name` load，前一次请求由组件自身 abort。 |
| AI Assistant | 3.1.0 + Foundation 1.4.0 自动向真实文章注入 `ai-summary-widget`，既有摘要与发布快照 hash 一致时可直接读取，打字效果及 Swup 离页宿主归零通过；摘要生成质量和模型成本不属于主题契约。 |
| Hyperlink Card | 块级卡片保持块布局，行内卡片保持 `inline-block`；颜色继续由插件后台控制                                                                         |
| KaTeX          | `.katex-display` 与3.0的 `.katex-block` 共用横向滚动规则；10月27补充阶段旧格式2处公式与两轮PJAX通过，官方序列化MathML临时DOM在390/1440px可滚动且不撑宽页面；编辑器保存流程和全部公式未验。 |
| Lottery        | 只适配 `<lottery-card>` 宿主布局；Redis及参与/开奖是插件业务边界，不属于主题待修项。 |
| Restricted     | 1.9.4 的真实文章受限宿主、answer 模式与暗色弹窗已验；弹窗保持打开时经 Swup 离页，body 级 answer modal 关闭并移除。mp/pay、完整解锁和重复提交仍未验。 |
| Dishes         | 插件返回完整独立 SPA，默认 `/dishes` 必须硬跳转，不能交给主题 Swup 替换；自定义路由的菜单链接必须添加 `data-no-swup` 并单独回归                 |
| Schedule       | 插件返回完整独立页面，默认 `/schedule-calendar` 必须硬跳转；自定义路由同样需要 `data-no-swup`；3.3.0 契约来自主实例 JAR                         |
| Maintenance    | 使用插件 `title` 与富文本 `description`，独立模板和返回首页入口走整页导航 |
| Alist 存储     | 不作为主题瞬间前端发布后端；用户已明确排除本项目的 AList 修复及验收。 |

## 推荐灯箱配置

在 LightGallery 插件后台配置路径和 selector。主题读取这些选择器，由 GLightbox 管理图片预览、追加和离页销毁。

| 路径匹配       | 匹配区域               |
| -------------- | ---------------------- |
| `/photos`      | `#photo-grid`          |
| `/photos/**`   | `.photo-detail-viewer` |
| `/moments`     | `.moment-media`        |
| `/moments/**`  | `.moment-media`        |
| `/docs/**`     | `#article-content`     |
| `/archives/**` | `#article-content`     |
| `/about`       | `#article-content`     |
| `/privacy`     | `#article-content`     |

新增正文路由可使用 `#article-content`，验收时检查首次进入、Swup 返回和重复进入后的灯箱实例。

## 本地验证

基础检查：

```bash
pnpm verify:plugin-versions
pnpm verify:plugin-contracts
pnpm lint
pnpm build-only
pnpm verify:plugins
```

深度检查（`--strict` 只拒绝相对历史契约/测试摘要的版本漂移，不读取当前运行证据，也不代表新版不兼容）：

```bash
pnpm verify:plugin-versions -- --strict
pnpm verify:plugins:deep
```

校验 Bangumi 1.4.1 的非法分页/筛选边界（数值越界返回 404，无法解析的文本参数按插件降级规则回落）：

```bash
BANGUMI_VALIDATE_INVALID=1 pnpm verify:plugins:deep
```

指定详情页：

```bash
PHOTO_DETAIL_URL=/photos/{photoName} \
MOMENT_DETAIL_URL=/moments/{momentName} \
DOC_DETAIL_URL=/docs/{project}/{doc} \
pnpm verify:plugins
```

正文中存在对应内容时，可指定包含插件元素的页面，确认服务端输出了真实 Web Component 开始标签，而不是只命中资源脚本：

```bash
VOTE_PAGE_URL=/archives/{post} \
TEXT_DIAGRAM_PAGE_URL=/archives/{post} \
CONTACT_FORM_PAGE_URL=/archives/{post} \
AI_SUMMARY_PAGE_URL=/archives/{post} \
SHIKI_PAGE_URL=/archives/{post} \
HYPERLINK_CARD_PAGE_URL=/archives/{post} \
LOTTERY_PAGE_URL=/archives/{post} \
RESTRICTED_READING_PAGE_URL=/archives/{post} \
pnpm verify:plugins
```

## 人工验收清单

| 场景           | 要看什么                                                                                 |
| -------------- | ---------------------------------------------------------------------------------------- |
| 桌面端         | 页面布局、侧边栏、卡片、分页、空态                                                       |
| 移动端         | 是否横向溢出，按钮和卡片是否拥挤                                                         |
| Swup 导航      | 首页进入插件页，再返回和重复进入，检查音频实例与播放进度 |
| 暗色模式       | 搜索、评论、代码块、灯箱颜色是否正常                                                     |
| 灯箱           | 验证图库 GLightbox 及瞬间、文档的对应图片区域，覆盖关闭、追加和离页                                                 |
| 评论           | 评论组件是否只初始化一次                                                                 |
| 投票           | 单选、多选、PK、重复投票、结束状态和弹窗                                                 |
| 文本绘图       | Mermaid/PlantUML、暗色模式、横向溢出及切页后生成的 SVG |
| 联系表单       | 内嵌、贴边、弹窗、提交、错误和文件上传                                                   |
| AI 总结        | 加载态、成功、失败、暗色和重复进入                                                       |
| 发布/上传/登录 | 只有改到对应模板时再做真实操作                                                           |

## 已知风险

| 风险               | 处理方式                                                                                |
| ------------------ | --------------------------------------------------------------------------------------- |
| 搜索结果指向旧文章 | 属于本地搜索索引数据问题，需要重建索引                                                  |
| 天气接口偶发失败   | 属于外部数据源问题，不阻塞插件页适配                                                    |
| 豆瓣封面被远端拦截 | 在 `plugin-douban` 配置图片代理                                                         |
| Steam API 不稳定   | 检查服务器网络、API Key 和 Steam 隐私设置                                               |
| 友链动态为空       | 检查 PluginLinks 的 RSS 来源、公开动态权限及读取 API                                    |
| 旧 `/friends` 404  | 该插件已退出主题适配；入口改用 `/links?view=friends`，旧组合结论见运行态历史快照          |
| 友链申请入口不可用 | 检查主题申请 URL、评论和邮箱设置；页面不再加载 Link Submit 资源                         |
