import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCatalogUrl, readCatalogQuery, validateShopPrice } from "../src/pages/shop/catalog-query.js";
import { shouldShowPurchaseBar } from "../src/pages/shop/mobile-purchase.js";
import { mountDetail } from "../src/pages/shop/detail.js";
import { mountTradeBridge } from "../src/pages/shop/trade-bridge.js";
import * as coverStateModule from "../src/pages/shop/cover-state.js";
const { resolveCoverState } = coverStateModule;

test("区分缺封面、未加载、成功和图片加载失败", () => {
  assert.equal(resolveCoverState(null), "missing");
  assert.equal(resolveCoverState({ complete: false, naturalWidth: 0 }), "loading");
  assert.equal(resolveCoverState({ complete: true, naturalWidth: 280 }), "ready");
  assert.equal(resolveCoverState({ complete: true, naturalWidth: 0 }), "failure");
});

const productsUrl = new URL("https://example.test/shop/products");

test("查询保留免费边界、中文搜索与分页", () => {
  const url = new URL("?keyword=%E6%A8%A1%E6%9D%BF&minPrice=0&maxPrice=0&page=3", productsUrl);
  assert.deepEqual(readCatalogQuery(url), {
    keyword: "模板", categoryId: "", sort: "", minPrice: "0", maxPrice: "0", page: 3,
  });
});

test("查询回到第一页时不发送空筛选，保留页面大小", () => {
  const current = new URL("?page=3&size=10&keyword=old&minPrice=1", productsUrl);
  const next = buildCatalogUrl(current, {
    keyword: "", categoryId: "42", sort: "", minPrice: "0", maxPrice: "0", page: 1,
  });
  assert.equal(next.href, "https://example.test/shop/products?size=10&categoryId=42&minPrice=0&maxPrice=0");
  assert.equal(readCatalogQuery(new URL("?page=2.5", productsUrl)).page, 1);
});

test("目录使用官方排序值，旧值回退到默认排序", () => {
  for (const sort of ["id,desc", "minPrice,asc", "minPrice,desc", "title,asc"]) {
    const url = buildCatalogUrl(productsUrl, { sort });
    assert.equal(url.searchParams.get("sort"), sort);
    assert.equal(readCatalogQuery(url).sort, sort);
  }
  const legacy = new URL("?sort=createdAt%2Cdesc&size=10", productsUrl);
  assert.equal(readCatalogQuery(legacy).sort, "");
  assert.equal(buildCatalogUrl(legacy, { sort: "createdAt,desc" }).search, "?size=10");
});

test("价格允许免费或只有一侧限定的小数", () => {
  assert.deepEqual(validateShopPrice({ minPrice: "", maxPrice: "12.75" }), { ok: true, minPrice: "", maxPrice: "12.75" });
  assert.deepEqual(validateShopPrice({ minPrice: "0", maxPrice: "0" }), { ok: true, minPrice: "0", maxPrice: "0" });
});

test("反向和无效价格指向具体字段", () => {
  assert.deepEqual(validateShopPrice({ minPrice: "50", maxPrice: "10" }), { ok: false, field: "maxPrice", reason: "range" });
  for (const minPrice of ["-1", "12.751", "bad", "1e2"]) {
    assert.deepEqual(validateShopPrice({ minPrice, maxPrice: "" }), { ok: false, field: "minPrice", reason: "format" });
  }
});

test("手机购买栏等真实动作完整可见才隐藏，不只判断购买盒露边", () => {
  const viewport = { top: 66, bottom: 780 };
  assert.equal(shouldShowPurchaseBar(true, { top: 1112, bottom: 1160 }, viewport), true);
  assert.equal(shouldShowPurchaseBar(true, { top: 750, bottom: 798 }, viewport), true);
  assert.equal(shouldShowPurchaseBar(true, { top: 680, bottom: 728 }, viewport), false);
});

test("桌面或没有可用动作时不显示移动端购买栏", () => {
  const viewport = { top: 66, bottom: 780 };
  assert.equal(shouldShowPurchaseBar(false, { top: 1112, bottom: 1160 }, viewport), false);
  assert.equal(shouldShowPurchaseBar(true, null, viewport), false);
});

