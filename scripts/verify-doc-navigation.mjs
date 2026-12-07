#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const modalSource = fs.readFileSync(new URL("../src/common/js/modal-focus.js", import.meta.url), "utf8").replaceAll("export function", "function");
const tocUtils = fs.readFileSync(new URL("../src/common/js/toc-utils.js", import.meta.url), "utf8").replace(/^export /gm, "");
const source = fs.readFileSync(new URL("../src/pages/doc/doc.js", import.meta.url), "utf8");
const tocSource = source.slice(source.indexOf("function initTOC()"), source.indexOf("function initDropdowns()"));
const drawerSource = source.slice(source.indexOf("function initDrawers("), source.indexOf("// 初始化\n"));
const initSource = source.slice(source.indexOf("function init()"), source.indexOf("export function mount("));
const postSource = fs.readFileSync(new URL("../src/pages/post/post.js", import.meta.url), "utf8");
const postManager = postSource.slice(postSource.indexOf("const pageManager ="), postSource.indexOf("const handlePageEnter ="));
const dropdownSource = source.slice(source.indexOf("function initDropdowns()"), source.indexOf("function initSidebarFooterCollision()"));
const selectorsTemplate = fs.readFileSync(new URL("../templates/modules/doc/selectors.html", import.meta.url), "utf8");

test("文档正文页与目录页各自按设置渲染文档菜单抽屉", () => {
  for (const [file, settings] of [["doc.html", "doc_settings"], ["doc-catalog.html", "doc_catalog_settings"]]) {
    const template = fs.readFileSync(new URL(`../templates/${file}`, import.meta.url), "utf8");
    const fragment = `doc-sidebar-drawer(config=\${theme.config?.['plugins']?.['docsme']?.['${settings}']})`;
    assert(template.includes(fragment), `${file} 必须渲染对应的文档菜单抽屉`);
  }
});

// Exercise the production TOC and drawer functions without a Halo server.
// Browser rendering and the Thymeleaf selector fragment require page acceptance.
function element({ html = "", links = [], closeButtons = [], copyFrom } = {}) {
  const classes = new Set();
  const attributes = new Map();
  const events = new EventTarget();
  return {
    get innerHTML() {
      return html;
    },
    set innerHTML(value) {
      html = value;
      if (!value) links = [];
      else if (copyFrom) links = copyFrom.querySelectorAll(".toc-link").map(link => link.cloneNode());
    },
    replaceChildren() { this.innerHTML = ""; },
    appendChild(child) {
      if (child.className?.split(" ").includes("toc-link")) links.push(child);
      else links.push(...child.querySelectorAll(".toc-link"));
      html ||= '<ol class="toc-list"></ol>';
    },
    cloneNode() {
      const copy = Object.assign(element(), { textContent: this.textContent, href: this.href });
      for (const [name, value] of attributes) copy.setAttribute(name, value);
      for (const name of classes) copy.classList.add(name);
      return copy;
    },
    hidden: false,
    dataset: {},
    setAttribute(name, value) {
      attributes.set(name, value);
      if (name === "data-heading-id") this.dataset.headingId = value;
    },
    getAttribute(name) { return attributes.get(name); },
    removeAttribute(name) { attributes.delete(name); },
    focus() {}, closest() { return null; }, contains() { return false; },
    addEventListener: events.addEventListener.bind(events),
    click() { events.dispatchEvent(Object.assign(new Event("click", { cancelable: true }), { button: 0 })); },
    style: { setProperty() {} },
    classList: {
      add: (name) => classes.add(name),
      remove: (name) => classes.delete(name),
      toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
      contains: (name) => classes.has(name),
    },
    querySelector(selector) {
      if (selector === ".toc-link") return links[0] || null;
      if (selector === ".toc-link.active") return links.find(link => link.classList.contains("active")) || null;
      if (selector === ".toc-list") return links.length ? {} : null;
      throw new Error(`Unexpected element selector: ${selector}`);
    },
    querySelectorAll(selector) {
      if (selector.startsWith("a[href]")) return [];
      if (selector === "[data-drawer-close]") return closeButtons;
      assert.equal(selector, ".toc-link");
      return links;
    },
  };
}

