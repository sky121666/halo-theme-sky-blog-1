import { defineConfig } from "vite";
import { copyFileSync, existsSync, globSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "fs";
import { join } from "path";

const bundledStaticAssets = new Set([
  "css/article-content.css",
  "js/article-content.js",
  "emoji/emoji-selector.js",
  "emoji/emoji-selector.css",
]);
const qrcodeTemplate = "qrcode/qrcode-share.html";
const assetVersionPlaceholder = "__THEME_ASSET_VERSION__";

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}

function minifyCss(css: string): string {
  // 保留字符串字面量与 /*! ... */ 许可证头，剥离开发注释，同时完全保持声明顺序（满足 -webkit-backdrop-filter 在 backdrop-filter 前）。
  const strings: string[] = [];
  const noComments = css.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*![\s\S]*?\*\/|\/\*[\s\S]*?\*\//g, (match) => {
    if (match.startsWith("/*") && !match.startsWith("/*!")) return "";
    const token = `\0S${strings.length}\0`;
    strings.push(match);
    return token;
  });
  const compacted = noComments
    .replace(/\s+/g, " ")
    .replace(/\s*([{};,>~])\s*/g, "$1")
    .replace(/:\s+/g, ":")
    .replace(/;}/g, "}")
    .trim();
  return compacted.replace(/\0S(\d+)\0/g, (_, idx) => strings[Number(idx)]);
}

function minifyInlineJs(js: string): string {
  // 保留字符串与模板字面量，剥离 /* ... */ 与 // 注释并压缩空行，避免破坏 ASI。
  const stripped = js.replace(
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n\r]*/g,
    (match) => (match.startsWith("/*") || match.startsWith("//") ? "" : match),
  );
  return stripped
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

/**
 * 复制静态资源到构建目录
 */
function copyStaticAssets() {
  const srcStaticDir = "src/static";
  const destAssetsDir = "templates/assets";

  if (!existsSync(srcStaticDir)) {
    return;
  }

  function ensureDir(dir: string) {
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
  }

  function copyRecursive(src: string, dest: string) {
    const items = readdirSync(src);
    items.forEach((item) => {
      const srcPath = join(src, item);
      const destPath = join(dest, item);
      const relativePath = normalizePath(srcPath).slice(`${normalizePath(srcStaticDir)}/`.length);

      if (statSync(srcPath).isDirectory()) {
        copyRecursive(srcPath, destPath);
      } else {
        // article-content 已作为独立共享样式入口由 Vite 产出，禁止再复制未编译原文件；同时跳过 .DS_Store 等隐藏文件。
        if (item === "README.md" || item.startsWith(".") || bundledStaticAssets.has(relativePath)) {
          return;
        }

        ensureDir(dest);

        if (relativePath === qrcodeTemplate) {
          const template = readFileSync(srcPath, "utf-8");
          if (!template.includes(assetVersionPlaceholder)) {
            throw new Error(`二维码模板缺少版本占位符：${assetVersionPlaceholder}`);
          }
          const versioned = template.replaceAll(assetVersionPlaceholder, assetVersion);
          const stripped = versioned.replace(
            /<(style|script)(\b[^>]*)>([\s\S]*?)<\/\1>|<!--[\s\S]*?-->|<[a-zA-Z!/][^>"']*(?:"[^"]*"|'[^']*'|[^>"'])*>/gi,
            (tok, tag, attrs, body) => {
              if (tok.startsWith("<!--")) return "";
              if (!tag) return tok;
              if (tag.toLowerCase() === "script" && /\bsrc\s*=/i.test(attrs)) return tok;
              const trimmed = body.trim();
              if (!trimmed) return `<${tag}${attrs}></${tag}>`;
              const min = (tag.toLowerCase() === "style" ? minifyCss(trimmed) : minifyInlineJs(trimmed)).trim();
              return `<${tag}${attrs}>${min}</${tag}>`;
            },
          );
          writeFileSync(destPath, stripped, "utf-8");
          return;
        }

        if (relativePath.endsWith(".css") && !relativePath.endsWith(".min.css")) {
          const css = readFileSync(srcPath, "utf-8");
          writeFileSync(destPath, minifyCss(css), "utf-8");
          return;
        }

        copyFileSync(srcPath, destPath);
      }
    });
  }

  copyRecursive(srcStaticDir, destAssetsDir);

  // 按需拆分 DaisyUI 33 套非默认主题至 templates/assets/css/themes/<name>.css，避免全量 35 套阻塞 main.css 首屏。
  const daisyThemeSrcDir = "node_modules/daisyui/theme";
  const daisyThemeDestDir = join(destAssetsDir, "css/themes");
  if (existsSync(daisyThemeSrcDir)) {
    mkdirSync(daisyThemeDestDir, { recursive: true });
    for (const file of readdirSync(daisyThemeSrcDir)) {
      if (!file.endsWith(".css") || file === "light.css" || file === "dark.css") continue;
      const css = readFileSync(join(daisyThemeSrcDir, file), "utf-8");
      writeFileSync(join(daisyThemeDestDir, file), minifyCss(css), "utf-8");
    }
  }
}