test("取消订单仅在确认框打开后允许一次已有表单提交", () => {
  const control = () => Object.assign(new EventTarget(), { hidden: true, disabled: false, textContent: "" });
  const opener = control(), confirm = control(), dismiss = control(), status = control();
  const attributes = new Map();
  const form = Object.assign(control(), {
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
  });
  const children = new Map([
    ["[data-shop-cancel-form]", form], ["[data-shop-cancel-confirm]", confirm],
    ["[data-shop-cancel-dismiss]", dismiss], ["[data-shop-cancel-status]", status],
  ]);
  const dialog = Object.assign(control(), {
    open: false, showModal() { this.open = true; }, close() { this.open = false; },
    querySelector: (selector) => children.get(selector),
  });
  const root = {
    matches: (selector) => selector === "[data-shop-order]",
    querySelector: (selector) => ({ "[data-shop-cancel-dialog]": dialog, "[data-shop-cancel-open]": opener })[selector],
  };
  const controller = new AbortController();
  const submit = () => form.dispatchEvent(new Event("submit", { cancelable: true }));
  mountDetail({ content: root, signal: controller.signal });
  assert.equal(opener.hidden, false);
  assert.equal(submit(), false);
  opener.dispatchEvent(new Event("click"));
  assert.equal(dialog.open, true);
  assert.equal(submit(), true);
  assert.equal(submit(), false);
  assert.equal(confirm.disabled, true);
  assert.equal(attributes.get("aria-busy"), "true");
  controller.abort();
  assert.equal(dialog.open, false);
  assert.equal(opener.hidden, true);
});

function createReceiveHarness({ fetchImpl, onRead, canReceive = true, href = "http://localhost:8090/shop/order/ORD-1?token=guest1" }) {
  let now = 0;
  let nextTimerId = 1;
  const timers = new Map();
  const setTimer = (fn, ms = 0) => {
    const id = nextTimerId++;
    timers.set(id, { at: now + ms, fn });
    return id;
  };
  const clearTimer = (id) => timers.delete(id);
  const advance = async (ms) => {
    const target = now + ms;
    while (true) {
      let dueId = null;
      let due = null;
      for (const [id, entry] of timers) {
        if (entry.at <= target && (!due || entry.at < due.at)) {
          dueId = id;
          due = entry;
        }
      }
      if (!due) break;
      timers.delete(dueId);
      now = due.at;
      due.fn();
      await Promise.resolve();
    }
    now = target;
    await Promise.resolve();
    await Promise.resolve();
  };

  let focused = null;
  const makeControl = (extra = {}) => {
    const attrs = new Map();
    const styleMap = new Map();
    return Object.assign(new EventTarget(), {
      hidden: false,
      disabled: false,
      textContent: "",
      offsetWidth: 96,
      dataset: {},
      style: {
        getPropertyValue: (k) => styleMap.get(k) ?? "",
        setProperty: (k, v) => styleMap.set(k, String(v)),
        removeProperty: (k) => styleMap.delete(k),
      },
      focus() { focused = this; },
      hasAttribute: (k) => attrs.has(k),
      getAttribute: (k) => attrs.get(k) ?? null,
      setAttribute: (k, v) => attrs.set(k, String(v)),
      removeAttribute: (k) => attrs.delete(k),
      ...extra,
    });
  };

  const buildOrderRoot = (allowReceive) => {
    if (!allowReceive) {
      return Object.assign(makeControl(), {
        matches: (sel) => sel === "[data-shop-order]",
        querySelector: () => null,
        querySelectorAll: () => [],
      });
    }
    const opener = makeControl({ hidden: true });
    const submit = makeControl();
    const dismiss = makeControl();
    const refresh = makeControl({ hidden: true });
    const status = makeControl();
    const form = makeControl({
      action: "http://localhost:8090/apis/uc.api.ecommerce.halo.run/v1alpha1/orders/ORD-1/mark-as-received",
      fields: new Map([["_csrf", "csrf-123"]]),
      querySelector: (sel) => ({
        "button[type=submit]": submit,
        "[data-shop-receive-dismiss]": dismiss,
        "[data-shop-receive-refresh]": refresh,
        "[data-shop-receive-error]": status,
      })[sel] ?? null,
    });
    const dialog = Object.assign(makeControl(), {
      open: false,
      showModal() { this.open = true; },
      close() { this.open = false; },
      querySelector: (sel) => (sel === "[data-shop-receive-form]" ? form : null),
    });
    const root = Object.assign(makeControl(), {
      matches: (sel) => sel === "[data-shop-order]",
      querySelector: (sel) => ({
        "[data-shop-receive-dialog]": dialog,
        "[data-shop-receive-open]": opener,
      })[sel] ?? null,
      querySelectorAll: () => [],
      opener, dialog, form, submit, dismiss, refresh, status,
    });
    return root;
  };

  const root = buildOrderRoot(canReceive);
  return {
    root,
    buildOrderRoot,
    advance,
    getFocused: () => focused,
    withGlobals: async (fn) => {
      const prev = {
        window: globalThis.window,
        location: globalThis.location,
        fetch: globalThis.fetch,
        FormData: globalThis.FormData,
        MutationObserver: globalThis.MutationObserver,
        setTimeout: globalThis.setTimeout,
        clearTimeout: globalThis.clearTimeout,
      };
      const url = new URL(href);
      const loc = {
        href: url.href,
        origin: url.origin,
        pathname: url.pathname,
        search: url.search,
        reload: () => onRead?.("GET", url.pathname + url.search),
        replace: (target) => onRead?.("GET", String(target)),
        assign: (target) => onRead?.("GET", String(target)),
      };
      globalThis.location = loc;
      globalThis.window = { location: loc, fetch: fetchImpl, setTimeout: setTimer, clearTimeout: clearTimer };
      globalThis.fetch = fetchImpl;
      globalThis.setTimeout = setTimer;
      globalThis.clearTimeout = clearTimer;
      globalThis.FormData = class {
        constructor(f) { this._f = f; }
        get(k) { return this._f?.fields?.get(k) ?? null; }
      };
      globalThis.MutationObserver = class { observe() {} disconnect() {} };
      try {
        return await fn();
      } finally {
        Object.assign(globalThis, prev);
      }
    },
  };
}

