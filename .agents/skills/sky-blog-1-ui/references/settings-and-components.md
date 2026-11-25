# 设置与共用组件

从当前 Sky Blog 1 仓库的 [settings.yaml](../../../../settings.yaml) 搜索界面上的中文标签，再顺着字段查调用处。这里的五组设置及默认值属于本主题，不能直接迁移到其他主题。某些 FormKit 控件带 `ignore: true`，用于设置页导航、预览或选择器，例如 `visual_glow_catalog`。实际保存的光晕覆盖项在 `visual.components`。

## 找到接入位置

- **已有内容页或新栏目。** 从现有内容类型与地址入手。例如读文章可对照[文章布局](../../../../templates/modules/post/layout.html)，按分类浏览可对照[分类入口](../../../../templates/category.html)。需要独立页面时核对[自定义模板声明](../../../../theme.yaml)及[独立页布局](../../../../templates/modules/page/layout.html)。给新页面取名并不会自动创建路由、数据源或新的设置宿主。把实际可复用的字段和仍需站长决定的数据组织方式写在提案里。
- **插件页或嵌入的小组件。** 先确认是谁提供数据、模板插在哪个宿主、哪些选项在这里生效。菜单、筛选、分享和侧栏分别按该宿主解析。需要插件动作时续查[插件与切页](plugins-and-navigation.md)。
- **登录、错误页和后台设置。** 登录表单沿用[认证布局](../../../../templates/gateway_fragments/layout.html)与现有提交动作。错误页从[错误模板](../../../../templates/error/error.html)核对布局与恢复入口。编辑站长的设置表单，使用下表的 Console 扩展。

## 选择已有组件

| 需要的能力 | 实现入口 | 怎么选 |
| --- | --- | --- |
| 作者、天气问候、统计、分类、热门文章等侧栏组件 | [组件解析](../../../../templates/modules/component-settings.html) 的 `sidebar`，再到 [侧栏组件分发](../../../../templates/modules/widgets/sidebar.html) | 让解析器决定布局、顺序和可用组件。文章目录仅属于 `article`，归档侧栏属于 `archive`。Steam、追番、在线统计各有插件条件。 |
| 菜单、返回顶部或侧边 Dock | [浮动 Dock](../../../../templates/modules/floating-dock.html) 与组件解析的 `dock` | 读取当前宿主的显示方式、菜单与返回顶部。核实片段真正消费的字段，`dockWithConfig` 的 `pageType` 参数本身不会添加评论入口。 |
| 分享目标与分享弹窗 | 组件解析的 `share` 和[分享弹窗](../../../../templates/modules/share-modal.html) | 使用该宿主解析后的渠道和已有的复制、二维码等操作。 |
| 首页、分类、标签的列表和导航 | 组件解析的 `postList`、[首页](../../../../templates/modules/index/content.html)、[分类](../../../../templates/modules/categories/content.html)、[标签](../../../../templates/modules/tags/content.html) | 查该宿主实际支持的字段。四种导航样式作用在这些列表宿主上。友链分组筛选有自己的选中状态和路由。 |
| 首页模块与侧栏同名内容 | [首页内容](../../../../templates/modules/index/content.html)、[首页栏目](../../../../templates/modules/widgets/tabs_group.html)、[首页模块排序](../../../../src/console/home-module-order.js) | 先确认摆放位置。首页预览模块、侧栏小组件和插件独立页面各有数据来源、配置和入口。 |
| 修改后台设置表单本身 | [设置声明](../../../../settings.yaml)、[Console 扩展](../../../../src/console/settings.js)、[迁移实现](../../../../scripts/migrate-theme-settings.mjs) | 沿用 Halo FormKit 与项目的 Vue 扩展。修改字段时核对已保存值、缺省值和旧配置。给条件挂载的 FormKit 节点稳定的 `key`。 |

**继承按字段解析。** 侧栏位置、组件清单、Dock 样式或菜单可能分别取自不同层。先看单页明确覆盖，再看第一个为该字段给出有效值的套件，最后取全站默认和模板回退。显示开关等字段有各自的判定，直接读相应 fragment。显式关闭和已覆盖的空清单都有实际含义。

**页面名字要对上。** 从目标页 layout 里读取传入的宿主。文章的宿主是 `article`，Swup 页面名是 `post`。归档分别是 `archive` 与 `archives`。分类和标签各有宿主，却共用 `categories` 页面模块。友链可直接参照[友链布局](../../../../templates/modules/links/layout.html)。

**借用另一个页面的设置时，验证缺失的字段。** 例如友链借用首页封面，旧配置可能缺整个首页分组，也可能有横幅设置却没传图片。用项目模板夹具的 Map 和 Jackson 两种表示分别渲染，确认缺值时显示无图页头，配置图片后正常显示。Spring 表达式的空值导航仍需要考虑 Map 中不存在的键。

可配置侧栏的目录在关闭侧栏时应让正文用足宽度，开启时最长标题、筛选和主要操作仍放得下。涉及保存与继承，从 [package.json](../../../../package.json) 选择当前分支的设置检查，并用 `pnpm run verify:template-data` 验证模板。留意模板夹具是否实际运行，使用本地隔离数据检查保存、重开后的结果。
