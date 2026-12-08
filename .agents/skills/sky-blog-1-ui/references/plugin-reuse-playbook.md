# 插件瞬间适配与资产复用手册

本手册用于配合全局 **Halo 插件功能技能**（`halo-plugin-*`、`halo-plugin-adaptation-contract`、`halo-theme-plugin-contract`、`halo-theme-commerce-contract`、`halo-plugin-skill-creator`），让 Agent 在读取插件契约后 **10 秒内** 判定：**采用哪种适配模式、直接复用主题哪些现成资产、哪些必须与插件原生能力结合、改哪几个登记点、避开哪些 PBT 硬红线**。

---

## 一、双技能协同分析流（插件技能 × 主题技能）

接到任意插件的**新增适配 / 版本升级 / 新增小组件**任务时，按以下 3 步先产分析再动代码：

1. **从插件技能抽契约（What）**：
   - 已收录插件：经 `halo-plugin-adaptation-contract` 读取对应 `halo-plugin-<slug>` 的 `SOURCE.md` 与 `references/contract.md`。
   - 未收录插件：先用 `halo-plugin-skill-creator` 生成契约，或直接核查官方 `plugin.yaml` 与源码。
   - 仅提取 6 项事实：`规范插件 ID`、`requiresHalo`、`页面路由与模板名`、`Finder 方法与入参上限`、`公开/受保护 REST API 与权限`、`内置 Web Component / 注入脚本 / 公开 CSS 变量`。
2. **映射到本主题 5 种适配模式（How）**：见下方决策树（**一个插件可同时命中多个模式**，例如商城 = `M2` 独立域 + `M4` 首页橱窗/侧栏卡/顶栏角标）。
3. **对照资产表做三分决策（Reuse / Combine / Skip）**：
   - **直接复用（Reuse）**：外壳、背景、光晕、字体、配色、灯箱、弹层焦点、Tab 指示线、超时请求、共享正文样式。
   - **结合使用（Combine）**：插件服务端权限、官方 Web Component / Shadow DOM / 表单提交、官方 `permalink`、Finder 原始分页、公开 CSS 变量桥接。
   - **禁止重造 / 越界（Skip）**：不改插件 JAR、不绕过鉴权、不在强独立域挂博客侧栏、不重复打包共享 CSS、不整页重载响应微操。

---

## 二、适配模式决策树（M1–M5）

