# 视觉效果与 daisyUI

## 全站视觉系统兼容（强制基线）

所有前台界面（含公共页、多布局专题与插件自定义页）都必须接入并完整尊重 Sky Blog 1 四项视觉基线：

- **组件与交互选型**在 Thymeleaf、Tailwind CSS、daisyUI 5 与项目图标体系中选用语义匹配的组件，沿用页面 Alpine.js 或模块化原生交互，保留表单、导航、焦点环与操作反馈。凡 Iconify Heroicons 已覆盖的图标统一使用 `icon-[heroicons--*]`，禁止手写裸 `<svg>` 图标。
- **详情页返回与分享控件**详情页顶部「返回」入口沿用无边框轻量 ghost 链接（对照 `photos/detail.html`、`moments/detail.html` 的 `btn-ghost` 语义，文案直指目标如 `← 商店` / `← 购物车` / `← 订单`，省去冗余「返回」前缀），禁止另造重描边/强阴影胶囊悬空压在全局网格或壁纸上。同一页面**动作保持唯一入口**：悬浮 Dock 已提供分享入口时（如商品详情页），正文/页头不再重复摆放第二个分享按钮；仅在无 Dock 分享的页面才在标题或元信息行旁锚定单处分享按钮（对照 `doc-content.html`）。
- **主题配色 (`theme_settings`)**全量适配 `data-theme` 与 `data-color-scheme` 下的所有内置明暗主题（包含暖调浅色 `retro`/`cupcake`/`silk`、低彩度 `lofi`/`wireframe` 与各类暗色主题）。一律使用 `base-100`、`base-200`、`base-300`、`base-content`、`primary` 等语义 Token 及其前景色。**禁止**硬编码固定十六进制色或将表面与纯白直接混色（如 `color-mix(in oklch, var(--color-base-100) 58%, white)` 会漂白暖调主题）；派生态表面或边框优先使用 `color-mix(in oklab, var(--color-base-100) ..., var(--color-base-content) ...)`，避免在中性混色时触发无彩度色相偏移，并禁止用固定 `oklch(from ... L c h)` 强改明度破坏低彩度或高对比主题。保留边框对比度、`:focus-visible` 与 `forced-colors` 可用性。 [外观初始化](../../../../templates/modules/theme-script.html) · [Tailwind 入口](../../../../src/common/css/tailwind.css)
- **全局背景 (`global_background`)**全面遵循全站背景系统（实色、`grid` 网格、`image` 壁纸、`surface` 表面层级）。内容宿主区保持在 `.relative.z-10` 之上，背景层挂载于 `#swup-page-extras`。**禁止**用 `body:has(...) { background-color: ... }` 或 `.sky-global-grid { display: none }` 抹除用户配置的壁纸或网格；存在壁纸时，卡片与面板表面需保留适度通透度以融入全局背景。 [壁纸与背景解析](../../../../templates/modules/global-background.html)
- **字体系统 (`font_settings`)**沿用 `theme-script.html`、`font-loader.html` 与 `html.font-*` 注入的全站 `body_font`。**禁止**在业务页根容器重新声明 `font-family: var(--font-sans)` 覆盖主题字体；金额、数量与计数等数字对比项开启 `font-variant-numeric: tabular-nums`，等宽字体仅用于代码与明确标牌。 [字体加载](../../../../templates/modules/font-loader.html) · [基础样式](../../../../src/common/css/base.css)
- **视觉决策**按真实内容长度、信息密度、主要操作路径和阅读顺序决定排版。对照相同数据与视口评估构图和操作效率，不照搬装饰性固定列数或写死高度。

## 低噪点视觉优先（Visual-First / Chromeless UI）

前台展示与浏览界面以**图像、标题、核心信号与留白**为主角，先做减法再调装饰，避免按钮套圈、角标叠角标与解释显而易见操作的旁白文案。

