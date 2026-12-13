/* global document, window */
import assert from "node:assert/strict";
import { browserSuite, content, follow } from "./theme.mjs";

const back = content('<a href="/">返回</a>');

browserSuite((check) => {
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
