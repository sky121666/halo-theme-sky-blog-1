#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "..");

const logicalEntries = [
  "main",
  "about",
  "archives",
  "author",
  "bangumi",
  "categories",
  "doc",
  "douban",
  "equipment",
  "index",
  "links",
  "moments",
  "page",
  "photos",
  "post",
  "steam",
  "shop",
  "shop-cart",
  "auth-default",
  "auth-split",
  "auth-centered",
];

const logicalChunks = [
  "Swup.modern",
  "article-heatmap-data",
  "auth-common",
  "shop-shared",
  "plugin-assets",
  "debug",
  "gallery",
  "http",
  "modal-focus",
  "navigation-policy",
  "page",
  "steam-api",
  "tab-indicator",
  "toc-utils",
  "ttl-cache",
  "widget-components",
  "bangumi-sidebar",
  "ncm-sidebar-player",
  "ncm-lyrics-capsule",
  "ncm-theme-player",
  "online-stats",
  "preload-helper",
  "weather-effects",
];

const copiedTopLevelCss = [
  "shop-filter-sidebar.css",
  "shop-filter-toolbar.css",
  "index-effects.css",
  "index-subtitle-effects.css",
  "index-title-effects.css",
  "index-weather-effects.css",
  "sidebar-glass.css",
  "ncm-capsule.css",
];
const deferredStyles = ["gallery"];
const linksModes = ["land", "silk", "avatars", "editorial", "stars"];
const sharedCssEntries = [
  "rich-content",
  "article-content",
  "auth-common",
  "shop-catalog",
  "shop-detail",
  "shop-trade",
];
const cssEntries = [
  ...logicalEntries.filter((entry) => entry !== "links"),
  ...sharedCssEntries,
  "links-base",
  "links-catalog",
  ...linksModes.map((mode) => `links-${mode}`),
];

const failures = [];
const relativeJsImport = /["'](\.{1,2}\/[^"'?#]+\.js)(?:\?[^"']*)?["']/g;

function absolutePath(relativePath) {
  return path.join(rootDir, relativePath);
}

function exists(relativePath) {
  return fs.existsSync(absolutePath(relativePath));
}

function read(relativePath) {
  return fs.readFileSync(absolutePath(relativePath), "utf8");
}

function walk(relativeDir) {
  const baseDir = absolutePath(relativeDir);
  if (!fs.existsSync(baseDir)) return [];

  const files = [];
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    const relativePath = path.posix.join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walk(relativePath));
    } else if (entry.isFile()) {
      files.push(relativePath);
    }
  }
  return files.sort();
}

function recordMissing(relativePath, label) {
  if (!exists(relativePath)) {
    failures.push(`${label}不存在：${relativePath}`);
  }
}

function relativeToRoot(targetPath) {
  return path.relative(rootDir, targetPath).split(path.sep).join("/");
}

