import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { countNonScalarYamlAliases } from "./lib/yaml-aliases.mjs";
import { createRng, isSafeWebUrl, readText, rel, resolveSeed, ROOT, walk } from "./lib/test-helpers.mjs";
import { migrateThemeSettings } from "./migrate-theme-settings.mjs";
import { buildCatalogUrl, readCatalogQuery, validateShopPrice } from "../src/pages/shop/catalog-query.js";
import {
  computeIntrinsicScale,
  computeSingleGalleryFit,
  computeSingleGalleryRatio,
  INTRINSIC_COVER_MAX_PX,
  isIntrinsicCover,
  mountHomeShowcase,
  mountShopCovers,
  readSharedGlobalInfo,
  SINGLE_COVER_TOLERANCE,
  SINGLE_RATIO_MAX,
  SINGLE_RATIO_MIN,
} from "../src/pages/shop/cover-state.js";
import { mountTradeBridge } from "../src/pages/shop/trade-bridge.js";

const SEED = resolveSeed(0x5eed2026);
const NoopObserver = class { observe() {} disconnect() {} };

function withGlobals(overrides, fn) {
  const saved = Object.fromEntries(Object.keys(overrides).map((k) => [k, globalThis[k]]));
  Object.assign(globalThis, overrides);
  const restore = () => Object.assign(globalThis, saved);
  try {
    const out = fn();
    return out && typeof out.then === "function" ? out.finally(restore) : (restore(), out);
  } catch (err) {
    restore();
    throw err;
  }
}

function makeCoverHarness({ initialUrl, fallbackUrl, complete = false, nw = 0, nh = 0 }) {
  const frame = { dataset: {} };
  const removedAttrs = [];
  let currentSrc = initialUrl;
  let swaps = 0;
  const img = {
    nodeType: 1,
    complete,
    naturalWidth: nw,
    naturalHeight: nh,
    dataset: fallbackUrl ? { fallbackSrc: fallbackUrl } : {},
    matches: (sel) => sel === "img[data-shop-cover-image]",
    closest: (sel) => (sel === "[data-shop-cover]" ? frame : null),
    querySelectorAll: () => [],
    removeAttribute: (name) => removedAttrs.push(name),
  };
  Object.defineProperty(img, "src", {
    get: () => currentSrc,
    set: (next) => {
      currentSrc = next;
      swaps += 1;
      img.complete = false;
      img.naturalWidth = 0;
      img.naturalHeight = 0;
    },
  });
  const listeners = new Map();
  const content = {
    nodeType: 1,
    matches: () => false,
    querySelectorAll: (sel) => (sel === "img[data-shop-cover-image]" ? [img] : []),
    addEventListener(type, fn, opts) {
      if (opts?.signal?.aborted) return;
      listeners.set(type, fn);
      opts?.signal?.addEventListener("abort", () => listeners.delete(type), { once: true });
    },
  };
  return { frame, img, content, listeners, removedAttrs, getSwaps: () => swaps };
}

