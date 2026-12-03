import assert from "node:assert/strict";
import test from "node:test";
import { isNcmPlayerStylesheet, mountPluginPage, preparePluginPage } from "../src/common/js/plugin-page.js";
import { createPage } from "../src/common/js/page.js";

function documentFrom(scripts) {
  const close = () => {};
  const style = { remove: close };
  return { querySelectorAll: (selector) => selector === "script" ? scripts : [style] };
}

test("navigation prepares Shiki's declared options and ignores arbitrary scripts", (t) => {
  const previous = globalThis.location;
  globalThis.location = new URL("https://halo.test/docs");
  t.after(() => {
    if (previous) globalThis.location = previous;
    else delete globalThis.location;
  });
  const inline = (textContent) => ({ textContent, hasAttribute: () => false });
  const external = (src) => ({ hasAttribute: () => true, getAttribute: () => src, type: "module" });
  const scripts = [
    inline(`import { renderCodeBlock } from '/plugins/shiki/assets/static/shiki-code.js?version=1.5.2';
      renderCodeBlock({ lightTheme: 'andromeeda', darkTheme: 'aurora-x', variant: 'mac', fontSize: '0.875em', excludedLanguages: ['html'] });`),
    external("/plugins/shiki/assets/static/shiki-code.js?version=1.5.2"),
    external("/plugins/Unknown/assets/execute.js"),
    external("https://cdn.example/plugins/PluginCommentWidget/assets/static/widget.js"),
    inline("var autoContactFrom = [{\"formId\":\"test\"}];"),
  ];
  const result = preparePluginPage(documentFrom(scripts), false);
  assert.equal(result.assets.length, 1);
  assert.equal(new URL(result.assets[0].url).searchParams.get("version"), "1.5.2");
  assert.equal(result.shiki.options.darkTheme, "aurora-x");
  assert.deepEqual(result.shiki.excludedLanguages, ["html"]);
  assert.deepEqual(result.contacts, [{ formId: "test" }]);
});

test("navigation loads only the declared NCM head resources with their settings", (t) => {
  const previous = globalThis.location;
  globalThis.location = new URL("https://halo.test/moments");
  t.after(() => {
    if (previous) globalThis.location = previous;
    else delete globalThis.location;
  });

  const head = {};
  const removed = [];
  const asset = "/plugins/plugin-ncm/assets/static/";
  const script = (src, attributes, parentElement = head) => {
    const properties = new Map(Object.entries({ src, ...attributes }));
    return {
      type: "module",
      parentElement,
      hasAttribute: name => properties.has(name),
      getAttribute: name => properties.get(name),
      remove: () => removed.push(src),
    };
  };
  const player = asset + "mini-player/player.js?v=beta";
  const appearance = asset + "mini-player/appearance.js?v=beta";
  const cards = asset + "card.js?v=beta";
  const settings = preparePluginPage({
    ...documentFrom([
      script(appearance, { "data-ncm-appearance-source": "" }),
      script(player, {
        "data-ncm-mini-player": "2195404116",
        "data-ncm-resume": "true",
        "data-ncm-autoplay-on-entry": "false",
        "data-ncm-floating": "false",
        "data-ncm-position-wide": "0.8,0.9",
        class: "extra",
      }),
      script(cards, { "data-ncm-card-js": "", "data-endpoint": "/music/card/" }),
      script(player, { "data-ncm-mini-player": "2195404116" }, {}),
      script(asset + "other.js", { "data-ncm-mini-player": "2195404116" }),
      script("https://cdn.example" + player, { "data-ncm-mini-player": "2195404116" }),
      script(player, {}),
    ]),
    head,
  }, false);

  assert.deepEqual(removed, [appearance, player, cards]);
  assert.deepEqual(settings.assets.map(({ attributes }) => attributes), [
    { "data-ncm-appearance-source": "" },
    {
      "data-ncm-mini-player": "2195404116",
      "data-ncm-resume": "true",
      "data-ncm-autoplay-on-entry": "false",
      "data-ncm-floating": "false",
      "data-ncm-position-wide": "0.8,0.9",
    },
    { "data-ncm-card-js": "", "data-endpoint": "/music/card/" },
  ]);
  const stylesheet = href => ({ localName: "link", getAttribute: name => name === "href" ? href : "stylesheet" });
  assert.equal(isNcmPlayerStylesheet(stylesheet(asset + "mini-player/theme.css?v=beta")), true);
  assert.equal(isNcmPlayerStylesheet(stylesheet("https://cdn.example" + asset + "mini-player/theme.css")), false);
  assert.equal(isNcmPlayerStylesheet(stylesheet(asset + "card.css")), false);
});