function loadVersions() {
  let packageVersion;
  let themeVersion;

  try {
    packageVersion = JSON.parse(read("package.json")).version;
    if (!packageVersion || typeof packageVersion !== "string") {
      failures.push("package.json 缺少有效的 version");
      packageVersion = undefined;
    }
  } catch (error) {
    failures.push(`无法读取 package.json 版本：${error.message}`);
  }

  try {
    const match = read("theme.yaml").match(/^\s{2}version:\s*["']?([^\s"'#]+)["']?\s*(?:#.*)?$/m);
    if (match) {
      themeVersion = match[1];
    } else {
      failures.push("theme.yaml 的 spec.version 不存在或格式无效");
    }
  } catch (error) {
    failures.push(`无法读取 theme.yaml 版本：${error.message}`);
  }

  if (packageVersion && themeVersion && packageVersion !== themeVersion) {
    failures.push(`版本不一致：package.json=${packageVersion}，theme.yaml=${themeVersion}`);
  }

  return { packageVersion, themeVersion };
}

function verifyEntries(packageVersion) {
  for (const entry of logicalEntries) {
    recordMissing(`templates/assets/js/${entry}.js`, `入口 JS ${entry}`);
  }
  const defaultAuth = "templates/assets/js/auth-default.js";
  if (exists(defaultAuth) && read(defaultAuth).trim()) {
    failures.push("默认认证布局已包含 JS 逻辑，需在 gateway_fragments/layout.html 中恢复脚本加载并更新校验");
  }
  for (const entry of cssEntries) {
    recordMissing(`templates/assets/css/${entry}.css`, `入口 CSS ${entry}`);
  }
  for (const layout of ["minimal", "devtool", "precision"]) {
    recordMissing(`templates/assets/css/online-stats/${layout}.css`, "在线统计样式");
  }

  const allowedTopLevelJs = new Set(logicalEntries.map((entry) => `${entry}.js`));
  const topLevelJsDir = absolutePath("templates/assets/js");
  if (fs.existsSync(topLevelJsDir)) {
    for (const entry of fs.readdirSync(topLevelJsDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".js") && !allowedTopLevelJs.has(entry.name)) {
        failures.push(`发现未登记的顶层 JS 产物：templates/assets/js/${entry.name}`);
      }
    }
  }

  const deferredCss = deferredStyles.map((name) => `${name}-${packageVersion}.css`);
  for (const filename of deferredCss) {
    recordMissing(`templates/assets/css/${filename}`, "按需样式");
  }
  const allowedTopLevelCss = new Set([
    ...cssEntries.map((entry) => `${entry}.css`),
    ...deferredCss,
    ...copiedTopLevelCss,
  ]);
  const topLevelCssDir = absolutePath("templates/assets/css");
  if (fs.existsSync(topLevelCssDir)) {
    for (const entry of fs.readdirSync(topLevelCssDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".css") && !allowedTopLevelCss.has(entry.name)) {
        failures.push(`发现未登记的顶层 CSS 产物：templates/assets/css/${entry.name}`);
      }
    }
  }
}

function verifyChunks(packageVersion) {
  const chunkDir = "templates/assets/js/chunks";
  const actualChunks = walk(chunkDir)
    .filter((file) => path.extname(file) === ".js")
    .map((file) => path.basename(file));

  if (!packageVersion) return { expectedChunkFiles: [], actualChunks };

  const expectedChunkNames = logicalChunks.map((chunk) => `${chunk}-${packageVersion}.js`);
  const expectedChunkSet = new Set(expectedChunkNames);

  for (const chunkName of expectedChunkNames) {
    recordMissing(`${chunkDir}/${chunkName}`, `版本化 chunk ${chunkName}`);
  }

  for (const chunkName of actualChunks) {
    if (!expectedChunkSet.has(chunkName)) {
      failures.push(`发现旧版本或未允许的 chunk：${chunkDir}/${chunkName}`);
    }
  }

  return {
    expectedChunkFiles: expectedChunkNames.map((name) => `${chunkDir}/${name}`),
    actualChunks,
  };
}

function stripHtmlComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, (block) => block.replace(/[^\r\n]/g, " "));
}