test("确认收货连点只发一次 POST，超过 15 秒超时后解锁关闭与 Esc 并引导刷新回读", async () => {
  const posts = [];
  const reads = [];
  const harness = createReceiveHarness({
    fetchImpl: (url, options) => {
      posts.push({ url, options });
      return new Promise(() => {});
    },
    onRead: (method, target) => reads.push({ method, target }),
  });

  await harness.withGlobals(async () => {
    const controller = new AbortController();
    const { root } = harness;
    mountTradeBridge({ content: root, signal: controller.signal });
    assert.equal(root.opener.hidden, false);

    root.opener.dispatchEvent(new Event("click"));
    assert.equal(root.dialog.open, true);

    root.form.dispatchEvent(new Event("submit", { cancelable: true }));
    root.form.dispatchEvent(new Event("submit", { cancelable: true }));
    assert.equal(posts.length, 1, "连点确认只允许发送一次 POST");
    assert.equal(posts[0].options.method, "POST");
    assert.equal(posts[0].options.headers["X-XSRF-TOKEN"], "csrf-123");
    assert.match(root.status.textContent, /正在确认收货/);
    assert.equal(root.form.getAttribute("aria-busy"), "true");
    assert.equal(root.dismiss.disabled, true);
    assert.equal(root.dialog.dispatchEvent(new Event("cancel", { cancelable: true })), false, "请求进行中阻止 Esc 关闭");

    await harness.advance(14_999);
    assert.equal(root.form.getAttribute("aria-busy"), "true", "15 秒前继续等待");

    await harness.advance(1);
    assert.equal(posts[0].options.signal.aborted, true, "15 秒上限中止底层挂起请求");
    assert.equal(root.form.getAttribute("aria-busy"), null, "超时后结束忙碌状态");
    assert.equal(root.status.textContent, "暂未确认操作结果，请先刷新订单状态。");
    assert.equal(root.refresh.hidden, false, "显示刷新订单按钮");
    assert.equal(root.dismiss.disabled, false, "恢复关闭按钮");
    assert.equal(root.submit.disabled, true, "未回读前禁止再次直接提交");
    assert.equal(harness.getFocused(), root.refresh, "焦点移至刷新入口");
    assert.equal(root.dialog.dispatchEvent(new Event("cancel", { cancelable: true })), true, "恢复 Esc 退出");

    // 关闭再打开仍提示刷新，不自动重发
    root.dismiss.dispatchEvent(new Event("click"));
    assert.equal(root.dialog.open, false);
    root.opener.dispatchEvent(new Event("click"));
    assert.equal(root.dialog.open, true);
    assert.equal(root.status.textContent, "暂未确认操作结果，请先刷新订单状态。");
    assert.equal(root.submit.disabled, true);
    root.form.dispatchEvent(new Event("submit", { cancelable: true }));
    assert.equal(posts.length, 1, "重新打开后不得自动或重复 POST");

    // 点击刷新走 GET 读取路径，保留游客查询参数
    root.refresh.dispatchEvent(new Event("click"));
    assert.deepEqual(reads, [{ method: "GET", target: "/shop/order/ORD-1?token=guest1" }]);
    assert.equal(posts.length, 1);

    // 分支 A：超时后服务端已归档，回读后的新页面无收货入口
    const archivedRoot = harness.buildOrderRoot(false);
    mountTradeBridge({ content: archivedRoot, signal: new AbortController().signal });
    assert.equal(archivedRoot.querySelector("[data-shop-receive-open]"), null);

    controller.abort();
  });
});

