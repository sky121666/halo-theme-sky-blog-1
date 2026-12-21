# 商城（Halo 商城版）

适用 **Halo 商城版 2.28.0+**。普通 Halo 未启用商城时自动隐藏入口，不影响站点其余页面。商品、支付与履约规则均在 Halo 系统后台管理。

| 项目 | 说明 |
| --- | --- |
| 路由 | `/shop/products`、`/shop/products/{handle}`、`/shop/cart`、`/shop/checkout`、`/shop/order/{orderCode}`、`/shop/order/{orderCode}/payments` |
| 主题设置 | 主题设置 → 插件 → 插件配置 → 商城（`plugins.shop`） |
| 首页橱窗 | 主题设置 → 页面 → 首页 → 内容模块 → 商店精选（`pages.index.shop_settings`） |
| 侧栏小卡 | 公共组件 → 侧边栏 → 小工具与顺序 → 商店卡片（`shop_card`） |

> 商城页为独立功能域，使用自身筛选栏与悬浮 Dock，不挂载博客侧边栏小工具。交易页固定输出 `noindex, nofollow` 并沿用官方 CSRF 与会话契约。

## 后台设置 `plugins.shop`

### 商店页头 `basic_info`

| 设置项 | 字段 | 默认值 | 说明 |
| --- | --- | --- | --- |
| 主标题 | `page_title` | `精选商店` | 0–40 字 |
| 副标题 | `page_subtitle` | `""` | 留空则隐藏 |
| 显示商品数量 | `show_catalog_count` | `true` | 标题旁静默数字计数 |

### 展示与交互 `display_settings`

| 设置项 | 字段 | 默认值 | 说明 |
| --- | --- | --- | --- |
| 桌面筛选布局 | `catalog_filter_layout` | `sidebar` | 左侧筛选栏（`sidebar`）或顶部筛选条（`toolbar`）；移动端统一为抽屉 |
| 卡片宽高比 | `card_aspect` | `"5:4"` | `16:9` / `4:3` / `5:4` / `1:1` / `3:4` / `2:3`，作用于目录与「同类商品」，列表视图不受影响 |
| 桌面每行列数 | `desktop_columns` | `auto` | 自适应或 `2` / `3` / `4` / `5` 列，窄屏自动温和降级 |
| 移动端列数 | `mobile_columns` | `"2"` | `2` 列或 `1` 列；横图或长标题建议 `1` 列 |
| 每页商品数 | `page_size` | `10` | `4–48`；默认跟随插件，显式 URL `?size=` 优先 |
| 卡片悬停多图 | `enable_card_hover_gallery` | `true` | 目录与「同类商品」桌面悬停切换多图；大分页时关闭可跳过逐卡详情查询 |
| 显示分享按钮 | `enable_share` | `true` | 渠道取自「公共组件 → 分享方式」 |
| 商品详情推荐 | `enable_related_products` | `true` | 控制详情页「同类商品」区块 |
| 推荐商品数 | `related_count` | `4` | `2–8` |
| 游客购物车角标 | `enable_guest_cart_badge` | `true` | 需同时开启 Halo 游客结算 |
| 多图环视画廊 | `enable_3d_ring_gallery` | `true` | 详情页桌面端 ≥ 3 张图启用 3D 环视切换 |

### 封面回退 `cover_fallback`

| 设置项 | 字段 | 默认值 | 说明 |
| --- | --- | --- | --- |
| 商品缺图时 | `mode` | `placeholder` | `placeholder`（简洁占位）或 `image`（自定义图片） |
| 兜底图片 | `image` | `""` | `mode` 为 `image` 时生效 |

## 首页 Bento 橱窗 `pages.index.shop_settings`

| 设置项 | 字段 | 默认值 | 说明 |
| --- | --- | --- | --- |
| 显示商店精选 | `enable_shop` | `false` | 配合「模块布局」控制展示顺序 |
| 模块标题 | `shop_title` | `商店新上架` | 支持自定义 |
| 模块副标题 | `shop_subtitle` | `""` | 留空则隐藏 |
| 展示数量 | `shop_count` | `4` | `1–8` 件自动适配零孤儿 Bento 网格，屏下懒加载 |

> 旧配置 `plugins.shop.home_showcase` 由迁移脚本自动迁入 `pages.index.shop_settings`。

## 交互与视觉边界

- **悬停画廊**：多图商品卡静息态在价格行右侧显示极细微点（`━ · ·`），桌面悬停退隐文案并按横向等分区双向切换图片与分段进度条；列表视图与触屏端自动隐藏。
- **极小封面防闪烁**：首帧同步判定透明小图标/极小封面并切换 `intrinsic` 居中底座，避免刷新拉伸闪烁。
- **验收边界**：目录、详情、购物车、实单提交、订单明细、虚拟交付下载与确认收货已在**历史 Halo Pro `2.27.4`** 完整核验；**Halo Pro `2.28.1`** 已复验模板、属性不变量与接口边界；**游客下单**与**第三方支付渠道回调**需结合目标站点配置另行验收。详见 [插件适配状态](../../system/adaptation/plugin-adaptation.md)。
