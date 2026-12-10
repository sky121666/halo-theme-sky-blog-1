# 脚本索引

本目录仅用于本地校验、迁移与构建辅助，发布 `.zip` 时自动排除。详见 [开发说明](../docs/system/development/dev.md) · [升级指南](../docs/releases/upgrade-to-3.md)。

## 脚本清单

| 脚本 | 用途 | 对应命令 |
| --- | --- | --- |
| `verify-build-artifacts.mjs` | 校验前后台产物、资源引用与版本化 chunk | `pnpm verify:build-artifacts` |
| `verify-core-compatibility.mjs` | 校验核心认证、ALTCHA 与预览链接契约 | `pnpm verify:core-compatibility` |
| `verify-theme-settings.mjs` | 校验配置迁移与 YAML 别名上限（≤ 50） | `pnpm verify:theme-settings` |
| `verify-home-layout-notice.mjs` | 校验首页模块布局提示逻辑 | `pnpm verify:theme-settings` |
| `verify-shop-properties.mjs` | 校验商城属性不变量与状态边界 | `pnpm verify:shop` |
| `verify-site-properties.mjs` | 校验全站 CSS 前缀、外链、SpEL、零内联事件、断链与 ZIP 排除 | `pnpm verify:site` |
| `verify-seo-contracts.mjs` | 校验 Head/SEO 契约与 `--archive` 发布包范围 | `pnpm verify:seo` / `verify:seo:package` |
| `verify-plugin-pages.mjs` | 本地 Halo 插件路由与 API 只读冒烟 | `pnpm verify:plugins` / `verify:plugins:deep` |
| `check-plugin-versions.mjs` | 对比站点已装插件版本与 `plugin-contracts.mjs` | `pnpm verify:plugin-versions` |
| `migrate-theme-settings.mjs` | 将 2.x 或旧版 ConfigMap 迁移为 3.x 结构 | `node scripts/migrate-theme-settings.mjs <in.json>` |
| `generate-theme-previews.js` | 从本地 `daisyui` 生成 35 套主题 SVG 预览（40×20） | `node scripts/generate-theme-previews.js` |
| `resume-halo-appstore-release.mjs` | CD 阶段恢复或确认 Halo 应用市场发布与 README 同步 | 由 `.github/workflows/cd.yaml` 调用 |

内部共用模块：`plugin-contracts.mjs`、`plugin-preview.mjs`、`theme-code-identity.mjs`、`version-utils.mjs`、`lib/`。

## 主题预览图说明

升级 `daisyui` 后执行 `node scripts/generate-theme-previews.js` 并重新 `pnpm build`；勿手改 `src/static/previews/` 与 `templates/assets/previews/` 下的生成文件。