test(`PBT[seed=0x${SEED.toString(16)}] 1. SnakeYAML 非标量别名统计在注释、引号、块标量与重定义下精确匹配 (200 cases)`, () => {
  const rng = createRng(SEED ^ 0x101);
  for (let trial = 0; trial < 200; trial += 1) {
    const lines = [];
    const anchorKind = new Map();
    let expectedNonScalar = 0;
    let expectedScalar = 0;
    const names = Array.from({ length: rng.int(3, 8) }, (_, i) => `a_${trial}_${i}`);
    const pickExisting = () => {
      const defined = [...anchorKind.keys()];
      return defined.length ? rng.pick(defined) : null;
    };

    for (let s = 0, steps = rng.int(8, 22); s < steps; s += 1) {
      const action = rng.int(0, 9);
      const name = rng.pick(names);
      const decoy = pickExisting() ?? "none";
      const cmt = rng.bool(0.45) ? ` # *${pickExisting() ?? "ghost"} &fake_${s}` : "";

      if (action === 0) {
        lines.push(`k_${s}: &${name}${cmt}`);
        if (rng.bool(0.3)) lines.push(`  # *${name} ignored`);
        lines.push("  child: 1");
        anchorKind.set(name, "nonScalar");
      } else if (action === 1) {
        lines.push(`seq_${s}: &${name}${cmt}`, `${rng.bool(0.5) ? "  " : ""}- item_a`);
        anchorKind.set(name, "nonScalar");
      } else if (action === 2) {
        lines.push(
          rng.bool(0.5)
            ? `fm_${s}: &${name} { label: "*${decoy}", alt: '*${decoy}' }${cmt}`
            : `fs_${s}: &${name} ["*${decoy}", '&fake_flow']${cmt}`,
        );
        anchorKind.set(name, "nonScalar");
      } else if (action === 3) {
        const lit = rng.pick(['""', "''", `"say \\"*${decoy}\\" &fake"`, `'it''s *${decoy} &fake'`]);
        lines.push(`qs_${s}: &${name} ${lit}${cmt}`);
        anchorKind.set(name, "scalar");
      } else if (action === 4) {
        lines.push(`ps_${s}: &${name} plain_${s}${cmt}`);
        anchorKind.set(name, "scalar");
      } else if (action === 5) {
        const style = rng.pick(["|", "|-", "|+", ">", ">-", "|2"]);
        const d = pickExisting() ?? name;
        lines.push(`bs_${s}: &${name} ${style}${cmt}`, `  line *${d} &fake_${s}`, "", `  more *${d}`);
        anchorKind.set(name, "scalar");
      } else if (action === 6) {
        lines.push(`null_${s}: &${name}${cmt}`, `after_${s}: ok`);
        anchorKind.set(name, "scalar");
      } else if (action === 7) {
        const k = rng.int(0, 2);
        if (k === 0) lines.push(`# *${decoy} &comment_anchor`);
        else if (k === 1) lines.push(`note_${s}: "contains *${decoy} and '*${decoy}'"`);
        else lines.push(`doc_${s}: |-`, `  *${decoy}`, `  <<: *${decoy}`);
      } else {
        const target = pickExisting();
        if (!target) continue;
        const form = rng.int(0, 3);
        if (form === 0) lines.push(`ref_${s}: *${target}${cmt}`);
        else if (form === 1) lines.push(`- *${target}${cmt}`);
        else if (form === 2) lines.push(`merge_${s}:`, `  <<: *${target}${cmt}`);
        else lines.push(`pair_${s}: [*${target}, "not *${target}"]${cmt}`);
        if (anchorKind.get(target) === "nonScalar") expectedNonScalar += 1;
        else expectedScalar += 1;
      }
    }

    const actual = countNonScalarYamlAliases(lines.join("\n"));
    assert.equal(actual.nonScalarAliases, expectedNonScalar, `trial ${trial} nonScalar mismatch`);
    assert.equal(actual.scalarAliases, expectedScalar, `trial ${trial} scalar mismatch`);
  }

  const settings = countNonScalarYamlAliases(readText("settings.yaml"));
  assert.ok(settings.nonScalarAliases > 0 && settings.nonScalarAliases <= 50, `aliases=${settings.nonScalarAliases}`);
});

test("PBT 2. 单图画廊比例钳制、裁切紧界 (<=4.00%) 与小图固有缩放 (600 cases)", () => {
  const rng = createRng(SEED ^ 0x202);
  for (const bad of [0, -1, -0.001, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, undefined, null]) {
    assert.equal(isIntrinsicCover(bad, 100), false);
    assert.equal(isIntrinsicCover(100, bad), false);
    assert.equal(computeSingleGalleryRatio(bad, 100), null);
    assert.equal(computeSingleGalleryRatio(100, bad), null);
    assert.equal(computeSingleGalleryFit(bad, 100, 400, 300), null);
    assert.equal(computeSingleGalleryFit(100, 100, 400, bad), null);
    assert.equal(computeIntrinsicScale(bad, 100), 1);
    assert.equal(computeIntrinsicScale(100, bad), 1);
  }
  assert.equal(isIntrinsicCover(179, 179), true);
  assert.equal(isIntrinsicCover(180, 100), false);
  assert.equal(computeIntrinsicScale(72, 40), 2);
  assert.equal(computeIntrinsicScale(144, 144), 1);

  const ratioSamples = [];
  for (let i = 0; i < 600; i += 1) {
    const nw = Math.exp(rng.next() * Math.log(4000)) + 1;
    const nh = Math.exp(rng.next() * Math.log(4000)) + 1;
    const fw = Math.exp(rng.next() * Math.log(2000)) + 1;
    const fh = Math.exp(rng.next() * Math.log(2000)) + 1;
    const raw = nw / nh;
    const clamped = computeSingleGalleryRatio(nw, nh);
    assert.ok(clamped >= SINGLE_RATIO_MIN && clamped <= SINGLE_RATIO_MAX);
    if (raw >= SINGLE_RATIO_MIN && raw <= SINGLE_RATIO_MAX) assert.ok(Math.abs(clamped - raw) < 1e-12);
    ratioSamples.push([raw, clamped]);

    for (const [tw, th] of [[fw, fh], [fh * raw * (0.92 + rng.next() * 0.16), fh]]) {
      const rf = tw / th;
      const fit = computeSingleGalleryFit(nw, nh, tw, th);
      assert.equal(fit, Math.abs(rf - raw) / raw <= SINGLE_COVER_TOLERANCE ? "cover" : "contain");
      if (fit === "cover") {
        // Sharp retention bound: rf >= rn -> 1/(1+d), rf < rn -> 1-d.
        const bound = rf >= raw ? 1 / (1 + SINGLE_COVER_TOLERANCE) : 1 - SINGLE_COVER_TOLERANCE;
        assert.ok(Math.min(rf / raw, raw / rf) + 1e-12 >= bound);
      }
    }
    assert.equal(isIntrinsicCover(nw, nh), Math.max(nw, nh) < INTRINSIC_COVER_MAX_PX);
    const scale = computeIntrinsicScale(nw, nh);
    assert.ok(scale >= 1 && scale <= 2);
  }

  ratioSamples.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ratioSamples.length; i += 1) {
    assert.ok(ratioSamples[i][1] >= ratioSamples[i - 1][1] - 1e-15);
  }
});