1. **一卡三锚点（One Card, Three Anchors）**：列表/网格/橱窗卡片默认最多呈现 **3 个信息点**——主视觉（图）+ 主标识（标题）+ 单一核心信号（价格 / 日期 / 状态）。说明简介、重复分类词（如每张卡都印 `数字资源`）、张数角标（如 `3 图`）与次级标签退隐到**列表视图**、hover 态或详情页。
2. **零旁白文案（Zero Narration Copy）**：砍掉 `查看详情`、`全部商品`、`View All`、`点击查看`、`第 X / Y 页` 中的冗余字词及装饰性英文副标（`Featured Shop`、`Shop` 等）。用图标（`→`、`↗`、`‹`、`›`）、位置关系、分段指示条（`━━ ─ ─`）、删除线原价与 hover 微动效直接表达。后台副标题字段默认留空，仅当站长显式填写自定义文案时渲染。
3. **无框优先（Borderless First）**：先靠留白、字重、字号与透明度建立层级。标题栏与工具区辅助图标按钮（切页 `‹ ›`、更多 `→`、关闭 `×`、复制、分页箭头）默认**无圆圈、无边框、无底色**，仅在 `@media (hover: hover)` 时显露约 `6%` 的 `color-mix(in oklab, var(--color-base-content) 6%, transparent)` 雾面底色与 `1–2.5px` 方向微位移。图面上的切换箭头默认在桌面悬停/聚焦时显露（无重描边，保留轻量通透底以确保明暗图面可读）。只有真正托起内容的主容器与唯一主 CTA 保留实体边界。
4. **动作唯一入口与语义不减**：整卡/封面/标题本身已可点击时，不再叠加 `查看详情 →` 胶囊按钮；悬浮 Dock 已有分享/购物入口时，页头不重复摆放。所有纯图标控件必须保留准确的 `aria-label`、`title`、独立键盘 `:focus-visible` 环，并在 `@media (pointer: coarse)` 下保持 `≥ 44×44px` 触控热区。

| 常见噪点 | 推荐做法 |
| --- | --- |
| 卡片标题栏带 `Featured Shop` / `Shop` 英文副标 | 默认不渲染；仅站长自定义非空副标题时展示 |
| 右上角 `全部 →` / `View All →` 或带圆框 `‹ › →` | 无框纯图标 `→` / `‹ ›`，hover 6% 雾面底 + 微位移，补 `aria-label` |
| 主图同时叠分类胶囊 + `1 / 3` 计数 + 常驻圆框箭头 + 指示条 | 仅留底部分段指示条 + 悬停显露的轻透 `‹ ›` 箭头 |
| 网格卡/推荐卡每张带截断简介与重复 `数字资源` | 网格/紧凑卡仅留图 + 标题 + 价格；简介仅在列表视图或详情页展示 |
| 详情/交易页 `← 返回商店`、`← 返回订单` | 统一短标签 `← 商店`、`← 订单`（`aria-label` 保留完整语义） |

**高信任边界（严禁过度极简）**：购物车、结算、收银台、订单详情、登录/安全认证、空态引导与错误提示属于高信任交互页，仅去除多余装饰框与重复旁白，**严禁**削弱金额、优惠/退款/支付状态、订单号、确认收货提示、加载等待说明与风控文案。

## 公共导航与通栏封面

封面或场景横幅用作通栏页首时，图像从视口顶边铺到公共导航背后，左右贴边。标题和操作排在导航下方的可见图面上，正文另设阅读宽度。封面高度按内容和设备决定，手机可以收短取景。

