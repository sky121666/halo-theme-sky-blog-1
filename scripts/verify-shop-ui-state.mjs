import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCatalogUrl, readCatalogQuery, validateShopPrice } from "../src/pages/shop/catalog-query.js";
import { shouldShowPurchaseBar } from "../src/pages/shop/mobile-purchase.js";
import { mountDetail } from "../src/pages/shop/detail.js";
import { resolveCoverState } from "../src/pages/shop/cover-state.js";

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
