# 插件适配状态

记录主题与 Halo 插件的契约基线、兼容边界与验收命令。最低 Halo 要求见 [theme.yaml](../../../theme.yaml)。历史 2.2.x / 早期运行态原始 JSON 与阶段报告归档于 `v3.0.6` 及更早 Git 标签。

## 适配原则

| 原则 | 说明 |
| --- | --- |
| 优先使用官方契约 | 消费插件页面模型、Finder、片段与公开 API，不重写后端 |
| 遵守 Swup 生命周期 | 主题页声明 `#swup[data-page]` 与 `#swup-page-extras`，离页取消请求并销毁实例 |
| 独立应用整页导航 | `/dishes`、`/schedule-calendar` 等独立 SPA 走整页跳转 |
| 配置归属插件后台 | 灯箱 selector、图片代理、API Key、支付与权限均由插件管理 |

## 契约矩阵

- `confirmed`：源码契约已核对，待补全完整运行态回归。
- `compatible-tested`：`testedVersion` 有真实站点回归记录（不代表自动覆盖新版或后台写入）。
- `inferred`：已按新契约实现，需真站补验。

| 插件 | 适配面 | 契约版本 | 实测版本 | 状态 |
| --- | --- | --- | --- | --- |
| `Halo 商城版` | 目录、详情、购物车、结算、收银台、订单与首页 Bento / 侧栏小卡 | `2.27.3` | - | `confirmed` |
| `PluginLinks` | 五套目录布局、RSS 动态、访客申请、留言与状态 | `2.3.0` | `2.5.0` | `compatible-tested` |
| `PluginPhotos` | 图库瀑布流、无限滚动、详情与 GLightbox | `2.1.1` | `2.1.2` | `compatible-tested` |
| `PluginMoments` | 列表/详情、媒体、作者降级与前台发布（真实发布待验） | `1.16.1` | `1.19.0` | `compatible-tested` |
| `plugin-docsme` | 文档中心、目录、正文与 `DocTree` 评论主体 | `1.7.0` | `1.10.0` | `compatible-tested` |
| `plugin-bilibili-bangumi` | 追番页与侧栏卡片 | `1.4.0` | `1.4.1` | `compatible-tested` |
| `plugin-douban` | 展馆/目录、筛选与历史恢复（兼容扁平/旧 DTO） | `1.2.6` | `1.2.6` | `compatible-tested` |
| `equipment` | 官方分组/分页与双面 3D 卡片（无装备评论） | `1.1.1` | - | `confirmed` |
| `steam` | 游戏库、热力图、空封面与 `delisted` 状态 | `1.0.0` | - | `inferred` |
| `seo-tools` | Head 单一所有权与 SSR 降级 | `1.9.5` | `1.10.1` | `compatible-tested` |
| `PluginFeed` | RSS 自动发现与 `/feed.xml` | `1.5.0` | `1.5.0` | `compatible-tested` |
| `PluginSearchWidget` | 顶部导航搜索入口 | `1.7.1` | - | `confirmed` |
| `PluginCommentWidget` | `halo:comment` 宿主、3.4 配色变量与懒挂载 | `3.4.0` | - | `confirmed` |
| `shiki` | 代码高亮、换行、明暗切换与切页归一化 | `1.3.1` | `1.5.1` | `compatible-tested` |
| `PluginLightGallery` | 文章、图库、瞬间、文档图片灯箱（GLightbox 接管） | `1.2.1` | `1.2.1` | `compatible-tested` |
| `auth-passkey` | 登录页 Passkey 2.0 入口（真实 WebAuthn 待验） | `2.0.0` | - | `confirmed` |
| `online` | 侧栏在线统计与离页取消 | `1.0.5` | - | `confirmed` |
| `vote` | 正文投票块配色变量 | `1.1.3` | - | `confirmed` |
| `text-diagram` | Mermaid / PlantUML 容器与暗色重绘 | `1.5.2` | - | `confirmed` |
| `PluginContactForm` | 正文宿主、Shadow DOM 与离页清理（提交/上传待验） | `2.1.1` | `2.1.1` | `compatible-tested` |
| `ai-assistant` | 文章摘要宿主、既有摘要读取与离页清理 | `3.1.0` | `3.1.0` | `compatible-tested` |
| `editor-hyperlink-card` | 块级/行内超链接卡片宿主 | `1.9.2` | - | `confirmed` |
| `plugin-katex` | 行内/块级公式横向滚动（含 `.katex-block`） | `3.0.0` | - | `confirmed` |
| `lottery` | `<lottery-card>` 宿主布局 | `1.0.2` | - | `confirmed` |
| `restricted-reading` | `answer` 弹窗暗色与离页清理（支付/完整解锁待验） | `1.9.4` | `1.9.4` | `compatible-tested` |
| `dishes` | `/dishes` 独立 SPA（整页导航） | `1.0.3` | - | `confirmed` |
| `schedule-calendar` | `/schedule-calendar` 独立页（整页导航） | `3.3.0` | - | `confirmed` |
| `plugin-ncm` | 新旧音乐卡片、播放器脚本和 Swup 交接 | `1.0.2` | - | `confirmed` |
| `maintenance` | 独立维护页模板 | `1.1.0` | - | `confirmed` |