- **叠放。** 复用公共导航的置顶、渐变和菜单层级。封面放在正文限宽容器外。导航占据文档流时，由页首或其布局容器向上抵消一次导航高度，标题区按同一尺度留位。当前首页用 `-mt-16`，默认独立页从 `--spacing` 取同一高度。装饰层让出指针事件，菜单和手机抽屉保持可操作。 [公共导航](../../../../templates/modules/nav.html) · [首页布局](../../../../templates/modules/index/layout.html) · [独立页样式](../../../../src/pages/page/page.css)
- **取图与回退。** 默认独立页将 Halo 的 `singlePage.spec.cover` 渲染为 `<img>`，用 `object-fit: cover` 等比裁切。字段为空或图片加载失败时，标题回到导航下方的正常文档流，同时释放封面高度和上移距离。专题横幅沿用该页已有的图片来源和默认场景。全站壁纸由视觉系统管理，已接入共享的专题页复用服务端对横幅和壁纸是否同图的判断。 [独立页模板](../../../../templates/modules/page/content.html) · [封面失败处理](../../../../src/pages/page/cover.js) · [壁纸与横幅解析](../../../../templates/modules/global-background.html)
- **明暗与衔接。** 先用公共导航自带的渐变保证菜单可读。标题需要额外对比时，在文字区域局部压暗或提亮。封面底部渐隐时，让实际的页面底色、纹理或壁纸透出，避免在明暗切换时出现一道固定颜色的横带。 [导航渐变](../../../../src/common/css/nav-enhancements.css) · [独立页封面](../../../../src/pages/page/page.css)

**实页验收。** 在桌面、390px 和 320px 手机宽度滚动到页顶，检查有图时封面的上、左边缘坐标为 0，右边缘等于 `document.documentElement.clientWidth`。确认长标题在导航下方能换行、菜单可点、页面无横向溢出，并在明暗模式下查看图文对比。对可选封面，再检查空图、坏图，以及经 Swup 从有图页进入无图页并返回时的标题位置和 `#swup-page-extras` 中的背景。

## 样式范围与布局隔离

- 全站层只放主题共用能力。页面公共样式以页面根限定作用域，布局样式在相应根节点内使用语义类、主题变量和组件状态。局部冲突优先收紧选择器与样式归属，避免用全局覆盖、尾部重复覆写同文件旧变量，或累加 `!important` 掩盖冲突。作用域属性负责限定样式，布局资源由服务端选定。 [多布局架构](layout-architecture.md)
- 保持现有全局 Tailwind 入口与共享 CSS 去重架构。当前通过 `source(none)` 与显式 `@source` 扫描模板和源码，在 `main.css` 共用工具类和 daisyUI 主题；`rich-content.css`、`article-content.css` 与 `auth-common.css` 为独立共享入口，布局按顺序通过 `<link>` 加载，禁止在页级 CSS `@import` 造成跨包重复打包。`tailwind.css` 当前排除 16 个零引用 DaisyUI 组件（`checkbox/countdown/diff/dock/filter/footer/hero/indicator/label/list/radio/range/stack/stat/swap/toggle`）并屏蔽 `!menu/!loading/!status/!link` 误编译；若新界面模板不在 `templates/modules/**` 或 `templates/shop/**`，或实际用到了被排除的组件，须同步更新 `tailwind.css`。各布局共用同一套 Tailwind、daisyUI、Preflight 与主题变量。 [Tailwind 入口](../../../../src/common/css/tailwind.css) · [全局入口](../../../../src/common/main.ts)

## 接入主题效果

- **光晕**从 `visual_glow_catalog` 查目标和 owner。所有卡片、列表项、状态汇总框与交互面板都应按目标接入 `.sky-glow-card`、`data-glow-owner`、`data-glow-component`、`data-glow-interaction` 与 `data-glow-trigger`。核对 `#swup[data-page="..."]` 与模板中实际 `data-page`、owner 和组件选择器是否匹配；若新增页面类型或插件入口使用默认 `data-page`（如 `page`）或专属页面标识，须核实已有目标覆盖或按需求补充注册，切勿挂了类名却因选择器不命中而退化为无效果。检查继承、自定义与后台关闭状态，以及独立的键盘 `:focus-visible`。 [设置目录](../../../../settings.yaml) · [光晕模板](../../../../templates/modules/card-glow.html) · [共用 CSS](../../../../src/common/css/card-glow.css)
- **导航指示线**沿用 `data-motion-tabs`。先让 `aria-current` 或 `aria-pressed` / `aria-selected` 与内容、筛选和 URL 同步；校验触屏、键盘、切换方向与减少动态效果偏好。 [通用指示线](../../../../src/common/js/tab-indicator.js) · [组件挂载](../../../../src/common/js/widgets.js)
- **音乐小组件与 Dock 层级**复用播放器与 Dock 自身的层级与位置设置；任何页面内置底部操作栏都须在开启 Dock（底部/侧边）和音乐胶囊展开/收起时互不遮挡。 [音乐小组件模板](../../../../templates/modules/ncm-player.html) · [浮动 Dock 样式](../../../../src/common/css/floating-dock.css)

