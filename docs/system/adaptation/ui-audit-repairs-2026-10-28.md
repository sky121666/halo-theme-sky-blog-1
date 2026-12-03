# 2026-10-28 界面审计修复与验证

原审计 24 个子项、手机菜单 Q15、加载屏幕 Q16（P3）及访客菜单 Q17/Q18，合计 **28 个子项均有对应代码修复**。Q01–Q14 中原本没有 Q04，Q11、Q12 各分 a/b，另含 S01–S09。本报告列明实际验证与未覆盖范围，不宣称全部配置或业务功能均已兼容；评分仅保留修复前记录。

环境为 Halo Pro **2.27.1**、候选主题 **2.2.41**，最低 Halo **>=2.27.0**。活动主题保持 `theme-sky-blog-3`，通过 `preview-theme=theme-sky-blog-1` 验收主题 1。最终工作区源码指纹为 `4b5b6382d01dc6dba85d5596f47ce2f52d22fa4edc9a16b59c6cbe1ebcfb52a2`，381 个纳入计算的文件；完整 build/lint/format/diff 退出码均为 0，Node 回归 **273/273、0 跳过**，含导航 75 项。本轮仅修改主题、文档与回归测试，未修改插件源码、数据库或站点业务配置，未暂存、提交、推送、打标签或发布。

Q16–Q18 前阶段的指纹 `84e72c6f233ab8075eb9468f5f80499ce213199272190b7757ccdab7e153a7af` 继续保留。下文“**旧专项**”均指该指纹下的浏览器、模板或动作证据，只在相关源码/资源具备可比依据的范围参考，不改记为最终指纹重跑，也不计入最终 64 条首屏记录。最终首屏与 Q16–Q18 新专项另行列明；273 项自动回归不能代替未重跑的浏览器专项或真实业务验收。

## 逐界面范围（原审计评分）

以下 **32 行对应最终指纹重新扫描的 32 条主题路由**，分数完全沿用原审计的修复前评分（满分 10），不是修复后的重新评分，也不是覆盖率。原审计把总归档/月归档和有内容/空标签分别合并评分，此处按实际路由拆行并沿用对应分数。原审计另给跨页“全局导航/搜索”7 分；它是共享组件，不额外计作一条路由。桌面菜单及手机抽屉原交互专项保留旧指纹，Q17/Q18 另有最终指纹的 390px 访客菜单专项；搜索交互未按最终指纹重跑。

每行均在最终指纹下重新完成 1440×1000 与 390×844 的实站初载通用检查。表内其余补充交互沿用旧专项，Q16–Q18 新结果单列说明；两阶段不混算。采集检查的是当时可见且已完成加载的图片，以及可见 button 的名称，不代表全部图片下载、所有链接名称或读屏检查。独立插件 `/dishes`、`/schedule-calendar` 不属于这 32 条主题路由；AList 按既定范围排除。