| 模式 | 适用特征 | 导航策略 | 博客侧栏 | 共享 CSS | 仓库标杆 |
| --- | --- | --- | --- | --- | --- |
| **M1 独立内容/展示页** | 插件提供列表/详情模板或公开 REST（如友链、豆瓣、追番、Steam、装备、图库、瞬间） | **Swup 托管**（`data-page` 登记进 `navigation.ts` `entries`；`pushState` 局部参数登记进 `navigation-policy.js` `localQueryKeys`） | 可接入 `component-settings :: sidebar(host, ...)` | `main.css` + 页级 `<page>.css`（含富文本时再挂 `rich-content.css` + `article-content.css`） | [links/layout.html](../../../../templates/modules/links/layout.html) · [douban/layout.html](../../../../templates/modules/douban/layout.html) · [steam/layout.html](../../../../templates/modules/steam/layout.html) |
| **M2 强独立功能域 / 交易 / SPA** | 自带完整 Web Component 交易流、独立前端 SPA、或无 PJAX 生命周期脚本 | **绕过 Swup 整页导航**（加入 `navigation-policy.js` `documentRoutes`） | **严禁挂载**（改用领域内导航或筛选栏） | `main.css` + 领域拆包 CSS（参考 `shop.css` + `shop-{catalog,detail,trade}.css`） | [shop/products.html](../../../../templates/shop/products.html) · [doc-layout.html](../../../../templates/modules/doc-layout.html) · `/dishes` · `/schedule-calendar` |
| **M3 正文内嵌宿主 / 编辑器增强** | 无独立页面，通过自定义标签或 `<head>`/`<footer>` 注入文章/文档/瞬间正文（如评论、高亮、公式、投票、绘图、摘要、受限阅读、表单） | 随宿主页走 Swup；在 `plugin-page.js` 处理重挂载与离页清理 | 跟随宿主页 | CSS 变量桥接统一写进 [article-content.css](../../../../src/static/css/article-content.css)（已独立共享，零重复打包） | [plugin-page.js](../../../../src/common/js/plugin-page.js) · [comment-widgets.js](../../../../src/common/js/comment-widgets.js) |
| **M4 首页模块 / 侧栏卡 / 顶栏入口** | 在首页、侧边栏或顶部导航轻量露出插件内容或角标 | 优先**单值白名单片段参数**（如 `?skyShopShowcase=1\|card`、`?skyBangumi=card`）+ `observeNearViewport` 懒注入 | 侧栏小工具放 `templates/modules/widgets/` | **禁止向首页注入插件整包 CSS**；样式归属 `index.css` 或 `main.css` / 极小专用 CSS | [recommendations.html](../../../../templates/shop/modules/recommendations.html) · [shop-card.html](../../../../templates/modules/widgets/shop-card.html) · [bangumi-card.html](../../../../templates/modules/widgets/bangumi-card.html) · [shop-cart-indicator.ts](../../../../src/common/js/shop-cart-indicator.ts) |
| **M5 认证 / 系统网关页** | 登录、注册、找回密码、Passkey、维护页等 Spring Security / 系统页 | **绕过 Swup 整页导航** | 无 | `main.css` + [auth-common.css](../../../../src/pages/auth/auth-common.css)（复用 `--auth-link-color` 35 主题 AA 令牌） | [gateway_fragments/layout.html](../../../../templates/gateway_fragments/layout.html) · [login.html](../../../../templates/gateway_fragments/login.html) |

---

## 三、可直接复用的主题资产清单（严禁重复造轮子）

### A. 模板外壳与片段（Thymeleaf）

