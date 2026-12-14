/* global document, window */
import assert from "node:assert/strict";
import { browserSuite, content, follow } from "./theme.mjs";

function photos(count) {
  const cells = Array.from({ length: count }, (_, index) => `
    <a class="moment-grid-item moment-grid-cell" href="/photo.svg?${index}" data-src="/photo.svg?${index}" data-no-swup>
      <img src="/photo.svg?${index}" alt="瞬间图片 ${index + 1} / ${count}">
    </a>`);
  return `<div class="moment-media"><div class="grid gap-1" data-moment-grid="${count}">${cells.join("")}</div></div>`;
}

const photo = route => route.fulfill({
  contentType: "image/svg+xml",
  body: '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"/>',
});

// 等浏览器完成本次布局、ResizeObserver 回调及其滚动校正。
const afterLayout = page => page.evaluate(() => new Promise(resolve =>
  window.requestAnimationFrame(() => window.requestAnimationFrame(resolve))));

browserSuite((check) => {
  check("瞬间网格按图数排布，双图和四图连续缩放，七图在窄屏换行", async (page, open) => {
    const groups = [2, 3, 4, 5, 6, 7, 8, 9];
    await open({
      "/": content(`<div style="max-width:608px;margin:0 32px">${groups.map(photos).join("")}</div>`),
      "/photo.svg": photo,
    });
    let previous;
    for (const width of [320, 390, 430, 480, 520, 639, 640, 1280]) {
      await page.setViewportSize({ width, height: 740 });
      const grids = await page.locator("[data-moment-grid]").evaluateAll(elements => elements.map(grid => {
        const cells = [...grid.children].map(x => x.getBoundingClientRect());
        const rows = new Map();
        for (const cell of cells) rows.set(cell.top, (rows.get(cell.top) || 0) + 1);
        return {
          rows: [...rows.values()],
          width: grid.offsetWidth,
          height: grid.offsetHeight,
          ratio: cells[0].width / cells[0].height,
          last: cells.at(-1).width,
          overflow: grid.scrollWidth > grid.clientWidth + 1,
        };
      }));
      const small = width < 640;
      assert.deepEqual(grids.map(g => g.rows), [
        [2], [2, 1], [2, 2], [2, 3], [3, 3], small ? [2, 2, 3] : [3, 4], [2, 3, 3], [3, 3, 3],
      ]);
      for (const index of [0, 2]) {
        assert.equal(grids[index].width, Math.min(width - 64, 456));
        if (previous) assert(grids[index].height >= previous[index].height);
        if (width === 640) assert.equal(grids[index].height, previous[index].height);
      }
      if (width <= 390) assert(Math.abs(grids[0].ratio - 4 / 3) < 0.01);
      if (width >= 520) assert(Math.abs(grids[0].ratio - 1) < 0.01);
      if (previous) assert(grids[0].ratio <= previous[0].ratio + 0.01);
      assert.equal(grids[2].ratio, 1);
      assert(grids[5].last >= 82);
      assert(!grids.some(g => g.overflow));
      previous = grids;
    }
  });

  check("瞬间筛选只横向露出当前标签，缩窄和列表替换后仍定位，手动横滑不被拉回", async (page, open) => {
    const list = current => content(`<div id="moments-list" style="padding-bottom:1200px">
      <div data-moment-tags style="display:flex;overflow-x:auto">${Array.from({ length: 8 }, (_, i) =>
        `<a href="/tag-${i}" style="flex:none;width:80px" ${i === current ? 'aria-current="page"' : ''}>${i}</a>`).join("")}</div>
      </div>`, "moments");
    await page.setViewportSize({ width: 390, height: 844 });
    await open({ "/": list(0), "/tag-7": list(7) });
    const visible = () => page.waitForFunction(() => {
      const rail = document.querySelector("[data-moment-tags]");
      const item = rail.querySelector('[aria-current="page"]').getBoundingClientRect();
      const bounds = rail.getBoundingClientRect();
      return item.left >= bounds.left - 1 && item.right <= bounds.right + 1;
    });
    const tags = page.locator("[data-moment-tags]");
    await afterLayout(page);
    await tags.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    await follow(page, '[href="/tag-7"]');
    await visible();
    assert.equal(await tags.locator('[aria-current="page"]').textContent(), "7");
    await tags.evaluate(el => { el.scrollLeft = 0; });
    await page.setViewportSize({ width: 320, height: 700 });
    await afterLayout(page);
    assert.equal(await tags.evaluate(el => el.scrollLeft), 0);
    await page.setViewportSize({ width: 800, height: 740 });
    await afterLayout(page);
    await visible();
    await page.setViewportSize({ width: 390, height: 844 });
    await visible();
    await tags.evaluate(el => {
      window.scrollTo({ top: 200, behavior: "instant" });
      el.replaceWith(el.cloneNode(true));
      document.dispatchEvent(new window.Event("sky:moments-list-refreshed"));
    });
    await visible();
    assert.equal(await page.evaluate(() => window.scrollY), 200);
  });

  check("底部展开瞬间评论给懒加载编辑框留位，不抢焦点，收起或空间充足时不滚动", async (page, open) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open({
      "/": content(`<div id="moments-list" style="padding:780px 0 1200px">
        <article x-data="{ showComment: false }">
          <div class="moment-actions">
            <button aria-controls="moment-comments-test" :aria-expanded="showComment"
              @click="showComment = !showComment">评论</button>
          </div>
          <div id="moment-comments-test" data-dock-editor x-cloak x-show="showComment" x-transition></div>
        </article></div>`, "moments")
        .replace("</head>", '<link rel="stylesheet" href="/assets/css/moments.css"></head>'),
    });
    const button = page.locator("button");
    await page.waitForSelector("#moment-comments-test:not([x-cloak])", { state: "attached" });
    await button.evaluate(el => el.focus({ preventScroll: true }));
    await page.keyboard.press("Enter");
    await page.waitForSelector('[aria-expanded="true"]');
    await afterLayout(page);
    const top = await page.evaluate(() => window.scrollY);
    assert(await button.evaluate(el => el === document.activeElement && el.getBoundingClientRect().top >= 64));
    // 编辑框及工具栏约 116px，窄屏上抬后的浮球占用底部 132px。
    assert(await button.evaluate(el => el.getBoundingClientRect().bottom + 116 <= window.innerHeight - 132));
    await page.keyboard.press("Enter");
    await page.waitForSelector("#moment-comments-test", { state: "hidden" });
    assert.equal(await page.evaluate(() => window.scrollY), top);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => window.scrollTo({ top: 500, behavior: "instant" }));
    await button.click();
    await page.waitForSelector('[aria-expanded="true"]');
    await afterLayout(page);
    assert.equal(await page.evaluate(() => window.scrollY), 500);
  });

  check("瞬间灯箱以当前卡片计数，循环切换、关闭和单图重开", async (page, open) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open({
      "/": content(`<div id="moments-list">${photos(3)}${photos(1)}</div>
        <script type="text/plain">const galleries = document.querySelectorAll(".moment-media");
          galleries.forEach(node => lightGallery(node, { selector: "img" }))</script>`, "moments"),
      "/photo.svg": photo,
    });
    const cells = page.locator(".moment-grid-item");
    const counter = page.locator(".moment-gallery-count");
    await cells.nth(2).click();
    assert.equal(await counter.textContent(), "3 / 3");
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => document.querySelector(".moment-gallery-count")?.textContent === "1 / 3");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#glightbox-body", { state: "detached" });
    assert(await cells.nth(2).evaluate(x => x === document.activeElement));
    await cells.last().click();
    await page.waitForSelector("#glightbox-body");
    assert.equal(await counter.count(), 0);
  });

  check("瞬间后续操作行与局部刷新后的新行都能让 Dock 避让，离开后恢复", async (page, open) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const row = '<div data-sky-dock-clearance class="moment-actions"><button class="inline-flex">赞</button><a href="/next" class="inline-flex">详情</a></div>';
    const dock = `<div class="sky-dock" data-sky-dock="bottom" x-data="floatingDock" x-show="isVisible"
      :data-dock-yielding="yieldsToContent ? '' : null" :inert="yieldsToContent">
      <div class="dock-container" style="width:270px;height:54px"><button class="dock-btn">首页</button></div></div>`;
    await open({
      "/": content(`<div id="moments-list" style="padding:80px 32px 900px">${row}<div style="height:1100px"></div>${row}</div>`, "moments")
        .replace("</head>", '<link rel="stylesheet" href="/assets/css/moments.css"></head>')
        .replace('id="swup-page-extras">', `id="swup-page-extras">${dock}`),
      "/next": content("<p>下一页</p>"),
    });
    const last = page.locator(".moment-actions").last();
    for (const refresh of [false, true]) {
      if (refresh) {
        await page.evaluate(() => {
          const list = document.querySelector("#moments-list");
          list.replaceChildren(...list.cloneNode(true).children);
          document.dispatchEvent(new window.Event("sky:moments-list-refreshed"));
        });
      }
      await last.evaluate(el => window.scrollBy({ top: el.getBoundingClientRect().bottom - window.innerHeight + 15, behavior: "instant" }));
      await page.waitForSelector("[data-dock-yielding][inert]", { state: "attached" });
      assert(await last.evaluate(el => [...el.children].every(item => {
        const r = item.getBoundingClientRect();
        return r.width >= 44 && r.height >= 44 && item.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      })));
      await page.evaluate(() => window.scrollBy({ top: 140, behavior: "instant" }));
      await page.waitForSelector("[data-sky-dock]:not([inert])");
    }
    await follow(page, ".moment-actions:last-child a");
    assert.equal(await page.locator("[data-dock-yielding]").count(), 0);
  });
});
