import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { test } from "node:test";
import { beginLinkRestore } from "../src/common/js/page.js";
import { createLinksApplyController } from "../src/apps/links/apply-view.js";
import { mountWeatherBackground } from "../src/pages/index/weather-effects.js";
import { initMomentPublishModal } from "../src/pages/moments/moment-publish.js";

function replace(t, target, key, value) {
  const original = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, value });
  t.after(() => original ? Object.defineProperty(target, key, original) : delete target[key]);
}

function mockPage(t, elements = {}) {
  const document = Object.assign(new EventTarget(), {
    getElementById: id => elements[id] ?? null,
    querySelectorAll: () => [],
  });
  const window = Object.assign(new EventTarget(), { clearTimeout, location: new URL("https://theme.test/") });
  replace(t, globalThis, "document", document);
  replace(t, globalThis, "window", window);
  return { window, document };
}

test("返回定位完成、用户操作或离页时释放所有监听，排队中的校正不再滚动", t => {
  const { window } = mockPage(t);
  const scrolls = [];
  window.innerHeight = 600;
  window.scrollBy = position => scrolls.push(position);
  const link = {
    isConnected: true, offsetHeight: 40,
    getClientRects: () => [{}],
    getBoundingClientRect: () => ({ top: 590 }),
  };
  const inputs = ["pointerdown", "keydown", "wheel"];
  for (const reason of [...inputs, "finish", "leave"]) {
    const page = new AbortController();
    const restore = beginLinkRestore(page.signal, link, 900);
    restore.align();
    assert.deepEqual(scrolls.pop(), { top: 30, behavior: "instant" });
    if (reason === "finish") restore.cancel();
    else if (reason === "leave") page.abort();
    else window.dispatchEvent(new Event(reason));
    assert(restore.signal.aborted);
    assert.equal(getEventListeners(page.signal, "abort").length, 0);
    for (const type of inputs) assert.equal(getEventListeners(window, type).length, 0);
    restore.align();
    assert.deepEqual(scrolls, []);
  }
});

test("瞬间批量上传在兼容路径释放失败请求的超时，后续附件可继续", async t => {
  const modal = { dataset: {}, style: { display: "none" }, classList: { add() {} } };
  const feedback = { dataset: {}, classList: { toggle() {} } };
  const { window } = mockPage(t, { "moment-publish-modal": modal, "moments-publish-status": feedback });
  const timers = new Map();
  const signals = [];
  replace(t, AbortSignal, "any", undefined);
  replace(t, globalThis, "setTimeout", (callback, ms) => {
    const timer = Symbol();
    timers.set(timer, ms);
    return timer;
  });
  replace(t, globalThis, "clearTimeout", id => timers.delete(id));
  replace(t, globalThis, "fetch", async (url, { signal }) => {
    if (url.endsWith("/permissions")) return Response.json({ uiPermissions: ["*"] });
    assert(url.endsWith("/upload"));
    signals.push(signal);
    if (signals.length <= 3) return Response.json({}, { status: 413 });
    return Response.json({ status: { permalink: "/ok.png" } });
  });
  const dispose = initMomentPublishModal();
  await new Promise(resolve => setImmediate(resolve));
  const files = Array.from({ length: 4 }, () => new File(["x"], "file.png", { type: "image/png" }));
  await window.handleFileSelect({ target: { files } });
  assert.equal(signals.length, 4);
  assert.match(feedback.textContent, /^部分附件上传失败/);
  assert.equal(feedback.textContent.match(/文件太大/g)?.length, 3);
  assert(!signals.at(-1).aborted);
  assert.deepEqual([...timers.values()], []);
  dispose();
  assert.deepEqual([...timers.values()], []);
});

for (const action of ["identifyApplySite", "submitApplyForm"]) {
  test(`友链 ${action} 离页后不再更新旧按钮`, async t => {
    mockPage(t);
    const page = new AbortController();
    const writes = [];
    const button = {
      set disabled(value) { writes.push(["disabled", value]); },
      setAttribute(name, value) { writes.push([name, value]); },
    };
    const form = {
      elements: { url: { value: "https://example.test/" }, displayName: { value: "Test" } },
      querySelector: selector => ["[data-apply-identify]", "[data-apply-submit]"].includes(selector) ? button : null,
      querySelectorAll: () => [],
    };
    const root = { querySelector: s => s === "[data-link-apply-form]" ? form : s === "[data-apply-identify]" ? button : null };
    replace(t, globalThis, "FormData", class { get(key) { return form.elements[key]?.value; } });
    let pending = 0;
    replace(t, globalThis, "fetch", (_, { signal }) => new Promise((_, reject) => {
      pending++;
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }));
    const state = {};
    const controller = createLinksApplyController({
      root, signal: page.signal, state, capabilities: { canManage: true }, updateApplyAvatar() {},
    });
    const operation = controller[action](form);
    assert(pending > 0 && writes.length > 0);
    writes.length = 0;
    page.abort();
    state.identifyController?.abort();
    await operation;
    assert.deepEqual(writes, []);
    assert(!state.identifyController && !state.applyBusy);
  });
}

test("天气画布首帧失败时释放已注册的观察器和页面事件", t => {
  const { window, document } = mockPage(t);
  const observing = new Set();
  class Observer {
    observe() { observing.add(this); }
    disconnect() { observing.delete(this); }
  }
  replace(t, globalThis, "ResizeObserver", Observer);
  replace(t, globalThis, "IntersectionObserver", Observer);
  const ctx = { setTransform() { throw new Error("first paint"); } };
  let removed = false;
  let canvases = 0;
  document.createElement = () => ({ getContext: () => ++canvases === 1 ? ctx : null, setAttribute() {}, remove() { removed = true; } });
  const layer = { getBoundingClientRect: () => ({ width: 900, height: 500 }), replaceChildren() {} };
  const root = Object.assign(new EventTarget(), {
    closest: () => null,
    dataset: { weatherSource: "manual", weatherPreset: "sunny" },
    querySelector: selector => selector === ".weather-effect-layer" ? layer : null,
  });
  assert.throws(() => mountWeatherBackground(root), /first paint/);
  assert.equal(observing.size, 0);
  assert.equal(getEventListeners(window, "sky-weather-updated").length, 0);
  assert.equal(getEventListeners(document, "visibilitychange").length, 0);
  assert.equal(getEventListeners(root, "pointermove").length, 0);
  assert(removed);
});
