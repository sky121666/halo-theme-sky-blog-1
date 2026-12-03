# 页脚设置

在主题设置的 **公共组件 → 页脚** 配置。以下字段均位于 `components.footer`。

页脚用于展示站点信息、底部导航、社交链接、版权和备案信息。

## 全量配置项

### 品牌 → 页脚品牌 `brand_settings`

| 设置项         | 字段                  | 说明                          |
| -------------- | --------------------- | ----------------------------- |
| 站点图标类型   | `brand_icon_type`     | 隐藏、Iconify、SVG 或上传图片 |
| 站点图标       | `brand_icon`          | 使用 Iconify 图标名           |
| 站点图标 SVG 代码  | `brand_icon_html`     | 直接渲染自定义 SVG            |
| 站点图标图片       | `brand_icon_image`    | 上传或填写页脚图标图片        |
| 显示站点标题   | `show_brand_title`    | 是否显示站点名称              |
| 自定义站点标题 | `custom_brand_title`  | 留空时使用 Halo 系统站点标题  |
| 显示站点副标题 | `show_brand_subtitle` | 是否显示页脚描述文字          |
| 站点副标题     | `brand_subtitle`      | 页脚展示的描述文案            |
| 显示运行天数   | `show_site_days`      | 是否显示建站运行天数          |
| 建站日期       | `site_start_date`     | 格式为 `YYYY-MM-DD`，有效且不晚于当天时用于计算运行天数 |

### 导航 → 底部导航 `navigation_settings`

| 设置项       | 字段             | 说明                         |
| ------------ | ---------------- | ---------------------------- |
| 显示底部导航 | `show_quick_nav` | 是否显示页脚导航区           |
| 导航标题     | `nav_title`      | 页脚导航区标题               |
| 导航菜单     | `nav_menu`       | 选择页脚导航使用的 Halo 菜单，留空时不显示底部导航 |

页脚导航显示所选菜单的一级链接，适合放关于、归档、友链和隐私政策等入口。

### 社交链接 `social_settings`

| 设置项       | 字段                | 说明                 |
| ------------ | ------------------- | -------------------- |
| 显示社交媒体 | `show_social_links` | 是否显示社交链接区   |
| 社交媒体标题 | `social_title`      | 社交链接区标题       |
| 页脚社交链接 | `social_links`      | 添加平台名称、链接地址和 Iconify 图标 |

### 版权与备案 `copyright_settings`

| 设置项        | 字段                | 说明                             |
| ------------- | ------------------- | -------------------------------- |
| 显示法律链接  | `show_legal_links`  | 是否显示隐私政策、使用条款等链接 |
| 法律链接      | `legal_links`       | 添加法律相关链接                 |
| 版权图标      | `copyright_icon`    | 版权文字前的图标                 |
| 版权文字      | `copyright_text`    | 页脚版权说明                     |
| 显示ICP备案 | `show_icp_info`     | 是否显示 ICP 备案信息            |
| ICP备案图标   | `icp_icon`          | ICP 信息前的图标                 |
| ICP备案号     | `icp_number`        | ICP 备案号码                     |
| ICP备案链接   | `icp_url`           | 留空时使用默认工信部地址         |
| 显示公安备案  | `show_police_info`  | 是否显示公安备案信息             |
| 公安备案图标  | `police_icon`       | 公安备案信息前的图标             |
| 公安备案号    | `police_number`     | 公安备案号码                     |
| 公安备案链接  | `police_url`        | 优先使用填写的地址，留空时从备案号提取数字生成链接       |
| 显示托管信息  | `show_hosting_info` | 是否显示 CDN、云服务或托管说明   |
| 托管服务链接  | `hosting_links`     | 添加托管服务名称、链接和可选图标 |

版权文字可填 `© 2026 Sky Blog` 等自定义文案。关闭托管信息后，页脚仍保留「Sky Theme」项目链接。
