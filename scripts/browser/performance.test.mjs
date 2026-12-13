/* global document, window */
import assert from "node:assert/strict";
import { browserSuite, content, follow } from "./theme.mjs";

const back = content('<a href="/">返回</a>');

browserSuite((check) => {
  check("连续切页后每次只请求一个文档，后续滚轮不会触发积存的定位和结束回调", async (page, open) => {
    const requests = [];
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (path === "/" || path === "/next") requests.push(path);
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open({ "/": content('<a href="/next">下一页</a>'), "/next": back });
    await page.evaluate(() => {
      window.scrollEvents = { starts: 0, ends: 0 };
      document.addEventListener("swup:scroll:start", () => window.scrollEvents.starts++);
      document.addEventListener("swup:scroll:end", () => window.scrollEvents.ends++);
    });
    const visits = ["/next", "/", "/next", "/", "/next", "/"];
    for (const url of visits) {
      await follow(page, "a");
      assert.equal(new URL(page.url()).pathname, url);
    }
    assert.deepEqual(requests, ["/", ...visits]);
    // 滚动插件在 visit:end 之后的下一帧执行定位。
    await page.waitForFunction(n => window.scrollEvents.starts >= n, visits.length);
    // 所有页面都不够一屏，不会自然触发 scrollend。一次输入就能暴露历史 once 回调。
    const result = await page.evaluate(() => {
      const root = document.scrollingElement;
      let scrolls = 0;
      const original = root.scrollTo;
      root.scrollTo = function (...args) {
        scrolls++;
        return original.apply(this, args);
      };
      const { starts, ends } = window.scrollEvents;
      window.dispatchEvent(new window.WheelEvent("wheel", { deltaY: 1 }));
      window.dispatchEvent(new window.Event("scrollend"));
      return { starts, ends, scrolls, extraEnds: window.scrollEvents.ends - ends };
    });
    assert.deepEqual(result, { starts: visits.length, ends: visits.length, scrolls: 0, extraEnds: 0 });
  });

  check("两份热力图共用分页请求，短时间内切页返回不重新拉取", async (page, open) => {
    const widget = '<section data-widget="articleHeatmap" x-data="articleHeatmap()">' +
      '<div x-ref="container"></div><div x-ref="tooltip" hidden></div></section>';
    const pages = [];
    const publishTime = new Date(Date.now() - 86400000).toISOString();
    await open({
      "/": content('<a href="/next">离页</a>' + widget + widget),
      "/next": back,
      "/apis/api.content.halo.run/v1alpha1/posts": route => {
        const number = Number(new URL(route.request().url()).searchParams.get("page"));
        pages.push(number);
        return route.fulfill({ json: {
          items: [{ metadata: { name: "post-" + number }, spec: { publishTime, publish: true, visible: "PUBLIC" } }],
          hasNext: number === 1,
        } });
      },
    });
    const ready = () => page.waitForFunction(() => document.querySelectorAll(".article-heatmap-svg .has-posts").length === 2);
    await ready();
    assert.deepEqual(pages, [1, 2]);
    await follow(page, "a");
    await follow(page, "a");
    await ready();
    assert.deepEqual(pages, [1, 2]);
  });

  check("从后台恢复时只唤醒屏内动画，切页后不再更新旧页面", async (page, open) => {
    const pulse = '<div class="motion-safe:animate-pulse" data-sky-loop>状态</div>';
    await open({ "/": content('<a href="/next">离页</a>' + pulse + '<div style="height:1600px"></div>' + pulse), "/next": back });
    await page.evaluate(() => {
      window.loops = [...document.querySelectorAll("[data-sky-loop]")];
      window.setHidden = hidden => {
        Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
        document.dispatchEvent(new window.Event("visibilitychange"));
      };
    });
    const states = expected => page.waitForFunction(wanted =>
      window.loops.every((el, i) => el.getAnimations()[0]?.playState === wanted[i]), expected);
    await states(["running", "paused"]);
    await page.evaluate(() => window.setHidden(true));
    await states(["paused", "paused"]);
    await page.evaluate(() => window.setHidden(false));
    await states(["running", "paused"]);
    await follow(page, "a");
    const untouched = await page.evaluate(() => {
      const first = window.loops[0];
      window.setHidden(true);
      return !first.isConnected && !first.hasAttribute("data-sky-loops-paused");
    });
    assert(untouched);
  });

  check("瞬间点赞提示替换时取消旧计时器，正常到期和离页均清理", async (page, open) => {
    await page.addInitScript(() => window.localStorage.setItem("halo.upvoted.moment.names", '["sample"]'));
    await open({
      "/": content('<div><button data-moment-name="sample" data-moment-action="upvote">点赞</button></div><a href="/next">离页</a>', "moments"),
      "/next": back,
    });
    // 仅接管四秒提示，保留 Swup 和其他定时器的真实调度。
    await page.evaluate(() => {
      const schedule = window.setTimeout;
      const clear = window.clearTimeout;
      const timers = window.statusTimers = new Map();
      let id = 0;
      window.setTimeout = (fn, ms, ...args) => {
        if (ms !== 4000) return schedule(fn, ms, ...args);
        const key = --id;
        timers.set(key, () => { timers.delete(key); fn(...args); });
        return key;
      };
      window.clearTimeout = id => { if (!timers.delete(id)) clear(id); };
    });
    const repeat = () => page.locator("button").evaluate(el => el.click());
    const pending = () => page.evaluate(() => window.statusTimers.size);
    await repeat();
    await repeat();
    assert.equal(await page.locator("[data-moment-action-status]").textContent(), "已经点过赞了");
    assert.equal(await pending(), 1);
    await page.evaluate(() => window.statusTimers.values().next().value());
    assert.equal(await page.locator("[data-moment-action-status]").count(), 0);
    await repeat();
    await page.evaluate(() => {
      const button = document.querySelector("[data-moment-name]");
      button.parentElement.replaceChildren(button.cloneNode(true));
      document.dispatchEvent(new window.Event("sky:moments-list-refreshed"));
    });
    assert.equal(await pending(), 0);
    await repeat();
    assert.equal(await pending(), 1);
    await follow(page, "a");
    assert.equal(await pending(), 0);
  });
});