test("Swup and a refreshed moments list observe their own official comment hosts", (t) => {
  const observation = [];
  const pageDocument = Object.assign(new EventTarget(), {
    body: {},
    documentElement: { dataset: {} },
    querySelectorAll: () => [],
  });
  const fixtures = {
    window: new EventTarget(),
    document: pageDocument,
    location: new URL("https://halo.test/moments"),
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    IntersectionObserver: class {
      observe(host) { observation.push(host.id); }
      disconnect() { observation.push("disconnect"); }
    },
  };
  for (const [name, value] of Object.entries(fixtures)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, name, before);
      else delete globalThis[name];
    });
  }

  const officialAsset = "/plugins/PluginCommentWidget/assets/static/comment-widget.js?version=3.5.1";
  function declaration(name, { asset = officialAsset, hostName = name, suffix = "" } = {}) {
    return {
      previousElementSibling: { localName: "div", id: "comment-moment-halo-run-Moment-" + hostName },
      textContent: `
        import { init } from "${asset}";
        init("#comment-moment-halo-run-Moment-${name}", {
          group: "moment.halo.run", kind: "Moment", name: "${name}",
        });
        ${suffix}
      `,
    };
  }
  let scripts = [
    declaration("first"),
    declaration("external", { asset: "https://cdn.test" + officialAsset }),
    declaration("wrong-subject", { hostName: "wrong-host" }),
    declaration("extra-script", { suffix: "window.otherCode();" }),
  ];
  const list = { querySelectorAll: () => scripts };
  const content = { ...list, dataset: { page: "moments" }, querySelector: () => list };
  const settings = { assets: [], galleries: [], contacts: [] };
  const controller = new AbortController();
  const dispose = mountPluginPage(content, settings, controller.signal, false);
  assert.deepEqual(observation, ["comment-moment-halo-run-Moment-first"]);

  scripts = [declaration("new")];
  pageDocument.dispatchEvent(new Event("sky:moments-list-refreshed"));
  assert.deepEqual(observation, [
    "comment-moment-halo-run-Moment-first", "disconnect", "comment-moment-halo-run-Moment-new",
  ]);

  controller.abort();
  dispose();
  pageDocument.dispatchEvent(new Event("sky:moments-list-refreshed"));
  assert.equal(observation.at(-1), "disconnect");
  assert.equal(observation.length, 4);
});

test("a page owns its modules' mount order and runs cleanup once in reverse order", () => {
  const page = createPage();
  const calls = [];
  page.useAlpine(() => calls.push("register"));
  page.onMount((context) => {
    calls.push(context.initial ? "first:direct" : "first:link");
    return () => calls.push("first:dispose");
  });
  page.onMount(() => {
    calls.push("second:mount");
    return () => calls.push("second:dispose");
  });
  page.registerAlpine({});
  const leave = page.mount({ initial: false });
  leave();
  leave();
  assert.deepEqual(calls, ["register", "first:link", "second:mount", "second:dispose", "first:dispose"]);
});

test("a failed page feature releases features mounted before it", () => {
  const page = createPage();
  let disposed = 0;
  page.onMount(() => () => disposed++);
  page.onMount(() => { throw new Error("asset failed"); });
  assert.throws(() => page.mount({ initial: false }), /asset failed/);
  assert.equal(disposed, 1);
});

test("music sidebar subscribes once and discards a seek if the floating player changes tracks", async (t) => {
  const { ncmSidebarPlayer } = await import("../src/common/js/ncm-sidebar-player.js");
  const bus = new EventTarget();
  const previous = { window: globalThis.window, document: globalThis.document };
  globalThis.window = bus;
  globalThis.document = Object.assign(new EventTarget(), { head: { querySelector: () => ({}) } });
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  const listeners = new Set();
  const seeks = [];
  const snapshot = {
    track: { id: "1", title: "第一首" }, position: 11, duration: 100, phase: "playing",
    canToggle: true, canStep: false, canSeek: true, playingElsewhere: false, needsUserGesture: false, bindingRequired: false,
  };
  const sidebar = ncmSidebarPlayer();
  sidebar.init();
  assert.equal(sidebar.musicPage, true);
  assert.equal(sidebar.connected, false);
  bus.NcmThemePlayer = {
    version: 1,
    subscribe(fn) {
      listeners.add(fn);
      fn(snapshot);
      return () => listeners.delete(fn);
    },
    seek(value) { seeks.push(value); },
  };
  bus.dispatchEvent(new Event("ncm:theme-player-ready"));
  bus.dispatchEvent(new Event("ncm:theme-player-ready"));
  assert.equal(listeners.size, 1);
  sidebar.beginScrub();
  sidebar.preview(37);
  assert.equal(sidebar.timeText, "0:37");
  listeners.forEach(fn => fn({ ...snapshot, track: { id: "2", title: "第二首" }, position: 0 }));
  sidebar.seek(37);
  assert.deepEqual(seeks, []);
  assert.equal(sidebar.timeText, "0:00");
  sidebar.preview(19);
  sidebar.seek(19);
  assert.deepEqual(seeks, [19]);
  sidebar.destroy();
  bus.dispatchEvent(new Event("ncm:theme-player-ready"));
  assert.equal(listeners.size, 0);
});