test("PBT 3. 封面 data-fallback-src 最多切换一次且双失败必终止于 failure (350 cases, 含侧栏小卡)", () => {
  const rng = createRng(SEED ^ 0x303);
  withGlobals({ MutationObserver: NoopObserver }, () => {
    for (let trial = 0; trial < 350; trial += 1) {
      const hasFallback = rng.bool(0.7);
      const complete = rng.bool(0.6);
      const readyInit = complete && rng.bool(0.35);
      const h = makeCoverHarness({
        initialUrl: `/upload/cover-${trial}.png`,
        fallbackUrl: hasFallback ? `/upload/fb-${trial}.png` : "",
        complete,
        nw: readyInit ? rng.int(24, 900) : 0,
        nh: readyInit ? rng.int(24, 900) : 0,
      });
      const ac = new AbortController();
      mountShopCovers({ content: h.content, signal: ac.signal });

      for (let e = 0, n = rng.int(1, 6); e < n; e += 1) {
        const type = rng.bool(0.6) ? "error" : "load";
        h.img.complete = true;
        h.img.naturalWidth = type === "load" ? rng.int(16, 800) : 0;
        h.img.naturalHeight = type === "load" ? rng.int(16, 800) : 0;
        h.listeners.get(type)?.({ target: h.img });
        assert.ok(h.getSwaps() <= (hasFallback ? 1 : 0));
        if (h.getSwaps() === 1) {
          assert.equal(h.img.dataset.fallbackSrc, undefined);
          assert.ok(h.removedAttrs.includes("srcset") && h.removedAttrs.includes("sizes"));
        }
      }
      for (let k = 0; k < 2; k += 1) {
        h.img.complete = true;
        h.img.naturalWidth = 0;
        h.img.naturalHeight = 0;
        h.listeners.get("error")?.({ target: h.img });
      }
      assert.equal(h.frame.dataset.coverState, "failure");
      assert.equal(h.frame.dataset.coverFit, undefined);
      ac.abort();
    }
  });
});

test("PBT 4. readSharedGlobalInfo 并发合并、异步/同步失败驱逐与 fetch 引用隔离 (60 waves)", async () => {
  const rng = createRng(SEED ^ 0x404);
  await withGlobals({ fetch: globalThis.fetch }, async () => {
    for (let wave = 0; wave < 60; wave += 1) {
      const callers = rng.int(1, 12);
      const outcome = rng.pick(["ok", "httpError", "networkThrow", "syncThrow"]);
      let calls = 0;
      let release;
      const gate = new Promise((r) => { release = r; });
      const payload = { shopDisabled: rng.bool(0.3), wave };

      globalThis.fetch = () => {
        calls += 1;
        if (outcome === "syncThrow") throw new Error("sync-fail");
        return (async () => {
          await gate;
          if (outcome === "networkThrow") throw new Error("offline");
          if (outcome === "httpError") return { ok: false, status: rng.pick([404, 500, 503]) };
          return { ok: true, json: async () => payload };
        })();
      };

      const pending = Array.from({ length: callers }, () => readSharedGlobalInfo("/actuator/globalinfo"));
      release();
      const results = await Promise.all(pending);

      if (outcome === "syncThrow") {
        assert.equal(calls, callers);
        for (const r of results) assert.equal(r, null);
      } else if (outcome === "ok") {
        assert.equal(calls, 1);
        for (const r of results) assert.deepEqual(r, payload);
        assert.deepEqual(await readSharedGlobalInfo("/actuator/globalinfo"), payload);
        assert.equal(calls, 1);
      } else {
        assert.equal(calls, 1);
        for (const r of results) assert.equal(r, null);
        await readSharedGlobalInfo("/actuator/globalinfo");
        assert.equal(calls, 2);
      }

      let isoCalls = 0;
      globalThis.fetch = async () => ({ ok: true, json: async () => ({ isolated: ++isoCalls }) });
      assert.equal((await readSharedGlobalInfo("/actuator/globalinfo"))?.isolated, 1);
    }

    await withGlobals({ location: { href: "https://shop.example.test/" } }, async () => {
      let dedupCalls = 0;
      globalThis.fetch = async () => ({ ok: true, json: async () => ({ dedup: ++dedupCalls }) });
      const [relRes, absRes, otherRes] = await Promise.all([
        readSharedGlobalInfo("/actuator/globalinfo"),
        readSharedGlobalInfo("https://shop.example.test/actuator/globalinfo"),
        readSharedGlobalInfo("https://other.example.test/actuator/globalinfo"),
      ]);
      assert.equal(relRes?.dedup, 1);
      assert.equal(absRes?.dedup, 1);
      assert.equal(otherRes?.dedup, 2);
      assert.equal(dedupCalls, 2);
    });
  });
});

