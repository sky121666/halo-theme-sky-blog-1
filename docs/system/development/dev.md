# 开发说明

面向二次开发、本地排查与发版维护。普通配置见 [文档总览](../../README.md)，2.x 升级见 [升级指南](../../releases/upgrade-to-3.md)。

环境要求：Node.js `>=24.18.0 <25`（CI 固定 `24.23.0`）、pnpm `12.25.1`。

## 常用命令

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 监听构建前台资源 |
| `pnpm lint` | ESLint 检查（`--max-warnings 0`） |
| `pnpm format:check` | Prettier 格式检查 |
| `pnpm build-only` | 类型检查、契约与属性测试、构建前后台产物 |
| `pnpm build` | 完整构建、打包 `dist/*.zip` 并校验归档 |
| `pnpm verify:browser` | 使用 Chromium 和 WebKit 检查构建后的交互、请求次数和离页清理，首次运行见[安装说明](../../../scripts/README.md#浏览器回归) |
| `pnpm verify:plugins` | 本地 Halo 核心插件页只读冒烟 |
| `pnpm verify:plugins:deep` | 完整插件页与公开 API 深度冒烟 |
| `pnpm verify:plugin-versions` | 对比站点已装插件版本与契约基线（支持 `--strict` / `--json`） |
| `pnpm verify:shop` | 商城属性不变量、YAML 别名与状态边界 |
| `pnpm verify:site` | 全站 CSS 前缀、外链、SpEL、零内联事件、断链与 ZIP 排除 |
| `pnpm verify:theme-settings` | 配置迁移、首页模块提示与 Swup 设置同步 |

完整脚本说明见 [scripts/README.md](../../../scripts/README.md)。

## 目录约定

| 目录 | 说明 |
| --- | --- |
| `templates/` | Halo Thymeleaf 模板（`templates/assets/` 为构建产物，勿手改生成文件） |
| `src/common/` | 全局样式、Swup 4、Alpine.js 与共用脚本 |
| `src/pages/` | 各页面独立 JS/CSS 入口（`mount({ content, extras, signal, initial })`） |
| `src/console/` / `ui-plugin/` | Halo Console 设置扩展（ESM） |
| `settings.yaml` | 主题后台设置（非标量 YAML 别名展开总数须 ≤ 50） |
| `scripts/` | 本地验收与迁移脚本（不打入发布 `.zip`） |
| `.local-qa/` | 本机截图与临时验收输出（已忽略，不提交） |

## 页面模块与资源缓存

布局在 `#swup` 声明 `data-page`，附属控件放进 `#swup-page-extras`，常驻导航与页脚位于其外。页面模块返回的清理函数随离页自动释放；独立应用页（如 `/dishes`、`/schedule-calendar`）走整页导航，自定义路由须加 `data-no-swup`。

| 资源 | 命名与缓存规则 |
| --- | --- |
| 入口 JS | `templates/assets/js/{name}.js?v={version}` |
| 分包 JS | `templates/assets/js/chunks/{name}-{version}.js` |
| CSS | `templates/assets/css/{name}.css?v={version}` |

### 资源缓存

开发期需绕过静态资源与浏览器缓存时：

1. 在 `package.json` 与 `theme.yaml` 同步递增连字符预发布号（`x.y.z-cs1` → `x.y.z-cs2`，**禁用 `+csN`**）。
2. 删除上一版本 `templates/assets/{js/chunks,css,assets}/*-<prev>.*`，执行 `pnpm build-only`。
3. 正式发版前去掉 `-csN`。

模板或 `theme.yaml` 变更后，按顺序执行三步重载（启用 `page-cache` 时第 3 步必做）：

```bash
curl -sS -X PUT -H "Authorization: Bearer $HALO_PAT" "$HALO_BASE_URL/apis/api.console.halo.run/v1alpha1/themes/theme-sky-blog-1/reload"
curl -sS -X PUT -H "Authorization: Bearer $HALO_PAT" "$HALO_BASE_URL/apis/api.console.halo.run/v1alpha1/themes/theme-sky-blog-1/invalidate-cache"
curl -sS -X DELETE -H "Authorization: Bearer $HALO_PAT" "$HALO_BASE_URL/apis/console.api.cache.halo.run/v1alpha1/caches/page"
```

核对 `page-cache` 时对**原 URL** 发送 `Accept: text/html` 检查 `X-Halo-Cache-At`（不要加随机查询参数）。刷新后可用 `--cache-fresh-since=<UTC>` 校验：

```bash
node scripts/verify-plugin-pages.mjs --cache-fresh-since=2026-12-08T00:00:00Z
```

## 本地开发实例

直接在当前工作目录与既有 `http://localhost:8090` 实例验收，复用现有数据与配置。复制 `.env.example` 为 `.env.local` 填入 `HALO_BASE_URL` 与 `HALO_PAT`（勿提交真实 token）。

> **禁止在开发实例对主题/插件执行「升级 / 覆盖安装 / 卸载重装」**，以免覆盖 live mount 目录或丢失未跟踪文件。若当前激活为其他主题，访问与冒烟统一加 `--preview-theme=theme-sky-blog-1`。

### 插件版本检测输出

| 状态 | 含义 | 处理 |
| --- | --- | --- |
| `ok` / `tested` | 等于契约或已测版本 | 无需调整 |
| `newer` | 高于契约或已测版本 | 跑冒烟与浏览器回归后再更新 `testedVersion` |
| `older` | 低于契约版本 | 核对接口兼容性与降级 |
| `inactive` | 已安装未运行 | 先排查插件启动日志 |
| `missing` | 未安装或 ID 变更 | 确认启用状态或更新 `aliases` |

## 本地验收

| 改动范围 | 必跑检查 |
| --- | --- |
| 文档 | `pnpm verify:site`（相对链接断链检查） |
| CSS / JS / 模板 | `pnpm lint`、`pnpm format:check`、`pnpm build-only` |
| 插件页与交互 | `pnpm verify:plugins:deep` + 真实浏览器明暗/桌面/移动巡检与 Swup 往返 |

## 发版前检查

1. 新增 `docs/releases/v<version>.md` 并更新文档发布入口；同步 `package.json` 与 `theme.yaml` 版本，清理旧 `-csN` 分包。
2. 执行 `pnpm install --frozen-lockfile`、`pnpm lint`、`pnpm format:check`、`pnpm audit`、`pnpm build` 和 `pnpm verify:browser`，确认 `dist/theme-sky-blog-1-<version>.zip` 校验通过且工作区无未提交构建产物。
3. 提交并推送 `main` 与附注标签 `v<version>`，等待 **Quality Gate**（`.github/workflows/ci.yaml`）通过。
4. 发布同名 GitHub Release，触发 **CD**（`.github/workflows/cd.yaml`）通过官方 `halo-sigs/reusable-workflows/app-store-release-action@v5.0.1` 自动构建上传 ZIP、同步 Halo 应用市场（`app-squauk4h`）并把仓库 `README.md` 同步至应用介绍（需 `HALO_PAT` 具备 `app-store-developer-sync-github-readme-role` 权限）；若市场接口遇临时错误（如 `522`），可在同一 CD 运行点击 **Re-run failed jobs** 自动续传恢复。