function setup({ hasContent = true, hasToc = false, headingIds = [] } = {}) {
  const links = hasToc ? [element()] : [];
  const tocNav = element({ html: hasToc ? '<ol class="toc-list"><li>Introduction</li></ol>' : "", links });
  const closeToc = element();
  const closeSidebar = element();
  const nodes = {
    "toc-nav": tocNav,
    "toc-card": element(),
    "doc-toc-overlay": element(),
    "doc-toc-drawer": element({ closeButtons: [closeToc] }),
    "doc-toc-drawer-nav": element({ copyFrom: tocNav }),
    "doc-sidebar-overlay": element(),
    "doc-sidebar-drawer": element({ closeButtons: [closeSidebar] }),
  };
  const window = Object.assign(new EventTarget(), {
    innerHeight: 844, scrollY: 0, location: new URL("https://halo.test/page"),
    scrollTo({ top }) { this.scrollY = top; this.dispatchEvent(new Event("scroll")); },
  });
  window.history = { replaceState(_, __, href) { window.location = new URL(href, window.location); } };
  const headings = headingIds.map((id, i) => ({
    id, tagName: "H2", textContent: "同名章节", top: 66 + i * 400, isConnected: true,
    hasAttribute: () => false, focus() {},
    getBoundingClientRect() { return { top: this.top - window.scrollY }; },
  }));
  if (hasContent) {
    nodes["article-content"] = {
      querySelectorAll(selector) {
        assert.equal(selector, "h1, h2, h3, h4, h5, h6");
        return headings;
      },
    };
  }
  const triggers = [element(), element()];
  const sidebarTrigger = element();
  const controller = new AbortController();
  const document = Object.assign(new EventTarget(), {
    body: { style: { overflow: "" } },
    documentElement: { scrollHeight: 4800 },
    createElement: () => element(),
    getElementById: id => nodes[id] || headings.find(h => h.id === id) || null,
    querySelector: () => null,
    querySelectorAll(selector) {
      if (['.doc-toc-drawer-trigger', '[data-drawer-open="doc-toc-drawer"]', '[data-drawer-open="post-toc-drawer"]'].includes(selector)) return triggers;
      if (selector === '[data-drawer-open="doc-sidebar-drawer"]') return [sidebarTrigger];
      throw new Error(`Unexpected document selector: ${selector}`);
    },
  });
  const frames = new Map();
  let nextFrame = 0;
  const api = vm.runInNewContext(`${tocUtils}\n${modalSource}\n${tocSource}\n${drawerSource}\n${initSource}\n${postManager}\n({ init, initTOC, initDrawers, pageManager, restoreHeadingFragment });`, {
    window, document, URL, _pageAbort: null, AbortController, getPageSignal: () => controller.signal,
    cleanupDocPage() {}, initDropdowns() {}, initSidebarFooterCollision() {},
    on(target, type, cb) { target.addEventListener(type, cb, { signal: controller.signal }); },
    requestAnimationFrame(cb) { frames.set(++nextFrame, cb); return nextFrame; },
    cancelAnimationFrame(id) { frames.delete(id); },
  });
  function flush() { for (const cb of frames.values()) cb(); frames.clear(); }
  return { ...api, nodes, triggers, closeToc, closeSidebar, sidebarTrigger, controller, document, window, headings, flush };
}

function selectorNavigation({ kind = "version", currentHref, currentBase, targetHref, initializeTimes = 1 }) {
  const selectorTags = [...selectorsTemplate.matchAll(/<div\b[^>]*class="doc-version-selector"[^>]*>/g)];
  const tag = selectorTags[kind === "version" ? 0 : 1]?.[0];
  assert.ok(tag, "Both selector types must remain available in the production fragment");
  const expression = tag.match(/th:attr="data-doc-base=\$\{([^}]+)\}"/)?.[1];
  const base = expression
    ? vm.runInNewContext(expression, {
        currentVersion: { status: { permalink: currentBase } },
        currentLanguage: { link: currentBase },
      })
    : undefined;
  let href = targetHref;
  const link = {
    dataset: {},
    get href() {
      return new URL(href, currentHref).href;
    },
    set href(value) {
      href = value;
    },
    getAttribute(name) {
      assert.equal(name, "href");
      return href;
    },
  };
  const selector = {
    dataset: base == null ? {} : { docBase: base },
    querySelector() { return null; },
    querySelectorAll(query) {
      assert.equal(query, ".doc-version-item[href]");
      return [link];
    },
  };
  const document = {
    querySelectorAll(query) {
      assert.equal(query, ".doc-version-selector");
      return base == null ? [] : [selector];
    },
  };
  const initDropdowns = vm.runInNewContext(`${dropdownSource}\ninitDropdowns;`, {
    document,
    window: { location: new URL(currentHref) },
    URL,
    on() {},
  });
  for (let index = 0; index < initializeTimes; index += 1) initDropdowns();
  return link.href;
}