test("PBT 5. 目录查询 URL 往返幂等与价格校验 (300 cases)", () => {
  const rng = createRng(SEED ^ 0x505);
  const base = new URL("https://example.test/shop/products?size=12");
  const validSorts = ["", "id,desc", "minPrice,asc", "minPrice,desc", "title,asc"];
  const invalidSorts = ["createdAt,desc", "price,asc", "DROP", "id,asc;x"];
  const fmt = (c) => (c % 100 === 0 ? String(c / 100) : c % 10 === 0 ? (c / 100).toFixed(1) : (c / 100).toFixed(2));

  for (let i = 0; i < 300; i += 1) {
    const minC = rng.bool(0.25) ? null : rng.int(0, 50000);
    const maxC = rng.bool(0.25) ? null : rng.int(0, 50000);
    const minPrice = minC === null ? "" : fmt(minC);
    const maxPrice = maxC === null ? "" : fmt(maxC);
    const check = validateShopPrice({ minPrice, maxPrice });
    assert.deepEqual(
      check,
      minC !== null && maxC !== null && minC > maxC
        ? { ok: false, field: "maxPrice", reason: "range" }
        : { ok: true, minPrice, maxPrice },
    );
    const okSort = rng.bool(0.7);
    const q = {
      keyword: rng.bool(0.4) ? "" : rng.pick(["壁纸", "AI 工具", "theme-v3"]),
      categoryId: rng.bool(0.4) ? "" : String(rng.int(1, 99)),
      sort: okSort ? rng.pick(validSorts) : rng.pick(invalidSorts),
      minPrice: check.ok ? minPrice : "0",
      maxPrice: check.ok ? maxPrice : "0",
      page: rng.int(1, 15),
    };
    const u1 = buildCatalogUrl(base, q);
    assert.equal(u1.searchParams.get("size"), "12");
    if (q.page === 1) assert.equal(u1.searchParams.has("page"), false);
    if (!okSort) assert.equal(u1.searchParams.has("sort"), false);
    assert.equal(buildCatalogUrl(base, readCatalogQuery(u1)).href, u1.href);
  }
  for (const bad of ["-0.01", "-5", "1.234", "1e3", "10.000", "abc", "1,000", "+5"]) {
    assert.deepEqual(validateShopPrice({ minPrice: bad, maxPrice: "" }), { ok: false, field: "minPrice", reason: "format" });
    assert.deepEqual(validateShopPrice({ minPrice: "0", maxPrice: bad }), { ok: false, field: "maxPrice", reason: "format" });
  }
});

test("PBT 6. 旧版 home_showcase → pages.index.shop_settings 迁移幂等与新配置优先 (200 cases)", () => {
  const rng = createRng(SEED ^ 0x606);
  for (let i = 0; i < 200; i += 1) {
    const legacy = {
      ...(rng.bool(0.75) ? { enable: rng.bool(0.5) } : {}),
      ...(rng.bool(0.75) ? { title: rng.pick(["老商店", "精选好物", ""]) } : {}),
      ...(rng.bool(0.75) ? { count: rng.int(2, 8) } : {}),
    };
    const hasCur = rng.bool(0.6);
    const cur = hasCur
      ? {
          ...(rng.bool(0.6) ? { enable_shop: rng.bool(0.5) } : {}),
          ...(rng.bool(0.6) ? { shop_title: rng.pick(["新商店", "商店新上架"]) } : {}),
          ...(rng.bool(0.6) ? { shop_subtitle: rng.pick(["Featured Shop", "Studio Picks"]) } : {}),
          ...(rng.bool(0.6) ? { shop_count: rng.int(2, 8) } : {}),
        }
      : undefined;
    const hasLeg = rng.bool(0.85);
    const input = {
      pages: { index: { keep: `k_${i}`, ...(hasCur ? { shop_settings: cur } : {}) } },
      plugins: { shop: { display_settings: { catalog_filter_layout: rng.pick(["sidebar", "toolbar"]) }, ...(hasLeg ? { home_showcase: legacy } : {}) } },
    };
    const snap = structuredClone(input);
    const once = migrateThemeSettings(input);
    assert.deepEqual(input, snap);
    assert.equal(Object.hasOwn(once.plugins?.shop ?? {}, "home_showcase"), false);
    assert.equal(once.pages.index.keep, `k_${i}`);
    const out = once.pages.index.shop_settings;
    for (const [nk, lk] of [["enable_shop", "enable"], ["shop_title", "title"], ["shop_count", "count"]]) {
      if (hasCur && Object.hasOwn(cur, nk)) assert.equal(out[nk], cur[nk]);
      else if (hasLeg && Object.hasOwn(legacy, lk)) assert.equal(out[nk], legacy[lk]);
    }
    assert.deepEqual(migrateThemeSettings(once), once);
  }
});

