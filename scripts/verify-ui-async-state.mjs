import { createPage } from "../src/common/js/page.js";
import { MEDIA } from "../src/pages/douban/exhibit.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";

const read = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

function onlineStatsFixture() {
  let now = 0;
  const requests = [];
  const intervals = new Set();
  const document = Object.assign(new EventTarget(), { hidden: false, title: "测试文章" });
  const source = read("src/common/js/online-stats.js").replace("export function onlineStats", "function onlineStats");
  const create = vm.runInNewContext(`${source}\nonlineStats`, {
    document,
    location: { pathname: "/archives/test" },
    Date: class extends Date { static now() { return now; } },
    fetch: (path) => new Promise((resolve) => requests.push({ path, resolve })),
    AbortSignal,
    setInterval: (fn) => { intervals.add(fn); return fn; },
    clearInterval: (fn) => intervals.delete(fn),
  });
  return {
    requests,
    intervals,
    document,
    tick: (time) => { now = time; intervals.forEach((fn) => fn()); },
    mount(showHotPages = true) {
      const widget = create();
      widget.$el = { dataset: { showHotPages: String(showHotPages) } };
      widget.init();
      return widget;
    },
  };
}

test("online stats shares requests across page mounts and renders titles without fetching HTML", async () => {
  const f = onlineStatsFixture();
  const first = f.mount();
  const second = f.mount();
  const expected = "/apis/online-user.zyx2012.cn/v1alpha1/stats";
  assert.deepEqual(f.requests.map(({ path }) => path), [`${expected}/summary`, expected]);
  f.requests[0].resolve(Response.json({ total: 7 }));
  f.requests[1].resolve(Response.json([
    { uri: "/archives/test", count: 3 },
    { uri: "/document", title: "插件标题", count: 2 },
    { uri: "/unknown/slug", count: 1 },
  ]));
  first.destroy();
  await second.loadData();
  f.tick(1000);
  f.document.dispatchEvent(new Event("visibilitychange"));
  const remounted = f.mount();
  await remounted.loadData();
  assert.equal(first.total, 0);
  assert.equal(second.total, 7);
  assert.deepEqual(Array.from(remounted.hotPages, ({ title }) => title), ["测试文章", "插件标题", "slug"]);
  assert.equal(f.requests.length, 2);
  second.destroy();
  remounted.destroy();
  assert.equal(f.intervals.size, 0);
});

test("online stats respects Retry-After and keeps the last successful sample on rate limit", async () => {
  const f = onlineStatsFixture();
  const widget = f.mount(false);
  f.requests[0].resolve(Response.json({ total: 4 }));
  await widget.loadData();
  f.tick(30_000);
  f.requests[1].resolve(new Response(null, { status: 429, headers: { "Retry-After": "90" } }));
  await widget.loadData();
  f.tick(60_000);
  f.tick(119_999);
  assert.equal(f.requests.length, 2);
  assert.equal(widget.total, 4);
  assert.equal(widget.error, false);
  f.tick(120_000);
  assert.equal(f.requests.length, 3);
  f.requests[2].resolve(Response.json({ total: 6 }));
  await widget.loadData();
  assert.equal(widget.total, 6);
  widget.destroy();
});

