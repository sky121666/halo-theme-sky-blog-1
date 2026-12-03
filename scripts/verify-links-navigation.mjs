import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { setImmediate as nextTurn } from "node:timers/promises";
import { createHistoryRecord, updateHistoryRecord } from "swup";
import { isSameLinksResource } from "../src/apps/links/history.js";
import { ignoreDocumentVisit, resolveThemeUrl } from "../src/common/js/navigation-policy.js";
import { collectionCanonical } from "../src/common/js/collection-canonical.js";

const origin = "https://halo.test";

test("Links filter and detail URLs are local, preserving preview and server filters", () => {
  const old = "/links?preview-theme=sky&server=1&view=links";
  const local = "/links?view=friends&itemId=5&server=1&preview-theme=sky";
  assert.equal(resolveThemeUrl(old, origin), resolveThemeUrl(local, origin));
  assert.ok(isSameLinksResource(origin + old, origin + local));
  for (const different of ["/archives", "/links?preview-theme=other&server=1", "/links?server=2&preview-theme=sky"]) {
    assert.notEqual(resolveThemeUrl(old, origin), resolveThemeUrl(different, origin));
    assert.equal(isSameLinksResource(origin + old, origin + different), false);
  }
});

test("Douban uses its client API query and keeps independent server query and preview", () => {
  assert.equal(resolveThemeUrl("/douban?page=2&status=done&genre=TV&preview-theme=sky", origin),
    "/douban?preview-theme=sky");
  assert.equal(resolveThemeUrl("/douban?account=1&preview-theme=sky", origin),
    "/douban?account=1&preview-theme=sky");
});

test("Equipment page history keeps the group, plugin page and theme preview when turning one card", () => {
  const page = "/equipments/page/2?group=desk&preview-theme=sky";
  assert.equal(resolveThemeUrl(page + "&piece=second", origin), page);
  for (const other of ["/equipments?group=desk&preview-theme=sky", "/equipments/page/2?group=studio&preview-theme=sky",
    "/equipments/page/2?group=desk&preview-theme=other"]) {
    assert.notEqual(resolveThemeUrl(page, origin), resolveThemeUrl(other, origin));
  }
});

test("scope links use Swup's history record format and preserve the current URL on revisit", (t) => {
  let current;
  const previous = globalThis.window;
  globalThis.window = {
    history: {
      get state() { return current; },
      pushState(data) { current = data; },
      replaceState(data) { current = data; },
    }
  };
  t.after(() => {
    if (previous) globalThis.window = previous;
    else delete globalThis.window;
  });
  createHistoryRecord("/links?view=friends&preview-theme=sky");
  assert.equal(current.source, "swup");
  updateHistoryRecord("/links?view=friends&itemId=5&preview-theme=sky");
  assert.equal(current.url, "/links?view=friends&itemId=5&preview-theme=sky");
});

test("auth, independent apps, and opt-out links retain a full-document lifecycle", () => {
  for (const route of ["/login", "/uc/profile", "/dishes", "/schedule-calendar/view", "https://example.test"]) {
    assert.equal(ignoreDocumentVisit(route, origin), true);
  }
  assert.equal(ignoreDocumentVisit("/schedule-calendar-example", origin), false);
  assert.equal(ignoreDocumentVisit("/links", origin, { closest: () => ({}) }), true);
});

test("XML feeds and sitemaps open as documents while content links still use Swup", () => {
  for (const route of [
    "/feed.xml", "/rss.xml", "/feed/categories/news.xml", "/feed/authors/sky.xml",
    "/sitemap.xml", "/sitemap-posts.XML?v=1", "/updates.atom", "/site.rss",
  ]) {
    assert.equal(ignoreDocumentVisit(route, origin), true, route);
  }
  for (const route of ["/links?view=friends", "/archives?download=sitemap.xml", "/sitemap.xml-preview"]) {
    assert.equal(ignoreDocumentVisit(route, origin), false, route);
  }
});

