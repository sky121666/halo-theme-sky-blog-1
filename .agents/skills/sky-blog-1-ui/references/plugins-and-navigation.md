# 插件能力与切页

## 接入插件功能

> 新增适配或版本升级前的**模式判定（M1–M5）、主题可复用资产清单、与插件结合边界、8 处登记点与 PBT 硬红线**，先看 [插件瞬间适配与资产复用手册](plugin-reuse-playbook.md)（配合 `halo-plugin-*` 与 `halo-theme-plugin-contract` 双技能联动）。

1. **查真实契约。** 从项目清单和功能文档定位实际模板、Finder、API 与运行时。对应功能的最低版本查源码门控。`contractVersion` 记录接口基线，`testedVersion` 对应实际回归证据。涉及新版本时核对官方发布、目标实例的安装与启用状态。需要检查实装版本时使用 `verify:plugin-versions`。 [插件契约清单](../../../../scripts/plugin-contracts.mjs) · [功能文档](../../../../docs/plugins/README.md)
2. **核对谁能做什么。** 分开查主题设置入口、前台显示开关、插件功能开关、登录或管理权限，以及后端最终判定。`plugins.visible_modules` 控制主题后台设置入口。页面和操作沿用各自的门控，例如 Finder 调用前检查对应的 `pluginFinder.available(...)`。公开浏览、个人状态和管理写入分别确认资源范围。 [主题设置](../../../../settings.yaml)
3. **按真实结果反馈。** 核对查询和提交的对象、保存位置、结果与错误分支。比如跨设备收藏要查到账号维度的后端保存及重新读取。插件关闭、没有权限或请求失败时，按现有交互提供可行的回退。

### 定位问题归属

- 先核对目标实例加载的插件 ID、版本及来源。有本地构建或同名替换疑点时，对照同版本官方发行包或校验值。文件名和应用市场标识只能辅助识别来源。
- 用目标实例的官方入口复现。分别检查插件原生接口、组件或模板的返回，以及主题传参、挂载、样式和切页行为。主题可使用 Halo 明确支持的同名模板覆盖。官方接口直接复现的问题按插件版本、配置、操作、预期与实测记录，主题侧保留官方提供的能力和限制。
- 权限由官方服务端执行。分别核对公开读取、本人操作和管理操作的实际权限。禁止用 CSS 隐藏、改写插件响应或新增代理来宣称已实现后端权限。

## 商城适配