| 能力 | 文件 | 精确 `th:fragment` 签名 | 何时复用 / 注意 |
| --- | --- | --- | --- |
| 通用整页外壳 | [layout.html](../../../../templates/layout.html) | `shell (head, content, skyPageId, skyDockHost, skyDockActions, skyExtras)` / `html (head, content)` | M2 独立页（如商城 7 页）首选，自动挂 Nav + Dock + Footer + 全局背景，并在 `<body>` 预取 `sharedPrimaryMenu` 供导航/Dock/页脚去重复用 |
| 顶部导航 | [nav.html](../../../../templates/modules/nav.html) | `navbar` | 全站统一；复用 `sharedPrimaryMenu` 且单次查询 `currentUser`，移动统计走 `siteStatsFinder.getStats()` |
| 悬浮 Dock | [floating-dock.html](../../../../templates/modules/floating-dock.html) | `dockFor(host, actions)` / `dockWithConfig(host, pageType)` / `dock` / `backToTop` | 必须放在 `#swup-page-extras` 内；复用 `sharedPrimaryMenu`；页面底部操作栏需避让 `[data-sky-dock]` 与 `.ncm-capsule` |
| 全站页脚 | [footer.html](../../../../templates/modules/footer.html) | `footer` / `navigation-section` / `social-section` / `copyright-section` | 全站统一（保留 3 个子片段名供外部兼容）；复用 `sharedPrimaryMenu`，内置默认图标（无外部 CDN），校验社交/托管/法律/备案链接协议并预过滤空项 |
| 瞬间多媒体网格 | [moments/media.html](../../../../templates/modules/moments/media.html) | `gallery(media, altText, wrapClass)` / `galleryStyled(media, altText, wrapClass, framedMedia)` | 瞬间列表、详情与作者页共用（`framedMedia=true` 保留作者页 `400px` 框体）；先按白名单过滤（兼容 HTTP(S)/协议相对/根相对/普通相对与含空格文件名，拦截危险协议、空主机、反斜杠与控制字符）再算网格列数 |
| 组件继承解析 | [component-settings.html](../../../../templates/modules/component-settings.html) | `sidebar(host, content)` / `dock(host, content)` / `share(host, content)` / `postList(host, content)` | 按「单页规则 → 共用规则 → 默认 → 回退」解析；保留显式关闭与空列表 |
| 全局背景 / 壁纸 | [global-background.html](../../../../templates/modules/global-background.html) | `scope(host, bannerSource, candidate, defaultBanner, contents)` / `layer` | 接入实色/网格/壁纸及横幅同图去重；内容区保持 `.relative.z-10` |
| SEO Head | [seo-head.html](../../../../templates/modules/seo-head.html) | `meta(title, description, canonical, image, type)` | 与 `seo-tools` 协同单一所有权，避免重复 canonical/OG |
| 分享弹窗 | [share-modal.html](../../../../templates/modules/share-modal.html) | `shareFor(host, title, shareUrl, shareTitle)` / `shareModal(title, shareUrl, shareTitle, shareItemIds)` | 有分享需求的详情页统一复用；Dock 已有分享时页头不重复放 |
| 统一光晕 | [card-glow.html](../../../../templates/modules/card-glow.html) | `styles` / `target(components, targetId, selector)` | 卡片加 `.sky-glow-card` + `data-glow-owner` + `data-glow-interaction`；按需在 `settings.yaml` `visual_glow_catalog` 注册 |
| 主题与字体引导 | [theme-script.html](../../../../templates/modules/theme-script.html) · [font-loader.html](../../../../templates/modules/font-loader.html) | `head` / `fonts` / `index-fonts` | 防闪烁主题初始化与按需字体加载（`open-fonts.css` 仅首页 `index-fonts` 在启用非默认英文标题/副标题字体时加载） |
| 站点 Logo | [logo.html](../../../../templates/modules/logo.html) | `icon(sizeClass)` / `title` | 含 Iconify `String` / Map 安全判空 |
| 动态侧栏分发 | [sidebar.html](../../../../templates/modules/widgets/sidebar.html) | `dynamic(widgets)` | 仅 M1 内容/个人展示页使用；新增小工具需同步 `settings.yaml` `components.sidebar` |

### B. 共享 CSS 入口与视觉令牌（已去重，切勿再 `@import` 内联）

| 产出路径（统一 `?v=${theme.spec.version}`） | 源码 | 职责与规则 |
| --- | --- | --- |
| `/assets/css/main.css` | [main.ts](../../../../src/common/main.ts) + [tailwind.css](../../../../src/common/css/tailwind.css) | Tailwind v4 + DaisyUI 5（35 套主题）+ `base.css`（含传递导入 `global-background.css`、`wallpaper-image.css`）+ `card-glow.css` + `floating-dock.css` + `toc.css` + `nav-enhancements.css` + `navigation.css` |
| `/assets/css/rich-content.css` | [rich-content.css](../../../../src/common/css/rich-content.css) | `#article-content` / `.sky-rich-content` 富文本排版；**布局通过独立 `<link>` 引入，禁止在页级 CSS `@import`** |
| `/assets/css/article-content.css` | [article-content.css](../../../../src/static/css/article-content.css) | 正文插件配色变量桥接（`halo-comment` / `shiki` / `vote` / `katex` / `text-diagram` / `restricted-reading` / `lottery` / `hyperlink-card`）；**不含 `.toc-*` 副本** |
| `/assets/css/auth-common.css` | [auth-common.css](../../../../src/pages/auth/auth-common.css) | 认证页共享样式，提供 `--auth-link-color` / `--auth-link-hover` / `.auth-link`；`color-mix` 回退（浅 `20%` / 暗 `45%`）与 `@supports`（含 `light-dark()` 避开 Chrome 119–121 旧 `l` 尺度）主分支在 sRGB 截断下 35 套主题于 `base-100`/`base-200` 均满足 WCAG AA（`>= 4.5:1`，由 `SITE-PBT 16` 逐主题复算） |
| `/assets/css/shop.css` + `shop-{catalog,detail,trade}.css` | [shop.css](../../../../src/pages/shop/shop.css) | 商城按路由拆分范例（[custom-styles.html](../../../../templates/shop/modules/custom-styles.html) 通过 `shopStyleMode` 分发，未传参时全量回退） |