test("确认收货覆盖正常成功、明确拒绝、超时后仍可收货以及离页迟到响应隔离", async () => {
  const posts = [];
  const reads = [];
  let nextResponse = () => Promise.resolve({ ok: false, status: 409 });
  const harness = createReceiveHarness({
    fetchImpl: (url, options) => {
      posts.push({ url, options });
      return nextResponse();
    },
    onRead: (method, target) => reads.push({ method, target }),
  });

  await harness.withGlobals(async () => {
    // 1. 明确拒绝：结束忙碌并要求刷新核对，不盲目重发
    const c1 = new AbortController();
    mountTradeBridge({ content: harness.root, signal: c1.signal });
    harness.root.opener.dispatchEvent(new Event("click"));
    harness.root.form.dispatchEvent(new Event("submit", { cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(harness.root.form.getAttribute("aria-busy"), null);
    assert.equal(harness.root.dismiss.disabled, false);
    assert.equal(harness.root.refresh.hidden, false);
    assert.equal(harness.root.submit.disabled, true);
    c1.abort();

    // 2. 超时/拒绝后回读订单仍允许收货 -> 用户再次确认并正常成功 -> 自动走读取路径回读订单
    nextResponse = () => Promise.resolve({ ok: true, status: 200 });
    const freshStillOpen = harness.buildOrderRoot(true);
    const c2 = new AbortController();
    mountTradeBridge({ content: freshStillOpen, signal: c2.signal });
    freshStillOpen.opener.dispatchEvent(new Event("click"));
    freshStillOpen.form.dispatchEvent(new Event("submit", { cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(posts.length, 2);
    assert.equal(reads.length, 1, "成功后立即重新读取当前订单");
    assert.equal(freshStillOpen.submit.disabled, true, "等待新订单响应期间禁止重复确认");
    c2.abort();

    // 3. 页面离开与 bfcache 后退恢复：迟到响应不得改写新页面
    let resolveLate;
    nextResponse = () => new Promise((resolve) => { resolveLate = resolve; });
    const navRoot = harness.buildOrderRoot(true);
    const page1 = new AbortController();
    mountTradeBridge({ content: navRoot, signal: page1.signal });
    navRoot.opener.dispatchEvent(new Event("click"));
    navRoot.form.dispatchEvent(new Event("submit", { cancelable: true }));
    assert.equal(navRoot.form.getAttribute("aria-busy"), "true");

    // 模拟 pagehide 离开当前页
    page1.abort();
    assert.equal(navRoot.dialog.open, false);
    assert.equal(navRoot.opener.hidden, true);
    assert.equal(navRoot.form.getAttribute("aria-busy"), null, "离页中止时清理残留忙碌状态");
    assert.equal(navRoot.dismiss.disabled, false);

    // 迟到的成功响应到达时，绝不能触发新页面的刷新跳转
    resolveLate({ ok: true, status: 200 });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(reads.length, 1, "迟到响应不能改写新页面");

    // 模拟 bfcache pageshow 重新挂载：仍要求先刷新订单状态
    const page2 = new AbortController();
    mountTradeBridge({ content: navRoot, signal: page2.signal });
    assert.equal(navRoot.opener.hidden, false);
    navRoot.opener.dispatchEvent(new Event("click"));
    assert.equal(navRoot.status.textContent, "暂未确认操作结果，请先刷新订单状态。");
    assert.equal(navRoot.submit.disabled, true);
    assert.equal(navRoot.refresh.hidden, false);
    page2.abort();
  });
});

test("首页精选连续挂载只请求并插入一次，空响应、商城停用与离页迟到响应均不污染首页", async () => {
  assert.equal(typeof coverStateModule.mountHomeShowcase, "function", "需导出可测试的 mountHomeShowcase");
  const { mountHomeShowcase } = coverStateModule;

  const makeShowcaseDom = () => {
    const appended = [];
    const showcase = Object.assign(new EventTarget(), {
      hidden: true,
      dataset: { shopSource: "/shop/products?skyShopShowcase=1" },
      querySelectorAll: () => [],
      matches: () => false,
      append(node) { appended.push(node); },
      appended,
    });
    Object.defineProperty(showcase, "childElementCount", { get: () => appended.length });
    const sibling = { id: "home-posts", intact: true };
    const content = {
      querySelector: (sel) => (sel === "[data-shop-home-showcase]" ? showcase : null),
      sibling,
    };
    return { content, showcase, sibling };
  };

  const prev = {
    fetch: globalThis.fetch,
    DOMParser: globalThis.DOMParser,
    document: globalThis.document,
    MutationObserver: globalThis.MutationObserver,
  };
  globalThis.MutationObserver = class { observe() {} disconnect() {} };
  globalThis.document = { importNode: (node) => ({ imported: true, count: node.childElementCount }) };
  globalThis.DOMParser = class {
    parseFromString(html) {
      const hasCards = html.includes("data-shop-home-source") && html.includes("sky-shop-card");
      return {
        querySelector: (sel) => (sel === "[data-shop-home-source]" && html.includes("data-shop-home-source")
          ? { content: { childElementCount: hasCards ? 1 : 0 } }
          : null),
      };
    }
  };

  try {
    // 1. 连续重复挂载只发一次精选请求并只插入一份
    let showcaseRequests = 0;
    globalThis.fetch = async (url) => {
      if (String(url).includes("/actuator/globalinfo")) {
        return { ok: true, json: async () => ({ shopDisabled: false }) };
      }
      showcaseRequests += 1;
      return {
        ok: true,
        text: async () => '<template data-shop-home-source><section class="sky-shop-shelf"><article class="sky-shop-card"></article></section></template>',
      };
    };
    const dom1 = makeShowcaseDom();
    const c1 = new AbortController();
    mountHomeShowcase({ content: dom1.content, signal: c1.signal });
    mountHomeShowcase({ content: dom1.content, signal: c1.signal });
    await new Promise((r) => setTimeout(r, 15));
    mountHomeShowcase({ content: dom1.content, signal: c1.signal });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(showcaseRequests, 1, "连续进入或重复挂载只请求一次精选片段");
    assert.equal(dom1.showcase.childElementCount, 1, "只挂载一份精选");
    assert.equal(dom1.showcase.hidden, false);
    c1.abort();

    // 2. 空响应或商城停用保持隐藏，不影响相邻模块
    for (const [disabled, html] of [[true, ""], [false, ""]]) {
      globalThis.fetch = async (url) => (String(url).includes("/actuator/globalinfo")
        ? { ok: true, json: async () => ({ shopDisabled: disabled }) }
        : { ok: true, text: async () => html });
      const domEmpty = makeShowcaseDom();
      const cEmpty = new AbortController();
      mountHomeShowcase({ content: domEmpty.content, signal: cEmpty.signal });
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(domEmpty.showcase.hidden, true);
      assert.equal(domEmpty.showcase.childElementCount, 0);
      assert.equal(domEmpty.sibling.intact, true);
      cEmpty.abort();
    }

    // 3. 离页后迟到响应不挂载
    let resolveLateHtml;
    globalThis.fetch = async (url) => {
      if (String(url).includes("/actuator/globalinfo")) {
        return { ok: true, json: async () => ({ shopDisabled: false }) };
      }
      return { ok: true, text: () => new Promise((resolve) => { resolveLateHtml = resolve; }) };
    };
    const domLate = makeShowcaseDom();
    const cLate = new AbortController();
    mountHomeShowcase({ content: domLate.content, signal: cLate.signal });
    await new Promise((r) => setTimeout(r, 10));
    cLate.abort();
    resolveLateHtml('<template data-shop-home-source><section><article class="sky-shop-card"></article></section></template>');
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(domLate.showcase.hidden, true, "迟到响应不展示");
    assert.equal(domLate.showcase.childElementCount, 0, "迟到响应不插入 DOM");
  } finally {
    Object.assign(globalThis, prev);
  }
});
