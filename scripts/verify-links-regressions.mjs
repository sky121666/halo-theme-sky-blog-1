#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { normalizeLinkCapabilities, normalizeLinksState } from "../src/apps/links/runtime.js";
import "./verify-links-history.mjs";
import "./verify-links-focus.mjs";
import "./verify-links-navigation.mjs";

const runtime = fs.readFileSync(new URL("../src/apps/links/runtime.js", import.meta.url), "utf8");
function part(start, end) {
  const first = runtime.indexOf(start);
  const last = runtime.indexOf(end, first + start.length);
  assert(first >= 0 && last > first, `Missing production function boundary: ${start}`);
  return runtime.slice(first, last);
}

test("the application is a routable view alongside the directory and RSS", () => {
  const root = { dataset: {} };
  const state = { route: {} };
  const views = ["links", "friends", "apply"];
  const panels = views.map((view) => ({ dataset: { linksViewPanel: view }, hidden: false }));
  const tabs = ["links", "friends"].map((view) => ({
    dataset: { linksViewLink: view },
    setAttribute(name, value) { this[name] = value; },
    removeAttribute(name) { delete this[name]; },
  }));
  const comments = { hidden: false };
  const render = part("  function renderPanels()", "  function renderLinksView()");
  const renderPanels = vm.runInNewContext(`(function () { ${render} return renderPanels; })()`, {
    root, state, panels, tabs, comments,
  });
  for (const [view, active] of [["friends", "friends"], ["apply", "apply"], ["board", "links"], ["", "links"]]) {
    state.route = { view };
    renderPanels();
    assert.equal(root.dataset.linksActiveView, active);
    assert.deepEqual(panels.map((panel) => panel.hidden), views.map((name) => name !== active));
    assert.deepEqual(tabs.map((tab) => tab["aria-current"]), tabs.map((tab) => (tab.dataset.linksViewLink === active ? "page" : undefined)));
    assert.equal(comments.hidden, active !== "links");
  }
});

test("group changes update the current tab and forward a normalized route to the catalog", () => {
  const tabs = ["all", "empty", "friends"].map((key) => ({
    dataset: { linkGroupFilter: key }, classList: { toggle() {} },
    setAttribute(name, value) { this[name] = value; }, removeAttribute(name) { delete this[name]; },
  }));
  const missing = { hidden: true };
  const root = { querySelectorAll: () => tabs, querySelector: () => missing };
  const state = { route: {} };
  const calls = [];
  const render = part("  function renderLinksView()", "  function activeFeedRequest()");
  const normalize = part("  function normalizeRoute(", "  function setRoute(");
  const api = vm.runInNewContext(`(function () { ${render} ${normalize} return { renderLinksView, normalizeRoute }; })()`, {
    root, state, directory: { render: (route) => calls.push(route) },
    directoryCapabilities: {}, normalizeLinksState, stringValue: (value) => String(value ?? "").trim(),
    routeContext: () => ({ groups: new Set(["empty", "friends"]) }), syncLinkDialog() {},
  });
  for (const [requested, current] of [["", "all"], ["empty", "empty"], ["missing", "all"], ["friends", "friends"]]) {
    state.route = api.normalizeRoute({ group: requested }).state;
    api.renderLinksView();
    assert.equal(calls.at(-1), state.route);
    assert.deepEqual(tabs.filter((tab) => tab["aria-current"] === "page").map((tab) => tab.dataset.linkGroupFilter), [current]);
    assert.equal(missing.hidden, requested !== "missing");
  }
});

class Node {
  constructor(tag = "div") {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.dataset = {};
    this.attributes = {};
    this.hidden = false;
    this.style = {};
    this.className = "";
    this.textContent = "";
    this.isConnected = true;
    this.classList = { add() {}, remove() {}, toggle() {} };
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }
  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  append(...children) {
    children.forEach((child) => this.appendChild(child));
  }
  get nextElementSibling() {
    const siblings = this.parentNode?.children || [];
    return siblings[siblings.indexOf(this) + 1] || null;
  }
  matches(selector) {
    return selector === "[data-feed-avatar-image]" && Object.hasOwn(this.dataset, "feedAvatarImage");
  }
}
const fakeDocument = {
  createElement: (tag) => new Node(tag),
  createTextNode: (text) => Object.assign(new Node("#text"), { textContent: text }),
};
function flatten(node) {
  return [node, ...node.children.flatMap(flatten)];
}
function rowFixture(protectedMode, logo = "https://example.test/logo.png", { source, summary = "" } = {}) {
  const defs = part("function icon(className)", "export function mountLinksApp(");
  const create = part("  function createFeedRow(", "  function setText(");
  const controller = new AbortController();
  const state = { route: {}, feedActionBusy: new Set() };
  const ctx = {
    document: fakeDocument,
    state,
    signal: controller.signal,
    feedSources: new Map(source ? [["site-1", source]] : []),
    formatDate: (value) => value,
  };
  const fn = vm.runInNewContext(`(function () { ${defs} ${create} return createFeedRow; })()`, ctx);
  const item = {
    id: "item-1",
    linkName: "site-1",
    title: "文章",
    summary,
    url: "https://example.test/post",
    author: "作者",
    authorLogo: logo,
    read: false,
    readLater: false,
    favorite: false,
  };
  return { row: fn(item, { protectedMode }), controller };
}