function selectorInteraction() {
  const handlers = new Map();
  const selectors = Array.from({ length: 4 }, () => {
    const classes = new Set();
    const attributes = new Map();
    const button = {
      focused: false,
      setAttribute(name, value) { attributes.set(name, value); },
      getAttribute(name) { return attributes.get(name); },
      focus() { this.focused = true; },
    };
    const dropdown = {
      id: "",
      classList: {
        contains: name => classes.has(name),
        remove: name => classes.delete(name),
        toggle(name, active) { if (active) classes.add(name); else classes.delete(name); },
      },
    };
    const selector = {
      dataset: {}, button, dropdown,
      querySelector(query) { return query === ".doc-version-btn" ? button : dropdown; },
      contains(node) { return [this, button, dropdown].includes(node); },
    };
    return selector;
  });
  const document = { querySelectorAll: () => selectors };
  const initDropdowns = vm.runInNewContext(`${dropdownSource}\ninitDropdowns;`, {
    document, URL, window: { location: new URL("https://halo.test/docs/project") },
    on(target, type, handler) {
      const events = handlers.get(target) || {};
      events[type] = handler;
      handlers.set(target, events);
    },
  });
  initDropdowns();
  return { selectors, document, fire: (target, type, event = {}) => handlers.get(target)?.[type]?.(event) };
}

test("document selectors expose distinct controlled panels and synchronize expansion on repeated activation", () => {
  const f = selectorInteraction();
  assert.equal(new Set(f.selectors.map(s => s.button.getAttribute("aria-controls"))).size, 4);
  const { button, dropdown } = f.selectors[0];
  assert.equal(button.getAttribute("aria-expanded"), "false");
  f.fire(button, "click");
  assert.equal(button.getAttribute("aria-expanded"), "true");
  assert.equal(dropdown.classList.contains("show"), true);
  f.fire(button, "click");
  assert.equal(button.getAttribute("aria-expanded"), "false");
  assert.equal(dropdown.classList.contains("show"), false);
});

test("Escape closes the inner selector and restores its trigger before the surrounding drawer handles Escape", () => {
  const f = selectorInteraction();
  const selector = f.selectors[0];
  f.fire(selector.button, "click");
  let prevented = false;
  let stopped = false;
  f.fire(selector, "keydown", {
    key: "Escape", preventDefault() { prevented = true; }, stopPropagation() { stopped = true; },
  });
  assert.equal(prevented, true);
  assert.equal(stopped, true);
  assert.equal(selector.dropdown.classList.contains("show"), false);
  assert.equal(selector.button.getAttribute("aria-expanded"), "false");
  assert.equal(selector.button.focused, true);
  prevented = false;
  f.fire(selector, "keydown", { key: "Escape", preventDefault() { prevented = true; } });
  assert.equal(prevented, false, "a second Escape remains available to the enclosing drawer");
});

test("opening another selector and clicking outside close earlier panels with matching accessible state", () => {
  const f = selectorInteraction();
  f.fire(f.selectors[0].button, "click");
  f.fire(f.selectors[1].button, "click");
  assert.equal(f.selectors[0].button.getAttribute("aria-expanded"), "false");
  assert.equal(f.selectors[0].dropdown.classList.contains("show"), false);
  f.fire(f.document, "click", { target: {} });
  assert.ok(f.selectors.every(s => s.button.getAttribute("aria-expanded") === "false"));
  assert.ok(f.selectors.every(s => !s.dropdown.classList.contains("show")));
});