| 界面 | 实际路由（均附预览参数） | 原审计修复前分数 | 本轮补充验证与未覆盖范围 |
| --- | --- | ---: | --- |
| 首页 | `/` | 8 | 通用初载检查；未逐一切换首页布局、模块顺序与背景效果。 |
| 总归档 | `/archives` | 7 | 新初载；旧专项覆盖桌面父菜单 PJAX、390 手机抽屉；共享导航新访客标识/无 Logo 专项见 Q17/Q18，归档其他配置未全验。 |
| 月归档 | `/archives/2025/08` | 7 | 通用初载；真实自定义归档前缀未修改或验收。 |
| 文章 | `/archives/editor-feature-demo` | 6 | 通用初载；正文保真由模板夹具验证，真实点赞、评论和所有分享平台未提交。 |
| 作者 | `/authors/<作者标识>` | 7 | 通用初载；混合媒体由模板夹具覆盖，真实多媒体播放未验。 |
| 分类索引 | `/categories` | 7 | 通用初载；自定义前缀及四种分类切换由隔离模板覆盖，未切换站点配置。 |
| 分类详情 | `/categories/ai` | 7 | 通用初载；空分类由模板覆盖，真实空分类及全部列表风格未全验。 |
| 标签索引 | `/tags` | 8 | 通用初载；真实自定义标签前缀未验。 |
| 标签详情 | `/tags/halo` | 7 | 通用初载；其他标签数据及配置未逐一验。 |
| 空标签 | `/tags/pod` | 7 | 通用初载；两种视口确认一份“暂无文章”，其他标签风格未逐一实屏。 |
| 默认独立页 | `/privacy` | 7 | 通用初载；正常与注入缺容器时浏览器后退/前进保留正文和锚点，受限阅读未验。 |
| 关于 | `/about` | 7 | 通用初载；CTA 的 108 组配置由模板夹具验证，未改实际评论配置或验证真实地图 Key。 |
| 文档中心 | `/docs` | 8 | 通用初载；分享弹窗打开后 PJAX 离开至文档中心时滚动恢复，多语言/权限未全验。 |
| 文档目录 | `/docs/halo-theme-sky-blog-1/theme-settings` | 8 | 通用初载；所有文档版本、语言和目录组合未全验。 |
| 文档正文 | `/docs/halo-theme-sky-blog-1/theme-settings/global` | 6 | 两视口实站分享打开、Tab 循环、复制/关闭及离页清理；原生分享为替身，版本切换未按最终指纹重跑。 |
| 友链 | `/links` | 7 | 两视口分别从三个视图冷启动切回默认标题与视图；真实申请提交未验。 |
| 友链动态 | `/links?view=friends` | 5 | 通用初载；受保护详情、跨页、坏头像与已读由浏览器隔离替身覆盖，真实状态写入未验。 |
| 友链申请 | `/links?view=apply` | 7 | 通用初载并覆盖切回友链；未发送申请或验证码。 |
| 图库 | `/photos` | 8 | 通用初载；本轮未逐一验证灯箱交互、下载、远端图和分页错误。 |
| 图片详情 | `/photos/photo-14xk1htg` | 8 | 通用初载；未提交评论，也未覆盖所有图片详情。 |
| 瞬间列表 | `/moments` | 6 | 新初载；旧专项以生产模板/JS 配隔离账号、请求检查并发及首项刷新；新等待态尺寸专项见 Q16，未真实上传或发布。 |
| 瞬间详情 | `/moments/moment-f6ircurs` | 7 | 通用初载；未实际评论、分享或覆盖其他内容。 |
| 豆瓣 | `/douban` | 8 | 两视口等待加载完成、8 张样本卡显示；完整筛选与全部空态未验。 |
| 追番 | `/bangumis` | 8 | 通用初载；未逐一切换状态、测试所有筛选。 |
| Steam | `/steam` | 7 | 两视口等待资料、徽章和游戏加载完成；1440 故障注入验证双图失败终止，全部分页未验。 |
| 装备 | `/equipments` | 7 | 通用初载；插件分页及评论主体固定链接边界仍需插件端处理；本轮日志分类见下文，不将分页 WARN 逐条归因到本页。 |
| 登录 | `/login` | 7 | 两视口程序聚焦显隐按钮后发送 Enter/Space，忘记密码链接的 `tabIndex` 检查为 0；未登录、未通过 Tab 遍历。 |
| 通行密钥入口 | `/login?method=passkey` | 8 | 新初载；自动 options 请求被浏览器阻断，未操作个人 Passkey 或完成 WebAuthn 认证。 |
| 注册 | `/signup` | 6 | 两视口程序聚焦密码和确认密码按钮后发送 Enter/Space；错误响应仅脚本模拟，未发邮件或注册。 |
| 重置密码入口 | `/password-reset/email` | 7 | 通用初载；后续重置表单及真实重置链未执行。 |
| OAuth 错误 | `/login?oauth2_error` | 8 | 通用初载；外部 SSO 完整成功链未验。 |
| 404 | `/__sky_ui_missing_20261028` | 8 | 通用初载；故障注入验证的是历史恢复分支，不代表真实服务器发生所注入的 404。 |

## 修复对应与边界

下表逐行注明证据阶段。原 25 项详细专项保留为旧 `84e72…` 记录；Q16–Q18 新专项绑定最终 `4b5b…`，最终 64 条首屏是另一组通用检查。浏览器注入、模板、动作模拟与真页分开；真实账号或写入未因替身通过而通过，程序聚焦后发送按键不等于通过 Tab 遍历。

