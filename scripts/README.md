# 脚本索引

本目录仅用于本地校验、迁移与构建辅助，发布 `.zip` 时自动排除。详见 [开发说明](../docs/system/development/dev.md) · [升级指南](../docs/releases/upgrade-to-3.md)。

## 脚本清单

| 脚本                               | 用途                                                              | 对应命令                                            |
| ---------------------------------- | ----------------------------------------------------------------- | --------------------------------------------------- |
| `verify-build-artifacts.mjs`       | 校验前后台产物、资源引用与版本化 chunk                            | `pnpm verify:build-artifacts`                       |
| `verify-core-compatibility.mjs`    | 校验核心认证、ALTCHA 与预览链接契约                               | `pnpm verify:core-compatibility`                    |
| `verify-theme-settings.mjs`        | 校验配置迁移与 YAML 别名上限（≤ 50）                              | `pnpm verify:theme-settings`                        |
| `verify-home-layout-notice.mjs`    | 校验首页模块布局提示逻辑                                          | `pnpm verify:theme-settings`                        |
| `verify-shop-properties.mjs`       | 校验商城属性不变量与状态边界                                      | `pnpm verify:shop`                                  |
| `verify-site-properties.mjs`       | 校验全站 CSS 前缀、外链、SpEL、零内联事件、断链与 ZIP 排除        | `pnpm verify:site`                                  |
| `verify-lifecycle.test.mjs`        | 友链离页、附件上传失败和天气初始化异常的清理                      | `pnpm verify:site`                                  |
| `verify-ncm-navigation.test.mjs`   | 校验 NCM 降级、KaTeX 与 AI RAG 相关回归                          | `pnpm verify:site`                                  |
| `verify-links-ui-live.mjs`         | 本地友链界面交互手动验收脚本                                    | 按需手动执行                                        |
| `browser/regression.test.mjs`      | Chromium 和 WebKit 在固定样本上执行已构建的主题脚本与样式         | `pnpm verify:browser`                               |
| `browser/performance.test.mjs`     | 连续切页与滚轮回调、热力图分页复用、后台动画、瞬间提示计时器      | `pnpm verify:browser`                               |
| `browser/moments.test.mjs`         | 瞬间多图网格排布、标签横滑、评论展开防遮挡、灯箱与 Dock 避让      | `pnpm verify:browser`                               |
| `verify-seo-contracts.mjs`         | 校验 Head/SEO 契约与 `--archive` 发布包范围                       | `pnpm verify:seo` / `verify:seo:package`            |
| `verify-plugin-pages.mjs`          | 本地 Halo 插件路由与 API 只读冒烟                                 | `pnpm verify:plugins` / `verify:plugins:deep`       |
| `check-plugin-versions.mjs`        | 对比站点已装插件版本与 `plugin-contracts.mjs`                     | `pnpm verify:plugin-versions`                       |
| `migrate-theme-settings.mjs`       | 将 2.x 或旧版 ConfigMap 迁移为 3.x 结构                           | `node scripts/migrate-theme-settings.mjs <in.json>` |
| `generate-theme-previews.js`       | 从本地 `daisyui` 生成 35 套主题 SVG 预览（40×20）                 | `node scripts/generate-theme-previews.js`           |
| `prune-theme-package.mjs`          | 打包后剔除发布 ZIP 中误打入的开发期 YAML（`.cnb.yml`、`pnpm-*`）  | 由 `pnpm build` 自动调用                            |
| `resume-halo-appstore-release.mjs` | CD 阶段恢复或确认 Halo 应用市场发布与 README 同步                 | 由 `.github/workflows/cd.yaml` 调用                 |

内部共用模块：`plugin-contracts.mjs`、`plugin-preview.mjs`、`theme-code-identity.mjs`、`version-utils.mjs`、`lib/`。

## 浏览器回归

使用仓库指定的 Node 和 pnpm。首次运行时安装锁文件中的开发依赖和匹配的浏览器。切换 Playwright 版本后需重新安装引擎。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright-core install --only-shell chromium webkit
pnpm run build-only
pnpm run verify:browser
```

Linux 缺少系统库时可在安装引擎的命令中加入 `--with-deps`。日常只改测试时，可直接复用最新构建运行最后一行。

GitHub 的 Quality Gate、发布打包任务和 CNB 主分支构建均在打包后执行 `pnpm run verify:browser:ci`。这个命令会安装浏览器及系统依赖，再运行同一组测试。发布任务由 GitHub Release 发布事件触发，测试失败会阻止上传 ZIP 和后续应用市场发布，已经创建的 Release 仍会保留。

测试用独立浏览器上下文拦截全部请求，读取本仓库的 `templates/assets`，用固定页面和响应覆盖正文宽表、离屏动画、标签收窄、Steam 分项缓存、转场焦点和商品灯箱。它们可以在没有 Halo、账号或外部站点的机器上运行。上游模板、插件和实际实例仍需结合本地 Halo 验收，见 `pnpm verify:plugins:deep`。

## 发布包检查

`pnpm run build` 会在生成 ZIP 后运行 `pnpm verify:seo:package`。它按字节比对工作区中的模板、静态资源、设置扩展、翻译及根目录发布文件，并检查缺件和多余文件。单独验收历史包可使用 `node scripts/verify-seo-contracts.mjs --archive=dist/包文件名.zip`，此模式只验证包内契约，不与当前工作区比较。

## 主题预览图说明

升级 `daisyui` 后执行 `node scripts/generate-theme-previews.js` 并重新 `pnpm build`；勿手改 `src/static/previews/` 与 `templates/assets/previews/` 下的生成文件。
