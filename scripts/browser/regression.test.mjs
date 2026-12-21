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

  check("KaTeX 公式在首屏和 Swup 切页后都由官方资源渲染", async (page, open) => {
    const katexScript = `<script src="/plugins/plugin-katex/assets/static/katex.min.js?version=3.0.0"></script>`;
    const katexAsset = `window.katex={render(value,node,options){const span=document.createElement('span');span.className='katex';span.dataset.displayMode=String(options.displayMode);span.textContent=value;node.replaceChildren(span)}};`;
    const article = (href) => content(`${katexScript}<article id="article-content">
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
    await page.waitForSelector("#article-content .katex");
    assert.equal(await page.locator("#article-content .katex").count(), 4);
    await follow(page, "a");
    await page.waitForSelector("#article-content .katex");
    assert.equal(await page.locator("#article-content .katex").count(), 4);
    assert.deepEqual(await page.locator("#article-content .katex").evaluateAll(nodes => nodes.map(node => node.dataset.displayMode)), ["false", "true", "false", "true"]);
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
});