- 先查共享技能 `halo-theme-commerce-contract` 的官方说明与固定源码，再按目标构建核对目录、商品链接、Finder 和交易组件。HTTP 目录和 `productFinder.list` 各用其参数类型及页大小上限，商品链接沿用 `product.permalink`。 [商城主题开发](https://docs.halo.run/developer-guide/shop/theme/) · [版本差异](https://docs.halo.run/developer-guide/shop/theme/api-changelog)
- `plugins.shop.display_settings.catalog_filter_layout` 决定桌面左侧筛选栏或顶部筛选条。服务端同时决定所选结构和样式。两种布局共用目录查询、价格编辑与手机筛选抽屉。首页精选模块配置归属 `页面 → 首页 → 内容模块 → 插件模块`（`pages.index.shop_settings`，模板与迁移脚本兼容旧键 `plugins.shop.home_showcase`）；可选博客侧边栏「商店卡片」归属 `公共组件 → 侧边栏`（`shop_card` / `shop_card_config`），均通过 `/shop/products` 轻量片段（`skyShopShowcase=1` / `card`）按需加载且在商城停用或无商品时自动隐藏。 [目录入口](../../../../templates/shop/products.html) · [目录运行时](../../../../src/pages/shop/catalog.js) · [多布局架构](layout-architecture.md)
- 当前文档复核日期、商城构建和实际验收范围以项目适配记录为准。核对目录模板、交易组件属性及访客访问时运行 `pnpm run verify:shop`，真实交易按对应授权和样本独立验收。 [商城适配记录](../../../../docs/system/adaptation/plugin-adaptation.md) · [商城属性检查](../../../../scripts/verify-shop-properties.mjs)

## 常用接入实例

以下从稳定的页面入口定位示例，拆出的片段和运行时按当前分支的调用关系查找。

### 申请友链

- **入口**从模板的 `applyEnabled` 和 `linkApplicationEnabled`，追到 `renderApplyCapability`、`canSubmitGuestApplication` 及申请接口。 [友链模板](../../../../templates/modules/links/content.html) · [运行时](../../../../src/apps/links/runtime.js) · [申请接口适配](../../../../src/apps/links/application.js)
- **生效条件**读取主题入口开关和插件自助申请状态。新增友链按现有管理权限与访客条件显示直接添加、验证码提交或生成草稿。更新路径读取同一运行时，包括有权限时的后台编辑入口。
- **回退**沿内容模板调用的申请片段核对有效提交地址、启用的留言入口和复制草稿。意外走草稿时，分别查首屏门控和运行时降级，重点看 `refreshApplyCaptcha`、提交响应及对应的错误分支。验证码错误或过期时保留已填资料和重试入口。
- **验收**按改动核对可用分支、失败后的重试与实际结果。访客申请受理后检查待审核回执中的站点名称、地址、时间与状态，通过 `pnpm run verify:plugins:deep` 与目标 Halo 实例核验真实路由与接口。 [实机路由巡检](../../../../scripts/verify-plugin-pages.mjs)

### 浏览、评论与媒体

- **友链目录与动态**沿内容模板的调用找到当前布局，核对分组、筛选、公开订阅和个人阅读状态。分别从当前布局的筛选器和组内入口追到 URL 与返回路径。保留直达链接、返回焦点及空状态。 [友链内容模板](../../../../templates/modules/links/content.html) · [运行时](../../../../src/apps/links/runtime.js) · [视图历史](../../../../src/apps/links/history.js)
- **AI 评论识别**查 `refreshLinkAiStatus` 和当前版本使用的插件状态接口。受保护的请求沿用现有管理能力门控。区分功能启用、模型可用与实际处理结果。 [运行时](../../../../src/apps/links/runtime.js)
- **瞬间评论**从 `halo:comment` 核对每条瞬间的 `group/kind/name`。首访核对插件初始化，站内进入和列表刷新从 `mountPluginPage` 追到实际评论挂载函数。验收离开后多次返回，展开同一条瞬间核对评论对象、实例数与离页后异步清理。 [瞬间模板](../../../../templates/modules/moments/content.html) · [插件页面挂载](../../../../src/common/js/plugin-page.js)
- **图库**分别追查页面模块的瀑布流、追加和清理，以及 `preparePluginPage`、`mountPluginPage` 接入的灯箱。按现有 `sky:gallery-items` 同步追加项。验收离开、返回与快速切页后一次触发只发起一次加载或打开一个灯箱，已离页请求不可回写。`gallery` 公共 CSS 有 Head 持久化规则，实例检查以行为和清理为准。 [图库页面](../../../../src/pages/photos/photos.js) · [插件挂载](../../../../src/common/js/plugin-page.js) · [共用灯箱](../../../../src/common/js/gallery.js)

## 页面生命周期与验证

- 插件资源与实例沿页面的 `prepare`、`mount`、`signal` 与清理函数接入。首访和切页各自核对初始化；动态追加后检查宿主、实例数和已离开页面的晚到请求。修改后台布局分发、页级入口或 Head 样式时，走多布局的构建与生命周期检查。 [Swup 导航](../../../../src/common/navigation.ts) · [多布局架构](layout-architecture.md)
- 弹层沿用原生对话框行为或共用焦点模块，验证关闭、返回与重复进入。 [共用焦点模块](../../../../src/common/js/modal-focus.js)
- 选择相关检查：静态与属性守卫统一用 `pnpm run lint && pnpm run format:check && pnpm run build-only`（内置 `typecheck`、`verify:core-compatibility`、`verify:theme-settings`、`verify:shop`、`verify:seo`、`verify:build-artifacts` 与 `verify:site`）；实机路由与接口用 `pnpm run verify:plugins` / `pnpm run verify:plugins:deep`；版本对照用 `pnpm run verify:plugin-versions`。按用户指定的开发实例或 `HALO_BASE_URL` 核验，确认打开的是新资源。以实际操作与夹具结果记录覆盖范围。 [项目脚本](../../../../package.json) · [本地重载与缓存说明](../../../../docs/system/development/dev.md#资源缓存)