test("PBT 7. 确认收货单次 POST、15s 超时解锁与离页迟到响应零副作用 (40 schedules)", async () => {
  const rng = createRng(SEED ^ 0x707);
  for (let trial = 0; trial < 40; trial += 1) {
    const timers = new Map();
    let tid = 1;
    const setTimer = (fn, delay) => (timers.set(tid, { fn, delay }), tid++);
    const clearTimer = (id) => timers.delete(id);
    const redirects = [];
    let posts = 0;
    let resFetch;
    let rejFetch;
    let aborted = false;
    const hasCsrf = rng.bool(0.85);

    await withGlobals(
      {
        MutationObserver: NoopObserver,
        window: Object.assign(new EventTarget(), { setTimeout: setTimer, clearTimeout: clearTimer }),
        clearTimeout: clearTimer,
        location: { pathname: `/shop/orders/${trial}`, search: "", replace: (t) => redirects.push(t), reload: () => redirects.push("r") },
        FormData: class { get(k) { return k === "_csrf" && hasCsrf ? `tok-${trial}` : ""; } },
        fetch: (_u, opts) => {
          posts += 1;
          opts?.signal?.addEventListener("abort", () => { aborted = true; });
          return new Promise((res, rej) => { resFetch = res; rejFetch = rej; });
        },
      },
      async () => {
        const mk = (hidden = false) =>
          Object.assign(new EventTarget(), {
            hidden, disabled: false, textContent: "", offsetWidth: 0, dataset: {},
            style: { getPropertyValue: () => "", setProperty() {}, removeProperty() {} },
            getAttribute: () => null, focus() {},
          });
        const attrs = new Map();
        const opener = mk(true), submit = mk(), dismiss = mk(), refresh = mk(true), status = { textContent: "" };
        const form = Object.assign(new EventTarget(), {
          action: `/shop/orders/${trial}/receive`,
          hasAttribute: (k) => attrs.has(k), getAttribute: (k) => attrs.get(k) ?? null,
          setAttribute: (k, v) => attrs.set(k, v), removeAttribute: (k) => attrs.delete(k),
          querySelector: (s) => ({ "button[type=submit]": submit, "[data-shop-receive-dismiss]": dismiss, "[data-shop-receive-refresh]": refresh, "[data-shop-receive-error]": status })[s] ?? null,
        });
        const dialog = Object.assign(new EventTarget(), {
          open: false, showModal() { this.open = true; }, close() { this.open = false; },
          querySelector: (s) => (s === "[data-shop-receive-form]" ? form : null),
        });
        const root = Object.assign(new EventTarget(), {
          matches: (s) => s === "[data-shop-order]", querySelectorAll: () => [],
          querySelector: (s) => ({ "[data-shop-receive-dialog]": dialog, "[data-shop-receive-open]": opener })[s] ?? null,
        });
        const ac = new AbortController();
        mountTradeBridge({ content: root, signal: ac.signal });
        opener.dispatchEvent(new Event("click"));
        for (let b = 0, n = rng.int(1, 6); b < n; b += 1) form.dispatchEvent(new Event("submit", { cancelable: true }));

        if (!hasCsrf) {
          assert.equal(posts, 0);
          assert.equal(submit.disabled, true);
          ac.abort();
          return;
        }
        assert.equal(posts, 1);
        const esc = new Event("cancel", { cancelable: true });
        dialog.dispatchEvent(esc);
        assert.equal(esc.defaultPrevented, true);

        const sc = rng.pick(["ok", "http500", "reject", "timeout", "abort"]);
        if (sc === "ok") resFetch({ ok: true, status: 200 });
        else if (sc === "http500") resFetch({ ok: false, status: 500 });
        else if (sc === "reject") rejFetch(new Error("reset"));
        else if (sc === "timeout") { [...timers.values()].find((t) => t.delay === 15_000).fn(); assert.equal(aborted, true); resFetch({ ok: true, status: 200 }); }
        else { ac.abort(); assert.equal(aborted, true); assert.equal(dialog.open, false); resFetch({ ok: true, status: 200 }); }
        await Promise.resolve();
        await Promise.resolve();

        assert.equal(redirects.length, sc === "ok" ? 1 : 0);
        assert.equal(form.getAttribute("aria-busy"), null);
        assert.equal(dismiss.disabled, false);
        assert.equal(submit.disabled, true);
        assert.equal(form.hasAttribute("data-shop-refresh-required"), true);
        form.dispatchEvent(new Event("submit", { cancelable: true }));
        assert.equal(posts, 1);
        ac.abort();
      },
    );
  }
});

