# 设置与共用组件

## 沿着真实设置找消费方

在 `settings.yaml` 搜索后台中文标签，核对字段路径、FormKit 默认值、目标实际保存的值以及模板回退。用主题声明确认独立页面的自定义模板和入口。编辑资源的附加字段时，查元数据声明和模板调用，例如友链分组图标由 LinkGroup 元数据提供。 [主题设置](../../../../settings.yaml) · [主题声明](../../../../theme.yaml) · [元数据声明](../../../../annotation-setting.yaml)

区分设置页的辅助控件与保存字段。带 `ignore: true` 的控件可以给设置界面提供导航、预览或选项。光晕目录 `visual_glow_catalog` 提供目标，具体定制保存在 `visual.components`。

**按字段核对继承。** 从组件解析读取目标 fragment 的实际顺序。常见顺序是单类型覆盖规则、首条为本字段提供值的多类型共用规则、全站默认、模板回退。开关、排布和组件清单各有判定。保留显式关闭及已经覆盖为空的清单。宿主 ID 查 layout 传入值，页面模块查 `#swup` 的 `data-page`。例如文章的设置宿主是 `article`，页面模块是 `post`。 [组件解析](../../../../templates/modules/component-settings.html) · [文章布局](../../../../templates/modules/post/layout.html)

新页面复用组件前，核对它的 layout 是否调用相应解析片段，设置中的宿主选项是否覆盖该页。需要新增宿主时，按任务范围同时核对设置、解析与渲染接入。 [独立页布局](../../../../templates/modules/page/layout.html) · [友链布局](../../../../templates/modules/links/layout.html)

新增或变更后台排他的布局选项时，从现有保存字段、默认值与旧值兼容入手，将解析结果用于同一请求内的模板和资源选择。只改其中一套布局内部的视觉细节时，沿用所属片段和样式范围。 [多布局架构](layout-architecture.md)

## 按用途选择入口

- **统一外壳（Nav / Dock / Footer）**所有接入主题的页面（无论专属多布局还是依赖公共 `layout.html` 的插件页面）都必须同时挂载顶部导航（`modules/nav`）、悬浮 Dock（`modules/floating-dock` 于 `#swup-page-extras`）和全站页脚（`modules/footer`）。新增独立页或插件适配前，先核查其母版是否缺失 `floating-dock` 与 `.relative.z-10` 内容层级，并核对底部粘性工具栏对 `[data-sky-dock]` 与 `.ncm-capsule` 的避让。 [公共导航](../../../../templates/modules/nav.html) · [浮动 Dock](../../../../templates/modules/floating-dock.html) · [全站页脚](../../../../templates/modules/footer.html) · [通用外壳](../../../../templates/layout.html)
- **侧边栏小工具与适用边界 (`sidebar`)**内容、分类与个人展示页（首页、文章、分类、标签、归档、作者、友链、瞬间、装备等）通过组件解析 `sidebar` 按宿主覆盖规则、组件顺序和插件条件渲染侧栏小工具。**独立性强的专用功能模块（例如商城 `/shop/*`、文档中心 `/docs/*`）禁止适配或挂载博客侧边栏小工具**（不挂博主信息、文章统计、热标签等），应采用各自领域内导航或筛选栏。 [侧栏组件分发](../../../../templates/modules/widgets/sidebar.html) · [文档布局](../../../../templates/modules/doc-layout.html)
- **快捷工具与分享 (`dock` / `share`)**使用组件解析的 `dock` 与 `share`，核对各片段实际消费的菜单、返回顶部、分享渠道与复制动作。凡具有分享需求的页面（文章、瞬间详情、文档、商品详情等）均须复用 `share-modal :: shareFor` 统一分享体验与后台渠道控制，避免自造独立分享框或“链接已复制”零散提示。 [浮动 Dock](../../../../templates/modules/floating-dock.html) · [分享弹窗](../../../../templates/modules/share-modal.html)
- **全站列表与导航样式 (`postList`)**呈现内容列表或分栏导航的页面，从组件解析的 `postList` 读取 `list_style`、`navigation_style`（`pills` / `chips` / `underline` / `glass`）、`cover_mode` / `cover_image` 并配合 `data-motion-tabs`；非文章模型的领域目录（如商城、插件集合页）在保留业务数据结构的同时，须复用同体系的切换风格语义、`data-motion-tabs` 指示线与列表卡片视觉基线。 [首页](../../../../templates/modules/index/content.html) · [分类](../../../../templates/modules/categories/content.html) · [标签](../../../../templates/modules/tags/content.html)
- **后台设置五分组归属（强制）**新增或调整配置时，按生效范围归入唯一分组，禁止跨组拆散：
  - `基础 (general)`：站点/作者资料、GitHub 账号、维护页等全局基础信息。
  - `视觉系统 (visual)`：配色、全局背景/壁纸、字体与统一光晕目录（`visual_glow_catalog`）。
  - `公共组件 (components)`：导航栏、页脚、悬浮 Dock、分享方式、全站列表/导航样式，以及 **侧边栏小工具与顺序**（小工具参数统一放 `公共组件 → 侧边栏 → 小工具参数`，如 `bangumi_card_config`、`shop_card_config`）。
  - `页面 (pages)`：首页、文章、归档、作者、关于、登录等主题页配置。**所有可在首页展示的插件模块**（开关、标题、副标题、数量）一律放在 **`页面 → 首页 → 内容模块 → 插件模块`**（`pages.index.<module>_settings`，复用 `<details class="sky-settings-details sky-home-content-card">` 折叠卡与 `sky_home_content_status` 实时状态），与 `页面 → 首页 → 模块布局` 同表单联动，**禁止**放进 `插件 → <插件名>`。
  - `插件 (plugins)`：**仅放该插件独立页面自身的配置**（如目录页头、详情交互、封面回退）及 `visible_modules` 入口开关。