test("public readers get the original article link and no protected controls", () => {
  const { row } = rowFixture(false);
  const nodes = flatten(row);
  assert(nodes.some((node) => node.tagName === "A" && node.href === "https://example.test/post"));
  assert(!nodes.some((node) => node.dataset.feedOpen || node.dataset.feedToggle));
  assert(!nodes.some((node) => node.className === "links-dot-unread"));
});

test("feed previews show the summary and use the source label once when it equals the author", () => {
  const { row } = rowFixture(true, "", { source: { name: "作者" }, summary: "文章的第一段" });
  const nodes = flatten(row);
  assert(nodes.some((node) => node.className.includes("links-feed-summary") && node.textContent === "文章的第一段"));
  assert.equal(nodes.find((node) => node.className.includes("links-feed-meta")).children[0].textContent, "作者");
  assert(nodes.some((node) => node.className.includes("links-avatar-initial") && node.textContent === "作"));
});

test("all readers can visit the original, and only view and manage roles get internal RSS controls", () => {
  const user = { metadata: { name: "reader" } };
  for (const [permissions, canRead] of [
    [{ uiPermissions: ["plugin:links:view"] }, true],
    [{ uiPermissions: ["plugin:links:manage"] }, true],
    [{ permissions: [{ metadata: { name: "role-template-link-view" } }] }, true],
    [{ uiPermissions: [] }, false],
  ]) {
    const capabilities = normalizeLinkCapabilities(permissions, user);
    assert.equal(capabilities.canReadFeed, canRead);
    const nodes = flatten(rowFixture(capabilities.canReadFeed).row);
    assert.equal(
      nodes.some((node) => node.dataset.feedOpen === "item-1"),
      canRead,
    );
    assert.equal(
      nodes.some((node) => node.tagName === "A" && node.href === "https://example.test/post" && Object.hasOwn(node.dataset, "feedOriginal")),
      true,
    );
  }
});

test("an absent author avatar keeps the RSS fallback without creating an image", () => {
  const nodes = flatten(rowFixture(true, "").row);
  assert(!nodes.some((node) => node.tagName === "IMG"));
  assert(nodes.some((node) => node.className.includes("icon-[heroicons--rss]") && !node.hidden));
});

test("feed rows retain an RSS fallback while an avatar is present", () => {
  const { row } = rowFixture(true);
  const nodes = flatten(row);
  const image = nodes.find((node) => node.tagName === "IMG");
  const fallback = nodes.find((node) => node.className.includes("icon-[heroicons--rss]"));
  assert(image, "expected an image for an author logo");
  assert(fallback, "broken or pending avatar needs a visible RSS fallback");
  assert.equal(image.hidden, false, "lazy-loaded images need a layout box while the request is pending");
  assert.equal(image.style.opacity, "0");
  assert.equal(fallback.hidden, false);
});