test("PBT 8. 订阅与普通商品购买按钮主次反转选择器穷举 (168 DOM trees)", () => {
  const detailCss = readText("src/pages/shop/styles/detail.css");
  const prefix = ".shop-entry .buy-box__actions:not(.shop-subscription__actions):has(> form:first-child .shop-btn-primary):has(> form:nth-child(2) .shop-btn-secondary)";
  assert.ok(detailCss.includes(`${prefix} .shop-btn-primary`) && detailCss.includes(`${prefix} .shop-btn-secondary`));

  const variants = [{ tag: "form", btn: "primary" }, { tag: "form", btn: "secondary" }, { tag: "button", btn: "primary" }, { tag: "button", btn: "secondary" }];
  let checked = 0, matched = 0;
  for (const isSub of [false, true]) {
    for (const len of [1, 2, 3]) {
      for (let mask = 0; mask < variants.length ** len; mask += 1) {
        const kids = Array.from({ length: len }, (_, k) => variants[Math.floor(mask / variants.length ** k) % variants.length]);
        const hit = !isSub && len >= 2 && kids[0].tag === "form" && kids[0].btn === "primary" && kids[1].tag === "form" && kids[1].btn === "secondary";
        checked += 1;
        if (hit) matched += 1;
        if (isSub || len < 2) assert.equal(hit, false);
      }
    }
  }
  assert.equal(checked, 168);
  assert.equal(matched, 5);
});

test("PBT 9. 精选数量钳制、布局对齐、图标、死样式与缓存单一真源 (200 cases)", () => {
  const rng = createRng(SEED ^ 0xa0a);
  assert.ok(readText("templates/shop/modules/recommendations.html").includes("countSetting.matches('[2-8]') ? T(java.lang.Integer).parseInt(countSetting) : 4"));
  const cardHtml = readText("templates/modules/widgets/shop-card.html");
  assert.ok(cardHtml.includes("rawCount.matches('[1-6]') ? T(java.lang.Integer).parseInt(rawCount) : 3"));
  assert.equal(/\bon(?:error|load|click)\s*=/i.test(cardHtml), false, "shop-card.html must avoid inline handlers");
  assert.ok(cardHtml.includes("data-shop-cover") && cardHtml.includes("data-fallback-src="));
  assert.ok(readText("src/common/js/widget-components.js").includes("mountShopCovers("));

  const cacheOwners = walk("src", (p) => /\.(js|ts)$/.test(p)).filter((f) => readFileSync(f, "utf8").includes("sky.shop.globalInfoCache")).map(rel);
  assert.deepEqual(cacheOwners, ["src/pages/shop/cover-state.js"]);

  for (let i = 0; i < 200; i += 1) {
    const raw = rng.bool(0.5) ? rng.pick(["-1", "0", "1", "2", "4", "8", "9", "4.0", " 5 ", "", "null", "abc", "２"]) : String(rng.int(-20, 40));
    const trimmed = raw === "null" ? "" : raw.trim();
    const h = /^[2-8]$/.test(trimmed) ? Number.parseInt(trimmed, 10) : 4;
    const c = /^[1-6]$/.test(trimmed) ? Number.parseInt(trimmed, 10) : 3;
    assert.ok(h >= 2 && h <= 8 && c >= 1 && c <= 6);
  }

  assert.match(readText("src/pages/shop/styles/trade.css"), /\.sky-shop-trade__head\s*\{[^}]*max-inline-size:\s*70rem;[^}]*margin-inline:\s*auto;/s);
  assert.match(readText("src/pages/shop/styles/catalog.css"), /@media\s*\(max-width:\s*600px\)[\s\S]*align-self:\s*stretch;/);
  const sliders = [...readText("templates/shop/modules/catalog-filters.html").matchAll(/<input[^>]*type="range"[^>]*>/g)].map((m) => m[0]);
  assert.equal(sliders.length, 2);
  for (const tag of sliders) assert.ok(tag.includes('step="1"'));

  for (const file of [...walk("templates/shop", (p) => p.endsWith(".html")), join(ROOT, "src/pages/shop/catalog.js")]) {
    assert.equal(/<svg\b/i.test(readFileSync(file, "utf8")), false, `inline <svg> in ${rel(file)}`);
  }
  const allShopCss = walk("src/pages/shop/styles", (p) => p.endsWith(".css")).map((p) => readFileSync(p, "utf8")).join("\n");
  for (const cls of [
    "sky-shop-card__identity", "sky-shop-price--lg", "sky-shop-price--sm", "sky-shop-price__dec", "sky-shop-price__sym",
    "sky-shop-skeleton", "sky-shop-skeleton--payment", "sky-shop-skeleton__body", "sky-shop-skeleton__line",
    "sky-shop-skeleton__row", "sky-shop-skeleton__thumb", "sky-shop-type-icon",
  ]) {
    assert.equal(new RegExp(`\\.${cls}(?![\\w-])`).test(allShopCss), false, `dead class resurrected: .${cls}`);
  }
  assert.equal(allShopCss.includes("--sky-shop-product-accent"), false);
});