for (const sample of [
  {
    name: "version switching keeps the document suffix and Halo preview link parameters",
    currentHref: "https://halo.test/docs/project/v2/guide/install?preview-theme=theme-sky-blog-1&page=2",
    currentBase: "/docs/project/v2",
    targetHref: "/docs/project/v1?preview-theme=theme-sky-blog-1&source=docs#intro",
    expected: "https://halo.test/docs/project/v1/guide/install?preview-theme=theme-sky-blog-1&source=docs#intro",
  },
  {
    name: "language switching preserves encoded document segments without decoding slashes",
    kind: "language",
    currentHref: "https://halo.test/docs/project/zh/%E5%AE%89%E8%A3%85/a%2Fb",
    currentBase: "/docs/project/zh",
    targetHref: "/docs/project/en",
    expected: "https://halo.test/docs/project/en/%E5%AE%89%E8%A3%85/a%2Fb",
  },
  {
    name: "selector roots and documents may have trailing slashes",
    currentHref: "https://halo.test/docs/project/v2/guide/install/",
    currentBase: "/docs/project/v2/",
    targetHref: "/docs/project/v1/",
    expected: "https://halo.test/docs/project/v1/guide/install/",
  },
  {
    name: "an exact root keeps the supplied target root and its trailing slash",
    currentHref: "https://halo.test/docs/project/v2",
    currentBase: "/docs/project/v2/",
    targetHref: "/docs/project/v1/",
    expected: "https://halo.test/docs/project/v1/",
  },
  {
    name: "a partial path segment does not count as the current version prefix",
    currentHref: "https://halo.test/docs/project/v20/guide",
    currentBase: "/docs/project/v2",
    targetHref: "/docs/project/v1?preview-theme=theme-sky-blog-1",
    expected: "https://halo.test/docs/project/v1?preview-theme=theme-sky-blog-1",
  },
  {
    name: "an encoded slash does not create a version path boundary",
    currentHref: "https://halo.test/docs/project/v2%2Fguide",
    currentBase: "/docs/project/v2",
    targetHref: "/docs/project/v1",
    expected: "https://halo.test/docs/project/v1",
  },
  {
    name: "a prefix found only inside an unrelated path leaves the plugin link unchanged",
    currentHref: "https://halo.test/archive/docs/project/v2/guide",
    currentBase: "/docs/project/v2",
    targetHref: "/docs/project/v1",
    expected: "https://halo.test/docs/project/v1",
  },
  {
    name: "missing current language metadata keeps the plugin-provided link",
    kind: "language",
    currentHref: "https://halo.test/docs/project/zh/guide",
    currentBase: null,
    targetHref: "/docs/project/en",
    expected: "https://halo.test/docs/project/en",
  },
  {
    name: "reinitializing the same selectors does not append the document suffix twice",
    currentHref: "https://halo.test/docs/project/v2/guide/install",
    currentBase: "/docs/project/v2",
    targetHref: "/docs/project/v1",
    initializeTimes: 2,
    expected: "https://halo.test/docs/project/v1/guide/install",
  },
]) {
  test(sample.name, () => {
    assert.equal(selectorNavigation(sample), sample.expected);
  });
}

test("a document without headings hides both TOC entries and its desktop card", () => {
  const state = setup();
  state.initTOC();
  assert.ok(
    state.triggers.every((trigger) => trigger.hidden),
    "bottom and side dock must hide empty TOC entries",
  );
  assert.equal(state.nodes["toc-card"].style.display, "none");
});

test("opening an empty TOC does not show an overlay or lock document scrolling", () => {
  const state = setup();
  state.initDrawers();
  state.triggers[0].click();
  assert.equal(state.nodes["doc-toc-drawer"].classList.contains("open"), false);
  assert.equal(state.nodes["doc-toc-overlay"].classList.contains("open"), false);
  assert.equal(state.document.body.style.overflow, "");
});