function detailFixture({
  host = true,
  openFails = false,
  protectedMode = true,
  scope = "all",
  connected = true,
  missingTitle = false,
} = {}) {
  const dialog = host
    ? {
        open: false,
        isConnected: connected,
        showModal() {
          if (openFails) throw new Error("cannot open");
          this.open = true;
        },
        setAttribute() {
          if (openFails) throw new Error("cannot open");
          this.open = true;
        },
        close() {
          this.open = false;
        },
      }
    : null;
  const nodes = Object.fromEntries(
    ["title", "author", "time", "summary", "visit"].map((key) => [key, { textContent: "", hidden: false }]),
  );
  const buttons = ["favorite", "later", "read"].map((field) => {
    const label = { textContent: "" };
    return {
      dataset: { feedDetailToggle: field },
      label,
      attributes: {},
      setAttribute(key, value) {
        this.attributes[key] = String(value);
      },
      querySelector() {
        return label;
      },
    };
  });
  const root = {
    querySelector(selector) {
      if (selector === "[data-feed-detail-dialog]") return dialog;
      const match = selector.match(/^\[data-feed-detail-(title|author|time|summary|visit)\]$/);
      if (match?.[1] === "title" && missingTitle) return null;
      return match ? nodes[match[1]] : null;
    },
    contains: () => connected,
    querySelectorAll(selector) {
      return selector === "[data-feed-detail-toggle]" ? buttons : [];
    },
  };
  const item = {
    id: "item-1",
    title: "示例文章",
    url: "https://example.test/post",
    author: "作者",
    publishedAt: "2026-10-28T00:00:00Z",
    summary: "摘要",
    read: false,
    readLater: true,
    favorite: true,
  };
  const state = {
    route: { view: "friends", scope, itemId: item.id },
    feedDetails: new Map(),
    autoMarked: new Set(),
    feedActionBusy: new Set(),
    feedDetailItemId: "",
  };
  const feed = { items: [item] };
  const calls = [];
  const helpers = part("  function setText(", "  function syncLinkDialog()");
  const sync = part("  function syncFeedDialog(request)", "  async function setFeedFlag(");
  const context = {
    root,
    state,
    feed,
    feedSources: new Map(),
    programmaticDialogCloses: new WeakMap(),
    capabilities: { canReadFeed: protectedMode },
    motion: { revealDialog() {} },
    queueMicrotask,
    formatDate: () => "2026-10-28",
    normalizeHttpUrl: (value) => value,
    setFeedFlag(id, field, value) {
      calls.push({
        id,
        field,
        value,
        open: dialog?.open === true,
        title: nodes.title.textContent,
        url: nodes.visit.href,
      });
    },
    signal: new AbortController().signal,
  };
  const run = vm.runInNewContext(`(function () { ${helpers} ${sync} return syncFeedDialog; })()`, context);
  return { run: () => run({ protectedMode }), dialog, nodes, buttons, calls, state, item, feed };
}

test("authorized RSS detail opens populated content before automatic state changes", () => {
  const fixture = detailFixture();
  fixture.run();
  assert.equal(fixture.dialog.open, true);
  assert.equal(fixture.nodes.title.textContent, "示例文章");
  assert.equal(fixture.nodes.author.textContent, "作者");
  assert.equal(fixture.nodes.summary.textContent, "摘要");
  assert.equal(fixture.nodes.visit.href, "https://example.test/post");
  assert.equal(
    fixture.buttons.find((button) => button.dataset.feedDetailToggle === "favorite").dataset.feedId,
    "item-1",
  );
  assert.equal(
    fixture.buttons.find((button) => button.dataset.feedDetailToggle === "favorite").attributes["aria-pressed"],
    "true",
  );
  assert.deepEqual(
    fixture.calls.map(({ field, value }) => [field, value]),
    [
      ["read", true],
      ["later", false],
    ],
  );
  assert(
    fixture.calls.every((call) => call.open && call.title === "示例文章" && call.url === "https://example.test/post"),
  );
  fixture.run();
  assert.equal(fixture.calls.length, 2, "re-rendering an open item must not repeat automatic changes");
});

for (const options of [
  { host: false },
  { openFails: true },
  { protectedMode: false },
  { connected: false },
  { missingTitle: true },
]) {
  test(`RSS detail does not write when it cannot open (${JSON.stringify(options)})`, () => {
    const fixture = detailFixture(options);
    assert.doesNotThrow(() => fixture.run());
    assert.equal(fixture.dialog?.open || false, false);
    assert.equal(fixture.calls.length, 0);
  });
}