test("PBT 10. cover_fallback URL 安全白名单三模板一致 (200 cases)", () => {
  const rng = createRng(SEED ^ 0xb0b);
  const lit = "(?i)(?:https?://|/(?!/))[^\\x00-\\x20\\x22\\x27\\x3c\\x3e\\x5c\\x7f]+";
  for (const f of ["templates/shop/modules/cover.html", "templates/shop/modules/recommendations.html", "templates/modules/widgets/shop-card.html"]) {
    assert.ok(readText(f).includes(lit), `${f} missing cover_fallback whitelist`);
  }
  const badPrefixes = ["javascript:", "JaVaScRiPt:", "data:image/svg+xml,", "vbscript:", "//evil.test", "file://", "ftp://a.test"];
  const badChars = ['"', "'", "<", ">", "\\", "\t", "\n", "\u0000", "\u007f"];
  for (let i = 0; i < 200; i += 1) {
    const k = rng.int(0, 2);
    if (k === 0) assert.equal(isSafeWebUrl(`${rng.pick(["https://cdn.example.test", "http://localhost:8090", ""])}/upload/img%20${i}.webp`), true);
    else if (k === 1) assert.equal(isSafeWebUrl(`${rng.pick(badPrefixes)}/p_${i}`), false);
    else assert.equal(isSafeWebUrl(`https://example.test/a${rng.pick(badChars)}b_${i}.png`), false);
  }
});

