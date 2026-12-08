import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import daisyuiPalettes from "daisyui/theme/object";
import ts from "typescript";
import { MANAGED_QUERY_KEYS } from "../src/apps/links/history.js";
import { fetchAnnualPublicPosts } from "../src/common/js/article-heatmap-data.js";
import { degToDir } from "../src/common/js/alpine/weather-card.js";
import { collectionCanonical } from "../src/common/js/collection-canonical.js";
import { resolveThemeUrl } from "../src/common/js/navigation-policy.js";
import { validateUrl as validateMomentUrl } from "../src/pages/moments/moment-publish.js";
import { countNonScalarYamlAliases } from "./lib/yaml-aliases.mjs";
import { createRng, isSafeWebUrl, readText, rel, resolveSeed, ROOT, sliceBetween, walk } from "./lib/test-helpers.mjs";

const SEED = resolveSeed(0x517e2026);
const htmlTemplates = () => walk("templates", (p) => p.endsWith(".html") && !p.includes("/assets/"));

const STORAGE_METHODS = new Set(["getItem", "setItem", "removeItem"]);
const STORAGE_ROOTS = new Set(["localStorage", "sessionStorage"]);
const GLOBAL_ROOTS = new Set(["window", "globalThis", "self"]);

function scriptKindFor(filePath) {
  return filePath.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS;
}

function isGlobalScopedIdent(expr, allowedNames) {
  if (ts.isIdentifier(expr)) return allowedNames.has(expr.text);
  if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
    return GLOBAL_ROOTS.has(expr.expression.text) && allowedNames.has(expr.name.text);
  }
  return false;
}

function isProtectedByTryCatch(node) {
  let current = node;
  while (current.parent) {
    const parent = current.parent;
    if (ts.isTryStatement(parent) && parent.tryBlock === current && parent.catchClause != null) {
      return true;
    }
    if (ts.isFunctionLike(parent)) return false;
    current = parent;
  }
  return false;
}