test("reinitializing a document without headings clears an earlier TOC before opening", () => {
  const state = setup({ hasToc: true });
  state.nodes["doc-toc-drawer-nav"].innerHTML = "Earlier document";
  state.initTOC();
  state.initDrawers();
  state.triggers[0].click();
  assert.equal(state.nodes["toc-nav"].innerHTML, "");
  assert.equal(state.nodes["doc-toc-drawer-nav"].innerHTML, "");
  assert.equal(state.nodes["doc-toc-drawer"].classList.contains("open"), false);
  assert.equal(state.document.body.style.overflow, "");
});

test("a nonempty TOC still opens with its content and releases scrolling when closed", () => {
  const state = setup({ hasToc: true });
  state.initDrawers();
  state.triggers[0].click();
  assert.equal(state.nodes["doc-toc-drawer"].classList.contains("open"), true);
  assert.equal(state.nodes["doc-toc-drawer-nav"].innerHTML, '<ol class="toc-list"><li>Introduction</li></ol>');
  assert.equal(state.document.body.style.overflow, "hidden");
  assert.ok(state.triggers.every((trigger) => trigger.getAttribute("aria-expanded") === "true"));
  state.closeToc.click();
  assert.ok(state.triggers.every((trigger) => trigger.getAttribute("aria-expanded") === "false"));
  assert.equal(state.nodes["doc-toc-overlay"].classList.contains("open"), false);
  assert.equal(state.document.body.style.overflow, "");
});

test("a catalog without article content retains its document-tree drawer", () => {
  const state = setup({ hasContent: false });
  state.initTOC();
  state.initDrawers();
  state.sidebarTrigger.click();
  assert.equal(state.nodes["doc-sidebar-drawer"].classList.contains("open"), true);
  assert.equal(state.document.body.style.overflow, "hidden");
  state.closeSidebar.click();
  assert.equal(state.nodes["doc-sidebar-drawer"].classList.contains("open"), false);
  assert.equal(state.document.body.style.overflow, "");
});

test("a document visit releases the drawer and its controls on departure", () => {
  const state = setup({ hasToc: true });
  state.initDrawers();
  state.triggers[0].click();
  assert.equal(state.document.body.style.overflow, "hidden");
  state.controller.abort();
  assert.equal(state.document.body.style.overflow, "");
  assert.equal(state.nodes["doc-toc-drawer"].classList.contains("open"), false);
  state.triggers[0].click();
  assert.equal(state.nodes["doc-toc-drawer"].classList.contains("open"), false);
});

const headingIds = ["heading-0", "同名/标题", "同名%2F标题", "heading-3", "heading-4", "heading-5"];

function assertCurrent(nav, id) {
  const links = nav.querySelectorAll(".toc-link");
  assert.deepEqual(links.filter(link => link.classList.contains("active")).map(link => link.dataset.headingId), [id]);
  for (const link of links) {
    assert.equal(link.getAttribute("aria-current"), link.dataset.headingId === id ? "location" : undefined);
  }
}

test("文档跳入长章节、重开抽屉和点击同名编码标题后，两处保持同一阅读位置", () => {
  const f = setup({ headingIds });
  f.headings[5].top = 2243;
  f.init();
  const main = f.nodes["toc-nav"];
  const drawer = f.nodes["doc-toc-drawer-nav"];
  f.triggers[0].click();
  assertCurrent(drawer, "heading-0");
  f.closeToc.click();

  const scrolls = [];
  const box = {
    clientTop: 2, clientHeight: 80, scrollHeight: 300, scrollTop: 0,
    getBoundingClientRect: () => ({ top: 100 }),
    scrollTo({ top, behavior }) { this.scrollTop = top; scrolls.push([top, behavior]); },
  };
  drawer.parentElement = box;
  drawer.closest = () => f.nodes["doc-toc-drawer"].inert ? f.nodes["doc-toc-drawer"] : null;
  drawer.querySelectorAll(".toc-link").forEach((link, index) => {
    link.getBoundingClientRect = () => ({ top: 102 + index * 45 - box.scrollTop, bottom: 132 + index * 45 - box.scrollTop });
  });
  f.window.scrollTo({ top: 1865 });
  f.flush();
  assertCurrent(main, "heading-4");
  assertCurrent(drawer, "heading-4");
  assert.deepEqual(scrolls, []);
  f.triggers[1].click();
  assert.deepEqual(scrolls, [[130, "instant"]]);
  assert.equal(f.window.scrollY, 1865);

  f.window.matchMedia = () => ({ matches: true });
  f.window.scrollTo({ top: 400 });
  f.flush();
  assert.deepEqual(scrolls.at(-1), [45, "instant"]);
  assertCurrent(drawer, headingIds[1]);
  drawer.querySelectorAll(".toc-link")[2].click();
  f.flush();
  f.window.dispatchEvent(new Event("resize"));
  f.flush();
  assert.equal(f.window.location.hash, "#" + encodeURIComponent(headingIds[2]));
  assertCurrent(main, headingIds[2]);
  assertCurrent(drawer, headingIds[2]);

  f.window.scrollTo({ top: 1865 });
  f.triggers[0].click(); // 打开动作发生在下一帧滚动更新之前。
  assertCurrent(main, "heading-4");
  assertCurrent(drawer, "heading-4");
  f.controller.abort();
});

