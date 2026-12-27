import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { rememberDocumentPluginScript } from "../src/common/js/plugin-assets.js";
import { mountPluginPage, preparePluginPage } from "../src/common/js/plugin-page.js";

function prepare(attributes, file = "card.js") {
  const head = {};
  const attrs = { src: "/plugins/plugin-ncm/assets/static/" + file + "?v=1.0.10-6a3a669e", ...attributes };
  const script = {
    parentElement: head,
    hasAttribute: (name) => Object.hasOwn(attrs, name),
    getAttribute: (name) => attrs[name],
    remove() {},
  };
  return preparePluginPage({ head, querySelectorAll: (selector) => selector === "script" ? [script] : [] }, false);
}

function prepareDocument(scripts) {
  const head = {};
  return {
    head,
    querySelectorAll(selector) {
      return selector === "script" ? scripts : [];
    },
  };
}

function sourceScript(source, { src, parent } = {}) {
  const attrs = src ? { src } : {};
  return {
    parentElement: parent,
    textContent: source,
    hasAttribute: (name) => Object.hasOwn(attrs, name),
    getAttribute: (name) => attrs[name],
    remove() {},
  };
}

test("Swup accepts plugin-ncm 1.0.10 assets without reloading and rejects old scripts", (t) => {
  t.after(() => {
    delete globalThis.location;
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.MutationObserver;
  });
  let reloads = 0;
  globalThis.location = new URL("https://theme.example/");
  globalThis.location.reload = () => { reloads++; };
  globalThis.window = { location: globalThis.location, __haloMusicCard: true };
  globalThis.document = { body: {}, documentElement: { dataset: {} }, querySelectorAll: () => [] };
  globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
  };
  const content = { querySelector: () => ({}), querySelectorAll: () => [] };
  const current = { "data-music-card-api": "/music/v1/cards/", "data-legacy-card-api": "/music/card/" };
  const currentWithPageFlag = { ...current, "data-music-page-enabled": "false" };
  const currentWithPageEnabled = { ...current, "data-music-page-enabled": "true" };
  const legacy = { "data-ncm-card-js": "", "data-endpoint": "/music/card/" };
  for (const attrs of [current, currentWithPageFlag, currentWithPageEnabled]) {
    const settings = prepare(attrs);
    assert.deepEqual(settings.assets[0].attributes, attrs);
    rememberDocumentPluginScript(settings.assets[0].url);
    const dispose = mountPluginPage(content, settings, new AbortController().signal, false);
    dispose?.();
  }
  assert.equal(reloads, 0);
  assert.equal(prepare(legacy).assets.length, 0);
  assert.deepEqual(prepare({ ...current, "data-music-page-enabled": "invalid" }).assets[0].attributes, current);
  assert.equal(prepare({ ...current, "data-legacy-card-api": "/wrong/" }).assets.length, 0);
  assert.equal(prepare({ ...legacy, "data-endpoint": "/wrong/" }).assets.length, 0);
  const player = { "data-ncm-mini-player": "true", "data-resume": "true", "data-brand-title": "Music" };
  assert.equal(prepare(player, "mini-player/player.js").assets.length, 0);
  assert.deepEqual(prepare(player, "mini-player/index.js").assets[0].attributes, player);
  const articleCss = readFileSync(new URL("../src/common/css/plugins/ncm-card.css", import.meta.url), "utf8");
  const cardRules = articleCss.match(/:is\(\.ncm-card\[data-music-card\],\s*\.music-card\[data-music-card\],\s*\.ncm-card\[data-ncm-card\]\)/g) || [];
  assert.equal(cardRules.length, 3, "default/dark/auto music card rules must cover .music-card[data-music-card]");
  assert.doesNotMatch(articleCss, /\.ncm-pc__/);
});

test("plugin page preparation retains the official KaTeX and AI RAG resources", (t) => {
  globalThis.location = new URL("https://theme.example/");
  t.after(() => { delete globalThis.location; });
  const head = {};
  const katex = sourceScript("", {
    src: "/plugins/plugin-katex/assets/static/katex.min.js?version=3.1.0",
    parent: head,
  });
  const rag = sourceScript('import "/plugins/ai-assistant/assets/static/rag-ui/rag-ui.js?v=3.1.0";');
  const settings = preparePluginPage(prepareDocument([katex, rag]), false);
  assert.equal(settings.mathAsset, "https://theme.example/plugins/plugin-katex/assets/static/katex.min.js?version=3.1.0");
  assert.deepEqual(settings.assets.map(({ url, type }) => ({ url, type })), [
    { url: "https://theme.example/plugins/ai-assistant/assets/static/rag-ui/rag-ui.js?v=3.1.0", type: "module" },
  ]);
});
