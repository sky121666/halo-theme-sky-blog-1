# 视觉效果与 daisyUI

主题前台沿用 Thymeleaf 模板、Tailwind CSS、daisyUI 和仓库已有的图标。交互接本页的 Alpine.js 或原生模块。构图、留白和插画位置可以按内容重做，字体、颜色与系统效果跟随站长设置。

| 页面表现 | 主题从哪里取得它 |
| --- | --- |
| 明暗配色、正文字体 | [外观初始化](../../../../templates/modules/theme-script.html)、[字体加载](../../../../templates/modules/font-loader.html) 和 [Tailwind 入口](../../../../src/common/css/tailwind.css)。沿用页面的 `data-theme`、`data-color-scheme` 和正文类。用 `base-100`、`base-content`、`primary`、`primary-content` 等语义配色及成对的前景色，校验站长实际选择的两套主题。 |
| 全局底色和网格 | `visual.global_background` 由 layout 和[全局背景片段](../../../../templates/modules/global-background.html)读取。结合 `#swup-page-extras` 检查切页后的背景。 |
| 首页横幅图片、天气、标题效果、波浪 | [首页横幅](../../../../templates/modules/index/header.html)及其子片段按 `pages.index` 的对应字段渲染。页面借用首页封面时，从目标模板核对开关、静态图片和无图布局，可参考[友链页头](../../../../templates/modules/links/content.html)。 |
| 卡片光晕、选中和焦点 | [光晕配置模板](../../../../templates/modules/card-glow.html)生成选择器，[光晕 CSS](../../../../src/common/css/card-glow.css)组合发光、原有阴影和焦点环。按下面的步骤接入。 |
| 筛选导航的移动指示线 | [通用指示线](../../../../src/common/js/tab-indicator.js)由 [widgets](../../../../src/common/js/widgets.js) 挂载在 `[data-motion-tabs]`。它读 `aria-current="page"` 或 `aria-pressed="true"`。先让选择状态与页面数据、URL 同步，再使用这个效果。 |

**按内容选布局。** 阅读页优先正文和目录，目录页让读者能扫清长名称和简介，密集动态优先标题、来源和时间。表单说明资料交给谁、提交后会发生什么。插画的位置与主操作一起提案，核对手机首屏、关闭封面及无图状态。

例如重做图库，点照片放大和打开详情是两个已有入口，照片信息与下载各有开关。可建议有作品时先展示照片，插画留给空相册。站长可以只选布局，把插画留待以后。检验时关闭下载、追加照片，再从灯箱返回原来的作品。[图库模板](../../../../templates/modules/photos/content.html)

## 让后台真的能控制一个效果

1. 在 [设置目录](../../../../settings.yaml) 找 `visual_glow_catalog` 的目标、适用范围和 owner，再查光晕模板生成的选择器。规则从全站默认、归属组、页面到已注册的具体组件依次应用。新页面可以继承合适的分组效果。要承诺它能单独调节，需先找到匹配它的页面规则，或把新增配置列为待确认项。
2. 以友链为例，现有 `links-page` 匹配 `#swup[data-page="links"]` 内的 `.sky-glow-card[data-glow-owner="personal"]`。目录卡和申请弹窗应分别检查真实链接元素、弹窗面板。卡片可根据行为启用 `data-glow-interaction="hover press focus"`。静态弹窗外框只需表面效果。选中效果配合真实 ARIA 状态，内层操作可用 `data-glow-trigger`。按后台目标范围选择表面，密集 RSS 列表可只处理外框。
3. 用隔离预览切换同一目标的继承、自定义和关闭。既看元素最终的 `--sky-glow-enabled`、颜色与 `box-shadow`，也看页面是否真的随设置变化。关闭光晕后焦点环仍应清晰。检查页面 CSS 有无盖掉共用阴影，再看明暗主题、手机触摸、键盘焦点。涉及动效时检查系统减少动态效果选项。

## 通过 Blueprint 选择 daisyUI 组件

在提供的 MCP 工具里查找 `daisyui_blueprint`。Magpie 路由名为 `mcp__magpie__daisyui_blueprint__…`。同一设计由同一调用方复用一个 `workflowId`。

1. 以当前仓库绝对路径作 `projectRoot`，为本次设计指定 `workflowId`，调用 `daisyui_setup_expert`，再调用 `daisyui_rules_enforcer`。依赖与图标以仓库已有配置为准。
2. 新建完整页面时依次用 `daisyui_creative_director` 和 `daisyui_page_architect`，将本站内容、后台选项和主题风格作为设计条件。局部组件调整可直接查组件结构。
3. 新增或修改 daisyUI 结构前，用 `daisyui_component_syntax_expert` 的 `SnippetIDs` 查询实际使用的组件，例如 `components/modal`、`components/card`、`components/list`。将结构接到 Thymeleaf 数据、现有交互和主题颜色上。
4. 常规 Blueprint 实现完成后，针对实际改动的相对路径调用 `daisyui_quality_inspector`，使用 `auditIntent: fix_changes`，按实际页面检查填写渲染证据。MCP 临时不可用时查已安装版本的 daisyUI 组件源码与本站同类实现，说明实际采用的来源。
