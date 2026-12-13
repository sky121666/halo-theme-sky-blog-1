import assert from "node:assert/strict";
import test from "node:test";
import { mountPluginPage, preparePluginPage } from "../src/common/js/plugin-page.js";

function prepare(attributes, file = "card.js") {
  const head = {};
  const attrs = { src: "/plugins/plugin-ncm/assets/static/" + file + "?v=1", ...attributes };
  const script = {
    parentElement: head,
    hasAttribute: (name) => Object.hasOwn(attrs, name),
    getAttribute: (name) => attrs[name],
    remove() {},
  };
  return preparePluginPage({ head, querySelectorAll: (selector) => selector === "script" ? [script] : [] }, false);
}

test("Swup preserves the two generations of music card attributes and player options", (t) => {
  t.after(() => { delete globalThis.location; delete globalThis.window; });
  let reloads = 0;
  globalThis.location = new URL("https://theme.example/");
  globalThis.window = { location: { reload() { reloads++; } }, __haloMusicCard: true };
  const current = { "data-music-card-api": "/music/v1/cards/", "data-legacy-card-api": "/music/card/" };
  const legacy = { "data-ncm-card-js": "", "data-endpoint": "/music/card/" };
  for (const attrs of [current, legacy]) {
    const settings = prepare(attrs);
    assert.deepEqual(settings.assets[0].attributes, attrs);
    mountPluginPage({ querySelector: () => ({}) }, settings, {}, false);
  }
  assert.equal(reloads, 2);
  assert.equal(prepare({ ...current, "data-legacy-card-api": "/wrong/" }).assets.length, 0);
  assert.equal(prepare({ ...legacy, "data-endpoint": "/wrong/" }).assets.length, 0);
  const player = { "data-ncm-mini-player": "true", "data-resume": "true", "data-brand-title": "Music" };
  assert.deepEqual(prepare(player, "mini-player/index.js").assets[0].attributes, player);
});