> **Tailwind v4 `@source` 与 DaisyUI 5 `exclude` 提醒**：
> 1. 新模板目录若不在 `templates/modules/**` 或 `templates/shop/**`，必须添加到 [tailwind.css](../../../../src/common/css/tailwind.css) 的 `@source`（JS/TS 已覆盖 `**/*.{js,ts}`）。
> 2. [tailwind.css](../../../../src/common/css/tailwind.css) 当前排除了 16 个零引用 DaisyUI 组件：`checkbox, countdown, diff, dock, filter, footer, hero, indicator, label, list, radio, range, stack, stat, swap, toggle`。**新插件模板若真实使用其中任意 class，必须先从 `exclude` 移出。**
> 3. 已通过 `@source not inline("!menu !loading !status !link")` 屏蔽 JS `!var` 误编译。

### C. 共享 JS 运行时模块（核心导出）

| 模块 | 导出 | 适用场景 |
| --- | --- | --- |
| [page.js](../../../../src/common/js/page.js) | `createPage` | M1 页面入口标准脚手架（输出 `mount`、`registerAlpine`，统一 Swup 挂载与 `signal` 清理） |
| [http.js](../../../../src/common/js/http.js) | `combineSignals`, `createTimeoutSignal`, `fetchWithTimeout`, `isAbortOrTimeoutError` | **所有新增异步 `fetch` 与多信号合并必用**（禁止裸调 `AbortSignal.any/timeout`）；正文读取期保留取消/超时，并归一 Chrome 116–123 超时 `AbortError` |
| [ttl-cache.js](../../../../src/common/js/ttl-cache.js) | `readTtlCache`, `writeTtlCache`, `removeCacheKey`, `createPrefixedTtlCache` | **共享 WebStorage TTL 缓存（含 `// @ts-check`）**：在 `try/catch` 内解析默认 `localStorage`（防隐私模式 getter 抛 `SecurityError`），支持 `expiry` 与 `timestamp + maxAgeMs` 闭区间 `<=` 校验及损坏 JSON 自动驱逐 |
| [steam-api.js](../../../../src/common/js/steam-api.js) | `STEAM_CACHE_PREFIX`, `steamCache`, `fetchSteamEndpoint`, `fetchSteamCached`, `fetchSteamOptional`, `expandSteamFallbackUrls`, `steamGameHeaderUrl` | Steam 页与侧栏 `steamCard` 共享适配层（`sky_steam_cache` 3 分钟缓存 + `timxs.com` ↔ `halo.run` 对称回退） |
| [alpine-modules.js](../../../../src/common/js/alpine-modules.js) | `initializeAll`, `createShareModal`, `createHeaderController`, `createNavbarController`, `createDesktopMenu`, `createThemeToggle`, `welcomeWeatherCard`, `degToDir` | 全局 Alpine 入口 barrel，子域拆分于 `src/common/js/alpine/{share-modal,navigation-controllers,theme-toggle,weather-card}.js` |
| [navigation-policy.js](../../../../src/common/js/navigation-policy.js) | `ignoreDocumentVisit`, `resolveThemeUrl` | 配置 `documentRoutes`（绕过 Swup）与 `localQueryKeys`（`pushState`/`popstate` 局部查询键） |
| [plugin-page.js](../../../../src/common/js/plugin-page.js) | `preparePluginPage`, `mountPluginPage`, `isNcmPlayerStylesheet` | M3 正文插件资源预热、Swup 切页重挂载与离页清理 |
| [comment-widgets.js](../../../../src/common/js/comment-widgets.js) | `mountCommentWidgets` | `<halo:comment>` 懒挂载与动态追加（如瞬间列表刷新） |
| [gallery.js](../../../../src/common/js/gallery.js) | `mountGalleries` | 共用 GLightbox 灯箱（动态追加项派发 `sky:gallery-items`） |
| [modal-focus.js](../../../../src/common/js/modal-focus.js) | `mountContentDrawer`, `createModalFocus`, `restoreTriggerFocus` | 抽屉、`<dialog>`、筛选面板的焦点捕获与关闭归还 |
| [tab-indicator.js](../../../../src/common/js/tab-indicator.js) | `mountTabIndicator` | `data-motion-tabs` 滑动指示线（已含 `rAF` abort 守卫） |
| [toc-utils.js](../../../../src/common/js/toc-utils.js) | `ensureHeadingIds`, `analyzeHeadingHierarchy`, `buildDynamicTocTree`, `createDynamicTocHTML`, `isPlainTocClick`, `smoothScrollToHeading`, `watchTocReadingPosition`, `restoreHeadingFragment` | 目录与锚点；**必须先执行 `initTOC` / `ensureHeadingIds` 再生成标题复制锚点** |
| [cover-state.js](../../../../src/pages/shop/cover-state.js) | `mountShopCovers`, `observeNearViewport`, `readSharedGlobalInfo`, `mountHomeShowcase`, `resolveCoverState`（另导出 `INTRINSIC_COVER_MAX_PX`、`SINGLE_RATIO_*`、`isIntrinsicCover`、`computeSingleGallery*`、`computeIntrinsicScale` 等比例辅助） | 封面防闪烁（先写 `coverFit` 后写 `coverState`）、单次回退、视口懒触发（兼容 `[hidden]` 哨兵）、`/actuator/globalinfo` 并发合并（含超时与 `(fetchFn, url)` 缓存键） |
| [external-links.js](../../../../src/common/js/external-links.js) | `decorateExternalLinks` | 外链安全属性补齐 |
| [sticky-sidebar.js](../../../../src/common/js/sticky-sidebar.js) | `mountStickySidebar` | 长侧边栏粘性定位 |
| [debug.js](../../../../src/common/js/debug.js) | `skyDebug` | 调试日志（仓库 ESLint 禁止 `src/` 出现裸 `console.*`） |
| [article-heatmap-data.js](../../../../src/common/js/article-heatmap-data.js) | `fetchAnnualPublicPosts`, `localDateKey`, `annualWindow` | 年度文章热力图数据拉取（含 `MAX_PAGES=100` 与 `seenRawNames` 分页保护） |