function bangumiFixture() {
  let now = 0;
  let sequence = 0;
  const timers = new Map();
  const image = { src: "original", style: {} };
  const cards = ["a", "b", "c"].map((src) =>
    Object.assign(new EventTarget(), {
      querySelector: () => ({ getAttribute: () => src }),
    }),
  );
  let cleanup;
  const window = {
    setTimeout(callback, delay) {
      const id = ++sequence;
      timers.set(id, { at: now + delay, callback });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  };
  const code = read("src/pages/bangumi/bangumi.js").replace(/^import .*;\n/gm, "").replace(/^export .*;\n/gm, "");
  cleanup = vm.runInNewContext(code + "\npage.mount({});", {
    window,
    AbortController,
    document: { getElementById: () => image, querySelectorAll: () => cards },
    createPage,
  });
  return {
    image,
    hover(index) {
      cards[index].dispatchEvent(new Event("mouseenter"));
    },
    tick(ms) {
      const target = now + ms;
      for (;;) {
        const next = [...timers].filter(([, timer]) => timer.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].callback();
      }
      now = target;
    },
    cleanup: () => cleanup(),
  };
}

test("bangumi returning to the current cover cancels a pending different cover", () => {
  const f = bangumiFixture();
  f.hover(0);
  f.tick(300);
  f.hover(1);
  f.tick(45);
  f.hover(0);
  f.tick(400);
  assert.equal(f.image.src, "a");
  assert.equal(f.image.style.opacity, "0.4");
});

test("bangumi settles on the final hovered cover", () => {
  const f = bangumiFixture();
  f.hover(0);
  f.tick(40);
  f.hover(1);
  f.tick(40);
  f.hover(2);
  f.tick(400);
  assert.equal(f.image.src, "c");
  assert.equal(f.image.style.opacity, "0.4");
});

test("bangumi unmount prevents delayed cover changes", () => {
  const f = bangumiFixture();
  f.hover(0);
  f.cleanup();
  f.tick(400);
  assert.equal(f.image.src, "original");
});

for (const failure of [null, "QuotaExceededError", "SecurityError"]) {
  test(`weather updates remain observable when storage ${failure || "works"}`, () => {
    const source = read("src/common/js/alpine-modules.js");
    const code = source.slice(source.indexOf("function weatherNumber("), source.indexOf("function initializeAll("));
    const events = [];
    const card = vm.runInNewContext(`${code};welcomeWeatherCard()`, {
      localStorage: {
        removeItem() {},
        setItem() {
          if (failure) throw new DOMException("unavailable", failure);
        },
      },
      window: { dispatchEvent: (event) => events.push(event) },
      CustomEvent,
      AbortController,
      Date,
    });
    const data = { weatherBg: "rainy", location: "Fixture", weather: { temp: 13, humidity: 85, wind: "20 km/h" } };
    card.applyWeatherData(data);
    card.setCache(data);
    assert.equal(card.weatherBg, "rainy");
    assert.equal(events.length, 1, "storage failure must not suppress the current view update");
    assert.equal(events[0].type, "sky-weather-updated");
    assert.equal(events[0].detail.rawData.temp, 13);
  });
}

function weatherFixture({ cached = null, idle = false } = {}) {
  const source = read("src/common/js/alpine-modules.js");
  const code = source.slice(source.indexOf("function weatherNumber("), source.indexOf("function initializeAll("));
  let sequence = 0;
  const timers = new Map(), events = [], writes = [], requests = [];
  const schedule = (fn) => { const id = ++sequence; timers.set(id, fn); return id; };
  const window = { dispatchEvent: event => events.push(event) };
  if (idle) window.requestIdleCallback = schedule;
  const card = vm.runInNewContext(`${code};welcomeWeatherCard()`, {
    window, Date, CustomEvent, AbortController, DOMException,
    requestIdleCallback: schedule, cancelIdleCallback: id => timers.delete(id),
    setTimeout: schedule, clearTimeout: id => timers.delete(id),
    skyDebug: { warn() {}, log() {} },
    localStorage: { removeItem() {}, getItem: () => cached && JSON.stringify({ ...cached, timestamp: Date.now() }), setItem: (_, value) => writes.push(JSON.parse(value)) },
    fetch: (url, options) => new Promise((resolve, reject) => requests.push({ url, options, resolve, reject })),
  });
  card.$el = { dataset: { weatherProvider: "proxy", fallbackRegion: "Fixture" } };
  return { card, timers, events, writes, requests, tick() { const pending = [...timers.values()]; timers.clear(); pending.forEach(fn => fn()); } };
}

for (const idle of [false, true]) test(`天气离页取消${idle ? "idle" : "timer"}启动任务`, () => {
  const f = weatherFixture({ idle }); f.card.init(); f.card.destroy?.(); f.tick();
  assert.equal(f.requests.length, 0);
});

test("天气离页取消缓存命中的延迟广播", async () => {
  const f = weatherFixture({ cached: { weatherBg: "rainy", weather: { temp: 12 } } });
  await f.card.loadWeather(); f.card.destroy?.(); f.tick();
  assert.equal(f.events.length, 0);
});

test("天气离页中止请求且忽略仍然完成的响应", async () => {
  const f = weatherFixture();
  const pending = f.card.getWeatherByWttrProxy({ city: "Fixture" });
  f.card.destroy?.();
  const aborted = f.requests[0].options.signal.aborted;
  f.requests[0].resolve({ ok: true, json: async () => ({ temp: 12, weather_code: 61 }) });
  await pending;
  assert.equal(aborted, true);
  assert.equal(f.events.length, 0); assert.equal(f.writes.length, 0); assert.equal(f.card.weather, null);
});

test("定位请求取消后不会降级发起天气请求", async () => {
  const f = weatherFixture(); const pending = f.card.loadWeather();
  f.card.destroy?.(); f.requests[0].reject(new DOMException("Aborted", "AbortError"));
  await new Promise(setImmediate);
  const count = f.requests.length;
  if (count > 1) f.requests[1].resolve({ ok: true, json: async () => ({ temp: 12, weather_code: 61 }) });
  await pending; assert.equal(count, 1); assert.equal(f.events.length, 0);
});

function doubanFilterFixture(query = "", { deferItems = false } = {}) {
  class FilterElement {
    constructor(filter, value = "") {
      this.dataset = filter ? { doubanFilter: filter, value } : {};
      this.children = [];
      this.attributes = new Map();
      this.listeners = new Map();
      this.className = "";
      this.disabled = false;
      this.classList = {
        toggle: (name, active) => {
          const classes = new Set(this.className.split(/\s+/).filter(Boolean));
          if (active) classes.add(name);
          else classes.delete(name);
          this.className = [...classes].join(" ");
        },
      };
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    appendChild(child) { this.children.push(child); return child; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    querySelector(selector) {
      if (selector === '[aria-pressed="true"]') {
        return this.children.find(child => child.getAttribute("aria-pressed") === "true");
      }
      return null;
    }
    close() {}
    focus() {}
    closest(selector) {
      if (selector === "[data-douban-filter]" && this.dataset.doubanFilter) return this;
      if (selector.split(", ").includes(this.action)) return this;
      return null;
    }
  }
  const panels = new Map();
  const panel = name => {
    if (!panels.has(name)) panels.set(name, Object.assign(new FilterElement(), { action: name }));
    return panels.get(name);
  };
  const statuses = ["done", "doing", "mark"].map(value => new FilterElement("status", value));
  const views = ["gallery", "list"].map(value => new FilterElement("view", value));
  const buttons = () => [...statuses, ...views, ...panel("[data-douban-types]").children];
  const pager = () => panel("[data-douban-pagination]");
  const pageButton = action => pager().children.find(button => button.getAttribute("aria-label") === (
    action === "prev" ? "上一页" : "下一页"
  ));
  const listeners = new Map(), requests = [];
  const controller = new AbortController();
  const window = {
    location: new URL(`https://halo.test/douban${query}`),
    history: {
      state: null,
      pushState(state, _, url) { this.state = state; window.location = new URL(url, window.location); },
      replaceState(state, _, url) { this.state = state; window.location = new URL(url, window.location); },
    },
    addEventListener: (name, callback) => listeners.set(name, callback),
    scrollTo() {},
  };
  const root = {
    querySelector: panel,
    querySelectorAll: () => [...buttons(), ...panel("[data-douban-stats]").children],
    addEventListener: (name, callback) => listeners.set(name, callback),
  };
  const code = read("src/pages/douban/douban.js").replace(/^import .*;\n/gm, "").replace(/^export .*;\n/gm, "");
  const cleanup = vm.runInNewContext(code + "\npage.mount({ content, signal });", {
    window, URL, AbortController, Element: FilterElement,
    content: { querySelector: () => root },
    signal: controller.signal,
    Option: class { constructor(text, value) { this.textContent = text; this.value = value; } },
    createHistoryRecord: (url) => window.history.pushState(null, "", url),
    updateHistoryRecord: (url) => window.history.replaceState(null, "", url),
    MEDIA,
    createEl(_tag, className, text) {
      return Object.assign(new FilterElement(), { className: className || "", textContent: text || "" });
    },
    icon: () => new FilterElement(),
    createCard: item => item,
    skyDebug: { event() {}, warn() {} },
    fetch: async (input, options) => {
      const url = new URL(input, window.location);
      const isList = !url.pathname.endsWith("/-/types") && !url.pathname.endsWith("/-/genres");
      if (deferItems && isList) return new Promise((resolve, reject) => requests.push({
        url, signal: options.signal, reject,
        resolve: data => resolve({ ok: true, json: async () => data }),
      }));
      return {
        ok: true,
        json: async () => {
          if (url.pathname.endsWith("/-/types")) return [{ key: "movie", name: "电影", doubanCount: 1 }, { key: "book", name: "书籍", doubanCount: 1 }];
          if (url.pathname.endsWith("/-/genres")) return [{ name: "剧情", doubanCount: 1 }];
          return { items: [], page: 1, total: 0, totalPages: 1, hasPrevious: false, hasNext: false };
        },
      };
    },
    createPage,
  });
  return {
    requests, panel,
    cleanup() { controller.abort(); cleanup(); },
    settle: () => new Promise(setImmediate),
    find: (filter, value) => buttons().find(button => button.dataset.doubanFilter === filter && button.dataset.value === value),
    selected: filter => buttons().filter(button => button.dataset.doubanFilter === filter && button.getAttribute("aria-pressed") === "true").map(button => button.dataset.value),
    genre: () => panel("[data-douban-genres]").value,
    pageButton,
    pageSummary: () => pager().children.at(-1)?.textContent,
    url: () => window.location,
    click(filter, value) { listeners.get("click")({ target: this.find(filter, value) }); },
    clickAction(action) {
      if (action === "prev" || action === "next") pageButton(action)?.listeners.get("click")();
      else listeners.get("click")({ target: panel(`[data-douban-${action}]`) });
    },
    reset() { this.clickAction("reset"); },
    restore(query) { window.location = new URL(`/douban${query}`, window.location); listeners.get("popstate")(); },
  };
}

test("豆瓣初次加载和异步生成的筛选按钮都向辅助技术暴露选中状态", async () => {
  const f = doubanFilterFixture("?type=movie&genre=剧情&status=doing");
  try {
    assert.deepEqual(f.selected("status"), ["doing"]);
    assert.equal(f.find("status", "done").getAttribute("aria-pressed"), "false");
    await f.settle();
    assert.deepEqual(f.selected("type"), ["movie"]);
    assert.equal(f.genre(), "剧情");
    assert.equal(f.find("type", "book").getAttribute("aria-pressed"), "false");
  } finally { f.cleanup(); }
});

test("豆瓣切换类型时同步辅助选中状态并清除旧题材", async () => {
  const f = doubanFilterFixture("?type=movie&genre=剧情");
  try {
    await f.settle();
    f.click("type", "book");
    assert.deepEqual(f.selected("type"), ["book"]);
    assert.equal(f.find("type", "movie").getAttribute("aria-pressed"), "false");
    await f.settle();
    assert.equal(f.genre(), "");
    f.click("status", "mark");
    assert.deepEqual(f.selected("status"), ["mark"]);
  } finally { f.cleanup(); }
});

test("豆瓣浏览历史恢复和重置筛选同步所有辅助选中状态", async () => {
  const f = doubanFilterFixture();
  try {
    await f.settle();
    f.restore("?type=book&genre=剧情&status=mark");
    await f.settle();
    assert.deepEqual(f.selected("type"), ["book"]);
    assert.equal(f.genre(), "剧情");
    assert.deepEqual(f.selected("status"), ["mark"]);
    f.reset();
    await f.settle();
    assert.deepEqual(f.selected("type"), [""]);
    assert.equal(f.genre(), "");
    assert.deepEqual(f.selected("status"), ["done"]);
  } finally { f.cleanup(); }
});

test("豆瓣展馆和目录切换沿用当前数据，历史返回不重复请求", async () => {
  const f = doubanFilterFixture("", { deferItems: true });
  try {
    f.requests[0].resolve(doubanPage(1));
    await f.settle();
    f.click("view", "list");
    assert.equal(f.requests.length, 1);
    assert.equal(f.url().searchParams.get("view"), "list");
    assert.deepEqual(f.selected("view"), ["list"]);
    assert.equal(f.panel("[data-douban-list]").children[0].name, "Page 1");
    assert.equal(f.panel("[data-douban-feature]").hidden, true);
    f.restore("?page=1&status=done");
    assert.deepEqual(f.selected("view"), ["gallery"]);
    assert.equal(f.panel("[data-douban-feature]").children[0].name, "Page 1");
    assert.equal(f.requests.length, 1);
  } finally { f.cleanup(); }
});

function doubanPage(page, totalPages = 2) {
  return { items: [{ name: `Page ${page}` }], page, total: totalPages * 20,
    totalPages, hasPrevious: page > 1, hasNext: page < totalPages };
}

for (const [action, initial, destination] of [["next", 1, 2], ["prev", 2, 1]]) {
  test(`豆瓣 ${action} 连点只请求一次且终点禁止越界`, async () => {
    const f = doubanFilterFixture(`?page=${initial}`, { deferItems: true });
    try {
      f.requests[0].resolve(doubanPage(initial));
      await f.settle();
      assert.equal(f.pageButton(action).disabled, false);
      f.clickAction(action);
      assert.equal(f.requests.length, 2);
      assert.equal(f.requests[1].url.searchParams.get("page"), String(destination));
      assert.equal(f.pageButton("prev").disabled, true);
      assert.equal(f.pageButton("next").disabled, true);
      f.clickAction(action);
      assert.equal(f.requests.length, 2, "pending pagination cannot move the requested page again");
      f.requests[1].resolve(doubanPage(destination));
      await f.settle();
      assert.equal(f.pageSummary(), `${destination} / 2`);
      assert.equal(f.pageButton(action).disabled, true);
      f.clickAction(action);
      assert.equal(f.requests.length, 2, "terminal pagination cannot request beyond the list boundary");
    } finally { f.cleanup(); }
  });
}

test("豆瓣翻页等待时仍能筛选，旧响应不会解除新请求的翻页锁", async () => {
  const f = doubanFilterFixture("", { deferItems: true });
  try {
    f.requests[0].resolve(doubanPage(1));
    await f.settle();
    f.clickAction("next");
    f.click("type", "book");
    assert.equal(f.requests[1].signal.aborted, true);
    assert.equal(f.requests[2].url.searchParams.get("type"), "book");
    assert.equal(f.requests[2].url.searchParams.get("page"), "1");
    f.requests[1].resolve(doubanPage(2));
    await f.settle();
    assert.equal(f.pageButton("next").disabled, true);
    f.requests[2].resolve(doubanPage(1));
    await f.settle();
    assert.equal(f.pageButton("next").disabled, false);
    assert.equal(f.pageButton("prev").disabled, true);
    assert.equal(f.pageSummary(), "1 / 2");
  } finally { f.cleanup(); }
});

test("豆瓣翻页失败可重试，重试成功恢复当前页边界", async () => {
  const f = doubanFilterFixture("", { deferItems: true });
  try {
    f.requests[0].resolve(doubanPage(1));
    await f.settle();
    f.clickAction("next");
    f.requests[1].reject(new Error("fixture network failure"));
    await f.settle();
    assert.equal(f.panel("[data-douban-error]").hidden, false);
    f.clickAction("retry");
    assert.equal(f.requests[2].url.searchParams.get("page"), "2");
    f.requests[2].resolve(doubanPage(2));
    await f.settle();
    assert.equal(f.panel("[data-douban-error]").hidden, true);
    assert.equal(f.pageButton("prev").disabled, false);
    assert.equal(f.pageButton("next").disabled, true);
  } finally { f.cleanup(); }
});