function isPrecededByExternalOrigin(source, index) {
  let start = index;
  while (start > 0 && !/[\s"'`<>()={}]/.test(source[start - 1])) start -= 1;
  const prefix = source.slice(start, index);
  return /^(?:https?:\/\/|\/\/)/i.test(prefix);
}

function collectTemplateAssetReferences() {
  const references = new Map();
  const templateFiles = walk("templates").filter(
    (file) => file.endsWith(".html") && !file.startsWith("templates/assets/"),
  );
  const assetPattern = /\/assets\/[A-Za-z0-9_./-]+/g;

  for (const templateFile of templateFiles) {
    const source = stripHtmlComments(read(templateFile));
    for (const match of source.matchAll(assetPattern)) {
      const previousCharacter = match.index > 0 ? source[match.index - 1] : "";
      if (/[A-Za-z0-9_.-]/.test(previousCharacter)) continue;
      if (isPrecededByExternalOrigin(source, match.index)) continue;

      const assetPath = match[0];
      if (!path.posix.extname(assetPath)) continue;

      const target = `templates${assetPath}`;
      if (!references.has(target)) references.set(target, new Set());
      references.get(target).add(templateFile);
    }
  }

  for (const [target, sourceFiles] of references) {
    if (!exists(target)) {
      failures.push(`模板静态资源不存在：${target}（引用自 ${[...sourceFiles].join("、")}）`);
    }
  }

  return references;
}

function verifySettingsPreviews() {
  const pattern = /\/themes\/theme-sky-blog-1(\/assets\/previews\/[A-Za-z0-9_./-]+)/g;
  const sources = ["settings.yaml", "annotation-setting.yaml"].filter(exists);
  const previews = new Set(
    sources.flatMap((file) => Array.from(read(file).matchAll(pattern), ([, assetPath]) => assetPath)),
  );
  for (const assetPath of previews) {
    recordMissing("templates" + assetPath, "设置预览图");
  }
  return previews.size;
}

function verifyRelativeChunkImports(expectedChunkFiles) {
  const entryFiles = logicalEntries.map((entry) => `templates/assets/js/${entry}.js`);
  const filesToScan = [...entryFiles, ...expectedChunkFiles].filter(exists);
  const jsRoot = absolutePath("templates/assets/js");
  const expectedChunkSet = new Set(expectedChunkFiles);
  const chunkReferenceCounts = new Map(expectedChunkFiles.map((file) => [file, 0]));
  let referenceCount = 0;

  for (const sourceFile of filesToScan) {
    const source = read(sourceFile);
    for (const match of source.matchAll(relativeJsImport)) {
      referenceCount += 1;
      const resolvedPath = path.resolve(path.dirname(absolutePath(sourceFile)), match[1]);
      const target = relativeToRoot(resolvedPath);

      if (resolvedPath !== jsRoot && !resolvedPath.startsWith(`${jsRoot}${path.sep}`)) {
        failures.push(`JS 相对导入越出构建目录：${sourceFile} -> ${match[1]}`);
        continue;
      }

      if (!fs.existsSync(resolvedPath)) {
        failures.push(`JS 相对 chunk 导入不存在：${sourceFile} -> ${match[1]}`);
        continue;
      }

      if (expectedChunkSet.has(target)) {
        chunkReferenceCounts.set(target, (chunkReferenceCounts.get(target) ?? 0) + 1);
      }
    }
  }

  for (const [chunkFile, count] of chunkReferenceCounts) {
    if (exists(chunkFile) && count === 0) {
      failures.push(`版本化 chunk 未被入口或其他 chunk 引用：${chunkFile}`);
    }
  }

  return referenceCount;
}

function verifyLinksLayoutResources() {
  const build = "templates/assets";
  function bundleClosure(file, result = new Set()) {
    if (result.has(file) || !exists(file)) return result;
    result.add(file);
    for (const [, specifier] of read(file).matchAll(relativeJsImport)) {
      bundleClosure(path.posix.normalize(path.posix.join(path.posix.dirname(file), specifier)), result);
    }
    return result;
  }

  const directoryModules = [...bundleClosure(`${build}/js/links.js`)].map(read);
  if (!directoryModules.some((source) => source.includes("data-link-directory-index"))) {
    failures.push("友链入口缺少共享目录模块");
  }
  if (directoryModules.some((source) => source.includes("atlas-optics"))) failures.push("友链入口仍包含天体图谱代码");
  for (const file of walk(build)) {
    const relative = path.posix.relative(build, file);
    if (
      /^assets\/(?:nebula|folio)-.*\.webp$/.test(relative) ||
      /^previews\/links\/(?:modern\.svg|celestial\.svg|folio\.webp)$/.test(relative)
    ) {
      failures.push(`发现已移除的友链布局产物：${file}`);
    }
  }

  for (const entry of ["main", "links-base", "links-catalog", ...linksModes.map((mode) => `links-${mode}`)]) {
    const file = `${build}/css/${entry}.css`;
    if (!exists(file)) continue;
    const css = read(file);
    const mode = entry.startsWith("links-") ? entry.slice("links-".length) : "";
    for (const [, owner] of css.matchAll(/data-links-directory-layout=["']?([a-z]+)["']?\]/g)) {
      if (owner !== mode) failures.push(`${file} 包含 ${owner} 布局专属样式`);
    }
    for (const [, URL] of css.matchAll(/url\(["']?([^"')]*\/([a-z]+)-[^"')]*\.webp)["']?\)/g)) {
      const filename = path.posix.basename(URL);
      const owner = filename.split("-")[0];
      if (!linksModes.includes(owner)) continue;
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), URL));
      if (owner !== mode || !exists(target)) failures.push(`${file} 引用了错误的布局素材：${URL}`);
    }
    if (["main", "links-base", "links-catalog"].includes(entry) && css.includes(".atlas-optics")) {
      failures.push(`${file} 包含星图专属动效`);
    }
  }
}

function readCssEscape(css, slashIndex) {
  const next = css[slashIndex + 1];
  if (next === undefined) return { value: "", nextIndex: slashIndex + 1 };
  if (next === "\r" && css[slashIndex + 2] === "\n") return { value: "", nextIndex: slashIndex + 3 };
  if (next === "\n" || next === "\r" || next === "\f") return { value: "", nextIndex: slashIndex + 2 };
  const hexMatch = css.slice(slashIndex + 1, slashIndex + 7).match(/^[0-9a-fA-F]{1,6}/);
  if (hexMatch) {
    let nextIndex = slashIndex + 1 + hexMatch[0].length;
    if (css[nextIndex] === "\r" && css[nextIndex + 1] === "\n") nextIndex += 2;
    else if (/[ \t\n\r\f]/.test(css[nextIndex] || "")) nextIndex += 1;
    const cp = Number.parseInt(hexMatch[0], 16);
    const value = cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? "\uFFFD" : String.fromCodePoint(cp);
    return { value, nextIndex };
  }
  return { value: next, nextIndex: slashIndex + 2 };
}

function readCssString(css, quoteIndex) {
  const quote = css[quoteIndex];
  let i = quoteIndex + 1;
  let value = "";
  while (i < css.length) {
    const ch = css[i];
    if (ch === quote) return { value, nextIndex: i + 1, closed: true };
    if (ch === "\\") {
      const esc = readCssEscape(css, i);
      value += esc.value;
      i = esc.nextIndex;
      continue;
    }
    if (ch === "\n" || ch === "\r" || ch === "\f") return { value, nextIndex: i, closed: false };
    value += ch;
    i += 1;
  }
  return { value, nextIndex: i, closed: false };
}

function skipCssWsAndComments(css, start) {
  let i = start;
  while (i < css.length) {
    if (/[ \t\n\r\f]/.test(css[i])) {
      i += 1;
    } else if (css[i] === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end < 0 ? css.length : end + 2;
    } else {
      break;
    }
  }
  return i;
}

function extractCssUrlTokens(css) {
  const urls = [];
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end < 0 ? css.length : end + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      i = readCssString(css, i).nextIndex;
      continue;
    }
    if (
      (ch === "u" || ch === "U") &&
      css.slice(i, i + 4).toLowerCase() === "url(" &&
      (i === 0 || !/[A-Za-z0-9_-]/.test(css[i - 1]))
    ) {
      let j = skipCssWsAndComments(css, i + 4);
      if (css[j] === '"' || css[j] === "'") {
        const str = readCssString(css, j);
        j = skipCssWsAndComments(css, str.nextIndex);
        if (str.closed && css[j] === ")") {
          urls.push(str.value);
          i = j + 1;
          continue;
        }
        i = str.nextIndex;
        continue;
      }
      let value = "";
      let valid = true;
      while (j < css.length) {
        const c = css[j];
        if (c === ")") break;
        if (/[ \t\n\r\f]/.test(c)) {
          j = skipCssWsAndComments(css, j);
          if (css[j] !== ")") valid = false;
          break;
        }
        if (c === '"' || c === "'" || c === "(") {
          valid = false;
          break;
        }
        if (c === "\\") {
          const esc = readCssEscape(css, j);
          value += esc.value;
          j = esc.nextIndex;
          continue;
        }
        value += c;
        j += 1;
      }
      if (valid && css[j] === ")") {
        urls.push(value);
        i = j + 1;
        continue;
      }
      i = j + 1;
      continue;
    }
    i += 1;
  }
  return urls;
}