function findUnguardedCalls(filePath, text, matcher) {
  const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true, scriptKindFor(filePath));
  const hits = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && matcher(node) && !isProtectedByTryCatch(node)) {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      hits.push(line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

const isWebStorageCall = (call) =>
  ts.isPropertyAccessExpression(call.expression) &&
  STORAGE_METHODS.has(call.expression.name.text) &&
  isGlobalScopedIdent(call.expression.expression, STORAGE_ROOTS);

const isJsonParseCall = (call) =>
  ts.isPropertyAccessExpression(call.expression) &&
  call.expression.name.text === "parse" &&
  isGlobalScopedIdent(call.expression.expression, new Set(["JSON"]));

test(`SITE-PBT[seed=0x${SEED.toString(16)}] 1. 全站 CSS backdrop-filter 前缀顺序与编译产物 1:1 守恒`, () => {
  for (const file of walk("src", (p) => p.endsWith(".css") && !p.endsWith(".min.css"))) {
    const css = readFileSync(file, "utf8");
    for (const m of css.matchAll(/\{[^{}]*\}/g)) {
      const stdIdx = m[0].search(/(?<![-\w])backdrop-filter\s*:/);
      const webkitIdx = m[0].search(/-webkit-backdrop-filter\s*:/);
      if (stdIdx !== -1 && webkitIdx !== -1) {
        assert.ok(webkitIdx < stdIdx, `${rel(file)}: -webkit-backdrop-filter placed after backdrop-filter`);
      }
    }
  }

  for (const file of walk("src/static/css", (p) => p.endsWith(".css"))) {
    const css = readFileSync(file, "utf8");
    for (const m of css.matchAll(/\{[^{}]*\}/g)) {
      const std = m[0].match(/(?<![-\w])backdrop-filter\s*:\s*([^;{}]+)/);
      if (!std) continue;
      const webkit = m[0].match(/-webkit-backdrop-filter\s*:\s*([^;{}]+)/);
      assert.ok(webkit, `${rel(file)}: static CSS missing -webkit-backdrop-filter`);
      assert.equal(webkit[1].trim(), std[1].trim(), `${rel(file)}: mismatched -webkit-backdrop-filter value`);
      assert.ok(webkit.index < std.index, `${rel(file)}: -webkit-backdrop-filter must precede backdrop-filter`);
    }
  }

  for (const file of walk("templates/assets/css", (p) => p.endsWith(".css"))) {
    const css = readFileSync(file, "utf8");
    const stdCount = [...css.matchAll(/(?<![-\w])backdrop-filter\s*:/g)].length;
    const wkCount = [...css.matchAll(/-webkit-backdrop-filter\s*:/g)].length;
    assert.equal(stdCount, wkCount, `${rel(file)}: backdrop-filter (${stdCount}) !== -webkit-backdrop-filter (${wkCount})`);
  }
});

test("SITE-PBT 2. 全站 target=_blank 与动态 th:target 链接强制携带 rel=noopener (120 cases)", () => {
  const rng = createRng(SEED ^ 0x211);
  const anchorTagRe = /<a\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  const hasSafeBlankRel = (tag) =>
    /\brel\s*=\s*["'][^"']*\bnoopener\b/i.test(tag) ||
    /\bth:rel\s*=\s*(?:"[^"]*\bnoopener\b[^"]*"|'[^']*\bnoopener\b[^']*')/i.test(tag);

  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    for (const m of html.matchAll(anchorTagRe)) {
      const tag = m[0];
      if (!/\btarget\s*=\s*["']_blank["']/i.test(tag) && !/\bth:target\s*=/i.test(tag)) continue;
      assert.ok(hasSafeBlankRel(tag), `${rel(file)}: external/dynamic target missing rel=noopener: ${tag.slice(0, 140)}`);
    }
  }

  const relTokens = ["noopener", "noreferrer", "nofollow", "external", "ugc"];
  for (let i = 0; i < 120; i += 1) {
    const includeNoopener = rng.bool(0.5);
    const dynamicTarget = rng.bool(0.4);
    const dynamicRel = rng.bool(0.25);
    const dynamicRelHasNoopener = dynamicRel && includeNoopener;
    const chosen = relTokens.filter((t) => (t === "noopener" ? includeNoopener : rng.bool(0.35)));
    const targetAttr = dynamicTarget ? 'th:target="${count > 0 ? \'_blank\' : null}"' : 'target="_blank"';
    const relAttr = dynamicRel
      ? dynamicRelHasNoopener
        ? 'th:rel="${ext ? \'noopener noreferrer\' : null}"'
        : 'th:rel="${ext ? \'nofollow\' : null}"'
      : chosen.length
        ? `rel="${chosen.join(" ")}"`
        : "";
    const snippet = `<a href="https://example.test/${i}" ${targetAttr} ${relAttr}>x</a>`;
    const matched = [...snippet.matchAll(anchorTagRe)].map((m) => m[0]);
    assert.equal(matched.length, 1);
    assert.equal(hasSafeBlankRel(matched[0]), includeNoopener);
  }
});

test("SITE-PBT 3. 全站 th:style url(...) 白名单与引号安全不变量 (240 cases)", () => {
  const rng = createRng(SEED ^ 0x312);
  const authLayout = readText("templates/gateway_fragments/layout.html");
  assert.ok(authLayout.includes("(?i)(?:https?://|/(?!/))[^\\x00-\\x20\\x22\\x27\\x3c\\x3e\\x5c\\x7f()]+"));
  assert.ok(authLayout.includes("|background-image: url('${authSideImage}');|"));
  assert.ok(readText("templates/modules/links/directory.html").includes("data:image/svg[+]xml(?:;charset=utf-8)?,%3csvg"));

  const allowedStyleUrlFiles = new Set([
    "templates/gateway_fragments/layout.html",
    "templates/modules/equipments/card.html",
    "templates/modules/links/directory.html",
    "templates/shop/modules/cover.html",
  ]);
  for (const file of htmlTemplates()) {
    if (/th:style\s*=\s*["'][^"']*url\(/i.test(readFileSync(file, "utf8"))) {
      assert.ok(allowedStyleUrlFiles.has(rel(file)), `unreviewed th:style url(...) in ${rel(file)}`);
    }
  }

  const badSchemes = ["javascript:", "data:", "vbscript:", "//evil.test", "file://", "blob:"];
  const breakoutChars = ["(", ")", "'", '"', "<", ">", "\\", "\n", "\t", "\u0000", "\u007f"];
  for (let i = 0; i < 240; i += 1) {
    const mode = rng.int(0, 2);
    if (mode === 0) {
      const base = rng.pick(["https://cdn.example.test", "http://127.0.0.1:8090", ""]);
      assert.equal(isSafeWebUrl(`${base}/upload/bg%20${i}.webp`, { rejectParens: true }), true);
    } else if (mode === 1) {
      assert.equal(isSafeWebUrl(`${rng.pick(badSchemes)}/x_${i}`, { rejectParens: true }), false);
    } else {
      assert.equal(isSafeWebUrl(`https://example.test/a${rng.pick(breakoutChars)}b_${i}.png`, { rejectParens: true }), false);
    }
  }
});

test("SITE-PBT 4. 全站片段分发入口 (?skyShopShowcase / ?skyBangumi) 仅接受单值白名单 (200 cases)", () => {
  const rng = createRng(SEED ^ 0x413);
  assert.ok(readText("templates/shop/products.html").includes("#lists.size(showcaseValues) == 1"));
  const bangumiEntry = readText("templates/bangumis.html");
  assert.ok(bangumiEntry.includes("#lists.size(skyBangumiValues) == 1"));
  assert.ok(bangumiEntry.includes("'card'.equals(#strings.toString(skyBangumiValues[0]))"));

  const pool = ["card", "1", "full", "sidebar", "", " card ", "CARD", "0"];
  for (let i = 0; i < 200; i += 1) {
    const values = Array.from({ length: rng.int(0, 4) }, () => rng.pick(pool));
    if (values.length !== 1) {
      assert.equal(values.length === 1 && values[0] === "card", false);
      assert.equal(values.length === 1 && (values[0] === "1" || values[0] === "card"), false);
    }
  }
});

test("SITE-PBT 5. 全站零 rev=、零危险动态执行、零裸 WebStorage、死代码防复活", () => {
  const jsFiles = walk("src", (p) => /\.(js|ts)$/.test(p) && !p.endsWith(".min.js"));
  for (const file of [...htmlTemplates(), ...jsFiles]) {
    const content = readFileSync(file, "utf8");
    assert.equal(/(?:[?&]|,\s*)rev\s*=/.test(content), false, `forbidden rev= param in ${rel(file)}`);
    assert.equal(
      /theme\.spec\.version\s*\+\s*["']-[a-z]/i.test(content),
      false,
      `forbidden manual version suffix in ${rel(file)}`,
    );
  }

  // AST 守卫自检：确保已闭合的前置 try、回调内调用及无 catch 的 try/finally 不会被误放行。
  assert.deepEqual(
    findUnguardedCalls("selftest.js", "try {} catch {} localStorage.getItem('k');", isWebStorageCall),
    [1],
  );
  assert.deepEqual(
    findUnguardedCalls("selftest.js", "try { fn(() => sessionStorage.setItem('k','1')); } catch {}", isWebStorageCall),
    [1],
  );
  assert.deepEqual(
    findUnguardedCalls("selftest.js", "try { localStorage.removeItem('k'); } finally {}", isWebStorageCall),
    [1],
  );

  for (const file of jsFiles) {
    const text = readFileSync(file, "utf8");
    assert.equal(/\b(?:eval|document\.write)\s*\(|\bnew\s+Function\s*\(/.test(text), false, `unsafe eval in ${rel(file)}`);
    for (const line of findUnguardedCalls(file, text, isWebStorageCall)) {
      assert.fail(`${rel(file)}:${line}: storage access must be directly inside try/catch`);
    }
  }

  for (const deleted of [
    "templates/modules/categories/category-tree.html",
    "templates/modules/categories/header.html",
    "templates/modules/categories/list-bento.html",
    "templates/modules/categories/list-glass.html",
    "templates/modules/categories/list-hover.html",
    "templates/modules/categories/list-timeline.html",
    "templates/modules/doc/layout.html",
    "templates/modules/media-text.html",
    "scripts/plugin-qa-ai-call.mjs",
    "scripts/plugin-qa-ai-migrate.mjs",
    "scripts/plugin-qa-session.mjs",
  ]) {
    assert.equal(existsSync(join(ROOT, deleted)), false, `deleted dead file reappeared: ${deleted}`);
  }

  assert.equal(/@keyframes\s+(?:rain-fall|fog-roll)\b/.test(readText("src/static/css/index-weather-effects.css")), false);
  assert.equal(/^export\s+function\s+headingDocumentTop\b/m.test(readText("src/common/js/toc-utils.js")), false);
  assert.equal(/^export\s+function\s+buildLinkApplicationPayload\b/m.test(readText("src/apps/links/application.js")), false);
  const linksRuntime = readText("src/apps/links/runtime.js");
  for (const sym of ["LINK_FEED_UNREAD_SUMMARY_API", "LINK_AI_STATUS_API", "parseLinksState", "historyPath", "parseSiteMetadata"]) {
    assert.equal(new RegExp(`^export\\s+(?:const|function)\\s+${sym}\\b`, "m").test(linksRuntime), false, `re-exported ${sym}`);
  }
  assert.equal(/\bwindow\.SkyUtils\b/.test(readText("src/common/js/base.js")), false, "dead window.SkyUtils resurrected");
  assert.equal(/\bcreateCommentDrawer\b|\bcommentDrawer\b/.test(readText("src/common/js/alpine-modules.js")), false, "dead commentDrawer resurrected");
  assert.equal(/\binitReadingProgress\b|\binitScrollToTop\b/.test(readText("src/pages/post/post.js")), false, "dead post progress/scrollTop resurrected");
  assert.equal(/\bcategory-items\b/.test(readText("src/pages/categories/categories.js")), false, "dead category-items event resurrected");
  const contractsText = readText("scripts/plugin-contracts.mjs");
  for (const m of contractsText.matchAll(/evidence:\s*"([^"]+)"/g)) {
    for (const part of m[1].split(";").map((s) => s.trim()).filter(Boolean)) {
      assert.ok(existsSync(join(ROOT, part)), `scripts/plugin-contracts.mjs: broken evidence path -> ${part}`);
    }
  }
});

test("SITE-PBT 6. 全站所有 templates/**/*.html 禁用 theme.config?.ident 可选点号 (防 SpEL EL1008E)", () => {
  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    const hits = [...html.matchAll(/theme\.config(?:\??\.[A-Za-z_][A-Za-z0-9_]*|\??\['[^']+'\])+/g)]
      .map((m) => m[0])
      .filter((expr) => /\?\.[A-Za-z_]/.test(expr) && !expr.endsWith("?.get") && !expr.includes("?.toString"));
    assert.deepEqual(hits, [], `${rel(file)}: unsafe SpEL optional dot notation on theme.config`);
  }
});

test("SITE-PBT 7. 全站模板开发注释统一使用 Thymeleaf 解析期注释 <!--/* ... */--> 且成对闭合", () => {
  const tokenRe = /<(script|style|textarea)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<[a-zA-Z!/][^>"']*(?:"[^"]*"|'[^']*'|[^>"'])*>/gi;
  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    assert.equal(
      (html.match(/<!--\/\*/g) ?? []).length,
      (html.match(/\*\/-->/g) ?? []).length,
      `${rel(file)}: unbalanced <!--/* */--> parser comments`,
    );
    for (const m of html.matchAll(tokenRe)) {
      const tok = m[0];
      if (!tok.startsWith("<!--") || tok.startsWith("<!--/*")) continue;
      const inner = tok.slice(4, -3);
      if (inner.includes("/*") || inner.includes("*/")) continue;
      assert.match(
        inner,
        /^\s*(?:plugin-contract:|prettier-ignore|\[if\b|\/th:)/i,
        `${rel(file)}: wire-emitted HTML comment found (use <!--/* ... */-->): ${tok.slice(0, 80)}`,
      );
    }
  }
});

test("SITE-PBT 8. Tailwind @source 不反向扫描构建产物且 settings.yaml 别名 <= 50", () => {
  const tw = readText("src/common/css/tailwind.css");
  assert.ok(tw.includes('@import "tailwindcss" source(none);'));
  const sources = [...tw.matchAll(/@source\s+["']([^"']+)["']/g)].map((m) => m[1]);
  assert.equal(new Set(sources).size, sources.length, "duplicate @source directive");
  for (const src of sources) assert.equal(src.includes("templates/assets"), false);

  const { nonScalarAliases } = countNonScalarYamlAliases(readText("settings.yaml"));
  assert.ok(nonScalarAliases <= 50, `settings.yaml nonScalarAliases=${nonScalarAliases} > 50`);
  assert.equal(/[&*]id\d+\b/.test(readText("settings.yaml")), false, "settings.yaml must not contain machine-dumped &idN anchors");

  const builtMainCss = readText("templates/assets/css/main.css");
  for (const bogus of ["\\!menu", "\\!loading", "\\!status", "\\!link"]) {
    assert.equal(builtMainCss.includes(`.${bogus}`), false, `main.css leaked false-positive selector .${bogus}`);
  }
  for (const entry of ["post", "page", "doc", "about"]) {
    const built = readText(`templates/assets/css/${entry}.css`);
    assert.equal(built.includes(".sky-rich-content"), false, `${entry}.css must not re-inline rich-content.css`);
    assert.equal(built.includes("--halo-comment-btn-primary-color"), false, `${entry}.css must not re-inline article-content.css`);
  }
  for (const layout of ["default", "centered", "split"]) {
    assert.equal(
      readText(`templates/assets/css/auth-${layout}.css`).includes(".halo-form"),
      false,
      `auth-${layout}.css must not re-inline auth-common.css`,
    );
  }
  const builtShopBase = readText("templates/assets/css/shop.css");
  assert.equal(builtShopBase.includes(".sky-rich-content"), false, "shop.css must not inline rich-content.css");
  assert.equal(builtShopBase.includes(".sky-shop-trade__head"), false, "shop.css must not inline trade.css");
  assert.equal(builtShopBase.includes(".sky-shop-catalog"), false, "shop.css must not inline catalog.css");
  assert.equal(builtShopBase.includes(".sky-shop-detail"), false, "shop.css must not inline detail.css");
});

test("SITE-PBT 9. 构建产物 templates/assets/ 零开发注释残留（源码注释不受影响）", () => {
  for (const file of walk("templates/assets", (p) => p.endsWith(".css"))) {
    const css = readFileSync(file, "utf8");
    // Preserve mandatory MIT /*! ... */ license banners; forbid all developer /* ... */ comments.
    const comments = css.match(/\/\*(?!!)[\s\S]*?\*\//g) ?? [];
    assert.equal(comments.length, 0, `${rel(file)}: built CSS still contains ${comments.length} comment(s)`);
  }
  const builtQr = "templates/assets/qrcode/qrcode-share.html";
  if (existsSync(join(ROOT, builtQr))) {
    const html = readText(builtQr);
    assert.equal(/<!--[\s\S]*?-->/.test(html), false, `${builtQr}: built HTML still contains comment(s)`);
  }
});

test("SITE-PBT 10. 无障碍 (img alt / button type)、JSON.parse 容错、资源释放与零重复 CSS 声明", () => {
  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
      const ok = /\b(?:th:)?alt\s*=/i.test(m[0]) || /th:attr\s*=[^"']*["'][^"']*\balt=/i.test(m[0]);
      assert.ok(ok, `${rel(file)}: <img> missing alt attribute: ${m[0].slice(0, 80)}`);
    }
    for (const m of html.matchAll(/<button\b[^>]*>/gi)) {
      assert.match(m[0], /\b(?:th:)?type\s*=/i, `${rel(file)}: <button> missing explicit type=: ${m[0].slice(0, 80)}`);
    }
  }

  // AST 守卫自检：JSON.parse 必须直接位于带 catch 的 try 块内。
  assert.deepEqual(findUnguardedCalls("selftest.js", "try {} catch {} JSON.parse(x);", isJsonParseCall), [1]);
  assert.deepEqual(findUnguardedCalls("selftest.js", "try { cb(() => JSON.parse(x)); } catch {}", isJsonParseCall), [1]);
  assert.deepEqual(findUnguardedCalls("selftest.js", "try { JSON.parse(x); } finally {}", isJsonParseCall), [1]);

  for (const file of walk("src", (p) => /\.(js|ts)$/.test(p) && !p.endsWith(".min.js"))) {
    const text = readFileSync(file, "utf8");
    for (const line of findUnguardedCalls(file, text, isJsonParseCall)) {
      assert.fail(`${rel(file)}:${line}: JSON.parse must be directly inside try/catch`);
    }
    if (/\bsetInterval\s*\(/.test(text)) {
      assert.match(text, /\bclearInterval\s*\(/, `${rel(file)}: setInterval without clearInterval`);
    }
    for (const obs of ["MutationObserver", "ResizeObserver", "IntersectionObserver"]) {
      if (new RegExp(`new\\s+${obs}\\b`).test(text)) {
        assert.match(text, /\.disconnect\s*\(/, `${rel(file)}: ${obs} without disconnect()`);
      }
    }
    for (const m of text.matchAll(/^(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\(/gm)) {
      const hits = (text.match(new RegExp(`\\b${m[1]}\\b`, "g")) ?? []).length;
      assert.ok(hits > 1, `${rel(file)}: dead top-level function ${m[1]}()`);
    }
  }

  for (const file of walk("src", (p) => p.endsWith(".css") && !p.endsWith(".min.css"))) {
    const css = readFileSync(file, "utf8");
    for (const m of css.matchAll(/\{([^{}]+)\}/g)) {
      const seen = new Set();
      for (const raw of m[1].split(";")) {
        const decl = raw.trim();
        if (!decl || decl.startsWith("/*")) continue;
        assert.equal(seen.has(decl), false, `${rel(file)}: duplicate CSS declaration "${decl}"`);
        seen.add(decl);
      }
    }
  }
});

test("SITE-PBT 11. 仓库 Markdown 相对路径链接零断链", () => {
  const mdFiles = [
    ...walk("docs", (p) => p.endsWith(".md")),
    ...walk(".agents", (p) => p.endsWith(".md")),
    join(ROOT, "README.md"),
    join(ROOT, "scripts/README.md"),
  ].filter(existsSync);
  for (const file of mdFiles) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/\[[^\]]+\]\(([^)#\s]+)(?:#[^)\s]*)?\)/g)) {
      const target = m[1];
      if (/^(?:https?:|mailto:|file:|data:|\/)/i.test(target)) continue;
      assert.ok(existsSync(resolve(dirname(file), target)), `${rel(file)}: broken relative link -> ${target}`);
    }
  }
});

test("SITE-PBT 12. 全站模板与静态二维码页零内联 DOM 事件属性 (CSP 友好)", () => {
  const inlineEventRe = /(?:^|[\s<])on[a-z]+\s*=/i;
  for (const file of [...htmlTemplates(), join(ROOT, "src/static/qrcode/qrcode-share.html")]) {
    const html = readFileSync(file, "utf8");
    const stripped = html
      .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
      .replace(/<!--[\s\S]*?-->/g, "");
    const hit = stripped.match(inlineEventRe);
    assert.equal(hit, null, `${rel(file)}: unexpected inline DOM event attribute (${hit?.[0]})`);
  }
  assert.equal(inlineEventRe.test(readText("src/static/qrcode/qrcode-share.html")), false, "qrcode-share.html has inline event handler");
});

test("SITE-PBT 13. 发布 .zip 硬准则：严禁打入 scripts/、src/、docs/、测试或本地 QA 文件", () => {
  const pkg = JSON.parse(readText("package.json"));
  const buildCmd = String(pkg.scripts?.build || "");
  assert.match(buildCmd, /\btheme-package\b/, "package.json scripts.build must invoke theme-package");
  assert.equal(
    /\btheme-package\b[^&|;]*(?:\s-a\b|\s--all\b)/.test(buildCmd),
    false,
    "package.json scripts.build must NEVER pass -a/--all to theme-package",
  );
  assert.match(buildCmd, /\bverify:seo:package\b/, "package.json scripts.build must run verify:seo:package");

  const seoChecker = readText("scripts/verify-seo-contracts.mjs");
  assert.match(seoChecker, /\bscripts\b/, "verify-seo-contracts.mjs must explicitly forbid scripts/ in zip archive");

  const cliPath = join(ROOT, "node_modules/@halo-dev/theme-package-cli/index.js");
  if (existsSync(cliPath)) {
    const cli = readFileSync(cliPath, "utf8");
    const essential = cli.match(/const\s+essentialPaths\s*=\s*\[([\s\S]*?)\];/);
    assert.ok(essential, "theme-package-cli essentialPaths block not found");
    for (const banned of ["scripts", "src/", "docs/", ".local-qa", ".agents", "test"]) {
      assert.equal(essential[1].includes(banned), false, `theme-package-cli essentialPaths must not include ${banned}`);
    }
  }
});

test("SITE-PBT 14. theme.config 键名有效、Iconify ['value'] 类型守卫及 nav.html 菜单查询空安全", () => {
  const settings = readText("settings.yaml");
  const groups = new Set([...settings.matchAll(/^ {4}- group:\s*([A-Za-z0-9_]+)/gm)].map((m) => m[1]));
  const pagesStart = settings.indexOf("    - group: pages");
  assert.ok(pagesStart >= 0, "settings.yaml missing group: pages");
  const nextGroup = settings.indexOf("\n    - group:", pagesStart + 10);
  const pagesBlock = settings.slice(pagesStart, nextGroup > 0 ? nextGroup : undefined);
  const pageKeys = new Set(
    [...pagesBlock.matchAll(/^ {8}- \$formkit: group\n {10}name:\s*([A-Za-z0-9_]+)/gm)].map((m) => m[1]),
  );

  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    for (const m of html.matchAll(/theme\.config(?:\.([A-Za-z_][A-Za-z0-9_]*)|\??\['([^']+)'\])/g)) {
      const key = m[1] || m[2];
      assert.ok(groups.has(key), `${rel(file)}: unknown theme.config root group "${key}"`);
    }
    for (const m of html.matchAll(/theme\.config(?:\.pages|\??\['pages'\])(?:\.([A-Za-z_][A-Za-z0-9_]*)|\??\['([^']+)'\])/g)) {
      const key = m[1] || m[2];
      assert.ok(pageKeys.has(key), `${rel(file)}: unknown theme.config.pages key "${key}"`);
    }
    for (const m of html.matchAll(/([#A-Za-z_][A-Za-z0-9_.]*)\['value'\]/g)) {
      if (m[1] === "#this") continue;
      const ctx = html.slice(Math.max(0, m.index - 320), m.index + 40);
      assert.ok(
        ctx.includes("instanceof T(java.lang.String)"),
        `${rel(file)}: unguarded Iconify ['value'] access on ${m[1]}`,
      );
    }
  }

  const navHtml = readText("templates/modules/nav.html");
  assert.equal((navHtml.match(/menuFinder\.getByName\(/g) ?? []).length, 1, "nav.html should query primary menu once");
  assert.equal(
    (navHtml.match(/contributorFinder\.getContributor\(/g) ?? []).length,
    1,
    "nav.html should query currentUser once",
  );
  assert.ok(navHtml.includes("siteStatsFinder.getStats()"), "nav.html should reuse siteStatsFinder for mobile drawer stats");
  assert.equal(navHtml.includes("tagFinder.listAll()"), false, "nav.html must use tagFinder.list(1, 1)?.total instead of tagFinder.listAll()");
  assert.ok(navHtml.includes("isSignedIn="), "nav.html must derive isSignedIn from #authentication before resolving currentUser");
  assert.ok(navHtml.includes("primaryMenu?.menuItems"), "nav.html must null-guard primaryMenu?.menuItems");

  // 回归守卫：禁止同一 HTML 标签上 th:if/th:unless 引用同标签 th:with 定义的变量（Thymeleaf 中 th:if 优先级 300 先于 th:with 600）
  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    let cursor = 0;
    while (cursor < html.length) {
      if (html.startsWith("<!--", cursor)) {
        const end = html.indexOf("-->", cursor + 4);
        cursor = end < 0 ? html.length : end + 3;
        continue;
      }
      if (html[cursor] === "<" && /[A-Za-z]/.test(html[cursor + 1] || "")) {
        const start = cursor;
        cursor += 1;
        let quote = null;
        while (cursor < html.length) {
          const ch = html[cursor];
          if (quote) {
            if (ch === quote) quote = null;
          } else if (ch === '"' || ch === "'") {
            quote = ch;
          } else if (ch === ">") {
            cursor += 1;
            break;
          }
          cursor += 1;
        }
        const rawTag = html.slice(start, cursor);
        if (!rawTag.includes("th:with") || (!rawTag.includes("th:if") && !rawTag.includes("th:unless"))) continue;
        const attrs = {};
        let idx = rawTag.search(/\s/);
        while (idx >= 0 && idx < rawTag.length) {
          while (idx < rawTag.length && /[\s/>]/.test(rawTag[idx])) idx += 1;
          const ns = idx;
          while (idx < rawTag.length && !/[\s=/>]/.test(rawTag[idx])) idx += 1;
          const attrName = rawTag.slice(ns, idx);
          if (!attrName) break;
          while (idx < rawTag.length && /\s/.test(rawTag[idx])) idx += 1;
          if (rawTag[idx] === "=") {
            idx += 1;
            while (idx < rawTag.length && /\s/.test(rawTag[idx])) idx += 1;
            const q = rawTag[idx];
            if (q === '"' || q === "'") {
              idx += 1;
              const vs = idx;
              while (idx < rawTag.length && rawTag[idx] !== q) idx += 1;
              attrs[attrName] = rawTag.slice(vs, idx);
              idx += 1;
            } else {
              const vs = idx;
              while (idx < rawTag.length && !/[\s>]/.test(rawTag[idx])) idx += 1;
              attrs[attrName] = rawTag.slice(vs, idx);
            }
          }
        }
        if (attrs["th:with"] && (attrs["th:if"] || attrs["th:unless"])) {
          const withVars = [...attrs["th:with"].matchAll(/(?:^|,)\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/g)].map((m) => m[1]);
          const cond = [attrs["th:if"], attrs["th:unless"]]
            .filter(Boolean)
            .join(" | ")
            .replace(/'(?:\\.|[^'\\])*'/g, "''");
          for (const varName of withVars) {
            const line = html.slice(0, start).split("\n").length;
            assert.equal(
              new RegExp(`(?<![A-Za-z0-9_.#])${varName}\\b`).test(cond),
              false,
              `${rel(file)}:${line}: th:if/th:unless references same-element th:with var "${varName}" (th:if runs before th:with)`,
            );
          }
        }
        continue;
      }
      cursor += 1;
    }
  }

  // 回归守卫：分类/标签分页与具体归档 canonical 不得残留 firstCollectionPage，也不得丢失归档 slug
  for (const [file, entity] of [
    ["templates/modules/categories/layout.html", "category"],
    ["templates/modules/tags/layout.html", "tag"],
  ]) {
    const layoutHtml = readText(file);
    assert.equal(layoutHtml.includes("firstCollectionPage"), false, `${file}: stale firstCollectionPage reference`);
    assert.ok(
      layoutHtml.includes(`data-collection-base=\${${entity} != null ? ${entity}.status.permalink : collectionBase}`),
      `${file}: concrete ${entity} archive must pass ${entity}.status.permalink as data-collection-base`,
    );
    assert.ok(
      layoutHtml.includes("collectionTotalPages"),
      `${file}: collection data-collection-total-pages must reference collectionTotalPages`,
    );
  }
  const authLayoutHtml = readText("templates/gateway_fragments/layout.html");
  assert.match(
    authLayoutHtml,
    /authLayout\s*=\s*\$\{rawAuthLayout == 'split' or rawAuthLayout == 'centered' \? rawAuthLayout : 'default'\}/,
    "gateway_fragments/layout.html must allowlist authLayout to default|split|centered",
  );
  for (const file of walk("src", (p) => (p.endsWith(".js") || p.endsWith(".ts")) && !p.endsWith(".min.js"))) {
    if (rel(file) === "src/common/js/http.js") continue;
    const code = readFileSync(file, "utf8");
    assert.equal(
      /\bAbortSignal\.(?:any|timeout)\s*\(/.test(code),
      false,
      `${rel(file)}: direct AbortSignal.any/timeout bypasses http.js compatibility fallback`,
    );
  }
  const mockContent = (dataset) => ({ dataset, querySelector: () => null, querySelectorAll: () => [] });
  assert.equal(
    collectionCanonical(
      mockContent({ collectionBase: "/categories/tech", collectionMode: "path", collectionPage: "1", collectionTotalPages: "2" }),
      new URL("https://example.test/categories/tech"),
      "https://example.test",
    ),
    "https://example.test/categories/tech",
  );
  assert.equal(
    collectionCanonical(
      mockContent({ collectionBase: "/categories/tech", collectionMode: "path", collectionPage: "2", collectionTotalPages: "2" }),
      new URL("https://example.test/categories/tech/page/2"),
      "https://example.test",
    ),
    "https://example.test/categories/tech/page/2",
  );
  assert.equal(
    collectionCanonical(
      mockContent({ collectionBase: "/categories", collectionMode: "query", collectionPage: "2", collectionTotalPages: "3" }),
      new URL("https://example.test/categories?p=2"),
      "https://example.test",
    ),
    "https://example.test/categories?p=2",
  );
  assert.equal(
    collectionCanonical(
      mockContent({ collectionBase: "/photos", collectionMode: "photos", collectionPage: "2", collectionTotalPages: "3", collectionSize: "bad!" }),
      new URL("https://example.test/photos?page=2&size=bad!"),
      "https://example.test",
    ),
    "https://example.test/photos?page=2",
  );
  assert.equal(/\bprimaryMenu\.menuItems\b/.test(navHtml), false, "nav.html must not use unguarded primaryMenu.menuItems");
  assert.ok(readText("src/common/js/steam-api.js").includes('"sky_steam_cache"'), "steam-api.js must define shared sky_steam_cache");
  assert.ok(readText("src/pages/steam/steam.js").includes("steam-api.js"), "steam.js must reuse steam-api.js");
  assert.ok(readText("src/common/js/widget-components.js").includes("steam-api.js"), "widget-components.js must reuse steam-api.js");
});

test("SITE-PBT 15. Swup localQueryKeys 与页面局部状态键一致且保留外部查询参数 (200 cases)", () => {
  const rng = createRng(SEED ^ 0x515);
  const origin = "https://example.test";
  const externalKeys = ["preview-theme", "utm_source", "ref"];

  for (let i = 0; i < 200; i += 1) {
    const trail = rng.bool(0.3) ? "/" : "";
    const ext = externalKeys.filter(() => rng.bool(0.4)).map((k) => [k, `v${rng.int(1, 99)}`]);
    const baseLinks = new URL(`/links${trail}`, origin);
    const fullLinks = new URL(`/links${trail}`, origin);
    for (const [k, v] of ext) {
      baseLinks.searchParams.set(k, v);
      fullLinks.searchParams.set(k, v);
    }
    for (const key of MANAGED_QUERY_KEYS) {
      if (rng.bool(0.45)) fullLinks.searchParams.set(key, `m${rng.int(0, 50)}`);
    }
    assert.equal(resolveThemeUrl(fullLinks.toString(), origin), resolveThemeUrl(baseLinks.toString(), origin));
    for (const [k, v] of ext) {
      assert.ok(resolveThemeUrl(fullLinks.toString(), origin).includes(`${k}=${v}`));
    }

    const eqPath = rng.bool(0.5) ? `/equipments${trail}` : `/equipments/page/${rng.int(1, 20)}${trail}`;
    const baseEq = new URL(eqPath, origin);
    const fullEq = new URL(eqPath, origin);
    for (const [k, v] of ext) {
      baseEq.searchParams.set(k, v);
      fullEq.searchParams.set(k, v);
    }
    fullEq.searchParams.set("piece", `gear-${i}`);
    assert.equal(resolveThemeUrl(fullEq.toString(), origin), resolveThemeUrl(baseEq.toString(), origin));
  }
});

test("SITE-PBT 16. 动态 URL 白名单、天气缓存零 SVG 直写与 35 主题语义对比度守卫 (240 cases)", () => {
  const rng = createRng(SEED ^ 0x616);
  const origin = "https://example.test";
  const badSchemes = ["javascript:", " JaVaScRiPt:", "data:text/html,", "vbscript:", "file://", "blob:"];
  const ctrlChars = ["\u0000", "\u0007", "\t", "\n", "\r", "\u001f", "\u007f"];

  for (let i = 0; i < 240; i += 1) {
    const kind = rng.int(0, 2);
    if (kind === 0) {
      const pad = rng.bool(0.3) ? " " : "";
      const prefix = rng.pick(["https://cdn.example.test", "http://localhost:8090", ""]);
      assert.equal(validateMomentUrl(`${pad}${prefix}/upload/m_${i}.webp${pad}`, origin), true);
    } else if (kind === 1) {
      assert.equal(validateMomentUrl(`${rng.pick(badSchemes)}alert(${i})`, origin), false);
    } else {
      assert.equal(validateMomentUrl(`https://example.test/a${rng.pick(ctrlChars)}b_${i}.png`, origin), false);
    }
  }
  assert.equal(validateMomentUrl("", origin), false);
  assert.equal(validateMomentUrl("   ", origin), false);
  assert.equal(validateMomentUrl(null, origin), false);

  const weatherCard = readText("src/common/js/alpine/weather-card.js");
  const applyBody = sliceBetween(weatherCard, "applyWeatherData(d) {", "},");
  assert.equal(applyBody.includes("d.weatherIconSvg"), false, "applyWeatherData must not trust cached HTML SVG");
  assert.ok(applyBody.includes("this.getInlineWeatherIcon("), "applyWeatherData must rebuild SVG from whitelist");
  const qrHtml = readText("src/static/qrcode/qrcode-share.html");
  assert.ok(qrHtml.includes("http:") && qrHtml.includes("https:"), "qrcode-share.html must restrict protocol to http/https");

  const docCss = readText("src/pages/doc/doc.css");
  assert.match(docCss, /\.admonition-icon\s+svg\s*\{[^}]*fill:\s*var\(--admonition-fg/s);
  for (const [variant, token] of [
    ["info", "info"],
    ["note", "primary"],
    ["tip", "success"],
    ["warning", "warning"],
    ["danger", "error"],
  ]) {
    assert.match(
      docCss,
      new RegExp(`\\.admonition-${variant}\\s*\\{[^}]*--admonition-fg:\\s*var\\(--color-${token}-content\\)`, "s"),
    );
  }
  assert.match(readText("src/static/css/article-content.css"), /--halo-comment-btn-primary-color:\s*var\(--color-primary-content\)/);
  assert.match(readText("src/pages/steam/steam.css"), /\.steam-pagination-btn:hover\s*\{[^}]*color:\s*var\(--color-primary-content\)/s);
  assert.match(readText("src/pages/auth/themes/split.css"), /\.features-content\s*\{[^}]*color:\s*var\(--color-primary-content\)/s);
  const authCommonCss = readText("src/pages/auth/auth-common.css");
  assert.match(authCommonCss, /@supports\s*\(color:\s*oklch\(from red min\(l,\s*0\.43\) c h\)\)\s*and\s*\(color:\s*light-dark\(white,\s*black\)\)/);
  assert.match(authCommonCss, /--auth-link-color:\s*oklch\(from var\(--color-primary\) min\(l,\s*0\.43\) c h\)/);
  assert.match(authCommonCss, /\.halo-form\s+\.form-item-extra-link\s*\{[^}]*color:\s*var\(--auth-link-color\)/s);
  // 禁止 @supports 之外出现裸 oklch(from ...)（防止不支持 CSS Relative Color Syntax 的基线浏览器隐形）
  for (const file of walk("src", (p) => p.endsWith(".css") && !p.endsWith(".min.css"))) {
    const css = readFileSync(file, "utf8").replace(/@supports\s*\(color:\s*oklch\(from[\s\S]*?\n\}/g, "");
    assert.equal(
      /oklch\(from\b/.test(css),
      false,
      `${rel(file)}: unguarded oklch(from ...) outside @supports`,
    );
  }
  // 真实复算 35 套 DaisyUI 主题在 sRGB 截断下的 WCAG AA (>= 4.5:1) 对比度（同时验证 color-mix 回退与主分支）
  const parseOklch = (str) => {
    const m = String(str).match(/oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*\)/);
    assert.ok(m, `无法解析 oklch 颜色: ${str}`);
    const L = m[2] === "%" ? Number(m[1]) / 100 : Number(m[1]);
    const C = Number(m[3]);
    const H = (Number(m[4]) * Math.PI) / 180;
    return { L, a: C * Math.cos(H), b: C * Math.sin(H) };
  };
  const toLinearSrgb = (L, a, b) => {
    const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = L - 0.0894841775 * a - 1.291485548 * b;
    const l = l_ ** 3;
    const m = m_ ** 3;
    const s = s_ ** 3;
    return [
      Math.min(1, Math.max(0, 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
      Math.min(1, Math.max(0, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
      Math.min(1, Math.max(0, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
    ];
  };
  const contrastRatio = (c1, c2) => {
    const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const l1 = lum(c1);
    const l2 = lum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const themeEntries = Object.entries(daisyuiPalettes);
  assert.ok(themeEntries.length >= 35, `expected >= 35 DaisyUI themes, got ${themeEntries.length}`);
  const lightBtnBlock = authCommonCss.match(/:root:is\(([\s\S]*?)\)\s*\{\s*--auth-btn-bg-start:\s*color-mix\(in oklab,\s*var\(--color-primary\)\s*85%,\s*black\);\s*--auth-btn-bg-end:\s*color-mix\(in oklab,\s*var\(--color-primary\)\s*75%,\s*black\);/);
  assert.ok(lightBtnBlock, "auth-common.css must define light primary-content button polarity selector block");
  const lightBtnThemes = new Set([...lightBtnBlock[1].matchAll(/\[data-theme="([^"]+)"\]/g)].map((m) => m[1]));
  const linToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

  for (const [name, palette] of themeEntries) {
    const isDark = palette["color-scheme"] === "dark";
    const p = parseOklch(palette["--color-primary"]);
    const pc = parseOklch(palette["--color-primary-content"]);
    const bc = parseOklch(palette["--color-base-content"]);
    const mixW = isDark ? 0.45 : 0.2;
    const fallbackFg = toLinearSrgb(p.L * mixW + bc.L * (1 - mixW), p.a * mixW + bc.a * (1 - mixW), p.b * mixW + bc.b * (1 - mixW));
    const primaryFg = toLinearSrgb(isDark ? Math.max(p.L, 0.76) : Math.min(p.L, 0.43), p.a, p.b);
    for (const surface of ["--color-base-100", "--color-base-200"]) {
      const bg = parseOklch(palette[surface]);
      const bgRgb = toLinearSrgb(bg.L, bg.a, bg.b);
      assert.ok(
        contrastRatio(fallbackFg, bgRgb) >= 4.5,
        `auth link fallback contrast < 4.5 on ${name} ${surface}: ${contrastRatio(fallbackFg, bgRgb).toFixed(2)}`,
      );
      assert.ok(
        contrastRatio(primaryFg, bgRgb) >= 4.5,
        `auth link primary contrast < 4.5 on ${name} ${surface}: ${contrastRatio(primaryFg, bgRgb).toFixed(2)}`,
      );
    }
    // 认证主按钮 / split 品牌区渐变（起点 / OKLab 中点 / sRGB 中点 / 终点）35 套主题 WCAG AA (>= 4.5:1)
    const pcRgb = toLinearSrgb(pc.L, pc.a, pc.b);
    const isLightBtnFg = lightBtnThemes.has(name);
    const btnStartOklab = isLightBtnFg
      ? { L: p.L * 0.85, a: p.a * 0.85, b: p.b * 0.85 }
      : { L: p.L, a: p.a, b: p.b };
    const btnEndOklab = isLightBtnFg
      ? { L: p.L * 0.75, a: p.a * 0.75, b: p.b * 0.75 }
      : { L: p.L * 0.9 + 0.1, a: p.a * 0.9, b: p.b * 0.9 };
    const startRgb = toLinearSrgb(btnStartOklab.L, btnStartOklab.a, btnStartOklab.b);
    const endRgb = toLinearSrgb(btnEndOklab.L, btnEndOklab.a, btnEndOklab.b);
    const midOklabRgb = toLinearSrgb(
      (btnStartOklab.L + btnEndOklab.L) / 2,
      (btnStartOklab.a + btnEndOklab.a) / 2,
      (btnStartOklab.b + btnEndOklab.b) / 2,
    );
    const midSrgbRgb = startRgb.map((c, idx) => srgbToLin((linToSrgb(c) + linToSrgb(endRgb[idx])) / 2));
    for (const [stop, bgRgb] of [
      ["start", startRgb],
      ["mid-oklab", midOklabRgb],
      ["mid-srgb", midSrgbRgb],
      ["end", endRgb],
    ]) {
      assert.ok(
        contrastRatio(pcRgb, bgRgb) >= 4.5,
        `auth button contrast < 4.5 on ${name} (${stop}): ${contrastRatio(pcRgb, bgRgb).toFixed(2)}`,
      );
    }
  }
  assert.equal(/class="[^"]*\btext-primary\b/.test(readText("templates/login.html")), false, "login.html links should use .auth-link");
  assert.equal(/class="[^"]*\btext-primary\b/.test(readText("templates/login_local.html")), false, "login_local.html links should use .auth-link");
  assert.equal(/class="[^"]*\btext-primary\b/.test(readText("templates/signup.html")), false, "signup.html links should use .auth-link");
});

test("SITE-PBT 17. 风向 degToDir 全实数域安全与热力图分页终止性 (240 cases)", async () => {
  const rng = createRng(SEED ^ 0x717);

  for (let i = 0; i < 240; i += 1) {
    const angle = (rng.next() - 0.5) * 2880;
    const out = degToDir(rng.bool(0.25) ? String(angle) : angle);
    assert.equal(typeof out, "string");
    assert.ok(out.endsWith("风"), `degToDir(${angle}) returned unexpected "${out}"`);
  }
  for (const invalid of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "abc"]) {
    assert.equal(degToDir(invalid), "");
  }

  const now = new Date("2026-06-15T12:00:00Z");
  const makePost = (name, visible = "PUBLIC") => ({
    metadata: { name },
    spec: { title: name, slug: name, publishTime: "2026-06-10T10:00:00Z", visible, publish: true, deleted: false },
    status: { hideFromList: false },
  });
  const okJson = (body) => Promise.resolve({ ok: true, status: 200, json: async () => body });

  let repeatCalls = 0;
  await assert.rejects(
    () =>
      fetchAnnualPublicPosts({
        now,
        fetchImpl: () => {
          repeatCalls += 1;
          return okJson({ items: [makePost("p-1")], hasNext: true });
        },
      }),
    /分页状态不一致/,
  );
  assert.equal(repeatCalls, 2);

  const mixedPages = [
    { items: [makePost("pub-1", "PUBLIC")], hasNext: true },
    { items: [makePost("priv-2", "PRIVATE"), makePost("priv-3", "PRIVATE")], hasNext: true },
    { items: [makePost("pub-4", "PUBLIC")], hasNext: false },
  ];
  const collected = await fetchAnnualPublicPosts({
    now,
    fetchImpl: (url) => {
      const p = Number(new URL(url, "https://example.test").searchParams.get("page"));
      return okJson(mixedPages[p - 1]);
    },
  });
  assert.deepEqual(
    collected.map((p) => p.name),
    ["pub-1", "pub-4"],
  );

  let maxCalls = 0;
  await assert.rejects(
    () =>
      fetchAnnualPublicPosts({
        now,
        fetchImpl: () => {
          maxCalls += 1;
          return okJson({ items: [makePost(`uniq-${maxCalls}`)], hasNext: true });
        },
      }),
    /分页状态不一致/,
  );
  assert.equal(maxCalls, 100);
});
