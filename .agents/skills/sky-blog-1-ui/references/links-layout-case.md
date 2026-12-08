# 友情链接多布局参考案例

> **现行状态提示**：以下“六套原型”与“迁移前耦合表”为**历史重构参考档案**（基于早期 `sky-links-static-6.zip` 与双布局旧版）。当前主分支已完成多布局迁移：**现行发布 5 套目录布局**（`land`、`silk`、`avatars`、`editorial`、`stars`，默认 `land`；原型中的 `folio` 与旧版 `modern`/`celestial` 已退役），由 [layout.html](../../../../templates/modules/links/layout.html) 统一服务端解析并按布局分发样式与素材，共享业务位于 `src/apps/links/`。改动友链前一律以当前源码为准。

## 从六套原型提取差异

六份 HTML 各约 1.76 MB。两段样式和约 1.56 MB 的内嵌图片字典在六份文件中一致，脚本包含所有布局、`renderStudio` 预览工作台及通过 `localStorage` 恢复预览偏好的逻辑。原型用于提取构图、素材和交互意图。内联资源全集、预览运行时、本地样本和布局偏好留在原型侧。正式实现用服务端选定资源，站点内容和权限接实际 Halo、PluginLinks 与评论插件。

| 原型与内部键 | 布局独立部分 | 专属行为的判断 |
| --- | --- | --- |
| 开放远景 `land` | 连续风景场景 `land-atmosphere`、开阔页头、横向分组网格 | 主要是模板、布局 CSS 与场景素材。站点浏览可用共同入口。 |
| 流沙 `silk` | 珠光折面、曲面条目、随背景淡入的 `silk-atmosphere` | 先用局部 CSS 表达曲面和反馈。若采纳指针跟随光线，将事件和动画限定在本布局。 |
| 风物志 `folio` | 书脊、首辑与后续章节、章节比例和 `folio-blossoms`、`folio-art*` | 用专属片段安排首章和章节插图。分组、计数及「查看全部」仍调用共用能力。 |
| 头像艺廊 `avatars` | 居中标题、头像主导的网格及场景 `gallery-art4` | 站点头像、缺图回退、打开资料可复用。采纳头像取色时才加入局部采样，核对远程图片限制与主题色回退。 |
| 编辑式 `editorial` | 分组标题与站点列的排版轴、细分隔线及 `editorial-scene` 的边缘遮罩 | 版式和材质可以由模板与 CSS 实现，共用分组和资料交互。 |
| 星幕 `stars` | `stars-atmosphere` 场景、驻留的侧栏分组索引与站点目录 | 先用 CSS 定位索引，通过共同动作筛组选中。确需独立的滚动定位时再增加行为。 |

原型键用于追溯设计稿差异。**现行设置与模板**由 [layout.html](../../../../templates/modules/links/layout.html) 提供 5 套布局（`land` / `silk` / `avatars` / `editorial` / `stars`，默认 `land`）；早期双布局版曾提供 `modern` / `celestial`（现已迁移退役）。接入新布局或调整选项前，复核当前 `settings.yaml`、存量兼容值与浅深主题效果。 [主题设置](../../../../settings.yaml) · [友链功能说明](../../../../docs/plugins/content/links.md)

## 历史迁移前的耦合剖析（参考归档，非当前源码）

| 接入点 | 迁移前旧源码与耦合（已重构，仅供同类页面拆解对照） |
| --- | --- |
| 服务端片段与 Head | 旧版 `content.html` 在局部 `th:with` 解析 `modern`/`celestial`，`layout.html` 始终加载单一 `/assets/css/links.css`（现已改为外层 `layout.html` 统一解析并按布局加载 `links-base.css` + 专属布局 CSS）。 |
| Vite 入口 | 旧版 `src/pages/links/links.js` 聚合导入 `links.css` 与 `directory-index.css`（上述旧样式文件名已退役）。 |
| 共享运行时 | 旧版 `runtime.js` 静态导入 `directory-index.js`、`directory.js`、`directory-map.js`（已拆分为 `src/apps/links/` 下的共享运行时与 `src/pages/links/layouts/`）。 |
| URL 规则 | 旧版以 `directoryLayout === "celestial"` 硬编码清理查询参数（现由 `src/apps/links/history.js` 与布局能力声明解耦）。 |
| 状态依赖 | 旧版检测状态 `accessIndicators` 耦合在 `directory-map.js`（现已独立至 `src/apps/links/access-state.js`）。 |
| 动效依赖 | 旧版 `visual-motion.js` 混写了公共过渡与旧布局 `.modern-row` / `.atlas-field` 反馈（旧选择器已移除）。 |