test("collection canonical follows the actual server page and ignores malformed aliases", () => {
  const content = (data, sections = []) => ({
    dataset: data,
    querySelectorAll: () => sections,
    querySelector: () => null,
  });
  const tags = content({
    collectionBase: "/tags",
    collectionMode: "query",
    collectionPage: "2",
    collectionTotalPages: "4",
  });
  assert.equal(collectionCanonical(tags, new URL("http://localhost:8090/tags?page=2"), "https://halo.test"),
    "https://halo.test/tags?p=2");
  const first = content({
    collectionBase: "/categories",
    collectionMode: "query",
    collectionPage: "1",
    collectionTotalPages: "4",
  });
  assert.equal(collectionCanonical(first, new URL("https://halo.test/categories?p=abc")), "https://halo.test/categories");
  const moments = content({
    collectionBase: "/moments",
    collectionMode: "path",
    collectionPage: "3",
    collectionTotalPages: "5",
  });
  assert.equal(collectionCanonical(moments, new URL("https://halo.test/moments?owner=sky")), "https://halo.test/moments/page/3");
  const photos = content({
    collectionBase: "/photos",
    collectionMode: "photos",
    collectionPage: "2",
    collectionTotalPages: "5",
    collectionSize: "20",
  });
  assert.equal(collectionCanonical(photos, new URL("https://halo.test/photos?page=2&size=20")), "https://halo.test/photos?page=2&size=20");
  const detail = content({
    collectionBase: "/moments/hello",
    collectionMode: "direct",
    collectionPage: "1",
    collectionTotalPages: "0",
  });
  assert.equal(collectionCanonical(detail, new URL("https://halo.test/moments/hello")), "https://halo.test/moments/hello");
});