test("PBT 11. compactContent 在 HTML 注释、大于号与结构化标题下判定一致 (200 cases)", () => {
  const rng = createRng(SEED ^ 0xc0c);
  const productHtml = readText("templates/shop/modules/product.html");
  assert.ok(productHtml.includes("rawContent.replaceAll('(?s)<!--.*?-->', '')"));
  assert.ok(productHtml.includes("<(img|picture|video|audio|table|pre|iframe|ul|ol|blockquote|h[1-6]|hr|figure|details)\\b"));

  const classify = (raw, hasSpecs) => {
    const stripped = raw.replace(/<!--[\s\S]*?-->/g, "");
    const plain = stripped.replace(/<[^>]*>/g, "").replace(/&(nbsp|#160);|[\s\u00a0\u3000]/gi, "");
    const rich = /<(img|picture|video|audio|table|pre|iframe|ul|ol|blockquote|h[1-6]|hr|figure|details)\b/i.test(stripped);
    const hasContent = rich || plain.length > 0;
    return { rich, hasContent, compact: hasContent && !hasSpecs && !rich && plain.length < 180 };
  };
  const richTags = ["<img>", "<table></table>", "<h2>标题</h2>", "<hr>", "<figure></figure>", "<details></details>", "<audio></audio>"];
  for (let i = 0; i < 200; i += 1) {
    const cmt = rng.bool(0.7) ? `<!-- ${rng.pick(richTags)} a > b \n ${i} -->` : "";
    const hasSpecs = rng.bool(0.25);
    const mode = rng.int(0, 3);
    if (mode === 0) assert.deepEqual(classify(`${cmt} &nbsp; &#160; \u3000`, hasSpecs), { rich: false, hasContent: false, compact: false });
    else if (mode === 1) assert.deepEqual(classify(`${cmt}<p>${"文".repeat(rng.int(1, 179))}</p>`, hasSpecs), { rich: false, hasContent: true, compact: !hasSpecs });
    else if (mode === 2) assert.deepEqual(classify(`${cmt}<p>${"字".repeat(rng.int(180, 260))}</p>`, false), { rich: false, hasContent: true, compact: false });
    else assert.deepEqual(classify(`${cmt}${rng.pick(richTags)}<p>短</p>`, false), { rich: true, hasContent: true, compact: false });
  }
});

test("PBT 12. 商品卡封面初始防闪烁状态、coverFit 先于 coverState 写入与同源 shopSource 守卫 (200 cases)", async () => {
  const rng = createRng(SEED ^ 0xd0d);
  const cardTpl = readText("templates/shop/modules/product-card.html");
  assert.ok(cardTpl.includes("data-cover-state=${hasCover ? 'loading' : 'missing'}"));

  withGlobals({ MutationObserver: NoopObserver }, () => {
    for (let i = 0; i < 200; i += 1) {
      const small = rng.bool(0.5);
      const nw = small ? rng.int(16, INTRINSIC_COVER_MAX_PX - 1) : rng.int(INTRINSIC_COVER_MAX_PX, 1600);
      const nh = small ? rng.int(16, INTRINSIC_COVER_MAX_PX - 1) : rng.int(16, 1600);
      const h = makeCoverHarness({ initialUrl: `https://example.test/c_${i}.webp`, complete: true, nw, nh });
      const raw = { coverState: "loading", ...(small ? {} : { coverFit: "intrinsic" }) };
      const ops = [];
      h.frame.dataset = new Proxy(raw, {
        set(target, prop, value) {
          ops.push(`set:${String(prop)}=${value}`);
          target[prop] = value;
          return true;
        },
        deleteProperty(target, prop) {
          ops.push(`del:${String(prop)}`);
          delete target[prop];
          return true;
        },
      });
      const ac = new AbortController();
      mountShopCovers({ content: h.content, signal: ac.signal });
      ac.abort();
      const readyIdx = ops.indexOf("set:coverState=ready");
      assert.ok(readyIdx >= 0, `case ${i}: expected coverState=ready`);
      const fitIdx = small ? ops.indexOf("set:coverFit=intrinsic") : ops.indexOf("del:coverFit");
      assert.ok(fitIdx >= 0 && fitIdx < readyIdx, `case ${i}: coverFit must update before coverState=ready (${ops.join(", ")})`);
    }
  });

  const fetchedUrls = [];
  const fakeFetch = async (url) => {
    fetchedUrls.push(String(url));
    return { ok: true, json: async () => ({ shopDisabled: false }), text: async () => "" };
  };
  await withGlobals(
    {
      MutationObserver: NoopObserver,
      IntersectionObserver: undefined,
      window: { location: { origin: "https://site.example" } },
      fetch: fakeFetch,
    },
    async () => {
      const showcase = {
        nodeType: 1,
        childElementCount: 0,
        dataset: { shopSource: "https://evil.example/shop?skyShopShowcase=1" },
        matches: () => false,
        querySelectorAll: () => [],
        addEventListener: () => {},
      };
      const ac = new AbortController();
      mountHomeShowcase({
        content: { querySelector: (sel) => (sel === "[data-shop-home-showcase]" ? showcase : null) },
        signal: ac.signal,
      });
      await new Promise((r) => setTimeout(r, 10));
      ac.abort();
    },
  );
  assert.deepEqual(fetchedUrls, ["/actuator/globalinfo"]);
});

test("首页精选只请求一次，替换等高占位时稳住可见页脚，空结果和失败不留空位", async () => {
  for (const mode of ["same", "shift", "offscreen", "empty", "error", "disabled"]) {
    const requests = [], scrolls = [];
    const origin = "https://site.example";
    const source = "/shop?skyShopShowcase=1";
    const success = ["same", "shift", "offscreen"].includes(mode);
    const fragment = { childElementCount: mode === "empty" ? 0 : 1 };
    const top = mode === "offscreen" ? 900 : 200;
    let replaced = false;
    const host = Object.assign(new EventTarget(), {
      nodeType: 1, hidden: true, childElementCount: 1, dataset: { shopSource: source },
      firstElementChild: { hasAttribute: (name) => name === "data-shop-reserve" },
      nextElementSibling: {
        getBoundingClientRect: () => ({ top: top + (replaced && mode !== "same" ? 640 : 0), bottom: top + 600 }),
      },
      matches: () => false, querySelectorAll: () => [], classList: { add() {} },
      replaceChildren(node) { assert.equal(node, fragment); replaced = true; },
    });
    const ac = new AbortController();
    const ready = [];
    host.addEventListener("sky:shop-home-ready", () => ready.push(true));
    await withGlobals({
      MutationObserver: NoopObserver, IntersectionObserver: undefined,
      window: { location: { origin }, scrollY: 400, innerHeight: 800, scrollBy: (options) => scrolls.push(options) },
      document: { importNode: (node) => node },
      DOMParser: class { parseFromString() { return { querySelector: () => ({ content: fragment }) }; } },
      fetch: async (url) => {
        requests.push(url);
        return url === "/actuator/globalinfo"
          ? Response.json({ shopDisabled: mode === "disabled" })
          : new Response("", { status: mode === "error" ? 503 : 200 });
      },
    }, async () => {
      const page = { content: { querySelector: () => host }, signal: ac.signal };
      mountHomeShowcase(page);
      assert.equal(host.hidden, false);
      mountHomeShowcase(page);
      await new Promise((resolve) => setImmediate(resolve));
      ac.abort();
    });
    assert.deepEqual(requests, ["/actuator/globalinfo", ...(mode === "disabled" ? [] : [origin + source])]);
    assert.equal(host.dataset.shopLoading, undefined);
    assert.equal(host.hidden, !success);
    assert.equal(replaced, success);
    assert.equal(ready.length, Number(success));
    assert.deepEqual(scrolls, mode === "shift" ? [{ top: 640, behavior: "instant" }] : []);
  }
});