function extractJsStringLiterals(filePath, source) {
  const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const literals = [];
  const visit = (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      literals.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return literals;
}

function isExternalAssetUrl(raw) {
  return /^(?:data:|blob:|https?:\/\/|\/\/|#)/i.test(raw);
}

function resolveLocalAssetPath(raw, baseDir) {
  const cleaned = raw.trim();
  if (!cleaned || isExternalAssetUrl(cleaned)) return null;
  if (cleaned.startsWith("/")) {
    const stripped = cleaned.replace(/^\/themes\/theme-sky-blog-1(?=\/)/, "");
    if (!stripped.startsWith("/assets/")) return null;
    return path.posix.normalize(`templates${stripped}`);
  }
  return path.posix.normalize(path.posix.join(baseDir, cleaned));
}

function verifyBundledAssetDirectory(packageVersion) {
  const bundledDir = "templates/assets/assets";
  const files = exists(bundledDir) ? walk(bundledDir) : [];

  const referenced = new Set();
  const refSources = new Map();
  const recordRef = (resolved, sourceFile) => {
    if (!resolved || resolved.endsWith("/")) return;
    referenced.add(resolved);
    if (!refSources.has(resolved)) refSources.set(resolved, new Set());
    refSources.get(resolved).add(sourceFile);
  };

  for (const cssFile of walk("templates/assets/css").filter((f) => f.endsWith(".css"))) {
    const dir = path.posix.dirname(cssFile);
    for (const rawToken of extractCssUrlTokens(read(cssFile))) {
      const trimmed = rawToken.trim();
      if (!trimmed || isExternalAssetUrl(trimmed)) continue;
      const rawUrl = trimmed.replace(/[?#][\s\S]*$/, "");
      const resolved = resolveLocalAssetPath(rawUrl, dir);
      if (resolved) recordRef(resolved, cssFile);
    }
  }
  for (const jsFile of walk("templates/assets/js").filter((f) => f.endsWith(".js"))) {
    const dir = path.posix.dirname(jsFile);
    for (const rawLiteral of extractJsStringLiterals(jsFile, read(jsFile))) {
      const trimmed = rawLiteral.trim();
      if (!trimmed || isExternalAssetUrl(trimmed)) continue;
      const rawRef = trimmed.replace(/[?#][\s\S]*$/, "");
      if (!rawRef || /\s/.test(rawRef)) continue;
      if (!rawRef.includes("/assets/") && !rawRef.startsWith("../assets/") && !rawRef.startsWith("./assets/")) continue;
      const resolved = resolveLocalAssetPath(rawRef, dir);
      if (resolved && resolved.startsWith(`${bundledDir}/`)) recordRef(resolved, jsFile);
    }
  }
  for (const tplFile of walk("templates").filter((f) => f.endsWith(".html") && !f.startsWith("templates/assets/"))) {
    const html = stripHtmlComments(read(tplFile));
    for (const [, rawRef] of html.matchAll(
      /(?:(?:th:)?(?:src|href|poster|content|data-[a-z0-9-]+)\s*=\s*["']|@\{\s*|url\(\s*['"]?)((?:\/themes\/theme-sky-blog-1)?\/assets\/assets\/[A-Za-z0-9_./-]+)(?=[?#"'}\s)])/gi,
    )) {
      const resolved = resolveLocalAssetPath(rawRef, "templates");
      if (resolved) recordRef(resolved, tplFile);
    }
  }

  // 反向校验：CSS/JS/模板中引用的本地打包素材必须实际存在，防止误删素材仍退出 0。
  for (const [target, sources] of refSources) {
    if (!target.startsWith("templates/assets/")) continue;
    if (!exists(target)) {
      failures.push(`引用了不存在的本地静态素材：${target}（来源：${[...sources].sort().join(", ")}）`);
    }
  }

  const versionedAssetRe = /-(\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?)\.[A-Za-z0-9]+$/;
  for (const file of files) {
    const name = path.posix.basename(file);
    const match = name.match(versionedAssetRe);
    if (match && packageVersion && match[1] !== packageVersion) {
      failures.push(`发现过期版本化静态素材：${file}（期望版本 ${packageVersion}）`);
    }
    if (!referenced.has(file)) {
      failures.push(`发现未被引用的打包静态素材：${file}`);
    }
  }
}

function verifyDeferredThemeStyles(packageVersion) {
  const main = "templates/assets/js/main.js";
  if (!exists(main)) return;
  const source = read(main);
  for (const name of deferredStyles) {
    const relativeImport = JSON.stringify(`../css/${name}-${packageVersion}.css`);
    if (!source.includes(relativeImport)) {
      failures.push(`按需样式须相对主题入口加载：${main} -> ${relativeImport}`);
    }
  }
}

function verifyNoSourceMaps() {
  const assetFiles = walk("templates/assets");
  for (const assetFile of assetFiles) {
    if (assetFile.endsWith(".map")) {
      failures.push(`发现 sourcemap 文件：${assetFile}`);
      continue;
    }

    if (!/\.(?:js|css|html)$/.test(assetFile)) continue;
    const source = read(assetFile);
    if (/sourceMappingURL\s*=/.test(source)) {
      failures.push(`发现 sourceMappingURL：${assetFile}`);
    }
  }
}

function verifyCacheContracts(packageVersion) {
  const templateFiles = walk("templates").filter(
    (file) => file.endsWith(".html") && !file.startsWith("templates/assets/"),
  );

  const assetLinkExprRe =
    /[@][{](?:'\/assets\/[^']*'(?:[^{}]|\$\{[^}]*\})*|\/assets\/[A-Za-z0-9_./-]+\.[A-Za-z0-9]+(?:[^{}]|\{[^}]*\})*)[}]/g;
  for (const templateFile of templateFiles) {
    const lines = stripHtmlComments(read(templateFile)).split(/\r?\n/);
    lines.forEach((line, index) => {
      for (const match of line.matchAll(assetLinkExprRe)) {
        const expr = match[0];
        if (!/[?&]v=|\(v=/.test(expr)) {
          failures.push(`模板静态资源缺少主题版本缓存参数：${templateFile}:${index + 1} (${expr})`);
        }
      }
    });
  }

  const qrcodeSource = read("src/static/qrcode/qrcode-share.html");
  if (!qrcodeSource.includes("qrcode.min.js?v=__THEME_ASSET_VERSION__")) {
    failures.push("二维码源码未使用主题版本占位符加载 qrcode.min.js");
  }

  const builtQrcode = "templates/assets/qrcode/qrcode-share.html";
  if (!exists(builtQrcode)) {
    recordMissing(builtQrcode, "二维码静态页产物");
  } else {
    const builtSource = read(builtQrcode);
    if (builtSource.includes("__THEME_ASSET_VERSION__")) {
      failures.push("二维码构建产物仍包含未替换的主题版本占位符");
    }
    if (packageVersion && !builtSource.includes(`qrcode.min.js?v=${packageVersion}`)) {
      failures.push(`二维码子资源版本与主题不一致：期望 ${packageVersion}`);
    }
  }
}

function printReport(packageVersion, templateReferenceCount, jsReferenceCount, settingsPreviewCount) {
  if (failures.length > 0) {
    console.error(`构建产物验证失败（${failures.length} 项）：`);
    for (const failure of failures) console.error(`- ${failure}`);
  } else {
    console.log(
      `构建产物验证通过：${logicalEntries.length} 个 JS 入口、${cssEntries.length} 个独立 CSS 入口、${logicalChunks.length} 个版本化 chunk（${packageVersion}）。`,
    );
    console.log(
      `已校验 ${templateReferenceCount} 个模板静态资源、${settingsPreviewCount} 个设置预览、${jsReferenceCount} 个 JS 相对导入；无旧 chunk、sourcemap 或 sourceMappingURL。`,
    );
  }
}

function verifyNavigationArtifacts() {
  const retired =
    /\b(?:SkyPjax|__skyPjaxEnabled|__completeSwupPageInit|enable_pjax|__skyMusicPlayer|swup-scripts|data-swup-reload-script)\b|["']pjax:(?:success|complete|end)["']/;
  const candidates = [...walk("src"), ...walk("templates"), "settings.yaml"];
  for (const file of candidates) {
    if (!/\.(?:js|ts|html|yaml)$/.test(file)) continue;
    if (retired.test(read(file))) failures.push(`${file} 包含已退役的导航或播放器接口`);
  }
  for (const entry of logicalEntries.filter((name) => name !== "main" && !name.startsWith("auth-"))) {
    const file = `templates/assets/js/${entry}.js`;
    if (!exists(file) || !/export\s*\{[^}]*\bmount\b/.test(read(file))) {
      failures.push(`${file} 缺少可供导航按需导入的 mount 导出`);
    }
  }
}

const { packageVersion } = loadVersions();
verifyEntries(packageVersion);
verifyNavigationArtifacts();
const { expectedChunkFiles } = verifyChunks(packageVersion);
const templateAssetReferences = collectTemplateAssetReferences();
const settingsPreviewCount = verifySettingsPreviews();
const jsReferenceCount = verifyRelativeChunkImports(expectedChunkFiles);
verifyLinksLayoutResources();
verifyBundledAssetDirectory(packageVersion);
verifyDeferredThemeStyles(packageVersion);
verifyNoSourceMaps();
verifyCacheContracts(packageVersion);
printReport(packageVersion ?? "未知版本", templateAssetReferences.size, jsReferenceCount, settingsPreviewCount);

process.exitCode = failures.length === 0 ? 0 : 1;
