# 插件能力与切页

先找到页面模板的 `pluginFinder.available(...)`、Halo 提供的数据、主题显示开关，以及当前访客能做的操作。后台 `plugins.visible_modules` 控制设置入口的显示。前台的插件可用性与写入能力分别有自己的判断。用户要求适配最新版时，对照[主题记录的插件契约](../../../../scripts/plugin-contracts.mjs)、插件官方发布和实际安装版本，再用运行实例或对应版本的夹具验证新功能。

## 新界面第一次接功能

沿着一次操作核对入口和结果。浏览、筛选、打开详情时，查已有内容字段、筛选或分页参数、原始详情地址。提交、收藏、评论时，继续查目标资源、当前用户的权限、真实保存位置和失败反馈。对照同类页面时核实资源类型与用途，例如友链订阅的收藏作用于订阅动态。

如果读者要「换手机也能看到收藏」，提案需说明登录后由什么服务保存、怎样回读。只查到浏览器本地存储时，可把单机保存列为备选。持久化来源尚未核实时，把跨设备收藏单列为待决定的功能，先提出有真实数据支持的浏览与阅读方案。

## 熟悉页面里的实际分支

| 场景 | 实现入口 | 界面应表现什么 |
| --- | --- | --- |
| 友链目录与友链动态 | [SSR 模板](../../../../templates/modules/links/content.html)、[页面运行时](../../../../src/apps/links/runtime.js)、[视图历史](../../../../src/apps/links/history.js) | 分组与站点使用后台数据。公开订阅与未读、收藏、稍后阅读等个人能力按入口分别判断。保留直接打开视图、浏览器后退和空数据的行为。 |
| 申请友链 | 模板中的 `applyEnabled` 与 `linkApplicationEnabled`，运行时的 `renderApplyCapability` 与 `canSubmitGuestApplication`，以及[访客申请模块](../../../../src/apps/links/application.js) | 主题决定入口。新增时，有管理权限显示「添加友链」。插件开放自助且进入访客申请分支时显示「提交申请」和验证码，成功后显示待审核回执。其余情况生成申请内容。更新已有友链走生成流程。根据实际配置给出提交去向或复制保存。验证码失败保留已填内容。 |
| 瞬间评论 | [瞬间模板](../../../../templates/modules/moments/content.html)中的 `halo:comment`、[插件挂载入口](../../../../src/common/js/plugin-page.js) | 保留每条瞬间自己的 `group/kind/name`。沿当前分支的挂载入口核对插件首访初始化、Swup 切页与瞬间列表刷新时的挂载和释放。先复现有问题的进入路径，再决定修哪一层。 |
| 图库灯箱和详情 | [图库模板](../../../../templates/modules/photos/content.html)、[图库页面](../../../../src/pages/photos/photos.js)、[共用灯箱](../../../../src/common/js/gallery.js) | 放大与详情各自有入口。追加照片后用现有 `sky:gallery-items` 同步。验收追加项也能打开，Esc 关闭后焦点回到触发处。 |

## 沿用页面的生命周期

[Swup 导航](../../../../src/common/navigation.ts)替换 `#swup` 与 `#swup-page-extras`。查当前页的 `prepare`、`mount`、传入的 `signal` 与返回的清理函数。新监听、观察器和请求随页面卸载释放。导航和页脚有各自的设置同步。页内切换还要沿用已有 URL 与焦点管理。自定义抽屉或弹层需要管理焦点时，可查[共用焦点模块](../../../../src/common/js/modal-focus.js)。原生对话框保留已有的打开、关闭和焦点归还行为。

新模板能复用现有页面模块时，沿用该模块的 `data-page` 并核对它要求的 DOM。确实需要独立模块时，再对照导航的 `entries` 和 [Vite 构建入口](../../../../vite.config.ts)核对加载路径。直达、从站内进入、返回后再次操作应得到一致的结果。

**把「能用」变成一次实际操作。** 例如查瞬间评论，分别直接打开页面、从首页点进去、展开其中一条、离开再返回，观察同一条瞬间的评论实例数与所属对象。改列表刷新时也覆盖刷新。申请表在隔离夹具中分别走访客提交成功、验证码失效重试、关闭自助后的生成流程与管理操作。真实实例关闭的功能，使用夹具说明覆盖范围。

按实际改动选择[项目现有检查](../../../../package.json)。友链用 `pnpm run verify:links-runtime`。评论用 `verify:plugin-script-lifecycle` 和 `verify:comment-contracts`。图库用 `verify:photos-lifecycle`。键盘和弹层可用 `verify:ui-actions`。需要 Java 模板夹具时查看对应脚本输出，区分通过与跳过。