- **首页模块与栏目**按放置位置确认数据来源与入口。「文章与瞬间」是一个模块，内部可切换文章与瞬间两个栏目。独立插件页走相应插件契约。 [首页栏目](../../../../templates/modules/widgets/tabs_group.html) · [首页模块布局](../../../../src/console/home-module-order.js) · [插件能力与切页](plugins-and-navigation.md)
- **后台设置表单、文案与 YAML 上限**从设置声明和 Console 扩展复用开关、分组、带预览的选项、紧凑数字行（`*sky_settings_number_*`）和已有规则编辑组件。条件挂载的同类 FormKit 字段使用稳定的 `key`。**文字去噪**：自明字段（标签或 `placeholder` 已说明用途/默认值）不写 `help`；仅在存在非显性条件、副作用或跨分组路径时写单行短句 `help`（约 ≤ 20 字），不写实现细节、营销词或 Halo 通用控件操作说明；引用其他分组路径须与 `settings.yaml` 实际 `label` 一致。调整保存结构时在迁移脚本与模板保留旧键读取兼容。`settings.yaml` 的**非标量 YAML 别名展开总数必须 ≤ 50**（Halo 2.27 / SnakeYAML 2.6 默认 `maxAliasesForCollections=50`，当前基线 `17 / 50`），短映射直接内联，且禁止 `&id0*` 机器生成锚点名。 [Console 扩展](../../../../src/console/settings.js) · [配置迁移](../../../../scripts/migrate-theme-settings.mjs) · [设置校验](../../../../scripts/verify-theme-settings.mjs)
- **认证与错误页**沿用项目的认证提交入口与错误页恢复操作。 [认证布局](../../../../templates/gateway_fragments/layout.html) · [错误模板](../../../../templates/error/error.html)

## 适配实例与验收

- **外壳与侧栏核对**验收任意主题适配页面时，确认顶栏、悬浮 Dock 与页脚完整存在且主题切换/背景设置生效；常规内容页确认侧栏开关与空栏回退正常，独立功能页（商城/文档）确认未误挂载博客侧栏小工具。
- **友链横幅**由 `display_settings.cover_source` 选图。默认使用所选布局的场景图，「跟随首页横幅」读取已启用的首页静态图片，「自定义」读取支持上传和输入 URL 的 `cover_image`。「跟随首页横幅」遇到横幅关闭、非图片模式或空地址时回退布局场景。「自定义」地址为空时也使用布局场景。 [主题设置](../../../../settings.yaml) · [友链布局](../../../../templates/modules/links/layout.html) · [横幅来源与回退](../../../../templates/modules/global-background.html)
- **模板数据与契约**涉及配置读取与键名校验时用 `pnpm run verify:theme-settings` 与 `pnpm run verify:site`（检查 `theme.config` 键名有效性、禁用 `theme.config?.ident`、Iconify `['value']` 守卫与 YAML 别名上限）。缺少整个分组与缺少单个键都可能出现。以脚本输出为准记录实际运行或跳过。
- **真实设置**涉及保存时，在本轮指定的开发实例验证保存、重开和实际页面。带可配置侧栏的页面检查开关两态，并用窄内容栏核对长标题、筛选和主要动作。