| 编号 | 原因与当前处理（链接为主题源码） | 已有验证及边界 |
| --- | --- | --- |
| Q01 | 文档只引用内容片段，分享宿主却在片段外；[宿主移入文档片段](../../../templates/modules/doc-content.html#L187)，与开关共用。 | 旧专项（`84e72…`）：Halo 实际运行时依赖模板夹具验证单个分享宿主；1440/390 实站文档直接进入并打开、复制、关闭，PJAX 离开后滚动恢复；PJAX 进入文档后再打开未单独证明。 |
| Q02 | 友链冷启动时把当前视图的 SSR 标题误用为默认文案；[独立注入稳定标题/描述](../../../templates/modules/links/content.html#L40)，[切换时按视图选择](../../../src/apps/links/runtime.js#L673)。 | 旧专项（`84e72…`）：1440/390 实站分别从 links、friends、apply 冷启动后切回友链，标题、当前视图与 URL 返回默认；描述与其他历史组合主要由脚本覆盖。 |
| Q03 | 动态头像只在 URL 为空时显示占位，加载失败仍为坏图；[首屏](../../../templates/modules/links/content.html#L449)与[运行时](../../../src/apps/links/runtime.js#L1939)都保留占位并处理加载、失败及离页。 | 旧专项（`84e72…`）：1440/390 浏览器注入受保护 RSS 样本，两个头像加载失败后图片隐藏且占位显示；源站真实外部头像的所有失败类型未覆盖。 |
| Q05 | 空分类/标签没有可读反馈；[分类](../../../templates/modules/categories/content.html#L168)与[标签](../../../templates/modules/tags/content.html#L139)按 `posts.total` 显示空状态，保留切换入口。 | 旧专项（`84e72…`）：1440/390 实站空标签均显示一份“暂无文章”；实际 Halo 运行时依赖的模板夹具覆盖空分类与各归档片段，未更改分类业务配置。 |
| Q06 | 分享弹窗容器初始聚焦时首次反向 Tab 可逃逸；[统一焦点处理](../../../src/common/js/alpine-modules.js#L262)，首控件聚焦并约束正反 Tab。 | 旧专项（`84e72…`）：1440/390 实站分享弹窗实际发送一次 Shift+Tab 和连续 Tab，焦点未逃逸；遮罩、Escape、焦点恢复及离页滚动恢复通过。原生分享 resolve/reject 使用浏览器替身，设备原生分享未验。 |
| Q07 | 忘记密码被移出 Tab 顺序，显隐控件仅为可点击 div；[登录](../../../templates/login_local.html#L21)、[注册](../../../templates/gateway_fragments/signup.html#L80)、[重置](../../../templates/gateway_fragments/password_reset_email_reset.html#L21)采用原生按钮及状态，沿用 Halo 唯一点击处理。 | 旧专项（`84e72…`）：1440/390 实站登录和注册控件经程序聚焦后发送 Enter/Space，显隐及 ARIA 状态同步且未提交；忘记密码检查 `tabIndex` 为 0，未实按 Tab 遍历，重置表单与真实认证未验。 |
| Q08 | 菜单监听目标与实际 document 事件不一致；[桌面及手机导航](../../../templates/modules/nav.html)改为正确事件作用域并同步关闭状态。 | 旧专项（`84e72…`）：1440 实站桌面菜单程序聚焦后以 ArrowDown 展开，点击父链接 PJAX 返回首页后收起；390 手机抽屉复位见 Q15，其他菜单组合未逐一验。 |
| Q09 | 文章点赞/分享、瞬间分享、Steam 分页和归档链接缺少稳定动作或文章名称；对应[文章](../../../templates/modules/post/article-footer.html#L28)、[瞬间](../../../templates/modules/moments/detail.html#L167)、[Steam](../../../templates/modules/steam/content.html#L327)和[归档](../../../templates/modules/archives/content.html#L94)补充名称及状态。 | 旧专项（`84e72…`）：该阶段 64 次初载采集未发现未命名的可见 button；文章点赞状态有动作脚本覆盖，归档链接及各具体名称另有源码检查；未做读屏软件验收，也未真实点赞。 |
| Q10 | 有权限用户的动态详情分支只关弹窗却尝试写阅读状态；[复用既有详情宿主](../../../src/apps/links/runtime.js#L1546)，填充内容并在成功打开后才更新状态。 | 旧专项（`84e72…`）：1440/390 浏览器内替身账号、权限、列表和 POST 覆盖跨页直链、详情、关闭及后退，替身记录一次已读；未使用真实受保护账号，也未写真实 RSS 阅读状态。 |
| Q11a | 首次瞬间发布尚未返回时快捷键可重入；[发布入口设置独立锁](../../../src/pages/moments/moment-publish.js#L616)，按钮和快捷键共用，并保护新草稿。 | 旧专项（`84e72…`）：动作脚本覆盖并发、重试与离页；1440/390 浏览器中使用生产模板和 JS，注入隔离账号/请求，两次 Ctrl+Enter 仅触发一次替身提交；未真实发布。 |
| Q11b | 空列表不输出稳定容器，首次发布后无法刷新列表；[空态保留列表区域](../../../templates/modules/moments/content.html#L39)，[发布后刷新该区域](../../../src/pages/moments/moment-publish.js#L407)。 | 旧专项（`84e72…`）：动作脚本覆盖首项、已有列表和失败；1440/390 隔离浏览器夹具从空列表模拟首项，刷新一次并保留标签；没有真实首发或服务端写入。 |
| Q12a | localStorage 内容损坏或类型不对会让点赞初始化抛错；[安全解析并校验数组](../../../src/pages/post/post.js#L31)，保存失败也保留成功 UI 状态。 | 旧专项（`84e72…`）：仅动作单元回归模拟损坏、null、对象及存储不可用；未做对应浏览器异常专项，也未真实点赞。 |
| Q12b | 点赞请求返回前可重复点击；[发请求前设置 pending](../../../src/pages/post/post.js#L157)，结束解锁并处理离页。 | 旧专项（`84e72…`）：仅动作单元回归模拟快速重复、请求失败和离页；未做浏览器并发点赞专项，不推断服务端去重或真实写入。 |
| Q13 | 非 2xx JSON 缺 `errors` 时误进入成功倒计时；[统一处理非成功响应](../../../templates/gateway_fragments/signup.html#L166)，兼容 Problem JSON 和非 JSON。 | 旧专项（`84e72…`）：仅认证脚本模拟成功、400、429、500、网络错误及重试；没有真页错误响应专项，也未发送验证码邮件或注册。 |
| Q14 | popstate 返回后收到不含 PJAX 容器的响应时再次 `history.back()`，可能退到空白；[历史访问直接恢复当前目标](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v2.2.41/src/common/main.js#L568-L577)，普通访问保留原有历史语义。 | 旧专项（`84e72…`）：1440/390 真浏览器从有既存历史的单页返回、前进；正常与一次缺 PJAX 容器的 fetch 替身均恢复正文、锚点和历史索引。未证明新标签首条历史或真实服务器自然 404。 |
| Q15 | 手机菜单入口原用 `label`，键盘激活和抽屉状态不同步，嵌套 Escape 及 PJAX 复位存在缺口；[入口改原生 button 并与 checkbox 的 `x-model` 共用状态](../../../templates/modules/nav.html)，[子菜单先处理 Escape](../../../templates/modules/nav.html)，[关闭时同步状态和焦点](../../../src/common/js/alpine-modules.js#L516)。 | 旧专项（`84e72…`）：新增 3 项回归先 RED 3、后 GREEN 3，该阶段导航 38/38 且独立审查通过。390 真页程序聚焦后以 Enter/Space 和两次 Escape 操作，指针验遮罩、PJAX 复位与重开；未实按 Tab 遍历。 |
| Q16 / P3 | 加载屏幕全局 `.loading-spinner` 设置 48×48 及 4px 边框，污染屏外 DaisyUI 等待态；仅限制作用域仍受 DaisyUI 同名 `mask` 样式反向影响。现将[加载样式](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v2.2.41/src/common/css/loading-screen.css)、[宿主模板](https://github.com/sky121666/halo-theme-sky-blog-1/blob/v2.2.41/templates/modules/loading-screen.html)及[基础样式](../../../src/common/css/base.css)统一改为 `#loading-screen` 下的私有 `sky-loading-*` 类，屏外保留标准类。 | 新专项（`4b5b…`）：1440/390 下，真实服务 CSS/JS 配生产发布器片段与替身请求，发布/上传转圈均为 20px、位于 32px 按钮内。四种屏外 md 组件保持 24×24 及标准 mask；四种全屏 CSS 动画保留尺寸、无 mask，生产 hide 控制器可移除宿主。加载屏幕使用隔离 DOM 的生产子标记，未切站点配置，不是实际启用配置或真实上传/发布 E2E。 |
| Q17 | 手机菜单访客名称与简介引用未定义的 `siteTitle`、`siteSubtitle`；[导航模板](../../../templates/modules/nav.html)改为非空自定义标题优先、否则 `site.title`，简介读取 `site.subtitle` 且为空时不输出。 | 新专项（`4b5b…`）：390px 匿名真页现有无 Logo/自定义标题配置显示标题与副标题，指针开菜单、Escape 关闭、Enter 重开及焦点返回通过。实际运行依赖的 Map/Jackson 夹具另覆盖回退与空值；不是实际登录会话、全部配置实屏或 Tab 遍历验收。 |
| Q18 | 无 Logo 内容时，[访客首页链接及圆框](../../../templates/modules/nav.html)仍无条件输出；现按 system/image/svg/iconify 的实际内容判断 Logo，空内容不输出图标链接及圆框；有图标首页链接补名称，站点标题独立保留。 | 新专项（`4b5b…`）：390px 匿名真页无 Logo 圆框，标识空链接为 0；同一菜单实际指针、Enter/Escape 与焦点返回通过。其他 Logo 类型、空值与登录对照由实际 Spring 7 + JsonPropertyAccessor 夹具覆盖，非 Web Context 的 LinkBuilder/账号查找使用替身；未做各配置实屏或读屏验收。 |
| S01 | 正文 HTML 全局删除硬编码本地地址，可能改变代码、文字和链接；[文章](../../../templates/modules/post/content.html#L32)、[单页](../../../templates/modules/page/content.html#L22)、[关于](../../../templates/modules/about/content.html#L344)、[文档](../../../templates/modules/doc-content.html#L51)直接保留内容原文。 | 旧专项（`84e72…`）：使用 Halo 容器实际运行依赖的 53 项模板断言，其中包含四处内容的代码、文字、查询参数与资源 URL 检查；未向真实文章写入测试内容。 |
| S02 | 作者瞬间视频受首媒体索引限制，混合媒体漏项；[按各媒体类型逐项渲染](../../../templates/modules/author/content.html#L279)。 | 旧专项（`84e72…`）：实际运行依赖的模板夹具保留一图、两个非首项视频和音频；作者真页完成初载检查，未创建真实混合内容，也未实测多媒体播放。 |
| S03 | 分类、标签、归档入口固定默认路径；[切换链接](../../../templates/modules/categories/category-switch.html#L24)、[导航统计](../../../templates/modules/nav.html)和[归档侧栏](../../../templates/modules/widgets/archive-sidebar.html#L57)使用 `site.routes.*Uri` 或实际基址并保留回退。 | 旧专项（`84e72…`）：运行时夹具及浏览器隔离模板覆盖四种分类切换的自定义路径，脚本覆盖自定义归档高亮；未更改 Halo 系统路由，真实自定义前缀请求未验。 |
| S04 | 杂志卡片中尺寸以上仅靠 hover 展示标题；[默认显示标题](../../../templates/modules/categories/list-magazine.html#L65)，[仅对支持 hover 的细指针折叠并支持 focus-within](../../../src/common/css/base.css#L1033)。 | 旧专项（`84e72…`）：隔离模板在浏览器 390/900 模拟无 hover 触屏环境时标题可见，1440 细指针程序聚焦后展开；未实按 Tab 或使用真实触屏设备。 |
| S05 | 分类切换只迭代顶层，无法选子分类；[递归展示分类树](../../../templates/modules/categories/category-switch.html#L128)，保留选中与父组展开状态。 | 旧专项（`84e72…`）：运行时模板夹具及 1440/390 浏览器隔离数据覆盖四种分类切换的子、孙节点和自定义根路径；未创建真实嵌套分类，也未逐一点击折叠交互。 |
| S06 | 旧模板的 CTA 仅受 `showCta` 控制，评论关闭或页面禁评时默认按钮仍指向不存在的评论锚点；[当前模板](../../../templates/modules/about/content.html#L29)同时考虑页面 `allowComment`，无评论目标时隐藏默认 CTA，保留自定义目标。 | 旧专项（`84e72…`）：Halo 容器实际运行依赖和 JsonPropertyAccessor 下修复后表达式 108/108；默认锚点与禁评组合符合预期，自定义目标保留。未启动完整 Halo 夹具或切换真实站点评论配置。 |
| S07 | Steam 背景失败会反复赋同一 fallback，缺终止条件；[fallback 最多尝试一次，再失败清空背景](../../../templates/modules/steam/layout.html#L64)。 | 旧专项（`84e72…`）：1440 实站浏览器隔离阻断 Steam 背景首图及 fallback，记录两次 error 后背景隐藏；未证明修复前真实网络会无限循环。 |
| S08 | 无封面占位链接仅有图标，缺少可访问名称；[modern](../../../templates/modules/categories/list-modern.html#L125)、[media](../../../templates/modules/categories/list-media.html#L35)、[magazine](../../../templates/modules/categories/list-magazine.html#L32)补含文章标题的名称。 | 旧专项（`84e72…`）：隔离 magazine 模板在 390/900/1440 浏览器中取得含标题的封面链接名称；modern/media 名称为源码核对，未用读屏软件及真实无封面组合全验。 |
| S09 | 顶部导航转换旧 `/friends`，部分 Dock 仍直接使用旧地址；[通用](../../../templates/modules/floating-dock.html#L52)、[文章](../../../templates/modules/post/floating-dock.html#L45)、[文档](../../../templates/modules/doc/floating-dock.html#L48)统一转换为 Links 动态入口。 | 旧专项（`84e72…`）：已扫描三个 Dock 的旧菜单映射源码；未做旧菜单浏览器夹具、真实菜单配置或全部 Dock 模式验收，未恢复 Friends 插件。 |

## 门禁与证据边界

- **最终 `4b5b6382d01dc6dba85d5596f47ce2f52d22fa4edc9a16b59c6cbe1ebcfb52a2`**：Node 24.21.0 / pnpm 12.6.0 下 build、lint、format:check、diff 退出码均为 0；Node 回归 **273/273、0 跳过**，含导航 75 项。HTTP/SSR **114/114** 符合预期（113 个 200、`/terms` 预期 404），插件只读 **33/33**；33 是检查项数，46 是实装插件数，不表示全部插件业务通过。抽查 **14/14** 份 CSS/JS 服务字节与磁盘一致。
- **最终首屏**：独立 Playwright MCP Chromium **156.0.8078.48**、禁缓存，32 条主题路由分别以 1440×1000、390×844 重新采集，共 **64/64**。均无整页横向溢出、监听捕获的初载 `error`/`unhandledrejection`、已加载可见坏图或未命名可见 button；不等于完整无障碍树、读屏、全部资源和异步网络或全业务验收。原 Ego 会话已结束，新记录没有冒充旧专项重跑。
- **最终 Q16 专项**：1440/390 的生产发布器片段使用真实服务资源和替身响应，发布/上传转圈均为 20×20，位于高 32px 的按钮内。屏外 spinner/dots/bars/ring 四种 md 组件为 24×24，保留标准 mask；全屏四种分别为 48×48、52×12、46×40、56×56，标准/WebKit mask 均为 none，原动画及子动画存在，生产 hide 控制器可移除宿主。未修改站点设置启用完整加载屏幕，未实际上传或发布。
- **最终 Q17/Q18 专项与回归**：390px 匿名真页现有无 Logo/自定义标题配置下，标题、副标题、无空圆框、标识空链接 0，以及指针、Enter/Escape、焦点返回通过。实际 Spring 7.0.10 + JsonPropertyAccessor 的 Map/Jackson 夹具：旧模板 34 个访客子用例失败、2 个登录对照通过；修复后 36 个子用例通过，Node 含父套件为 37/37，导航全套 75/75、0 跳过。夹具替换账号查询并以非 Web Context 的 LinkBuilder 返回基址，未启动完整 Halo 或使用真实认证会话。
- **菜单等待条件修正**：首次专项将滚动驱动动画的 `finished` 纳入无上限墙钟等待，触发 300s 工具超时；随后只等待 DocumentTimeline 动画并设上限，重新验证通过。该超时保留为测试等待条件问题，不认定为主题缺陷或产品性能值。
- **新浏览器写入边界**：2 次访问计数仅由浏览器 mock 响应；6 次 Passkey 自动 options 请求被阻断。首屏通过不代表认证 E2E、访问计数真实写入或 WebAuthn 通过。原生分享、受保护 RSS 阅读状态、瞬间真实发布、点赞后端去重、验证码邮件、注册/重置及其他提交仍未由模拟证明。
- **归档脚本补验**：原 64 条扫描中的访问计数替身设置未完整保存在归档 runner，旧脚本和记录保留。已新增复现 runner，按原逻辑模拟该计数接口的 `200 text/plain 0`，并在北京时间 **17:56:22.530–17:56:28.744** 对 `/privacy` 的 1440/390 两个视口各复验一次，2/2 通过、各模拟一次计数响应、没有真实业务写入。这两条只用于补齐脚本复现链，不增加或替代原 64 条首屏，也不在下方后端日志采样窗口内，未声称其后端日志通过。
- **旧指纹 `84e72c6f233ab8075eb9468f5f80499ce213199272190b7757ccdab7e153a7af`** 保留原 build/lint/format/diff、236 项 Node 回归（导航 38 项）、114/114 HTTP、33/33 插件读取、14/14 资源及 64 条首屏记录。手机菜单 11、分享 2、友链 8、瞬间 2、核心交互 12、隔离模板 11、历史 4、异步数据 4 条旧专项计数粒度不同，不相加为覆盖率，不直接计入最终 64 条。
- **新旧资产可比范围**：两阶段抽查的 14 份资产中 13 份 SHA-256 相同，仅 `main.css` 变化。这只证明上述资产范围可比；局部基线不能证明完整旧树差异，报告不声称整树仅变更少数文件。旧专项保持原指纹，涉及共享样式、导航和未重跑的交互仍按逐项边界解释。
- **旧模板依赖补验**：从实际 Halo 容器只读复制 15 个运行依赖 JAR，含 Spring 7.0.10、Jackson 2.21.7、Thymeleaf 3.1.3；此前本机 Spring 6.2.9 的历史事实保留。旧阶段以实际依赖补跑导航 38/38（0 跳过）、模板 53/53、CTA 108/108，14 份 HTML 与旧浏览器夹具输入逐字节相同；不是本轮全部模板重跑或完整 Halo 启动。JsonPropertyAccessor 弃用和 SLF4J 缺 provider 仅为夹具日志，不称产品错误。
- 旧专项没有一致的完整运行错误捕获字段，不能把空数组扩大为全部专项或资源均无错误。AList 按范围排除，Friends 保持退役；未为覆盖清单改业务配置或恢复插件。

## 后端日志

最终 `4b5b…` 窗口为 **2026-10-28 09:13:21.998–09:34:28.589370 UTC**，即北京时间 **17:13:21.998–17:34:28.589370**。按结构化事件头统计 **18 INFO、17 WARN、4 ERROR**，堆栈行不重复计事件：

| 最终窗口类别 | 数量 | 结论与边界 |
| --- | ---: | --- |
| 分页上限 WARN | 12 | 分页超过上限；缺具体请求关联，不逐条归因到装备页，也不归为主题已修复问题。 |
| 作者模板处理中断 WARN | 3 | 中断触发原因及具体请求仍未定位，不因测试时序重合归因于浏览器或请求取消。 |
| 出站 HTTP 读取超时 WARN | 2 | 目标和关联功能未定位，不能据此宣称主题页面 HTTP 500。 |
| AList ERROR | 4 | 按既定范围排除，不宣称附件任务已恢复。 |

最终窗口无所选模板解析异常或 RSS 500 标记；零命中不证明全站无错，也不证明历史外部 RSS 问题已解决。通用日志不能逐条区分活动主题与预览主题；不以 HTTP、插件和浏览器通过反推单条 WARN 的成因。

### 历史窗口（`84e72…`）


只读采样窗口为北京时间 **2026-10-28 16:09:55.743–16:28:22.115368**，绑定上述 `84e72c6f…a7af` 指纹：结构化事件头统计为 **49 INFO、30 WARN、4 ERROR、0 FATAL**，堆栈行不重复计事件。活动主题 3 与预览主题 1 共用通用日志，无法据此区分每条事件属于哪个主题或请求。

| 日志类别 | 数量 | 可确定的结论与边界 |
| --- | ---: | --- |
| 模板中断 WARN | 17 | Halo 实际运行类的只读字节码溯源确认：16 条进入解包后 `InterruptedException` 分支，1 条进入 `ClosedByInterruptException` 分支；日志由 `doOnError` 回调记录，并非直接记录 `doOnCancel`。谁触发中断、原因及具体请求均未定位；与浏览器故障注入时间重合不证明因果。 |
| 分页上限 WARN | 12 | 请求 size 超过 1000 后被重置。装备插件另有独立超额分页证据，但本批日志缺请求标识或堆栈，不能逐条归因到装备页，也不列作主题已修复项。 |
| HTTP 客户端读取超时 WARN | 1 | 异常链含 `ReadTimeoutException`；目标及关联功能未定位，不能据此声称主题页面返回 HTTP 500。 |
| AList 附件任务 ERROR | 4 | 数组/整数反序列化错误及重新入队，按既定要求排除。无法确认是否为同一附件，也未证明后续重试成功。 |

所选模板解析异常标记命中 0 个事件；这与 17 条中断 WARN 属不同信号，不能推导全站无错误或无未记录异常。本窗口 RSS WARN/ERROR 为 0，不能据此宣称较早窗口的 RSS 失败已解决。HTTP、插件、浏览器及模板结果与日志无请求级对应，不反推单条 WARN 的成因；原始敏感日志、第三方地址和账号信息不随本报告公开。

## 修复方法与官方依据

以下方法页面于 **2026-10-28** 由主代理现场复核；这是实现方法依据，不是全插件发行版本重新核对或新版认证。

- 站点标识使用 `site.title`、`site.subtitle`，站内路由使用 `site.routes.*Uri` 和 LinkBuilder，资源按主题版本缓存参数生成；不硬编码系统路由。依据：[Halo 全局变量](https://docs.halo.run/developer-guide/theme/global-variables)、[模板与路由映射](https://docs.halo.run/developer-guide/theme/template-route-mapping)及[主题预览](https://docs.halo.run/developer-guide/theme/debugging)。
- 文档分享宿主放入实际引用的 Thymeleaf 片段；最初夹具使用本机 Spring 6.2.9，后用从 Halo 2.27.1 容器提取的实际 Spring 7.0.10、Jackson 2.21.7、Thymeleaf 3.1.3 等依赖补验。依据：[Thymeleaf 模板片段](https://www.thymeleaf.org/doc/tutorials/3.1/usingthymeleaf.html#including-template-fragments)。
- 分享弹窗采用首焦点、Tab/Shift+Tab 循环、Escape 与关闭后恢复焦点；手机菜单入口采用原生按钮。依据：[W3C 模态对话框](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)和[W3C 按钮](https://www.w3.org/WAI/ARIA/apg/patterns/button/)。替身不代表设备原生分享已验。
- PJAX 生命周期参考 [Swup hooks](https://swup.js.org/hooks/)，缺容器时的历史恢复是主题自己的防御逻辑。Links 复用实装 2.5.0 的游标列表和状态接口，受保护分支使用模拟请求；提交锁、存储校验和失败回退是主题容错，并非插件新增接口。

- Q16 按 [DaisyUI Loading](https://daisyui.com/components/loading/) 的 `loading`、样式和尺寸标准类保留屏外组件；加载屏幕采用私有 `sky-loading-*` 类，避免双向同名冲突。具体尺寸来自本地 DaisyUI 5.7.44 的实际构建/浏览器结果，不作为官方通用尺寸承诺。
- 导航按 [Alpine x-on](https://www.alpinejs.dev/directives/on) 的 `.document`、`.escape`、`.stop`、`.prevent` 事件规则处理关闭与嵌套状态；具体业务行为由本地回归与真页证据验证。

## 人工复核入口

以下是人工复核建议，不表示每一步都已在本轮通过。使用 `http://localhost:8090`，保留 `preview-theme=theme-sky-blog-1`，活动主题保持 `theme-sky-blog-3`。禁用浏览器缓存并确认主题与资源身份；版本号相同不代表服务字节一定是最新。

| 入口 | 只读操作及预期 |
| --- | --- |
| `/docs/halo-theme-sky-blog-1/theme-settings/global?preview-theme=theme-sky-blog-1` | 打开分享，正反 Tab 不逃出，内部点击不关闭，遮罩或 Escape 关闭后焦点回到入口且页面可滚动；复制反馈与离页清理正常。 |
| `/links?view=friends&preview-theme=theme-sky-blog-1`，以及 `view=apply` | 冷启动切回友链，标题、描述、内容与 URL 一致。访客走公开原文入口；受保护分支需要实际权限，不能以访客视图代验。 |
| `/archives?preview-theme=theme-sky-blog-1` | 390px 下 Tab 到菜单按钮，Enter/Space 切换；先打开子菜单，第一次 Escape 收子菜单，第二次收抽屉并恢复入口焦点；PJAX 后没有旧展开状态。补看访客标题、简介与实际字段一致，无 Logo 时没有空圆框或空链接；其他 Logo/标题配置仍按夹具与实屏边界复核。 |
| `/privacy?preview-theme=theme-sky-blog-1#article-content` → 首页 | 返回后正文与锚点匹配，再前进回首页；缺容器/404 条件通过隔离故障注入检查，不能称真实服务器自然发生 404。 |
| `/tags/pod?preview-theme=theme-sky-blog-1` | 真实为空时展示一份“暂无文章”，并保留标签切换入口。 |
| `/login?preview-theme=theme-sky-blog-1`、`/signup?preview-theme=theme-sky-blog-1` | 密码显隐可 Tab 到达，Enter/Space 可切换且不误提交；忘记密码链接可键盘到达。无需发验证码或注册。 |
| `/steam?preview-theme=theme-sky-blog-1`、`/douban?preview-theme=theme-sky-blog-1` | 等待数据加载完成再看游戏、徽章或海报；390px 检查整页溢出。背景双图失败需单列故障注入。 |
| `/moments?preview-theme=theme-sky-blog-1` | 浏览器专项以生产模板/脚本和隔离账号、请求的夹具复核快捷键防重、标签与空列表刷新；真实发布属于业务写入，不能由替身结果代验。 |
| `/moments?preview-theme=theme-sky-blog-1` 的发布/上传等待态，以及加载屏幕 | 本轮在 1440/390px 以隔离请求和生产 DOM 样本检查了等待态转圈的尺寸、按钮内位置与禁用状态，以及加载屏幕自身转圈。人工仍应观察文字可读性与操作前后是否出现布局跳动；这两项没有单独的前后对照记录，真实启用配置、GIF 及业务上传/发布也需分别验收。 |

自定义路由、分类树、杂志布局及关闭评论的部分组合有隔离夹具，但未更改站点设置制造所有配置的真页样本。真实多语言、有效地图 Key、外部 SSO、注册/重置、受保护 RSS 状态写入以及评论/表单/投票/抽奖完整提交需要各自的业务验收。

## 证据与适用版本

[本轮脱敏验收数据](./evidence/2026-10-28/ui-audit-repairs.json)包含实装版本、源码指纹、构建/回归、缓存、逐路由及专项浏览器结果、候选包与日志分类。原始截图和命令输出保留在本机 `/tmp/sky-ui-fix-20261028/closure/`，未作为公开附件复制；可能含自动填充信息的截图不公开。作者路由以 `/authors/<作者标识>` 脱敏展示，不包含账号标识。

2026-10-27 的官方版本核对与 2026-10-28 的界面修复是两个独立阶段；本轮没有重新刷新全部官方发行列表。官方稳定目标、发布日期、最低 Halo、技能说明基线与项目契约仍分别见 [2026-10-27 版本核对](./evidence/2026-10-27/version-audit.json)和[当前逐插件结果](./current-plugin-results.md)。本轮实装快照与测试结果不代替“执行当天官方最新版本”的独立核对，也不把技能版本号当成已测试组合。

独立审查覆盖既有修复证据、关键原图、手机菜单增量与加载样式双向冲突；原审计的评分作为历史保留，不据通过用例数量推导新的成熟度评分。源码指纹包含当前未提交/未跟踪实现及会话脚本，是此工作区的身份；未来选择提交文件或发行版本后应重新核对，不能直接沿用为发行提交的指纹。

最终本地候选 ZIP 包含 **237 个文件，237/237 与磁盘匹配**，SHA-256 为 `d62bde0dc1d08709d7cc7a03bfa8893fafd8f1db8809acdb94a5ba675a95e637`，未发布。旧 `84e72…` 阶段 237 文件候选包及 SHA-256 `b4c9c40803370a0b6ad1dc280571bc866bd42daf88d12d23c45efd021d65589d` 保留历史身份，不替代最终包。