## 高质感动效与交互细节

- **局部更新与状态保持**：筛选、排序、分页、视图切换、优惠券与收货地址选择不得以高频整页重载（`location.assign`）或整块 `root.innerHTML` 暴力重建响应每次微操（尤其禁止在键盘导航选项或输入防抖中销毁重写菜单节点），否则会导致闪烁、输入法（IME）中断、焦点丢失与滚动跳变。改用局部 `fetch` 更新列表容器、原地 DOM patch 或无刷新状态同步。
- **合成器动效与平滑布局切换**：交互动效统一驱动合成器属性（`transform`、`opacity`）与短促自然曲线；共享转场与元素位移动画禁止直接动画化 `left`/`top`/`width`/`height` 等触发布局重排的属性。卡片多视图切换（如 Grid ↔ List）避免对图片强行做比例畸变，应将封面裁切/淡换与文字区错峰渐显分离。
- **顶层弹层、抽屉与灯箱 (`<dialog>` / `[popover]`)**：使用 `@starting-style` 与 `transition-behavior: allow-discrete`（含 `overlay allow-discrete`）实现平滑且可打断的打开与关闭过渡，禁止关闭瞬间直接清空内容导致硬切；遮罩统一带背景模糊与可点击退场；接入焦点环与原触发元素焦点归还；图集/灯箱支持 `pointerdown`/`pointermove` 指针拖拽与触控滑动双通道，并补齐前后切换、键盘方向键与张数指示。 [弹层焦点管理](../../../../src/common/js/modal-focus.js)
- **滑块、移动端能力对齐与触控人体工学**：双端范围滑块（如价格区间）禁止硬编码 `0~1000` 上限而不考虑实际商品极值，且滑块拖动使用**整数步进**（如 `step="1"`，避免拖出 `291.99` 这类零散小数；手动输入框仍保留两位小数支持），并处理两滑块交汇时的层级提升（当前操作端或靠左挤压时自动提高 `z-index`）与实时读数；滑块、输入框、快捷预设与操作按钮之间保持清晰且不互相挤压的纵向间距；移动端抽屉必须完整保留桌面核心筛选能力（不可悄然丢失价格区间等条件）；`@media (pointer: coarse)` 下保持至少 `44×44px` 触控目标。
- **分段导航与悬浮避让**：点击视野内标签页时平滑更新内容与指示线，禁止无缘由调用 `scrollIntoView` 导致页面突然跳跃；页面底部浮动栏（如移动端购买条）须同时避让 `[data-sky-dock]` 与 `.ncm-capsule` 的安全距离与 `env(safe-area-inset-bottom)`。
- **减弱动态效果 (`prefers-reduced-motion`)**：使用 `@media (prefers-reduced-motion: no-preference)` 作为动效增强门控，或仅对位移/缩放类变换降级为温和透明度切换；**禁止**使用 `* { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }` 全局清零（会掩盖必要的过渡完成事件与功能状态反馈）。

## 遇到新组件时

优先对照仓库同类实现。需要组件结构或复杂状态的参考时，使用已可用的 daisyUI Blueprint。按工具当次返回的工作流和当前项目依赖核对组件语法，将示例接回真实的 Thymeleaf 数据、主题设置和页面生命周期。工具不可用时，以项目安装的组件源码与仓库实例为依据。

用真实页面对照设计前后的相关状态。按改动挑选桌面、手机或窄内容栏、主用明暗主题、长内容和可操作的键盘焦点。效果受后台设置控制时，对照设置变更后的渲染与交互。