for (const sidebar of [true, false]) {
  test(`文章${sidebar ? "有" : "无"}侧栏时，首次打开和重开抽屉均按标题 ID 同步`, () => {
    const f = setup({ headingIds });
    for (const part of ["drawer-nav", "drawer", "overlay"]) f.nodes[`post-toc-${part}`] = f.nodes[`doc-toc-${part}`];
    if (!sidebar) {
      delete f.nodes["toc-nav"];
      f.headings[4].tagName = "H6"; // 备用抽屉保留完整标题层级。
    }
    f.pageManager._signal = f.controller.signal;
    f.pageManager.initTocDrawer(f.pageManager.initTOC());
    f.window.scrollTo({ top: 810 });
    f.flush();
    f.triggers[0].click();
    const drawer = f.nodes["post-toc-drawer-nav"];
    assertCurrent(drawer, headingIds[2]);
    if (sidebar) assertCurrent(f.nodes["toc-nav"], headingIds[2]);
    f.closeToc.click();
    f.window.scrollTo({ top: 1865 });
    f.triggers[1].click();
    assertCurrent(drawer, "heading-4");
    if (sidebar) assertCurrent(f.nodes["toc-nav"], "heading-4");
    f.controller.abort();
    f.flush();
  });
}

test("长目录按阅读线二分定位，带引号或反斜杠的标题 ID 保持原样", () => {
  const ids = Array.from({ length: 1024 }, (_, i) => `h-${i}`);
  ids[767] = 'section"quoted';
  ids[768] = "section\\path";
  const f = setup({ headingIds: ids });
  f.document.documentElement.scrollHeight = f.headings.at(-1).top + 1400;
  let measured = 0;
  for (const heading of f.headings) {
    const rect = heading.getBoundingClientRect.bind(heading);
    heading.getBoundingClientRect = () => { measured++; return rect(); };
  }
  f.init();
  f.triggers[0].click();
  f.closeToc.click();
  for (const index of [768, 767]) {
    measured = 0;
    f.window.scrollTo({ top: f.headings[index].top - 120 });
    f.window.dispatchEvent(new Event("resize"));
    f.flush();
    assert.ok(measured > 0 && measured <= 11, `本帧读取了 ${measured} 个标题的位置`);
    assertCurrent(f.nodes["toc-nav"], ids[index]);
    assertCurrent(f.nodes["doc-toc-drawer-nav"], ids[index]);
  }
  f.controller.abort();
});

test("恢复锚点时优先定位解码一次的标题 ID，即使原始片段也是另一标题的 ID", async () => {
  const f = setup({ headingIds: ["a%2Fb", "a/b"] });
  f.init();
  f.window.location.hash = "#a%2Fb";
  const pending = f.restoreHeadingFragment({ querySelectorAll: () => f.headings }, f.controller.signal);
  f.flush();
  await pending;
  f.flush();
  assertCurrent(f.nodes["toc-nav"], "a/b");
  f.triggers[0].click();
  assertCurrent(f.nodes["doc-toc-drawer-nav"], "a/b");
  f.controller.abort();
});