从路由入口追踪整页与目录，用入口的实际导入关系定位当前分支的目录模块及动效源码。 [路由入口](../../../../templates/links.html) · [布局](../../../../templates/modules/links/layout.html) · [内容](../../../../templates/modules/links/content.html) · [页面入口](../../../../src/pages/links/links.js) · [运行时](../../../../src/apps/links/runtime.js)

- 公共数据使用插件供给的 `groups`、`simpleGroups`、`links` 和站点元数据。沿现有模型核对分组、Logo、描述、图标注解与检测状态，通过稳定的站点和分组标识绑定详情与过滤。主题已配置的页头媒体、侧栏、Dock、光晕和主题色继续由对应设置控制。
- 动态、申请、留言和站点资料复用当前模板、插件接口与状态。公开订阅、个人阅读状态、管理员写入和访客申请按各自真实条件生效。插件配置、验证码、待审核回执、权限失效及草稿去向继续走现有逻辑。 [插件功能与申请分支](plugins-and-navigation.md#申请友链) · [友链功能说明](../../../../docs/plugins/content/links.md)

## 共有 DOM 契约与布局绑定

| 当前真实入口 | 适配方式 |
| --- | --- |
| `[data-links-page]`、`data-links-view-panel`、`data-links-view-link` | 保留公共页面边界和目录、动态、申请视图的导航行为。按服务端条件给出实际启用的入口，保持 URL、选中态和站内返回一致。 |
| `template[data-link-catalog]`，运行时也可从 `[data-link-card]` 读取 | 沿实际读取函数共用站点与分组数据。新布局使用统一的站点 ID 和最小必要字段，独立组织卡片与场景。若现有功能依赖全量目录即时检索，单独评估数据体积及替代分页方案。 |
| `data-link-group-filter`、`data-link-index-open-group`、`data-link-search` | 分组、搜索和进入组内仍为同一业务动作。保留可直接访问的链接和可读状态。通过共用标记或必要回调提供动作所需的键与触发元素。组内页码、状态筛选、滚动与焦点恢复使用实际支持的能力。 |
| `data-link-index-info`、`data-link-card`、`data-link-map-point` | 目前都进入共享的选站和详情流程。可在布局入口将不同点击目标归一为站点键与焦点归还元素。详情、访问状态、外链和复制共用，星点与卡片的节点查询留在布局层。 |
| `data-feed-*`、`data-apply-*`、留言与详情宿主 | 共用插件操作、反馈、权限和弹层。按关闭或失败时的现有行为输出入口，保持每次挂载只有一个处理者。 |

后续由已选入口提供目录能力及必要回调，`mountLinksApp` 继续绑定数据、视图、路由和操作。例如用是否支持列表 URL、组内分页及状态筛选来归一化参数，状态筛选还取决于当前配置。单独核对星图切换列表、直达链接和历史返回的原有语义。只有存在独立目录渲染或焦点行为时才提供相应回调。

检测状态值与通用标签归友链业务层，星点或图例的绘制映射留在图谱布局。公共视图指示线和资料弹窗的过渡按实际共用范围保留，目录条目指针反馈及星图场景动效归消费方。共享运行时用语义标记调用业务功能，各布局维护自己的选择器。 [运行时](../../../../src/apps/links/runtime.js) · [友链路由历史](../../../../src/apps/links/history.js)

## 后续实现路径

1. 在友链外层 Thymeleaf 作用域读取一次后台选项。按白名单、兼容值和有效默认项得到解析结果，显式传给 Head、目录片段和入口声明，选择同一布局的 CSS 与场景素材。每次仅渲染选中的目录。
2. 把布局片段放在 `templates/modules/links/` 下清晰的布局边界内。页面公共样式与入口留在 `src/pages/links/`，布局样式、素材和确有需要的入口可置于该页的 `layouts/<布局>/`。接口、权限、申请及视图业务继续由 `src/apps/links/` 管理。依据真实构图决定哪些片段复用。
3. 模板和 CSS 足够的布局复用页面 JS。带独立绘制或交互的布局才提供组合入口，导入共享业务与本布局行为，再注入所需能力或回调。按现有 Vite 机制核对入口和提取 CSS。由服务端在 Swup 替换容器中声明模块入口，保留 `data-page="links"` 的业务页标识。CSS 经 Head 同步，页面离开时共享和专属行为按页面上下文清理。 [Vite 配置](../../../../vite.config.ts) · [Swup 导航](../../../../src/common/navigation.ts)

例如编辑式可由服务端选编辑式片段和 CSS，沿用友链公共入口。现有天体图谱的独立绘制可以由服务端选图谱片段、CSS 和图谱入口，入口组合共用业务与图形模块。这两条链路共享页面标识、设置解析和业务结果。入口文件名以实施时的实际产物为准。

## 后续验证实例

- 对每个实际接入的布局请求 `/links`，先核对完整 HTML 的 Head、目录根、入口和素材，再查冷缓存首访和 Swup 的 Network 及发起方。选一个确实采用的专属产物作为对照，例如风物志章节素材或图谱绘制模块。确认它进入自己的依赖链及实际请求，从公共产物及其他布局的传递依赖中查找泄漏。
- 后台切换布局后重新请求同一地址，核对默认、非法和兼容旧值的组合及缓存。首页进入友链、离开、前进后退、重复进入和快速切页，检查取消导航时的控制权、旧样式清理与挂载次数。
- 按功能影响测试单站点组、大分组、过滤无结果、打开资料再返回、动态与申请的主要可用和降级分支。检查晚到任务和旧样式已清理，覆盖代表性手机和桌面视口、实际浅深主题及键盘。
- 整页布局及 Head 需用真实 Halo 完整响应核验。`verify:build-artifacts` 检查产物与 chunk 引用，`verify:site` 校验全站不变量（`backdrop-filter`、SpEL 下标、外链安全、解析期注释与产物零注释），专属代码或 CSS 的实际归属仍要追踪依赖和产物内容。结合 `verify:plugins`（或 `verify:plugins:deep`）及 `verify:core-compatibility` 建立回归基线，再核对真实操作、Network 与视觉。 [全站不变量检查](../../../../scripts/verify-site-properties.mjs) · [构建产物检查](../../../../scripts/verify-build-artifacts.mjs) · [多布局验收清单](layout-architecture.md#后续业务实施验收)

## 推广到其他页面

- **首页**复用主题和标题、导航及公共组件，后台决定背景类型。已有独立效果 CSS 的服务端引用可供对照。 [首页布局](../../../../templates/modules/index/layout.html)
- **文章列表与归档**共用内容、筛选、分页、时间语义和详情链接。可独立组织横图、紧凑列表或时间轴片段。结构和交互的差异决定是否有独立入口。 [分类列表调用](../../../../templates/modules/categories/content.html) · [归档入口](../../../../templates/modules/archives/layout.html)
- **图库**复用公开图片、分页、灯箱生命周期及详情路由。不同网格或墙面样式可各自组织模板与 CSS。 [图库布局](../../../../templates/modules/photos/layout.html) · [共用灯箱](../../../../src/common/js/gallery.js)
- **登录**复用认证表单的提交、反馈和系统能力。后台决定其外观片段与同名资源。整页导航沿用该入口的生命周期。 [认证布局](../../../../templates/gateway_fragments/layout.html)
