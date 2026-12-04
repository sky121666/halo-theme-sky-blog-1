import assert from "node:assert/strict";
import { test } from "node:test";
import { initializePageCover } from "../src/pages/page/cover.js";
import { stagePageCover } from "../src/common/js/page-cover-transition.js";

class Cover extends EventTarget {
  hidden = false;
  complete = false;
  naturalWidth = 0;
}

test("a cached broken cover is hidden instead of leaving a broken banner", () => {
  const image = new Cover();
  image.complete = true;
  initializePageCover(image);
  assert.equal(image.hidden, true);
});

test("a cover that fails after initialization is hidden", () => {
  const image = new Cover();
  initializePageCover(image);
  image.dispatchEvent(new Event("error"));
  assert.equal(image.hidden, true);
});

test("a successfully loaded cover remains visible", () => {
  const image = new Cover();
  image.complete = true;
  image.naturalWidth = 1200;
  initializePageCover(image);
  assert.equal(image.hidden, false);
});

test("leaving the page removes the pending error handler", () => {
  const image = new Cover();
  const cleanup = initializePageCover(image);
  cleanup();
  image.dispatchEvent(new Event("error"));
  assert.equal(image.hidden, false);
});

test("a page without a cover needs no special handling", () => {
  assert.doesNotThrow(() => initializePageCover(null)());
});

function transitionFixture(t, previous, srcset) {
  const decode = Promise.withResolvers();
  const image = {
    dataset: {}, decode: () => decode.promise,
    setAttribute(name, value) { this[name] = value; }, removeAttribute(name) { delete this[name]; },
  };
  const attrs = new Map([["id", "page-cover"], ["src", "media/cover.jpg"]]);
  if (srcset) attrs.set("srcset", srcset);
  let mounted;
  const slot = {
    getAttribute: (name) => attrs.get(name) ?? null,
    hasAttribute: (name) => attrs.has(name),
    removeAttribute: (name) => attrs.delete(name),
    get attributes() { return Array.from(attrs, ([name, value]) => ({ name, value })); },
    replaceWith: (img) => { mounted = img; },
  };
  const root = { querySelector: () => slot };
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true, value: { querySelectorAll: () => previous ? [previous] : [], importNode: () => image },
  });
  t.after(() => original ? Object.defineProperty(globalThis, "document", original) : delete globalThis.document);
  const stage = stagePageCover(root, "https://example.test/guide/terms");
  return { stage, image, decode, root, slot, mounted: () => mounted };
}

test("a cold visit mounts the decoded image without starting a second request from the cloned template", async (t) => {
  const candidates = "/media/small.jpg 400w, /media/large.jpg 1000w";
  const f = transitionFixture(t, undefined, candidates);
  assert.equal(f.slot.hasAttribute("src"), false);
  assert.equal(f.slot.hasAttribute("srcset"), false);
  assert.equal(f.image.srcset, candidates);
  assert.equal(f.image.src, "https://example.test/guide/media/cover.jpg");
  f.decode.resolve();
  await f.stage.ready;
  f.stage.mount(f.root);
  f.stage.cancel();
  assert.equal(f.mounted(), f.image);
  assert.ok(f.image.src);
});

test("a shared cover keeps its decoded image and takes on the destination attributes", (t) => {
  const src = "https://example.test/guide/media/cover.jpg";
  const srcset = "/media/small.jpg 400w, /media/large.jpg 1000w";
  const previous = {
    src, srcset, currentSrc: "https://example.test/media/small.jpg", complete: true,
    naturalWidth: 400, class: "old-banner", closest: () => null,
    getAttribute(name) { return this[name] ?? null; },
    getAttributeNames: () => ["src", "srcset", "class"], removeAttribute(name) { delete this[name]; },
    setAttribute(name, value) { this[name] = value; },
  };
  const f = transitionFixture(t, previous, srcset);
  assert.equal(f.stage.ready, undefined);
  assert.equal(previous.class, "old-banner");
  f.stage.mount(f.root);
  f.stage.cancel();
  assert.equal(f.mounted(), previous);
  assert.equal(previous.src, src);
  assert.equal(previous.srcset, srcset);
  assert.equal(previous.class, undefined);
  assert.equal(previous.id, "page-cover");
  assert.equal(f.image.src, undefined);
});

test("a stalled request releases navigation and keeps loading in the mounted header", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = transitionFixture(t);
  t.mock.timers.runAll();
  await f.stage.ready;
  f.stage.mount(f.root);
  f.stage.cancel();
  assert.equal(f.image.dataset.pageCoverDelayed, "");
  assert.ok(f.mounted().src);
  f.decode.resolve();
  await f.decode.promise;
  assert.equal(f.image.dataset.pageCoverDelayed, undefined, "a decoded cover should release its loading background");
});

test("cancelling a cold visit releases the wait and its pending image request", async (t) => {
  const f = transitionFixture(t);
  f.stage.cancel();
  await f.stage.ready;
  f.decode.resolve();
  assert.equal(f.image.src, undefined);
  assert.equal(f.mounted(), undefined);
});