/**
 * 极简构建配置
 * 页面 JS 与需要服务端独立选择的样式入口。
 */
function generateEntries() {
  const entries: Record<string, string> = {};

  // 公共资源入口
  entries["main"] = "src/common/main.ts";

  // 扫描页面JS文件
  const jsFiles = globSync("src/pages/**/*.{js,ts}");
  jsFiles.forEach((file) => {
    const normalized = normalizePath(file);
    const matches = normalized.match(/src\/pages\/([^\/]+)\/\1\.(?:js|ts)$/);
    if (matches) {
      const pageName = matches[1];
      entries[pageName] = file;
      console.log(`📄 ${pageName}: ${file}`);
    }
  });

  // Auth 布局入口
  const authLayouts = ["default", "split", "centered"];
  authLayouts.forEach((layout) => {
    const jsFile = `src/pages/auth/themes/${layout}.js`;
    if (existsSync(jsFile)) {
      entries[`auth-${layout}`] = jsFile;
      console.log(`🔐 auth-${layout}: ${jsFile}`);
    }
  });

  for (const stylesheet of ["base", "catalog"]) {
    entries[`links-${stylesheet}`] = `src/pages/links/links-${stylesheet}.css`;
  }
  for (const layout of ["land", "silk", "avatars", "editorial", "stars"]) {
    entries[`links-${layout}-style`] = `src/pages/links/layouts/links-${layout}.css`;
  }

  // 跨页面共享基础样式（仅打包一次，供 Swup 与多页共用浏览器缓存）
  entries["rich-content"] = "src/common/css/rich-content.css";
  entries["article-content"] = "src/static/css/article-content.css";
  entries["auth-common"] = "src/pages/auth/auth-common.css";

  // 商城按路由拆分的样式入口（shop.css 仅保留 tokens + covers 共享基础）
  for (const part of ["catalog", "detail", "trade"]) {
    entries[`shop-${part}`] = `src/pages/shop/styles/${part}.css`;
  }

  console.log(`✅ 生成 ${Object.keys(entries).length} 个入口点`);
  return entries;
}

const isWatchMode = process.argv.includes("--watch");
const packageJson = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8"));
const assetVersion = packageJson.version;
const deferredStyles = new Set(["gallery"]);

export default defineConfig({
  base: "./",
  build: {
    outDir: "templates/assets",
    rolldownOptions: {
      preserveEntrySignatures: "strict",
      input: generateEntries(),
      output: {
        format: "es", // 使用 ES Module 格式，支持代码分割
        entryFileNames: "js/[name].js",
        // 入口文件通过模板中的 ?v=version 控制缓存，分包文件名追加版本，避免新入口命中旧 chunk
        chunkFileNames: `js/chunks/[name]-${assetVersion}.js`,
        assetFileNames: (assetInfo) => {
          const assetName = assetInfo.names[0] ?? "";
          if (assetName.endsWith(".css")) {
            const name = assetName.slice(0, -4);
            if (/^links-[a-z]+-style$/.test(name)) {
              return `css/${name.slice(0, -6)}.css`;
            }
            if (name === "main") {
              return "css/main.css";
            }
            if (deferredStyles.has(name)) {
              return `css/${name}-${assetVersion}.css`;
            }
            return `css/${name}.css`;
          }
          // These scenes are also selected server-side as full-screen wallpapers.
          if (
            /^(land-mountain|silk-wisteria|avatars-gallery|editorial-scene|stars-atmosphere)\.webp$/.test(assetName)
          ) {
            return `assets/[name]-${assetVersion}[extname]`;
          }
          if (assetInfo.originalFileNames.some((file) => normalizePath(file).includes("/links/layouts/"))) {
            return "assets/[name]-[hash][extname]";
          }
          // 其他资源（图片、字体等）
          return "assets/[name][extname]";
        },
      },
    },
    assetsInlineLimit: 0,
    // watch 模式下排除输出目录，防止 closeBundle 的文件复制触发无限重建
    ...(isWatchMode ? { watch: { exclude: ["templates/assets/**"] } } : {}),
  },
  plugins: [
    {
      name: "copy-static-assets",
      closeBundle() {
        copyStaticAssets();
      },
    },
  ],
});