test("theme playback uses the current v1 commands synchronously and respects ownership", async () => {
  const { ncmTransportState, requestNcmPlayback } = await import("../src/common/js/ncm-theme-player.js");
  let state = {
    phase: "paused", canToggle: true, canStep: true, canSeek: true,
    playingElsewhere: false, needsUserGesture: false, bindingRequired: false,
  };
  const calls = [];
  const api = {
    getSnapshot: () => state,
    play: () => { calls.push("play"); return Promise.resolve("playing"); },
    toggle: () => calls.push("toggle"),
  };
  for (const phase of ["idle", "paused", "error", "playing", "loading"]) {
    state = { ...state, phase };
    requestNcmPlayback(api);
  }
  state = { ...state, needsUserGesture: true };
  assert.equal(ncmTransportState(state).playbackNotice, "点击播放");
  assert.ok(ncmTransportState(state).canToggle);
  requestNcmPlayback(api);
  state = { ...state, playingElsewhere: true };
  requestNcmPlayback(api);
  assert.deepEqual(ncmTransportState(state), {
    canToggle: false, canStep: false, canSeek: false, playbackNotice: "正在其他页面播放", bindingRequired: false,
  });
  assert.deepEqual(calls, ["play", "play", "play", "toggle", "toggle", "play"]);
  state = { ...state, canToggle: false, playingElsewhere: false, needsUserGesture: false, bindingRequired: true };
  assert.ok(ncmTransportState(state).bindingRequired);
  requestNcmPlayback(api);
  assert.equal(calls.length, 6);
});

test("ready, visible, pageshow and Swup only restore one subscription and discard a replaced API", async (t) => {
  const { subscribeNcmPlayer } = await import("../src/common/js/ncm-theme-player.js");
  const previous = { window: globalThis.window, document: globalThis.document };
  const bus = globalThis.window = new EventTarget();
  const doc = globalThis.document = new EventTarget();
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  const life = new AbortController(), seen = [];
  let listener, subscriptions = 0, releases = 0;
  const api = {
    version: 1, subscribe(fn) { listener = fn; fn(++subscriptions); return () => releases++; },
    play: assert.fail, toggle: assert.fail, prepare: assert.fail,
  };
  bus.NcmThemePlayer = api;
  subscribeNcmPlayer(life.signal, value => seen.push(value));
  bus.dispatchEvent(new Event("ncm:theme-player-ready"));
  doc.dispatchEvent(new Event("visibilitychange"));
  bus.dispatchEvent(new Event("pageshow"));
  assert.equal(subscriptions, 1);
  const old = listener;
  bus.NcmThemePlayer = { ...api };
  doc.dispatchEvent(new Event("swup:page:view"));
  old("late");
  assert.equal(releases, 1);
  life.abort();
  listener("late");
  bus.dispatchEvent(new Event("ncm:theme-player-ready"));
  assert.equal(releases, 2);
  assert.deepEqual(seen, [1, 2]);

  const removedDuringRender = new AbortController();
  subscribeNcmPlayer(removedDuringRender.signal, () => removedDuringRender.abort());
  assert.equal(subscriptions, 3);
  assert.equal(releases, 3);
});

test("capsule lyrics use plugin timestamps and preserve line-only lyrics", async () => {
  const { readCapsuleLyrics } = await import("../src/common/js/capsule-lyrics.js");
  const fallback = [{ t: 2000, text: "第二行" }, { t: 1000, text: "第一行" }];
  assert.deepEqual(readCapsuleLyrics({ formats: { yrc: '[1000,500](1000,100,0)A (1100,400,0)(live)' }, lines: fallback }), [
    { time: 1000, end: 1500, text: "A (live)", words: [{ time: 1000, end: 1100, text: "A " }, { time: 1100, end: 1500, text: "(live)" }] },
  ]);
  assert.deepEqual(readCapsuleLyrics({ formats: { yrc: "{}" }, lines: fallback }), [
    { time: 1000, text: "第一行" }, { time: 2000, text: "第二行" },
  ]);
  assert.deepEqual(readCapsuleLyrics({ instrumental: true, lines: [] }), []);
});

test("capsule interludes use the measured gap between timed vocal lines", async () => {
  const { readCapsuleLyrics } = await import("../src/common/js/capsule-lyrics.js");
  const rows = readCapsuleLyrics({ formats: { yrc: [
    "[2000,1200](2000,1200,0)开头",
    "[9000,500](9000,500,0)中间",
    "[10000,300](10000,300,0)结尾",
  ].join("\n") } });
  assert.deepEqual(rows.filter(row => row.interlude), [
    { time: 3200, end: 9000, interlude: true, text: "间奏" },
  ]);
  const lineOnly = readCapsuleLyrics({ lines: [{ t: 2000, text: "开头" }, { t: 9000, text: "结尾" }] });
  assert.equal(lineOnly.length, 2);
  assert.ok(lineOnly.every(row => !row.interlude && !row.words));
});