> `halo:footer`、`halo:captcha` 与 `pluginFinder.available(...)` 为平台扩展点，不单列版本契约。详细源码引用见 [plugin-contracts.mjs](../../../scripts/plugin-contracts.mjs)。

## 商城验证边界

- **已核验**（Halo Pro `2.27.4`）：目录筛选/排序/分页、全出血悬停画廊与开关、后台宽高比/列数/`page_size`、首页 Bento 与侧栏小卡（`?skyShopShowcase=1|card`）、详情页与 3D 环视、购物车、会员建单、订单明细、虚拟交付下载与确认收货（含 15s 超时恢复）。
- **待验**：**游客下单**与**第三方支付渠道回调**（测试站关闭游客结算且无第三方沙箱），矩阵保留 `confirmed`。

## 重点兼容点

| 插件 / 能力 | 关键约束 |
| --- | --- |
| `PluginLinks` | 列表/RSS 需 `>= 2.2.1`；访客申请需 `>= 2.3.0` 且开启 `linkApplicationEnabled`。旧 `plugin-friends` 已退役，改用 `/links?view=friends`。 |
| `PluginMoments` | 已删除作者可能为空，模板须降级；作者页调用前检查 `>= 1.16.1`。 |
| `plugin-docsme` | 评论主体为 `doc.halo.run/DocTree/{docTree.name}`。 |
| `plugin-douban` | 封面防盗链需在插件后台配置图片代理。 |
| `auth-passkey` | 登录表单须保留 `.halo-form` 与插件认证片段。 |
| `dishes` / `schedule-calendar` | 自定义路由的菜单项须加 `data-no-swup`。 |
| `AList` | 不作为瞬间前端发布存储后端。 |

## 推荐灯箱配置（LightGallery）

| 路径匹配 | 选择器 |
| --- | --- |
| `/photos` | `#photo-grid` |
| `/photos/**` | `.photo-detail-viewer` |
| `/moments`、`/moments/**` | `.moment-media` |
| `/archives/**`、`/docs/**`、`/about`、`/privacy` | `#article-content` |

## 验证命令

```bash
pnpm verify:plugin-versions             # 核对站点插件版本（严格模式加 -- --strict）
pnpm lint && pnpm build-only            # 静态检查、属性测试与构建
pnpm verify:plugins                     # 核心插件页只读冒烟
pnpm verify:plugins:deep                # 深度页面与公开 API 冒烟
```

可选环境变量：`PHOTO_DETAIL_URL`、`MOMENT_DETAIL_URL`、`DOC_DETAIL_URL`、`VOTE_PAGE_URL`、`TEXT_DIAGRAM_PAGE_URL`、`CONTACT_FORM_PAGE_URL`、`AI_SUMMARY_PAGE_URL`、`SHIKI_PAGE_URL`、`HYPERLINK_CARD_PAGE_URL`、`LOTTERY_PAGE_URL`、`RESTRICTED_READING_PAGE_URL`、`BANGUMI_VALIDATE_INVALID=1`。
