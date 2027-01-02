/* global document, window */
import assert from "node:assert/strict";
import { browserSuite, content, follow } from "./theme.mjs";

const back = content('<a href="/">返回</a>');

browserSuite((check) => {
  check("长文非首屏图片首次打开与 Swup 切页均按需懒加载，且灯箱可完整预览全部图片", async (page, open) => {
    const requested = [];
    const svgBody = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240"><rect width="400" height="240" fill="#888"/></svg>';
    const galleryScript = `<script>document.addEventListener("DOMContentLoaded",function(){const galleries=document.querySelectorAll(\`#article-content\`);galleries.forEach(function(node){lightGallery(node,{selector:'img'});});});</script>`;
    await page.addInitScript(() => {
      window.lightGallery = () => {};
    });
    const makeImages = (prefix, ssrLazy) => Array.from({ length: 8 }, (_, idx) => {
      const attrs = ssrLazy && idx >= 1 ? ' loading="lazy" decoding="async"' : "";
      return `<p style="min-height:900px">段落 ${idx + 1}</p><img src="/img/${prefix}-${idx + 1}.svg" alt="${prefix}-${idx + 1}" width="400" height="240"${attrs}>`;
    }).join("");
    const routes = {
      "/": content(`${galleryScript}<article id="article-content">${makeImages("a", true)}<a id="go-next" href="/article-2">下一篇</a></article>`),
      "/article-2": content(`${galleryScript}<article id="article-content">${makeImages("b", false)}</article>`),
    };
    for (const prefix of ["a", "b"]) {
      for (let i = 1; i <= 8; i++) {
        routes[`/img/${prefix}-${i}.svg`] = (route) => {
          requested.push(`${prefix}-${i}`);
          return route.fulfill({ contentType: "image/svg+xml", body: svgBody });
        };
      }
    }
    await open(routes);
    await page.waitForSelector('#article-content img[src="/img/a-1.svg"]');
    await page.waitForTimeout(250);
    const attrsA = await page.locator("#article-content img").evaluateAll((imgs) =>
      imgs.map((img) => [img.getAttribute("loading"), img.getAttribute("decoding")]),
    );
    assert.equal(attrsA[0][0], null);
    for (let i = 1; i < attrsA.length; i++) {
      assert.deepEqual(attrsA[i], ["lazy", "async"]);
    }
    assert.ok(requested.includes("a-1"), "首张图片应立即请求");
    assert.ok(!requested.includes("a-8"), "首屏外尾部图片在滚动前不应提前请求");

    // 验证灯箱接管全部 8 张图片（包含未滚动加载的懒加载图片）
    await page.locator('#article-content img[src="/img/a-1.svg"]').click();
    await page.waitForSelector("#glightbox-body");
    assert.equal(await page.locator("#glightbox-body .gslide").count(), 8);
    await page.locator("#glightbox-body .gnext").click();
    await page.locator("#glightbox-body .gclose").click();
    await page.waitForSelector("#glightbox-body", { state: "detached" });

    // 滚动到底部后尾部图片应按需请求并变为 ready
    await page.locator('#article-content img[src="/img/a-8.svg"]').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('#article-content img[src="/img/a-8.svg"]')?.dataset.skyImg === "ready");
    assert.ok(requested.includes("a-8"), "滚动到视口后尾部图片应按需请求");

    // Swup 无刷新切页到未携带 SSR loading="lazy" 的长文，验证 prepare 阶段预注入
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await follow(page, "#go-next");
    await page.waitForTimeout(250);
    const attrsB = await page.locator("#article-content img").evaluateAll((imgs) =>
      imgs.map((img) => [img.getAttribute("loading"), img.getAttribute("decoding")]),
    );
    assert.equal(attrsB[0][0], null);
    for (let i = 1; i < attrsB.length; i++) {
      assert.deepEqual(attrsB[i], ["lazy", "async"]);
    }
    assert.ok(requested.includes("b-1"), "切页首张图片应立即请求");
    assert.ok(!requested.includes("b-8"), "切页后离屏尾部图片在滚动前不应提前请求");
    await page.locator('#article-content img[src="/img/b-1.svg"]').click();
    await page.waitForSelector("#glightbox-body");
    assert.equal(await page.locator("#glightbox-body .gslide").count(), 8);
    await page.locator("#glightbox-body .gclose").click();
  });

  check("KaTeX 公式在首屏和 Swup 切页后都由官方资源渲染，并保留 3.1.0+ 预渲染内联间距与 MathML", async (page, open) => {
    const katexScript = `<script src="/plugins/plugin-katex/assets/static/katex.min.js?version=3.1.1"></script>`;
    const katexAsset = `window.katex={render(value,node,options){const span=document.createElement('span');span.className='katex';span.dataset.displayMode=String(options.displayMode);span.textContent=value;node.replaceChildren(span)}};`;
    const prerendered = `<span class="katex-inline" style="margin: 0 0.05em;"><math><mi>x</mi></math></span><div class="katex-block" style="text-align: center; display: block; margin: 1em 0;"><math><mi>y</mi></math></div>`;
    const article = (href) => content(`${katexScript}<article id="article-content">
      ${prerendered}
      <span math-inline>x^2</span><div math-display>y=mx+b</div>
      <span class="math-inline">a^2+b^2=c^2</span><div class="math-display">e^{i\\pi}+1=0</div>
      <a href="${href}">下一页</a>
    </article>`);
    await open({
      "/": article("/next"),
      "/next": article("/"),
      "/plugins/plugin-katex/assets/static/katex.min.js": route => route.fulfill({
        contentType: "text/javascript; charset=utf-8",
        body: katexAsset,
      }),
    });
    const checkPage = async () => {
      await page.waitForSelector("#article-content .katex");
      assert.equal(await page.locator("#article-content .katex").count(), 4);
      assert.deepEqual(await page.locator("#article-content .katex").evaluateAll(nodes => nodes.map(node => node.dataset.displayMode)), ["false", "true", "false", "true"]);
      const mathml = await page.evaluate(() => ({
        inlineStyle: document.querySelector("#article-content .katex-inline")?.getAttribute("style"),
        inlineMath: Boolean(document.querySelector("#article-content .katex-inline math")),
        blockStyle: document.querySelector("#article-content .katex-block")?.getAttribute("style"),
        blockMath: Boolean(document.querySelector("#article-content .katex-block math")),
      }));
      assert.deepEqual(mathml, {
        inlineStyle: "margin: 0 0.05em;",
        inlineMath: true,
        blockStyle: "text-align: center; display: block; margin: 1em 0;",
        blockMath: true,
      });
    };
    await checkPage();
    await follow(page, "a");
    await checkPage();
  });

  check("新版联系表单与限制阅读全局节点在离页时清理", async (page, open) => {
    await open({ "/": content('<a href="/next">离页</a>'), "/next": content("下一页") });
    await page.evaluate(() => {
      for (const tag of [
        "halo-contact-form-floating", "halo-contact-form-popup", "halo-contact-form-trigger",
        "halo-contact-form-single", "halo-contact-form-legacy",
        "content-restrict-answer-modal", "content-restrict-base-modal", "content-restrict-loading",
        "content-restrict-mp-modal", "content-restrict-pay-modal", "content-restrict-toast",
        "content-restrict-toast-container",
      ]) document.body.append(document.createElement(tag));
    });
    await follow(page, "a");
    assert.equal(await page.locator("body > halo-contact-form-floating, body > halo-contact-form-popup, body > halo-contact-form-trigger, body > halo-contact-form-single, body > halo-contact-form-legacy").count(), 0);
    assert.equal(await page.locator("body > content-restrict-answer-modal, body > content-restrict-base-modal, body > content-restrict-loading, body > content-restrict-mp-modal, body > content-restrict-pay-modal, body > content-restrict-toast, body > content-restrict-toast-container").count(), 0);
  });

  check("带 comment-page 参数首次打开长文时评论组件在首屏顶部立即挂载且滚动后不重复挂载", async (page, open) => {
    const commentAssetPath = "/plugins/PluginCommentWidget/assets/static/comment-widget.js";
    const commentModule = `
      if (!customElements.get("comment-widget")) {
        customElements.define("comment-widget", class extends HTMLElement {});
      }
      export function init(selector, config) {
        const host = document.querySelector(selector);
        if (!host) return;
        const mount = () => {
          if (host.childElementCount !== 0) return;
          const widget = document.createElement("comment-widget");
          Object.assign(widget, { group: config.group, kind: config.kind, name: config.name, version: "v1alpha1" });
          host.append(widget);
          observer.disconnect();
        };
        const observer = new IntersectionObserver((entries) => {
          if (entries.some((entry) => entry.isIntersecting)) mount();
        });
        observer.observe(host);
      }
    `;
    const commentSnippet = [
      `<div id="comment-content-halo-run-Post-demo"></div>`,
      `<script type="module" data-pjax>`,
      `import { init } from "${commentAssetPath}?version=3.6.0";`,
      `init("#comment-content-halo-run-Post-demo", { group: "content.halo.run", kind: "Post", name: "demo" });`,
      `</script>`,
    ].join("\n");
    await open(
      {
        "/": content(`<div style="min-height:2400px">正文</div>${commentSnippet}`, "post"),
        [commentAssetPath]: (route) =>
          route.fulfill({ contentType: "text/javascript; charset=utf-8", body: commentModule }),
      },
      "/?comment-page=2",
    );
    await page.waitForSelector("#comment-content-halo-run-Post-demo comment-widget", { state: "attached" });
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    const props = await page.locator("#comment-content-halo-run-Post-demo comment-widget").evaluate((el) => ({
      group: el.group,
      kind: el.kind,
      name: el.name,
      version: el.version,
    }));
    assert.deepEqual(props, { group: "content.halo.run", kind: "Post", name: "demo", version: "v1alpha1" });
    await page.locator("#comment-content-halo-run-Post-demo").scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    assert.equal(await page.locator("#comment-content-halo-run-Post-demo comment-widget").count(), 1);
  });

  check("Text Diagram 1.6.0 文章页防双渲染、无 data-content 快切串行重绘与独立页 Swup 补渲染", async (page, open) => {
    const mermaidPath = "/plugins/text-diagram/assets/static/mermaid.min.js";
    const mermaidMock = `
      (function () {
        let currentTheme = "default";
        let active = 0;
        const stats = (window.__mermaidStats = { maxConcurrent: 0, runs: [] });
        window.mermaid = {
          initialize(opts) {
            currentTheme = opts?.theme || "default";
          },
          async run({ querySelector, nodes } = {}) {
            const targets = Array.from(nodes || document.querySelectorAll(querySelector || "text-diagram[data-type=mermaid]"))
              .filter((node) => !node.getAttribute("data-processed"));
            if (!targets.length) return;
            active += 1;
            stats.maxConcurrent = Math.max(stats.maxConcurrent, active);
            const runRecord = { theme: currentTheme, sources: targets.map((n) => (n.textContent || "").trim()) };
            stats.runs.push(runRecord);
            try {
              for (const node of targets) {
                const source = (node.textContent || "").trim();
                node.setAttribute("data-processed", "true");
                await new Promise((resolve) => setTimeout(resolve, 25));
                const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                svg.setAttribute("data-theme", runRecord.theme);
                svg.setAttribute("data-source", source);
                node.replaceChildren(svg);
              }
            } finally {
              active -= 1;
            }
          },
        };
      })();
    `;
    const pluginSnippet = `<script defer src="${mermaidPath}"></script>
      <script>
        document.addEventListener("DOMContentLoaded", function () {
          const dataTheme = document.documentElement.dataset.theme;
          const darkModel = dataTheme === "dark" || (dataTheme !== "light" && Boolean(document.querySelector("html[class~=dark]")));
          window.mermaid.initialize({ startOnLoad: false, theme: darkModel ? "dark" : "default" });
          void window.mermaid.run({ querySelector: "text-diagram[data-type=mermaid]" });
        });
      </script>`;
    const postDoc = content(
      `<article id="article-content">${pluginSnippet}<text-diagram data-type="mermaid">graph TD; A-->B;</text-diagram><a id="to-page" href="/standalone">独立页</a></article>`,
      "post",
    );
    const pageDoc = content(
      `<article id="article-content">${pluginSnippet}<text-diagram data-type="mermaid">sequenceDiagram; A->>B: ok;</text-diagram></article>`,
      "page",
    );
    await open({
      "/": postDoc,
      "/standalone": pageDoc,
      [mermaidPath]: (route) =>
        route.fulfill({ contentType: "text/javascript; charset=utf-8", body: mermaidMock }),
    });
    await page.waitForSelector('#article-content text-diagram svg[data-theme="default"][data-source="graph TD; A-->B;"]');
    await page.waitForTimeout(150);
    const initialStats = await page.evaluate(() => ({
      runs: window.__mermaidStats.runs.length,
      maxConcurrent: window.__mermaidStats.maxConcurrent,
    }));
    assert.deepEqual(initialStats, { runs: 1, maxConcurrent: 1 });

    // 无 data-content 节点切换到暗色后应通过 WeakMap 恢复源码并重绘。
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-theme", "dark");
      document.documentElement.setAttribute("data-color-scheme", "dark");
      document.documentElement.classList.add("dark", "color-scheme-dark");
    });
    await page.waitForSelector('#article-content text-diagram svg[data-theme="dark"][data-source="graph TD; A-->B;"]');

    // 连续快速切换 light -> dark -> light 应串行执行且最终落在浅色。
    await page.evaluate(async () => {
      const html = document.documentElement;
      const setMode = (dark) => {
        html.setAttribute("data-theme", dark ? "dark" : "light");
        html.setAttribute("data-color-scheme", dark ? "dark" : "light");
        html.classList.toggle("dark", dark);
        html.classList.toggle("color-scheme-dark", dark);
      };
      setMode(false);
      await Promise.resolve();
      setMode(true);
      await Promise.resolve();
      setMode(false);
    });
    await page.waitForSelector('#article-content text-diagram svg[data-theme="default"][data-source="graph TD; A-->B;"]');
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => window.__mermaidStats.maxConcurrent), 1);

    // Swup 软切入独立页后自动补渲染。
    await follow(page, "#to-page");
    await page.waitForSelector('#article-content text-diagram svg[data-theme="default"][data-source="sequenceDiagram; A->>B: ok;"]');
    assert.equal(await page.evaluate(() => window.__mermaidStats.maxConcurrent), 1);
  });

  check("Text Diagram 1.6.0 冷加载 data-theme=light 覆写冲突时等待插件 SVG 后串行补重绘", async (page, open) => {
    const mermaidPath = "/plugins/text-diagram/assets/static/mermaid.min.js";
    const mermaidMock = `
      (function () {
        let currentTheme = "default";
        let active = 0;
        const stats = (window.__mermaidStats = { maxConcurrent: 0, themes: [] });
        window.mermaid = {
          initialize(opts) {
            currentTheme = opts?.theme || "default";
          },
          async run({ querySelector, nodes } = {}) {
            const targets = Array.from(nodes || document.querySelectorAll(querySelector || "text-diagram[data-type=mermaid]"))
              .filter((node) => !node.getAttribute("data-processed"));
            if (!targets.length) return;
            active += 1;
            stats.maxConcurrent = Math.max(stats.maxConcurrent, active);
            const runTheme = currentTheme;
            stats.themes.push(runTheme);
            try {
              for (const node of targets) {
                const source = (node.textContent || "").trim();
                node.setAttribute("data-processed", "true");
                await new Promise((resolve) => setTimeout(resolve, 25));
                const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                svg.setAttribute("data-theme", runTheme);
                svg.setAttribute("data-source", source);
                node.replaceChildren(svg);
              }
            } finally {
              active -= 1;
            }
          },
        };
      })();
    `;
    const html = `<!doctype html><html lang="zh-CN" data-theme="light" data-color-scheme="dark" class="dark color-scheme-dark"><head>
      <meta charset="utf-8"><title>极性冲突</title>
      <link rel="stylesheet" href="/assets/css/main.css">
      <link rel="stylesheet" href="/assets/css/rich-content.css">
      <script type="module" src="/assets/js/main.js"></script>
    </head><body>
      <main id="swup" data-page="post"><article id="article-content">
        <script defer src="${mermaidPath}"></script>
        <script>
          document.addEventListener("DOMContentLoaded", function () {
            const dataTheme = document.documentElement.dataset.theme;
            const darkModel = dataTheme === "dark" || (dataTheme !== "light" && Boolean(document.querySelector("html[class~=dark]")));
            window.mermaid.initialize({ startOnLoad: false, theme: darkModel ? "dark" : "default" });
            void window.mermaid.run({ querySelector: "text-diagram[data-type=mermaid]" });
          });
        </script>
        <text-diagram data-type="mermaid">flowchart LR; X-->Y;</text-diagram>
      </article></main>
      <div id="swup-page-extras"></div>
    </body></html>`;
    await open({
      "/": html,
      [mermaidPath]: (route) =>
        route.fulfill({ contentType: "text/javascript; charset=utf-8", body: mermaidMock }),
    });
    await page.waitForSelector('#article-content text-diagram svg[data-theme="dark"][data-source="flowchart LR; X-->Y;"]');
    const stats = await page.evaluate(() => window.__mermaidStats);
    assert.deepEqual(stats, { maxConcurrent: 1, themes: ["default", "dark"] });
  });

  check("auth-passkey 3.0.0 未分层按钮样式高于 @layer halo-plugins.auth-passkey 且钩子唯一", async (page, open) => {
    const html = `<!doctype html><html lang="zh-CN" data-theme="light" data-color-scheme="light"><head>
      <meta charset="utf-8"><title>登录</title>
      <link rel="stylesheet" href="/assets/css/main.css">
      <link rel="stylesheet" href="/assets/css/auth-common.css">
      <style>
        @layer halo-plugins.auth-passkey {
          form:has(#passkey-error) button[type="submit"] {
            display: block;
            gap: 0.5rem;
            border-radius: 0px;
          }
        }
      </style>
    </head><body>
      <form class="halo-form space-y-5" name="login-form" id="login-form">
        <div id="passkey-error" class="alert alert-error" role="alert" style="display: none"></div>
        <div id="passkey-warn" class="alert" role="alert">您的浏览器不支持通行密钥</div>
        <button type="submit" class="premium-btn">使用通行密钥登录</button>
      </form>
    </body></html>`;
    await open({ "/": html });
    const result = await page.evaluate(() => {
      const btn = document.querySelector('.halo-form button[type="submit"]');
      const warn = document.getElementById("passkey-warn");
      const btnStyle = window.getComputedStyle(btn);
      const warnStyle = window.getComputedStyle(warn);
      return {
        errorCount: document.querySelectorAll("#passkey-error").length,
        warnCount: document.querySelectorAll("#passkey-warn").length,
        display: btnStyle.display,
        alignItems: btnStyle.alignItems,
        justifyContent: btnStyle.justifyContent,
        gap: btnStyle.gap,
        borderRadius: btnStyle.borderRadius,
        hasBgImage: btnStyle.backgroundImage !== "none",
        warnBorderStyle: warnStyle.borderStyle,
      };
    });
    assert.deepEqual(result, {
      errorCount: 1,
      warnCount: 1,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "8px",
      borderRadius: "16px",
      hasBgImage: true,
      warnBorderStyle: "solid",
    });
  });

  check("宽表仅溢出时进 Tab 顺序，离页清理，返回重新挂载", async (page, open) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await open({
      "/": content(`<article id="article-content">
        <button>起点</button>
        <table style="min-width:540px"><tbody><tr><td>宽表</td></tr></tbody></table>
        <div class="tableWrapper" tabindex="-1"><table><tbody><tr><td>原有焦点顺序</td></tr></tbody></table></div>
        <a href="/next">下一页</a>
      </article>`),
      "/next": back,
    });
    const wrap = page.locator(".sky-table-wrap");
    await page.waitForSelector('.sky-table-wrap[tabindex="0"]');
    await page.locator("button").focus();
    await page.keyboard.press("Tab");
    assert(await wrap.evaluate(el => el === document.activeElement));
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => document.querySelector(".sky-table-wrap").scrollLeft > 0);
    await page.keyboard.press("ArrowLeft");
    await page.waitForFunction(() => document.querySelector(".sky-table-wrap").scrollLeft === 0);
    await page.setViewportSize({ width: 960, height: 640 });
    await page.waitForSelector('.sky-table-wrap[tabindex="-1"]');
    assert(await wrap.evaluate(el => el === document.activeElement));
    await page.locator("button").focus();
    assert.equal(await wrap.getAttribute("tabindex"), null);
    assert.equal(await page.locator(".tableWrapper").getAttribute("tabindex"), "-1");
    await page.setViewportSize({ width: 320, height: 640 });
    await page.waitForSelector('.sky-table-wrap[tabindex="0"]');
    const old = await wrap.elementHandle();
    await follow(page, "a");
    assert.deepEqual(await old.evaluate(el => [el.isConnected, el.hasAttribute("tabindex")]), [false, false]);
    await follow(page, "a");
    await page.waitForSelector('.sky-table-wrap[tabindex="0"]');
    assert.equal(await wrap.count(), 1);
  });

  check("状态点离屏暂停、回屏恢复并响应减少动态偏好", async (page, open) => {
    await open({ "/": content('<div data-sky-loop class="motion-safe:animate-pulse">动态</div><div style="height:1800px"></div>') });
    const state = expected => page.waitForFunction(value =>
      (document.querySelector("[data-sky-loop]").getAnimations()[0]?.playState ?? "none") === value, expected);
    await state("running");
    await page.evaluate(() => window.scrollTo({ top: 1000, behavior: "instant" }));
    await state("paused");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await state("running");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await state("none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await state("running");
  });

  check("标签栏收窄后选中项可见，用户主动滑开的标签不被拉回", async (page, open) => {
    await open({ "/": content(`<div data-motion-tabs data-motion-scroll-fade style="display:flex;position:relative;overflow-x:auto">
      <button style="flex:0 0 470px">首项</button>
      <button style="flex:0 0 100px" aria-selected="true">末项</button>
    </div>`) });
    await page.waitForSelector("[data-motion-ready]");
    await page.setViewportSize({ width: 390, height: 640 });
    await page.waitForFunction(() => {
      const rail = document.querySelector("[data-motion-tabs]");
      return rail.scrollLeft > 0 && rail.lastElementChild.getBoundingClientRect().right <= rail.getBoundingClientRect().right + 1;
    });
    await page.locator("[data-motion-tabs]").evaluate(el => { el.scrollLeft = 0; });
    await page.waitForSelector("[data-more-end]:not([data-more-start])");
    await page.setViewportSize({ width: 320, height: 640 });
    await page.evaluate(() => new Promise(done => window.requestAnimationFrame(() => window.requestAnimationFrame(done))));
    assert.equal(await page.locator("[data-motion-tabs]").evaluate(el => el.scrollLeft), 0);
  });

  check("Steam 慢徽章不影响已成功的分项缓存，返回只补缺项", async (page, open) => {
    const calls = [];
    const gate = Promise.withResolvers();
    const pendingBadge = Promise.withResolvers();
    const api = "/apis/api.steam.timxs.com/v1alpha1/";
    const routes = {
      "/": content(`<div data-widget="steamCard" x-data="steamCard">
        <span x-text="loading ? '请求中' : profile.name"></span></div><a href="/next">离页</a>`),
      "/next": back,
    };
    for (const name of ["profile", "stats", "badges"]) {
      routes[api + name] = async route => {
        calls.push(name);
        if (name === "badges") {
          pendingBadge.resolve();
          await gate.promise;
        }
        await route.fulfill({ json: name === "badges" ? [] : { name } });
      };
    }
    try {
      await open(routes);
      await pendingBadge.promise;
      await page.waitForFunction(() => ["profile", "stats"].every(k => localStorage.getItem("sky_steam_cache_" + k)));
      assert.deepEqual([...calls].sort(), ["badges", "profile", "stats"]);
      const cached = () => page.evaluate(() => ["profile", "stats"].map(k => localStorage.getItem("sky_steam_cache_" + k)));
      const first = await cached();
      await follow(page, "a");
      gate.resolve();
      await follow(page, "a");
      await page.getByText("profile", { exact: true }).waitFor();
      assert.deepEqual(calls.slice(3), ["badges"]);
      assert.deepEqual(await cached(), first);
    } finally {
      gate.resolve();
    }
  });

  check("转场结束保留用户 Tab 焦点，未操作时照常进入正文", async (page, open) => {
    // 仅控制原生转场的结束时刻，导航、内容替换和焦点策略均由 Swup 实际执行。
    await page.addInitScript(() => {
      document.startViewTransition = update => {
        const gate = Promise.withResolvers();
        const ready = Promise.resolve().then(update);
        window.finishTransition = gate.resolve;
        return { ready, updateCallbackDone: ready, finished: ready.then(() => gate.promise) };
      };
    });
    await open({ "/": content('<a href="/next">下一页</a>'), "/next": content('<input aria-label="查找"><a href="/">返回</a>') });
    for (const interact of [true, false]) {
      await page.evaluate(() => {
        window.finishTransition = null;
        window.entered = false;
        window.ended = false;
        document.addEventListener("swup:page:view", () => { window.entered = true; }, { once: true });
        document.addEventListener("swup:visit:end", () => { window.ended = true; }, { once: true });
      });
      await page.locator("a").click();
      await page.waitForFunction(() => window.entered && window.finishTransition !== null);
      if (interact) {
        await page.keyboard.press("Tab");
        assert(await page.locator("input").evaluate(el => el === document.activeElement));
      }
      await page.evaluate(() => window.finishTransition());
      await page.waitForFunction(() => window.ended);
      assert(await page.locator(interact ? "input" : "#swup").evaluate(el => el === document.activeElement));
    }
  });

  check("商品灯箱在开关中切换减少动态偏好，立即停止动画并归还焦点", async (page, open) => {
    // 冻结已启动的真实动画，避免在慢速 CI 中错过 220ms 的关闭过程。
    await page.addInitScript(() => {
      const animate = window.Element.prototype.animate;
      window.Element.prototype.animate = function (...args) {
        const motion = animate.apply(this, args);
        if (this.matches("[data-shop-gallery-preview]")) motion.pause();
        return motion;
      };
    });
    await open({
      "/": `<!doctype html><meta charset="utf-8"><script type="module" src="/assets/js/shop.js"></script>
        <main class="shop-entry" data-shop-gallery>
          <div data-shop-cf>
            <button data-shop-gallery-slide data-shop-gallery-active><img src="/image.svg" width="180" height="100"></button>
            <button data-shop-gallery-open>放大</button>
          </div>
          <dialog data-shop-gallery-dialog>
            <img data-shop-gallery-preview width="540" height="300" alt="">
            <button data-shop-gallery-close>关闭</button>
            <button data-shop-gallery-prev>上一张</button><button data-shop-gallery-next>下一张</button>
            <span data-shop-gallery-count></span>
          </dialog>
        </main>`,
      "/image.svg": route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="500"/>' }),
    });
    const button = page.locator("[data-shop-gallery-open]");
    const animationCount = count => page.waitForFunction(n =>
      document.querySelector("[data-shop-gallery-preview]").getAnimations().length === n, count);
    await page.waitForSelector('[data-gallery-ready="true"][data-cover-state="ready"]');
    await button.click();
    await animationCount(1);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await animationCount(0);
    assert(await page.locator("dialog").isVisible());
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.waitForFunction(() => window.matchMedia("(prefers-reduced-motion: no-preference)").matches);
    await page.locator("[data-shop-gallery-close]").click();
    await animationCount(1);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await animationCount(0);
    await page.waitForFunction(() => document.activeElement === document.querySelector("[data-shop-gallery-open]"));
    assert(!(await page.locator("dialog").isVisible()));
  });

  const realHaloTrackerScript = `!function(){"use strict";!function(t){var e=t.screen,r=e.width,n=e.height,a=t.navigator.language,o=t.location,i=t.localStorage,c=t.document,u=t.history,l=o.hostname,s=o.pathname,p=o.search,f=c.currentScript;if(f){var h=function(t,e,r){var n=t[e];return function(){for(var e=[],a=arguments.length;a--;)e[a]=arguments[a];return r.apply(null,e),n.apply(t,e)}},d=function(){return i&&i.getItem("haloTracker.disabled")||T&&function(){var e=t.doNotTrack,r=t.navigator,n=t.external,a="msTrackingProtectionEnabled",o=e||r.doNotTrack||r.msDoNotTrack||n&&a in n&&n[a]();return"1"==o||"yes"===o}()||j&&!w.includes(l)},g="data-",v=f.getAttribute.bind(f),m=v(g+"group")||"",k=v(g+"plural"),y=v(g+"name"),S=v(g+"host-url"),b="false"!==v(g+"auto-track"),T=v(g+"do-not-track"),j=v(g+"domains")||"",w=j.split(",").map((function(t){return t.trim()})),E=(S?S.replace(/\\/$/,""):f.src.split("/").slice(0,-1).join("/"))+"/apis/api.halo.run/v1alpha1/trackers/counter",N=r+"x"+n,O=""+s+p,x=c.referrer,P=function(t,e){return void 0===t&&(t=O),void 0===e&&(e=x),function(t){if(!d())return fetch(E,{method:"POST",body:JSON.stringify(Object.assign({},t)),headers:{"Content-Type":"application/json"}}).then((function(t){return t.text()})).then((function(t){console.debug("Visit count:",t)}))}((r={group:m,plural:k,name:y,hostname:l,screen:N,language:a,url:O},n={url:t,referrer:e},Object.keys(n).forEach((function(t){void 0!==n[t]&&(r[t]=n[t])})),r));var r,n},V=function(t,e,r){if(r){x=O;var n=r.toString();(O="http"===n.substring(0,4)?"/"+n.split("/").splice(3).join("/"):n)!==x&&P()}};if(!t.haloTracker){var A=function(t){return trackEvent(t)};A.trackView=P,t.haloTracker=A}if(b&&!d()){u.pushState=h(u,"pushState",V),u.replaceState=h(u,"replaceState",V);var C=function(){"complete"===c.readyState&&P()};c.addEventListener("readystatechange",C,!0),C()}}}(window)}();`;

  const makeTrackedPage = (body, { pageType = "post", trackerName } = {}) => {
    const trackerTag = trackerName
      ? `<script async defer src="/halo-tracker.js" data-group="content.halo.run" data-plural="posts" data-name="${trackerName}"></script>`
      : "";
    return `<!doctype html><html lang="zh-CN"><head>
      <meta charset="utf-8"><title>${trackerName || "首页"}</title>
      <link rel="stylesheet" href="/assets/css/main.css">
      <link rel="stylesheet" href="/assets/css/rich-content.css">
      <script type="module" src="/assets/js/main.js"></script>
      ${trackerTag}
    </head><body>
      <main id="swup" data-page="${pageType}">${body}</main>
      <div id="swup-page-extras"></div>
    </body></html>`;
  };

  const makeTrackerRoutes = (records) => ({
    "/": makeTrackedPage('<a id="to-a" href="/archives/post-a">文章 A</a>', { pageType: "index" }),
    "/archives/post-a": makeTrackedPage(
      '<article id="article-content"><p>文章 A</p><a id="to-b" href="/archives/post-b">文章 B</a><a id="to-home" href="/">首页</a></article>',
      { pageType: "post", trackerName: "post-a" },
    ),
    "/archives/post-b": makeTrackedPage(
      '<article id="article-content"><p>文章 B</p><a id="to-home" href="/">首页</a></article>',
      { pageType: "post", trackerName: "post-b" },
    ),
    "/halo-tracker.js": (route) =>
      route.fulfill({ contentType: "text/javascript; charset=utf-8", body: realHaloTrackerScript }),
    "/apis/api.halo.run/v1alpha1/trackers/counter": (route) => {
      const request = route.request();
      records.push({
        method: request.method(),
        contentType: request.headers()["content-type"] || "",
        body: request.postDataJSON(),
      });
      return route.fulfill({ status: 200, contentType: "text/plain", body: String(records.length) });
    },
  });

  check("Halo Tracker：首页经 Swup 进入文章 A 恰好上报 1 次文章 A 且不残留脚本标签", async (page, open) => {
    const records = [];
    await open(makeTrackerRoutes(records), "/");
    await page.waitForTimeout(150);
    assert.equal(records.length, 0);

    await follow(page, "#to-a");
    await page.waitForTimeout(200);
    assert.equal(records.length, 1);
    assert.equal(records[0].method, "POST");
    assert.match(records[0].contentType, /application\/json/i);
    assert.deepEqual(
      {
        group: records[0].body.group,
        plural: records[0].body.plural,
        name: records[0].body.name,
        url: records[0].body.url,
        referrer: records[0].body.referrer,
        hostname: records[0].body.hostname,
      },
      {
        group: "content.halo.run",
        plural: "posts",
        name: "post-a",
        url: "/archives/post-a",
        referrer: "/",
        hostname: "theme.test",
      },
    );
    assert.equal(await page.locator('head script[src*="halo-tracker.js"]').count(), 0);
  });

  check("Halo Tracker：首屏直开文章 A 上报 1 次不双报，Swup 进文章 B 仅上报 B 绝不错记 A", async (page, open) => {
    const records = [];
    await open(makeTrackerRoutes(records), "/archives/post-a");
    await page.waitForTimeout(250);
    assert.equal(records.length, 1);
    assert.equal(records[0].body.name, "post-a");
    assert.equal(records[0].body.url, "/archives/post-a");

    await follow(page, "#to-b");
    await page.waitForTimeout(250);
    assert.equal(records.length, 2);
    assert.deepEqual(
      {
        group: records[1].body.group,
        plural: records[1].body.plural,
        name: records[1].body.name,
        url: records[1].body.url,
        referrer: records[1].body.referrer,
      },
      {
        group: "content.halo.run",
        plural: "posts",
        name: "post-b",
        url: "/archives/post-b",
        referrer: "/archives/post-a",
      },
    );
    assert.equal(await page.locator('head script[src*="halo-tracker.js"]').count(), 0);
  });

  check("Halo Tracker：首屏直开文章 A 经 Swup 回首页后 0 次上报，绝不向文章 A 错报", async (page, open) => {
    const records = [];
    await open(makeTrackerRoutes(records), "/archives/post-a");
    await page.waitForTimeout(250);
    assert.equal(records.length, 1);
    assert.equal(records[0].body.name, "post-a");

    await follow(page, "#to-home");
    await page.waitForTimeout(250);
    assert.equal(records.length, 1);
    assert.equal(await page.locator('head script[src*="halo-tracker.js"]').count(), 0);
  });
});