test("changing an item in the current unread scope does not close its open detail", async () => {
  const source = part("  async function setFeedFlag(", "  function applyFormValues(");
  const item = { id: "item-1", read: false, favorite: false, readLater: false };
  const state = {
    route: { view: "friends", scope: "unread", itemId: item.id },
    feedActionBusy: new Set(),
    feedFlagChanges: new Map(),
    feedFlagRevision: 0,
  };
  const feed = { items: [item], status: "ready" };
  const calls = [];
  const fn = vm.runInNewContext(`(${source.trim()})`, {
    capabilities: { canReadFeed: true },
    state,
    feed,
    URL,
    LINK_FEED_CONSOLE_API: "/apis/console.api.link.halo.run/v1alpha1/rss/items",
    window: { location: { origin: "https://halo.test" } },
    buildCsrfHeaders: () => ({}),
    signal: new AbortController().signal,
    activeFeedRequest: () => ({}),
    renderFeedResults() {},
    refreshUnreadCount() {},
    toast() {},
    navigate: (...args) => calls.push(["navigate", ...args]),
    fetch: async (url, options) => {
      calls.push(["request", url.href, options.method]);
      return { ok: true };
    },
  });
  await fn(item.id, "read", true, { quiet: true });
  assert.equal(item.read, true);
  assert.equal(feed.items.length, 1);
  assert(!calls.some((call) => call[0] === "navigate"));
  assert(
    calls.some((call) => call[0] === "request" && call[1].endsWith("/item-1/read?read=true") && call[2] === "POST"),
  );
});

test("a direct RSS detail waits for the protected feed instead of trusting public prefetched flags", () => {
  const source = part("  function captureFeedFocus(list)", "  function createFeedRow(");
  const keySource = part("function feedKey(", "function safeJsonResponse(");
  const state = {
    route: { view: "friends", scope: "all", itemId: "item-1" },
    feedDetailItemId: "",
    feedActionBusy: new Set(),
    autoMarked: new Set(),
  };
  const feed = { key: "public:all", items: [{ id: "item-1", read: false, readLater: false }], status: "ready" };
  const calls = [];
  const request = { scope: "all", protectedMode: true };
  const run = vm.runInNewContext(`(function () { ${keySource} ${source} return renderFeedResults; })()`, {
    state,
    feed,
    root: { querySelector: () => null },
    VALID_SCOPES: new Set(["all", "unread", "favorite", "later"]),
    syncFeedDialog: (value) => calls.push(value),
  });
  run(request);
  assert.equal(calls.at(-1), null, "public items do not contain authoritative personal status");
  feed.key = "console:all";
  run(request);
  assert.equal(calls.at(-1), request);
});

test("reopening a detail permits retry when its status remains unchanged", () => {
  const fixture = detailFixture();
  fixture.run();
  fixture.state.route.itemId = "";
  fixture.run();
  fixture.state.route.itemId = fixture.item.id;
  fixture.run();
  assert.equal(fixture.dialog.open, true);
  assert.equal(fixture.calls.length, 4);
});

test("a failed protected status request restores the old state and allows retry", async () => {
  const source = part("  async function setFeedFlag(", "  function applyFormValues(");
  const item = { id: "item-1", read: false, favorite: false, readLater: false };
  const state = {
    route: { view: "friends", scope: "unread", itemId: item.id },
    feedActionBusy: new Set(),
    feedFlagChanges: new Map(),
    feedFlagRevision: 0,
  };
  const feed = { items: [item], status: "ready" };
  let succeeds = false;
  let requests = 0;
  const fn = vm.runInNewContext(`(${source.trim()})`, {
    capabilities: { canReadFeed: true },
    state,
    feed,
    URL,
    LINK_FEED_CONSOLE_API: "/apis/console.api.link.halo.run/v1alpha1/rss/items",
    window: { location: { origin: "https://halo.test" } },
    buildCsrfHeaders: () => ({}),
    signal: new AbortController().signal,
    activeFeedRequest: () => ({}),
    renderFeedResults() {},
    refreshUnreadCount() {},
    toast() {},
    httpError: () => new Error("status save failed"),
    responseMessage: async () => "",
    fetch: async () => {
      requests += 1;
      return { ok: succeeds, status: succeeds ? 200 : 500 };
    },
  });
  await fn(item.id, "read", true, { quiet: true });
  assert.equal(item.read, false);
  assert.equal(state.feedActionBusy.size, 0);
  assert.equal(feed.items.length, 1);
  succeeds = true;
  await fn(item.id, "read", true, { quiet: true });
  assert.equal(item.read, true);
  assert.equal(requests, 2);
});

test("closing an already marked detail removes it from the unread filter", () => {
  const source = part("  function captureFeedFocus(list)", "  function createFeedRow(");
  const keySource = part("function feedKey(", "function safeJsonResponse(");
  const state = {
    route: { view: "friends", scope: "unread" },
    feedDetailItemId: "item-1",
    feedActionBusy: new Set(),
    autoMarked: new Set(["item-1"]),
  };
  const feed = { key: "console:unread", items: [{ id: "item-1", read: true }], status: "ready" };
  const run = vm.runInNewContext(`(function () { ${keySource} ${source} return renderFeedResults; })()`, {
    state,
    feed,
    root: { querySelector: () => null },
    VALID_SCOPES: new Set(["all", "unread", "favorite", "later"]),
    syncFeedDialog() {},
  });
  run({ scope: "unread", protectedMode: true });
  assert.equal(feed.items.length, 0);
  assert.equal(feed.status, "empty");
});

