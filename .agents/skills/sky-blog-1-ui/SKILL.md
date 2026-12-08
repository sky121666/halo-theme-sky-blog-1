---
name: sky-blog-1-ui
description: Sky Blog 1 专用 UI 与前端工程技能。用于 theme-sky-blog-1 的页面设计、主题设置、多布局服务端分发、插件功能接入、共享组件及资源和切页验证。
---

# Sky Blog 1 UI 与前端工程

适用于 `theme-sky-blog-1` 及沿用其设置和页面契约的 fork。以当前项目规则、源码和目标实例为准。 [主题声明](../../../theme.yaml)

## 本地开发

直接在当前主题工程和已有的 `http://localhost:8090` 开发实例验收，沿用现有数据。复用 `pnpm dev` 监听；每次源码改动验收前按开发期预发布号 **`x.y.z-csN`**（使用连字符 `-csN`，避免 `+` 在 URL 查询串与 chunk 名中被解码为空格）同步更新 `package.json` 与 `theme.yaml`、清理上一版本 `*-x.y.z-cs*.{js,css,webp}` 产物后重新构建，并按顺序执行主题重载、缓存失效与 `page-cache` 清理（正式发布时再去掉 `-csN`）。开发实例的主题和插件一律禁用升级、覆盖安装和卸载重装；若当前激活了其他主题，验收统一加 `?preview-theme=theme-sky-blog-1`，不擅自切换激活主题。 [项目开发说明](../../../docs/system/development/dev.md#本地开发实例) · [资源缓存](../../../docs/system/development/dev.md#资源缓存)

## 按改动范围查阅

| 改动 | 优先参考 |
| --- | --- |
| 公共 Header 与页首 Banner 的衔接、独立页封面 | [公共导航与通栏封面](references/appearance-and-daisyui.md#公共导航与通栏封面) |
| 视觉系统兼容（光晕/背景/字体/配色）、低噪点克制排版与动效交互 | [视觉效果与 daisyUI](references/appearance-and-daisyui.md)，涉及后台字段时再查设置 |
| 统一外壳（Nav/Dock/Footer）、侧栏边界、分享与全站列表样式 | [设置与共用组件](references/settings-and-components.md) |
| **新插件瞬间适配 / 复用分析 / 结合边界**（配合 `halo-plugin-*`） | [插件瞬间适配与资产复用手册](references/plugin-reuse-playbook.md) |
| Finder、API、权限、功能降级、插件挂载或切页故障 | [插件能力与切页](references/plugins-and-navigation.md) |
| 商城目录筛选、商品详情、购物车与交易页面 | [商城适配](references/plugins-and-navigation.md#商城适配) |
| 后台选布局、调整布局与共享层的边界、拆分资源入口或改布局切页生命周期 | [多布局架构与验收](references/layout-architecture.md)，需要完整接入实例时查[友链多布局案例（含历史原型）](references/links-layout-case.md) |

常规排版、样式和组件修复查受影响的组件及其直接调用处。触及上表的布局边界时再加载多布局参考。**接入或升级任意 Halo 插件时，执行双技能联动**：先由 `halo-plugin-adaptation-contract` / 对应 `halo-plugin-*`（及 `halo-theme-plugin-contract`）提供官方插件契约（ID、路由、Finder、API、Web Component、CSS 变量、权限与 `@halo-contract` 印章），再直接对照 [插件瞬间适配与资产复用手册](references/plugin-reuse-playbook.md) 判定适配模式（`M1–M5`）、复用主题资产、划清与插件原生能力的结合边界并先产出「10 秒适配分析表」再动代码。设计技能用于视觉探索，Blueprint 等工具用于按需查组件。这里负责把结果接回 Sky Blog 1 的设置、模板、构建和生命周期。

## 核心架构

1. **由服务端统一决定后台布局。** 在覆盖 Head 和内容的 Thymeleaf 作用域内读取一次，按白名单、默认值和已发布的兼容规则解析。向片段显式传递同一个结果或其字段，统一选定模板、CSS、专属素材和必要的 JS 入口。只渲染所选布局。浏览器直接挂载已选入口，禁止用 DOM 探测、布局名分支或本地存储重做布局选择。
2. **共享业务只依赖功能契约。** 数据、动作、状态、能力及必要回调连接模板与共享运行时，路由、搜索和分页按实际能力处理。布局入口可以组合共享业务与自身行为。禁止共享层直接或间接依赖布局实现。纯视觉变化复用公共 JS，公共状态映射和工具归共享业务所有。
3. **按资源归属加载。** 保持全局、页面公共和布局专属依赖的边界。公共入口及模块禁止聚合布局专属 CSS、JS 或素材。沿用一套 Tailwind、daisyUI、Preflight 和主题变量，核对构建产物和浏览器请求的直接及间接依赖。后台表单沿用现有 FormKit 与 Vue 设置组件。
4. **明确页面标识、入口与生命周期。** `data-page` 保持稳定的业务语义。独立入口由服务端在随导航更新的宿主中声明，Swup 加载器按受控路径加载和缓存，沿用 Head 与 mount/cleanup。共享业务每次进入只挂载一次，离开时清理样式与行为，晚到任务不得挂载到其他页面。
5. **功能与设置沿真实入口查证。** 从后台字段追到消费方，从页面动作追到 Halo 或插件的实际权限与结果。前端能力只决定控件及交互，鉴权、授权和写入校验由服务端执行。插件版本、字段和选项查当前源码与目标实例。保留配置继承、显式关闭和业务降级。
6. **官方插件只做主题侧适配。** 使用已发布的模板标签、设置、资源、Finder 和 API，主题接入问题在主题仓库内修。保持官方安装包和升级渠道。禁止修改官方插件源码或发布产物、安装同名自编译 JAR，或通过旁路插件接管其业务与权限。官方插件本身的问题记录实际版本、复现条件和结果。
7. **所有主题界面全量接入视觉系统。** 任何页面与组件（含插件定制页与公共兜底布局）都必须兼容主题四项视觉基线：**统一光晕**（`.sky-glow-card` 与 `visual_glow_catalog` 体系）、**全局背景**（遵循 `global_background` 实色/网格/壁纸与透明层次，禁止隐藏 `.sky-global-grid` 或硬写 `body` 底色）、**字体系统**（继承 `font_settings`/`body_font`，不在页面根覆写 `--font-sans`）、**主题配色**（全量适配 daisyUI `data-theme`/`data-color-scheme` 语义色，禁止硬编码色值或纯白漂白）。
8. **统一公共外壳并严格区分组件适用边界。** 凡属主题适配的界面都必须接入统一**顶部导航（`modules/nav`）、悬浮 Dock（`modules/floating-dock` 于 `#swup-page-extras`）和页脚（`modules/footer`）**，页面底部浮动控件须协调避让 Dock 与音乐胶囊。页面按职能继承后台能力：具备分享动作的页面须复用 `share` 与 `share-modal`；呈现内容列表或分栏导航的页面须适配 `postList`（`list_style`、`navigation_style`）与 `data-motion-tabs`；内容/分类/个人展示页接入 `sidebar` 小工具系统，但**强独立功能模块（如商城 `/shop/*`、文档中心 `/docs/*`）严禁挂载博客侧边栏小工具**，改用各自领域内导航或筛选栏。
9. **高质感交互与动效基线。** 筛选、排序、Tab 切换与选项变更加强局部增量更新与就地反馈，禁止微操触发整根重绘或整页重载而丢失焦点与输入态；动效仅驱动 `transform`/`opacity` 合成器属性，顶层弹层与抽屉保留完整进出场与遮罩过渡；遵循 `prefers-reduced-motion` 正向启用而非全局 `* { 0.01ms !important }` 一刀切。
10. **低噪点视觉优先（Visual-First / Chromeless UI）。** 遵循四条硬约束：**一卡三锚点**（列表/橱窗卡默认仅保留主视觉、标题与单一核心信号，简介/分类词退隐到列表模式、hover 或详情页）、**零旁白文案**（去除 `查看详情`/`全部商品`/`View All` 与装饰性英文副标，后台副标题默认留空仅在站长显式填写时渲染）、**无框优先**（辅助图标按钮默认无圆圈/无描边/无底色，仅 hover 显露约 `6%` 雾面底色与微位移，仅主容器与唯一主 CTA 保留实体边界）、**动作唯一入口且语义不减**（同动作不重复摆放，纯图标必须保留 `aria-label`、`title`、`:focus-visible` 与触屏 `≥ 44×44px`）。交易/结算/支付/订单/认证/错误等高信任界面**严禁**削弱金额、状态、订单号、确认提示与风控文案。 [低噪点视觉优先](references/appearance-and-daisyui.md#低噪点视觉优先visual-first--chromeless-ui)

## 验收与交付

- 功能适配用 **入口 → 生效条件 → 回退 → 验收** 记录。按改动说明实际变化、必要的取舍和证据范围。设计对照真实内容、主用明暗主题、代表性视口与关键操作状态。
- 多布局交付须核对服务端响应、构建产物、浏览器 Network、切页清理及业务回归。分析、原型、夹具与真实运行分别标明。常规改动按仓库开发说明执行对应检查，浏览器回归集中在受影响的入口与状态。 [项目脚本](../../../package.json) · [开发验收说明](../../../docs/system/development/dev.md#本地验收)
- 代码和文档沿用仓库惯例。Thymeleaf 源模板遵守格式化排除项，生成资源由构建更新。 [格式化排除项](../../../.prettierignore)
