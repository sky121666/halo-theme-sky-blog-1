# 视觉效果与 daisyUI

## 组件和主题外观

- **前台**在 Thymeleaf、Tailwind CSS、daisyUI 和项目图标体系中选用与行为匹配的组件。沿用当前页面的 Alpine.js 或原生交互。链接、按钮、表单和弹层保留相应的导航、焦点和反馈。
- **配色与字体**沿用主题的外观初始化和字体配置。使用 `base-100`、`base-content`、`primary` 等主题语义色及其对应前景色，按实际 `data-theme` 和 `data-color-scheme` 检查主用明暗主题。站点的自定义颜色走现有配置。 [外观初始化](../../../../templates/modules/theme-script.html) · [字体加载](../../../../templates/modules/font-loader.html) · [Tailwind 入口](../../../../src/common/css/tailwind.css)
- **背景与横幅**沿用相关设置。复用时核对媒体、遮罩、标题及过渡的关系，按页面内容决定哪些部分适用。核对切页后 `#swup-page-extras` 中的页面背景。 [全局背景](../../../../templates/modules/global-background.html) · [首页横幅](../../../../templates/modules/index/header.html)
- **视觉决策**根据真实内容的长度、密度、主要操作和阅读顺序决定排版。需要比较方向时用相同的数据和视口，比较构图和操作路径。案例中的列数、字号、过渡和装饰是按内容选择的方案。

## 样式范围与布局隔离

- 全站层只放主题共用能力。页面公共样式以页面根限定作用域，布局样式在相应根节点内使用语义类、主题变量和组件状态。局部冲突优先收紧选择器与样式归属，避免用全局覆盖或累加 `!important` 解决。作用域属性负责限定样式，布局资源由服务端选定。 [多布局架构](layout-architecture.md)
- 保持现有全局 Tailwind 入口。当前通过 `source(none)` 与显式 `@source` 扫描模板和源码，在 `main.css` 共用工具类和 daisyUI 主题。检查变动后扫描仍覆盖所需工具类，生成目录与静态原型留在扫描范围外。布局独有材质、特效和专属 CSS 由选中资源提供，核对产物是否误入全局包。各布局共用同一套 Tailwind、daisyUI、Preflight 与主题变量。 [Tailwind 入口](../../../../src/common/css/tailwind.css) · [全局入口](../../../../src/common/main.ts)

## 接入主题效果

- **光晕**从 `visual_glow_catalog` 查目标和 owner。核对从全站、归属、页面到具体组件的选择器，再检查最终变量和样式。新界面优先接入现有目标。需要单独控制时核对目标确有设置与选择器支持。 [设置目录](../../../../settings.yaml) · [光晕模板](../../../../templates/modules/card-glow.html) · [共用 CSS](../../../../src/common/css/card-glow.css)
- **交互状态**按目标适用情况复用 `.sky-glow-card`、`data-glow-owner`、`data-glow-component`、`data-glow-interaction` 与 `data-glow-trigger`。例如友链页的 `links-page` 规则目前匹配 `#swup[data-page="links"]` 下 owner 为 `personal` 的光晕卡片。分别核对触发元素、外框与后台作用范围。检查继承、自定义与关闭效果，以及独立的键盘焦点。
- **导航指示线**沿用 `data-motion-tabs`。先让 `aria-current` 或 `aria-pressed` 与内容、筛选和 URL 同步。校验触屏、键盘、切换方向和减少动态效果偏好。 [通用指示线](../../../../src/common/js/tab-indicator.js) · [组件挂载](../../../../src/common/js/widgets.js)
- **音乐小组件层级**复用播放器自身的层级设置。展开和收起时核对其他浮动控件与正文坐标保持一致。 [音乐小组件模板](../../../../templates/modules/ncm-player.html)

## 遇到新组件时

优先对照仓库同类实现。需要组件结构或复杂状态的参考时，使用已可用的 daisyUI Blueprint。按工具当次返回的工作流和当前项目依赖核对组件语法，将示例接回真实的 Thymeleaf 数据、主题设置和页面生命周期。工具不可用时，以项目安装的组件源码与仓库实例为依据。

用真实页面对照设计前后的相关状态。按改动挑选桌面、手机或窄内容栏、主用明暗主题、长内容和可操作的键盘焦点。效果受后台设置控制时，对照设置变更后的渲染与交互。