test("feed avatar responds to loading, failure, and page teardown", () => {
  const source = part("  function syncFeedAvatar(image)", '  root.addEventListener(\n    "click"');
  const controller = new AbortController();
  const fallback = { hidden: false, matches: (selector) => selector === "[data-feed-avatar-fallback]" };
  const image = {
    hidden: true,
    style: {},
    complete: false,
    naturalWidth: 0,
    nextElementSibling: fallback,
    matches: (selector) => selector === "[data-feed-avatar-image]",
  };
  let connected = true;
  const listeners = new Map();
  const root = {
    contains: () => connected,
    querySelectorAll: () => [image],
    addEventListener(type, callback, options) {
      assert.equal(options.capture, true);
      listeners.set(type, (event) => {
        if (!options.signal.aborted) callback(event);
      });
    },
  };
  vm.runInNewContext(`(function () { ${source} })()`, { root, signal: controller.signal });
  image.complete = true;
  image.naturalWidth = 40;
  listeners.get("load")({ target: image });
  assert.equal(image.hidden, false);
  assert.equal(fallback.hidden, true);
  image.naturalWidth = 0;
  listeners.get("error")({ target: image });
  assert.equal(image.hidden, true);
  assert.equal(fallback.hidden, false);
  connected = false;
  image.naturalWidth = 40;
  listeners.get("load")({ target: image });
  assert.equal(image.hidden, true, "events from replaced rows must not change the current page");
  connected = true;
  controller.abort();
  listeners.get("load")({ target: image });
  assert.equal(image.hidden, true, "events after page teardown must be ignored");
});

test("a cached SSR avatar is synchronized when listeners are installed", () => {
  const source = part("  function syncFeedAvatar(image)", '  root.addEventListener(\n    "click"');
  const fallback = { hidden: false, matches: (selector) => selector === "[data-feed-avatar-fallback]" };
  const image = {
    hidden: true,
    style: {},
    complete: true,
    naturalWidth: 20,
    nextElementSibling: fallback,
    matches: (selector) => selector === "[data-feed-avatar-image]",
  };
  const root = { contains: () => true, querySelectorAll: () => [image], addEventListener() {} };
  vm.runInNewContext(`(function () { ${source} })()`, { root, signal: new AbortController().signal });
  assert.equal(image.hidden, false);
  assert.equal(fallback.hidden, true);
});

test("a direct itemId on the default friends view opens in the all scope", async () => {
  const { normalizeLinksState } = await import("../src/apps/links/runtime.js");
  const result = normalizeLinksState({ view: "friends", itemId: "item-1" }, { canReadFeed: true });
  assert.deepEqual(result.state, { view: "friends", scope: "all", itemId: "item-1" });
});

test("a delayed programmatic close cannot erase a reopened RSS detail route", async () => {
  const helpers = part("  function showDialog(dialog)", "  function syncLinkDialog()");
  const listeners = part("  const linkDialog = root.querySelector", '  window.addEventListener(\n    "popstate"');
  let onClose;
  const dialog = {
    open: true,
    close() {
      this.open = false;
    },
    addEventListener(type, handler) {
      if (type === "close") onClose = handler;
    },
  };
  const state = { route: { view: "friends", scope: "all", itemId: "item-1" }, dialogSync: false };
  const navigations = [];
  const root = { querySelector: (selector) => (selector === "[data-feed-detail-dialog]" ? dialog : null) };
  const close = vm.runInNewContext(`(function () { ${helpers} ${listeners} return closeDialog; })()`, {
    root,
    state,
    signal: new AbortController().signal,
    queueMicrotask,
    programmaticDialogCloses: new WeakMap(),
    navigate: (...args) => navigations.push(args),
    document: { activeElement: null },
    restoreFeedFocus() {},
  });
  close(dialog);
  await Promise.resolve();
  dialog.open = true;
  onClose();
  assert.equal(navigations.length, 0);
  dialog.open = false;
  onClose();
  assert.equal(navigations.length, 1, "a subsequent user close must still clear the route");
});