test("Swup mounts the declared entry only when its visit replaces the page", { timeout: 5000 }, async (t) => {
  const slowImport = Promise.withResolvers();
  const releaseImport = Promise.withResolvers();
  const abortStarted = Promise.withResolvers();
  const releaseAbort = Promise.withResolvers();
  const waitingForStyles = Promise.withResolvers();
  const releaseStyles = Promise.withResolvers();
  const assets = `${origin}/themes/sky/assets/js/`;
  const mounts = [];
  const registrations = [];
  const imports = [];
  const fixture = {
    slowImport, releaseImport,
    registerShared: () => registrations.push("shared"),
    registerSlow: () => registrations.push("abandoned"),
    transferStyles(incoming, options) {
      const styles = incoming.head.querySelectorAll();
      const urls = styles.map((link) => link.getAttribute("href"));
      for (const link of live.head.querySelectorAll().slice()) {
        if (!urls.includes(link.getAttribute("href")) && !options.persistTags(link)) link.remove();
      }
      for (const url of urls) {
        if (!live.head.querySelectorAll().some((link) => link.getAttribute("href") === url)) live.addStyle(url);
      }
    },
    async awaitStyles(visit) {
      if (visit.to.url !== "/links?layout=plain") return;
      waitingForStyles.resolve();
      await releaseStyles.promise;
    },
    mount(url, { content, signal }) {
      const instance = { url, content, signal, cleanups: 0 };
      mounts.push(instance);
      return () => { instance.cleanups++; };
    },
  };
  const body = { classList: { contains: () => false, toggle() {} } };
  const documentElement = Object.assign(new EventTarget(), { dataset: {}, classList: { add() {}, toggle() {} } });
  function pageDocument(dataset, connected = false) {
    const elements = Object.fromEntries(["#swup", "#swup-page-extras"].map((selector) => {
      const element = {
        dataset,
        hasAttribute: () => false,
        isConnected: connected,
        cloneNode() { return { ...this, isConnected: false }; },
        replaceWith(replacement) {
          this.isConnected = false;
          replacement.isConnected = true;
          live.elements[selector] = replacement;
        },
      };
      return [selector, element];
    }));
    const styles = [];
    function addStyle(url) {
      const link = {
        getAttribute: () => url,
        matches: (selector) => selector.includes("[data-swup-page-style]"),
        remove: () => styles.splice(styles.indexOf(link), 1),
      };
      styles.push(link);
    }
    if (dataset.page === "links") addStyle(`links-${dataset.layout ?? "land"}.css?v=${dataset.pageEntryVersion ?? "legacy"}`);
    return {
      elements, body, documentElement, baseURI: origin, addStyle,
      head: { querySelectorAll: () => styles },
      querySelector: (selector) => elements[selector] ?? null,
      querySelectorAll: () => [],
    };
  }

  const live = Object.assign(new EventTarget(), pageDocument({ page: "index" }, true));
  const initialContainers = Object.values(live.elements);
  const retiredTrees = [];
  const browser = Object.assign(new EventTarget(), {
    location: new URL(origin),
    history: {
      state: { source: "swup", index: 1 },
      pushState(state, title, url) { this.replaceState(state, title, url); },
      replaceState(state, _title, url) { this.state = state; browser.location = new URL(url, origin); },
    },
    scrollTo() {},
  });
  const routes = {
    "/music?view=lyrics": {},
    "/about": { page: "about" },
    "/links?layout=stars": { page: "links", layout: "stars", pageEntry: "links", pageEntryVersion: "3.0.2-qa.73+theme.1" },
    "/links?layout=plain": { page: "links", layout: "silk", pageEntry: "links", pageEntryVersion: "3.0.2-qa.73+theme.1" },
    "/links?layout=legacy": { page: "links" },
    "/links?layout=updated": { page: "links", pageEntry: "links", pageEntryVersion: "3.0.2-qa.74" },
    "/links?layout=invalid": { page: "links", pageEntry: "../about" },
    "/links?layout=invalid-version": { page: "links", pageEntry: "links", pageEntryVersion: "3.0.2#other" },
    "/archives": { page: "archives", pageEntry: "links" },
    "/equipments": { page: "equipment", pageEntry: "equipment-tech", pageEntryVersion: "3.0.2-qa.84" },
    "/equipments?simple": { page: "equipment", pageEntry: "equipment", pageEntryVersion: "3.0.2-qa.84" },
    "/about?wrong-entry": { page: "about", pageEntry: "equipment-tech" },
  };
  for (const [name, value] of Object.entries({
    window: browser,
    document: live,
    Document: EventTarget,
    DOMParser: class { parseFromString(source) { return pageDocument(JSON.parse(source)); } },
    requestAnimationFrame: queueMicrotask,
    skyNavigationFixture: fixture,
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  t.mock.method(globalThis, "fetch", async (url) => ({
    status: 200, url: origin + url, text: async () => JSON.stringify(routes[url]),
  }));

  // Use the real Swup pipeline with in-memory markup and page modules.
  const navigation = new URL("../src/common/navigation.ts", import.meta.url).href;
  const inertPlugin = "export default class { isSwupPlugin = true; mount() {} }";
  const dependencies = new Map([
    ["@swup/a11y-plugin", `export default class { isSwupPlugin = true;
      mount() { this.swup.hooks.on('visit:start', visit => { visit.a11y = {}; }); }
    }`],
    ["@swup/head-plugin", `export default class { isSwupPlugin = true;
      constructor(options) { this.options = options; }
      mount() { this.swup.hooks.before("content:replace", async visit => {
        const fixture = globalThis.skyNavigationFixture;
        fixture.transferStyles(visit.to.document, this.options);
        await fixture.awaitStyles(visit);
      }); }
    }`], ["@swup/scroll-plugin", inertPlugin], ["@swup/progress-plugin", inertPlugin],
    ["./js/base.js", "export const mountPageEffects = () => () => {};"],
    ["./js/plugin-page.js", `export const isNcmPlayerStylesheet = () => false;
      export const preparePluginPage = () => ({});
      export const mountPluginPage = () => {};
    `],
    ["./js/widgets.js", "export const prepareWidgets = () => {}; export const mountWidgets = () => {};"],
    ["../static/js/article-content.js", "export const mountArticleContent = () => {};"],
  ]);
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === navigation && dependencies.has(specifier)) {
        return { url: `data:text/javascript,${encodeURIComponent(dependencies.get(specifier))}`, shortCircuit: true };
      }
      if (specifier.startsWith(origin)) return { url: specifier, shortCircuit: true };
      return next(specifier, context);
    },
    load(url, context, next) {
      if (!url.startsWith(origin)) return next(url, context);
      imports.push(url);
      const slow = new URL(url).pathname.endsWith("/about.js");
      return { format: "module", shortCircuit: true, source: `
        const fixture = globalThis.skyNavigationFixture;
        ${slow ? "fixture.slowImport.resolve(); await fixture.releaseImport.promise;" : ""}
        export const registerAlpine = fixture.${slow ? "registerSlow" : "registerShared"};
        export const mount = (context) => fixture.mount(import.meta.url, context);
      ` };
    },
  });
  t.after(() => hooks.deregister());

  const ready = Promise.withResolvers();
  live.addEventListener("ncm:swup-ready", (event) => ready.resolve(event.detail), { once: true });
  const { startNavigation } = await import(navigation);
  await startNavigation({
    start() { assert.deepEqual(registrations, ["shared"]); },
    destroyTree(root) {
      assert.equal(root.isConnected, false, "a live container still owns its Alpine components");
      retiredTrees.push(root);
    },
  }, `${assets}main.js?v=3.0.2-qa.72`);
  const swup = await ready.promise;
  const [outgoing] = mounts;
  assert.equal(outgoing.url, `${assets}index.js?v=3.0.2-qa.72`);
  async function navigate(path, animate = false) {
    const end = Promise.withResolvers();
    const unsubscribe = swup.hooks.on("visit:end", (visit) => {
      if (visit.to.url !== path) return;
      unsubscribe();
      end.resolve();
    });
    swup.navigate(path, { animate });
    await end.promise;
    await nextTurn();
  }

  // PluginNcm keeps the blog mounted and opens its dialog at page:view.
  swup.hooks.before("visit:transition", (visit) => {
    visit.containers = [];
    visit.meta.ncmMusic = true;
  }, { once: true });
  await navigate("/music?view=lyrics", true);
  assert.equal(swup.visit.animation.animate, false);
  assert.equal(swup.visit.scroll.reset, false);
  assert.equal(swup.visit.a11y.focus, false);
  assert.equal(live.querySelector("#swup"), outgoing.content);
  assert.equal(outgoing.cleanups, 0);
  assert.deepEqual(retiredTrees, []);

  swup.navigate("/about", { animate: false });
  await slowImport.promise;
  swup.hooks.before("visit:abort", () => {
    abortStarted.resolve();
    return releaseAbort.promise;
  }, { once: true, priority: -1 });
  const replacement = navigate("/links?layout=stars");
  await abortStarted.promise;
  releaseImport.resolve();
  await nextTurn();
  try {
    assert.equal(live.querySelector("#swup"), outgoing.content);
    assert.equal(outgoing.signal.aborted, false);
    assert.deepEqual(retiredTrees, []);
    assert.deepEqual(registrations, ["shared"]);
  } finally {
    releaseAbort.resolve();
    await replacement;
  }

  assert.equal(outgoing.signal.aborted, true);
  assert.equal(outgoing.cleanups, 1);
  assert.deepEqual(retiredTrees, initialContainers, "both initial containers must release nested window listeners and teleports");
  assert.equal(mounts.at(-1).url, `${assets}links.js?v=3.0.2-qa.73%2Btheme.1`);
  const previousOwner = mounts.at(-1);
  const plainVisit = navigate("/links?layout=plain");
  await waitingForStyles.promise;
  const stylePaths = () => live.head.querySelectorAll().map((link) => link.getAttribute("href"));
  try {
    assert.equal(previousOwner.signal.aborted, false);
    assert.ok(!retiredTrees.includes(previousOwner.content));
    assert.deepEqual(stylePaths(), ["links-stars.css?v=3.0.2-qa.73+theme.1", "links-silk.css?v=3.0.2-qa.73+theme.1"]);
  } finally {
    releaseStyles.resolve();
    await plainVisit;
  }
  assert.deepEqual(stylePaths(), ["links-silk.css?v=3.0.2-qa.73+theme.1"]);
  assert.equal(previousOwner.cleanups, 1);
  assert.equal(retiredTrees.filter((root) => root === previousOwner.content).length, 1);
  assert.equal(mounts.at(-1).url, `${assets}links.js?v=3.0.2-qa.73%2Btheme.1`);
  await navigate("/links?layout=legacy");
  assert.equal(mounts.at(-1).url, `${assets}links.js?v=3.0.2-qa.72`);
  await navigate("/links?layout=updated");
  assert.equal(mounts.at(-1).url, `${assets}links.js?v=3.0.2-qa.74`);
  const active = mounts.at(-1);
  await navigate("/links?layout=invalid");
  assert.equal(active.signal.aborted, true);
  assert.equal(live.querySelector("#swup").dataset.pageEntry, "../about");
  await navigate("/links?layout=invalid-version");
  await navigate("/archives");
  assert.equal(live.querySelector("#swup").dataset.page, "archives");
  assert.deepEqual(stylePaths(), []);
  assert.equal(imports.length, 5);
  assert.equal(imports.filter((url) => url === `${assets}links.js?v=3.0.2-qa.73%2Btheme.1`).length, 1);
  assert.equal(mounts.length, 5);
  assert.deepEqual(registrations, ["shared"]);

  await navigate("/equipments");
  const holo = mounts.at(-1);
  assert.equal(holo.url, `${assets}equipment.js?v=3.0.2-qa.84`);
  await navigate("/equipments?simple");
  const simple = mounts.at(-1);
  assert.equal(holo.cleanups, 1);
  assert.equal(simple.url, `${assets}equipment.js?v=3.0.2-qa.84`);
  await navigate("/about?wrong-entry");
  assert.equal(simple.signal.aborted, true);
  assert.equal(mounts.at(-1), simple);
});
