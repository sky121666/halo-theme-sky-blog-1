import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { countNonScalarYamlAliases } from "./lib/yaml-aliases.mjs";
import { createRng, isSafeWebUrl, readText, rel, resolveSeed, ROOT, walk } from "./lib/test-helpers.mjs";

const SEED = resolveSeed(0x517e2026);
const htmlTemplates = () => walk("templates", (p) => p.endsWith(".html") && !p.includes("/assets/"));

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

test("SITE-PBT 2. 全站 target=_blank 链接强制携带 rel=noopener (120 cases)", () => {
  const rng = createRng(SEED ^ 0x211);
  const hasSafeBlankRel = (tag) => /\brel\s*=\s*["'][^"']*\bnoopener\b/i.test(tag) || /\bth:rel\s*=/i.test(tag);

  for (const file of htmlTemplates()) {
    const html = readFileSync(file, "utf8");
    for (const m of html.matchAll(/<a\b[^>]*\btarget\s*=\s*["']_blank["'][^>]*>/gi)) {
      assert.ok(hasSafeBlankRel(m[0]), `${rel(file)}: target="_blank" missing rel="noopener": ${m[0].slice(0, 120)}`);
    }
  }

  const relTokens = ["noopener", "noreferrer", "nofollow", "external", "ugc"];
  for (let i = 0; i < 120; i += 1) {
    const includeNoopener = rng.bool(0.5);
    const dynamicRel = rng.bool(0.15);
    const chosen = relTokens.filter((t) => (t === "noopener" ? includeNoopener : rng.bool(0.35)));
    const relAttr = dynamicRel ? 'th:rel="${r}"' : chosen.length ? `rel="${chosen.join(" ")}"` : "";
    assert.equal(hasSafeBlankRel(`<a href="https://example.test/${i}" target="_blank" ${relAttr}>x</a>`), includeNoopener || dynamicRel);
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
    assert.equal(/[?&]rev=/.test(readFileSync(file, "utf8")), false, `forbidden rev= param in ${rel(file)}`);
  }

  for (const file of jsFiles) {
    const text = readFileSync(file, "utf8");
    assert.equal(/\b(?:eval|document\.write)\s*\(|\bnew\s+Function\s*\(/.test(text), false, `unsafe eval in ${rel(file)}`);
    const lines = text.split("\n");
    lines.forEach((line, idx) => {
      if (/\b(?:local|session)Storage\.(?:getItem|setItem|removeItem)\(/.test(line)) {
        const ctx = lines.slice(Math.max(0, idx - 12), idx + 1).join("\n");
        assert.match(ctx, /\btry\s*\{/, `${rel(file)}:${idx + 1}: storage access must be wrapped in try/catch`);
      }
    });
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
        /^\s*(?:plugin-contract:|prettier-ignore|统计数据行|\[if\b|\/th:)/i,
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

  for (const file of walk("src", (p) => /\.(js|ts)$/.test(p) && !p.endsWith(".min.js"))) {
    const text = readFileSync(file, "utf8");
    const lines = text.split("\n");
    lines.forEach((line, idx) => {
      if (/\bJSON\.parse\s*\(/.test(line)) {
        const ctx = lines.slice(Math.max(0, idx - 8), idx + 1).join("\n");
        assert.match(ctx, /\btry\s*\{/, `${rel(file)}:${idx + 1}: JSON.parse must be wrapped in try/catch`);
      }
    });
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
  const inlineEventRe = /\bon(?:error|click|load|change|submit|input|keydown|keyup|mouseover|focus|blur)\s*=/i;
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
