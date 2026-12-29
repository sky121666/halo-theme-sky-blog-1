/* global document, window */
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { chromium, webkit } from "playwright-core";

const origin = "https://theme.test";
const assets = join(import.meta.dirname, "../../templates/assets");

export function content(body, page = "page") {
  return `<!doctype html><html lang="zh-CN"><head>
    <meta charset="utf-8"><title>文章</title>
    <link rel="stylesheet" href="/assets/css/main.css">
    <link rel="stylesheet" href="/assets/css/rich-content.css">
    <script type="module" src="/assets/js/main.js"></script>
  </head><body>
    <main id="swup" data-page="${page}">${body}</main>
    <div id="swup-page-extras"></div>
  </body></html>`;
}

export async function follow(page, selector) {
  await page.evaluate(() => {
    window.ended = false;
    document.addEventListener("swup:visit:end", () => { window.ended = true; }, { once: true });
  });
  await page.locator(selector).click();
  await page.waitForFunction(() => window.ended);
}

// 使用打包后的入口、分块和样式。所有请求都由内存样本或本地文件响应。
export function browserSuite(register) {
  for (const engine of [chromium, webkit]) {
    describe(engine.name(), () => {
      let browser;
      let page;
      let failures;
      before(async () => { browser = await engine.launch(); });
      after(async () => { await browser?.close(); });
      beforeEach(async () => {
        failures = [];
        page = await browser.newPage({
          viewport: { width: 800, height: 600 },
          reducedMotion: "no-preference",
          serviceWorkers: "block",
        });
        page.setDefaultTimeout(8000);
        page.on("pageerror", (error) => failures.push(error.message));
      });
      afterEach(async () => {
        await page.close();
        assert.deepEqual(failures, []);
      });

      async function open(routes, start = "/") {
        await page.route("**/*", async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          if (url.origin === origin) {
            if (request.method() === "GET") {
              const asset = url.pathname.match(/^\/assets\/(js\/(?:chunks\/)?[\w.-]+\.js|css\/[\w.-]+\.css)$/);
              if (asset) return route.fulfill({ path: join(assets, asset[1]) });
            }
            if (Object.hasOwn(routes, url.pathname)) {
              const handler = routes[url.pathname];
              if (typeof handler === "function") return handler(route);
              if (request.method() === "GET") {
                return route.fulfill({ contentType: "text/html; charset=utf-8", body: handler });
              }
            }
          }
          failures.push(`意外请求 ${request.method()} ${url.pathname}`);
          await route.abort();
        });
        await page.goto(origin + start);
        if (await page.locator("#swup").count()) await page.waitForSelector("html.swup-enabled", { state: "attached" });
      }

      register((name, run) => test(name, { timeout: 30000 }, () => run(page, open)));
    });
  }
}