---

## 四、必须与插件原生能力「结合使用」的 6 条边界

1. **权限与写入永远归插件服务端**：前端仅按能力状态控制按钮显隐/文案，禁止用 CSS 隐藏或前端拦截冒充后端权限。
2. **官方 Web Component / Shadow DOM / 交易表单只做外壳与变量桥接**：优先通过插件公开 CSS 变量适配 35 套主题（如 `halo-comment`、`shop-buy-box`、`halo-contact-form-trigger`），禁止重写其提交协议或私造代理接口。
3. **路由、链接与分页上限沿用插件契约**：使用 `product.permalink`、`photo.spec.url` 等官方链接；尊重 HTTP 列表与 Finder 各自的参数类型与 `size` 上限。
4. **Finder 调用前强制版本门控**：用 `pluginFinder.available('<PluginId>', '>=X.Y.Z')` 守卫（缺失或版本不足时优雅降级/隐藏，不抛 SSR 500）。
5. **多端/多组件共享同一缓存命名空间**：若插件既有独立页又有侧栏/首页卡，必须共用同一 `localStorage` 键前缀与规范化 key（参照 `sky_steam_cache`：`steam.js` 与 `widget-components.js` 共用 `profile` / `stats` / `badges`）。
6. **契约标记与登记同步**：本仓库模板既有约定为 `<!-- plugin-contract: <Id>; contract-version: <X.Y.Z>; status: ...; source: ... -->`（如 [seo-head.html](../../../../templates/modules/seo-head.html#L27)）或根元素 `data-plugin-*-contract` 属性（如 `PluginLinks>=2.2.1` 目录基线 / `2.3.0` 申请分级）；新建或改写插件适配时，同步更新 [plugin-contracts.mjs](../../../../scripts/plugin-contracts.mjs)（`evidence` 仅填仓库内**真实存在**的文件路径）。

---

## 五、10 秒适配分析输出模板（动代码前先填表）

```markdown
### <PluginId>（基线 X.Y.Z / 实装 A.B.C）适配分析
- **适配模式**：M1 / M2 / M3 / M4 / M5（可多选，说明 Swup 托管或绕过原因）
- **后台设置落点**：
  - 独立页配置 → `plugins.<key>` + `plugins.visible_modules`
  - 首页模块 → `pages.index.<key>_settings`（联动 `home-module-order`）
  - 侧栏小工具 → `components.sidebar` + `<key>_card_config`
- **资产三分表**：
  | 插件能力 / 界面 | 直接复用（主题资产） | 结合使用（插件侧保留） | 新增最小代码 |
  | --- | --- | --- | --- |
  | ... | ... | ... | ... |
- **必改登记点**：[ ] 模板 [ ] `src/pages/` [ ] `vite.config.ts` [ ] `navigation.ts` [ ] `navigation-policy.js` [ ] `settings.yaml`（别名余量） [ ] `verify-build-artifacts.mjs` [ ] `plugin-contracts.mjs` + `verify-plugin-pages.mjs`
- **风险与降级**：插件停用/旧版/空数据/未登录/超时/浅主色对比度回退方案
```

---

## 六、必改登记点清单（8 处）

1. **模板入口**：`templates/<route>.html` + `templates/modules/<page>/`（或 `templates/<domain>/`）。
2. **页面 JS/CSS**：`src/pages/<name>/<name>.{js,ts}`（Vite 按 `<name>/<name>.js` 自动发现入口）。
3. **独立 CSS 入口**（仅无 JS 或多布局/按路由拆包时）：[vite.config.ts](../../../../vite.config.ts) `generateEntries()`。
4. **Swup 页面白名单**（M1）：[navigation.ts](../../../../src/common/navigation.ts) `entries`；非 Swup 独立域（M2）加到 [navigation-policy.js](../../../../src/common/js/navigation-policy.js) `documentRoutes`；页面用 `history.pushState` 管理的 query 键必须同步加入 `localQueryKeys`。
5. **Tailwind 扫描/排除**（若新增顶层模板目录或使用被排除的 DaisyUI 组件）：[tailwind.css](../../../../src/common/css/tailwind.css)。
6. **主题设置**：[settings.yaml](../../../../settings.yaml) 严格按五分组归属（当前非标量 YAML 别名 **`17 / 50`**，余 **33** 槽；短映射直接内联，**禁止 `&id0*` 机器锚点**）；改结构同步 [migrate-theme-settings.mjs](../../../../scripts/migrate-theme-settings.mjs)。
7. **构建校验登记**：[verify-build-artifacts.mjs](../../../../scripts/verify-build-artifacts.mjs)（`logicalEntries` / `sharedCssEntries` / `cssEntries` / `logicalChunks`）。
8. **契约与巡检**：[plugin-contracts.mjs](../../../../scripts/plugin-contracts.mjs) + [verify-plugin-pages.mjs](../../../../scripts/verify-plugin-pages.mjs) + `@halo-contract` 印章。

---

## 七、硬红线速查：自动门禁 vs 人工工程约定

### 自动强校验（由 `pnpm run lint && pnpm run format:check && pnpm run build-only` / `build` 执行，含 `SITE-PBT 17` + `SHOP-PBT 12`）

- **SpEL 与配置安全**：禁用 `theme.config?.ident` 可选点号（防 `EL1008E`，改用 `theme.config?.['group']?.['key']`）；`theme.config.<group>` 与 `pages.<key>`（含点号与方括号写法）必须在 `settings.yaml` 存在；`settings.yaml` 非标量别名 `<= 50` 且零 `&idN`；非 `#this` 的 Iconify `['value']` 必加 `instanceof T(java.lang.String)` 守卫；`authLayout` 白名单归一、`categories/tags` `data-collection-base` 保留具体归档 permalink。
- **HTML / CSP / 外链**：模板开发注释用 `<!--/* ... */-->` 且成对闭合；零内联 `on[a-z]+=` 事件；`<img>` 必有 `alt`、`<button>` 必有 `type`；静态 `target="_blank"` 与动态 `th:target` 必带含 `noopener` 的 `rel`/`th:rel`。
- **运行时与存储守卫**：禁止在 `http.js` 之外裸调 `AbortSignal.any/timeout`；禁止 `rev=` 与手写 `-suffix` 版本后缀；全站 `th:style url(...)`、`validateUrl`、天气缓存零 SVG 直写；**TypeScript AST 校验** WebStorage 与 `JSON.parse` 必须直接位于带 `catch` 的 `try` 块内（不跨函数边界）；同文件 `setInterval`/`Observer` 配对释放；`verify-build-artifacts` 校验 `templates/assets/assets/` 无过期版本化或未引用静态素材；`package.json` `scripts.build` 禁止 `theme-package -a/--all`，且 `verify:seo:package` 仅放行显式根 YAML（`theme.yaml`/`settings.yaml`/`annotation-setting.yaml`）。
- **大模块拆分约定**：复杂页面运行时按子域拆分（参照 `src/pages/index/weather-{state,effects}.js` 与 `src/apps/links/{constants,format,catalog,dialogs,feed-view,apply-view,events,runtime}.js`），入口保留向后兼容导出，避免再次堆叠千行单体。
- **CSS 与对比度**：`-webkit-backdrop-filter` 必在 `backdrop-filter` 之前；零重复 CSS 声明；禁止 `@supports` 外裸写 `oklch(from ...)`；`SITE-PBT 16` 逐主题复算 35 套 DaisyUI 主题下 `--auth-link-color` 回退与主分支在 `base-100`/`base-200` 上的 sRGB 截断对比度（`>= 4.5:1`），并校验关键提示框/按钮使用 `--color-*-content`。
- **文档与契约**：仓库 `.md`（含 `.agents/**/*.md`）相对路径零断链；`plugin-contracts.mjs` 每条 `evidence` 路径必须真实存在。

### 人工审查约定（当前门禁仅局部覆盖，编码与 Review 时需主动核对）

- 面向贡献者/外部插件的 `th:href` / `th:src` / `:href` 必须做协议白名单校验（`https?://` 或站内 `/(?!/)`，社交配置按需保留 `mailto:`），且注意 `th:utext` 的上游清洗边界。
- 静态大图优先转 WebP；所有异步写入（如发布/新增 POST）超时后需提示“可能已写入，请先刷新确认”并避免生成新资源名诱导重复提交。
- 避免将 `#fff`/`white` 硬编码叠在 `--color-primary` / `--color-warning` / `--color-success` 上（统一改用 `--color-*-content`），避免在全局或过宽子树上使用 `animation-duration: 0.01ms !important`。
- 缓存读取须校验 `Number.isFinite(expiry/timestamp)` 并在解析失败时 `removeItem` 驱逐损坏条目。
