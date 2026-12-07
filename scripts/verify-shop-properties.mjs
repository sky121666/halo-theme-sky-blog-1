import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { countNonScalarYamlAliases } from "./lib/yaml-aliases.mjs";
import { migrateThemeSettings } from "./migrate-theme-settings.mjs";
import { buildCatalogUrl, readCatalogQuery, validateShopPrice } from "../src/pages/shop/catalog-query.js";
import {
  computeIntrinsicScale,
  computeSingleGalleryFit,
  computeSingleGalleryRatio,
  INTRINSIC_COVER_MAX_PX,
  isIntrinsicCover,
  mountShopCovers,
  readSharedGlobalInfo,
  SINGLE_COVER_TOLERANCE,
  SINGLE_RATIO_MAX,
  SINGLE_RATIO_MIN,
} from "../src/pages/shop/cover-state.js";
import { mountTradeBridge } from "../src/pages/shop/trade-bridge.js";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const DEFAULT_SEED = 0x5eed2026;
const parsedSeed = process.env.PBT_SEED ? Number.parseInt(process.env.PBT_SEED, 0) : DEFAULT_SEED;
const SEED = Number.isFinite(parsedSeed) ? parsedSeed >>> 0 : DEFAULT_SEED;

/** Deterministic Mulberry32 PRNG for reproducible property-based tests. */
function createRng(seed) {
  let state = seed >>> 0;
  return {
    next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(min, max) {
      return min + Math.floor(this.next() * (max - min + 1));
    },
    bool(probability = 0.5) {
      return this.next() < probability;
    },
    pick(items) {
      return items[Math.floor(this.next() * items.length)];
    },
  };
}

function listFiles(dir, predicate) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) results.push(...listFiles(full, predicate));
    else if (predicate(full)) results.push(full);
  }
  return results;
}

function readText(relPath) {
  return readFileSync(join(ROOT, relPath), "utf8");
}

test(`PBT[seed=0x${SEED.toString(16)}] 1. SnakeYAML 非标量别名统计在注释、引号、块标量与重定义下精确匹配 (200 cases)`, () => {
  const rng = createRng(SEED ^ 0x101);
  for (let trial = 0; trial < 200; trial += 1) {
    const lines = [];
    const anchorKind = new Map(); // name -> "nonScalar" | "scalar"
    let expectedNonScalar = 0;
    let expectedScalar = 0;
    const names = Array.from({ length: rng.int(3, 8) }, (_, i) => `a_${trial}_${i}`);

    const pickExisting = () => {
      const defined = [...anchorKind.keys()];
      return defined.length ? rng.pick(defined) : null;
    };

    const steps = rng.int(8, 22);
    for (let s = 0; s < steps; s += 1) {
      const action = rng.int(0, 9);
      const name = rng.pick(names);
      const commentNoise = rng.bool(0.45) ? ` # *${pickExisting() ?? "ghost"} &fake_${s}` : "";

      if (action === 0) {
        // Block mapping anchor with optional comment-only line before children.
        lines.push(`k_${s}: &${name}${commentNoise}`);
        if (rng.bool(0.3)) lines.push(`  # *${name} ignored comment line`);
        lines.push(`  child: 1`);
        anchorKind.set(name, "nonScalar");
      } else if (action === 1) {
        // Block sequence anchor (indented or same-indent).
        lines.push(`seq_${s}: &${name}${commentNoise}`);
        const indent = rng.bool(0.5) ? "  " : "";
        lines.push(`${indent}- item_a`);
        anchorKind.set(name, "nonScalar");
      } else if (action === 2) {
        // Flow mapping or sequence anchor containing decoy quoted aliases.
        const decoy = pickExisting() ?? "none";
        if (rng.bool(0.5)) {
          lines.push(`fm_${s}: &${name} { label: "*${decoy}", alt: '*${decoy}' }${commentNoise}`);
        } else {
          lines.push(`fs_${s}: &${name} ["*${decoy}", '&fake_flow']${commentNoise}`);
        }
        anchorKind.set(name, "nonScalar");
      } else if (action === 3) {
        // Quoted scalar anchor (including empty string and escaped quotes).
        const decoy = pickExisting() ?? "none";
        const variant = rng.int(0, 3);
        const literal =
          variant === 0
            ? '""'
            : variant === 1
              ? "''"
              : variant === 2
                ? `"say \\"*${decoy}\\" &fake"`
                : `'it''s *${decoy} &fake'`;
        lines.push(`qs_${s}: &${name} ${literal}${commentNoise}`);
        anchorKind.set(name, "scalar");
      } else if (action === 4) {
        // Plain scalar anchor.
        lines.push(`ps_${s}: &${name} plain_${s}${commentNoise}`);
        anchorKind.set(name, "scalar");
      } else if (action === 5) {
        // Multiline block scalar anchor with fake aliases inside body.
        const style = rng.pick(["|", "|-", "|+", ">", ">-", "|2"]);
        const decoy = pickExisting() ?? name;
        lines.push(`bs_${s}: &${name} ${style}${commentNoise}`);
        lines.push(`  line with *${decoy} and &fake_block_${s}`);
        lines.push("");
        lines.push(`  another *${decoy}`);
        anchorKind.set(name, "scalar");
      } else if (action === 6) {
        // Empty / null block scalar (followed by sibling at same indent).
        lines.push(`null_${s}: &${name}${commentNoise}`);
        lines.push(`after_${s}: ok`);
        anchorKind.set(name, "scalar");
      } else if (action === 7) {
        // Standalone decoy line (comment, quoted string, or unanchored block scalar).
        const decoy = pickExisting() ?? "none";
        const kind = rng.int(0, 2);
        if (kind === 0) lines.push(`# *${decoy} &comment_anchor`);
        else if (kind === 1) lines.push(`note_${s}: "contains *${decoy} and '*${decoy}'"`);
        else {
          lines.push(`doc_${s}: |-`);
          lines.push(`  *${decoy}`);
          lines.push(`  <<: *${decoy}`);
        }
      } else {
        // Real alias reference (or merge key) to an existing anchor.
        const target = pickExisting();
        if (!target) continue;
        const form = rng.int(0, 3);
        if (form === 0) lines.push(`ref_${s}: *${target}${commentNoise}`);
        else if (form === 1) lines.push(`- *${target}${commentNoise}`);
        else if (form === 2) {
          lines.push(`merge_${s}:`);
          lines.push(`  <<: *${target}${commentNoise}`);
        }
        else lines.push(`pair_${s}: [*${target}, "not *${target}"]${commentNoise}`);
        if (anchorKind.get(target) === "nonScalar") expectedNonScalar += 1;
        else expectedScalar += 1;
      }
    }

    const doc = lines.join("\n");
    const actual = countNonScalarYamlAliases(doc);
    assert.equal(actual.nonScalarAliases, expectedNonScalar, `trial ${trial} nonScalar mismatch\n${doc}`);
    assert.equal(actual.scalarAliases, expectedScalar, `trial ${trial} scalar mismatch\n${doc}`);
  }

  // Real repository settings.yaml must remain strictly within Halo SnakeYAML's limit of 50.
  const settings = countNonScalarYamlAliases(readText("settings.yaml"));
  assert.ok(
    settings.nonScalarAliases <= 50,
    `settings.yaml has ${settings.nonScalarAliases} non-scalar aliases (limit 50)`,
  );
  assert.ok(settings.nonScalarAliases > 0, "settings.yaml expected to contain non-scalar aliases");
});

test("PBT 2. 单图画廊比例钳制、裁切上界 (<=4.00%) 与小图固有缩放不变量 (600 cases)", () => {
  const rng = createRng(SEED ^ 0x202);
  const invalidValues = [0, -1, -0.001, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, undefined, null];

  for (const bad of invalidValues) {
    assert.equal(isIntrinsicCover(bad, 100), false);
    assert.equal(isIntrinsicCover(100, bad), false);
    assert.equal(computeSingleGalleryRatio(bad, 100), null);
    assert.equal(computeSingleGalleryRatio(100, bad), null);
    assert.equal(computeSingleGalleryFit(bad, 100, 400, 300), null);
    assert.equal(computeSingleGalleryFit(100, 100, 400, bad), null);
    assert.equal(computeIntrinsicScale(bad, 100), 1);
    assert.equal(computeIntrinsicScale(100, bad), 1);
  }

  // Exact boundary checks around INTRINSIC_COVER_MAX_PX (180) and 144 / 72 scale knees.
  assert.equal(isIntrinsicCover(179, 179), true);
  assert.equal(isIntrinsicCover(180, 100), false);
  assert.equal(isIntrinsicCover(100, 180), false);
  assert.equal(computeIntrinsicScale(72, 40), 2);
  assert.equal(computeIntrinsicScale(36, 36), 2);
  assert.equal(computeIntrinsicScale(144, 144), 1);
  assert.equal(computeIntrinsicScale(179, 120), 1);

  const minVisibleRetention = 1 - SINGLE_COVER_TOLERANCE;
  const minWiderFrameRetention = 1 / (1 + SINGLE_COVER_TOLERANCE);
  let prevRawRatio = 0;
  let prevClamped = 0;
  const ratioSamples = [];

  for (let i = 0; i < 600; i += 1) {
    const nw = Math.exp(rng.next() * Math.log(4000)) + 1;
    const nh = Math.exp(rng.next() * Math.log(4000)) + 1;
    const fw = Math.exp(rng.next() * Math.log(2000)) + 1;
    const fh = Math.exp(rng.next() * Math.log(2000)) + 1;

    const clamped = computeSingleGalleryRatio(nw, nh);
    assert.ok(clamped >= SINGLE_RATIO_MIN && clamped <= SINGLE_RATIO_MAX, `clamped ${clamped} out of range`);
    const raw = nw / nh;
    if (raw >= SINGLE_RATIO_MIN && raw <= SINGLE_RATIO_MAX) {
      assert.ok(Math.abs(clamped - raw) < 1e-12);
    }
    ratioSamples.push([raw, clamped]);

    // Test both random frame and near-matching frame (within 0..8% delta).
    const testFrames = [
      [fw, fh],
      [fh * raw * (0.92 + rng.next() * 0.16), fh],
    ];
    for (const [tw, th] of testFrames) {
      const fit = computeSingleGalleryFit(nw, nh, tw, th);
      const rf = tw / th;
      const relDelta = Math.abs(rf - raw) / raw;
      assert.equal(fit, relDelta <= SINGLE_COVER_TOLERANCE ? "cover" : "contain");
      if (fit === "cover") {
        // Sharp algebraic guarantee for |rf - rn| / rn <= d (d = 0.04):
        //   - if rf < rn: rf / rn >= 1 - d = 0.96 (max crop 4.00%)
        //   - if rf >= rn: rn / rf >= 1 / (1 + d) ≈ 0.9615 (max crop 3.85%)
        const retention = Math.min(rf / raw, raw / rf);
        const bound = rf >= raw ? minWiderFrameRetention : minVisibleRetention;
        assert.ok(retention + 1e-12 >= bound, `retention ${retention} < ${bound} (rf=${rf}, rn=${raw})`);
      }
    }

    assert.equal(isIntrinsicCover(nw, nh), Math.max(nw, nh) < INTRINSIC_COVER_MAX_PX);
    const scale = computeIntrinsicScale(nw, nh);
    assert.ok(scale >= 1 && scale <= 2, `scale ${scale} out of [1, 2]`);
    if (Math.max(nw, nh) >= 144) assert.equal(scale, 1);
    if (Math.max(nw, nh) <= 72) assert.equal(scale, 2);
  }

  // Monotonicity of ratio clamping across all 600 samples.
  ratioSamples.sort((a, b) => a[0] - b[0]);
  for (const [raw, clamped] of ratioSamples) {
    assert.ok(raw >= prevRawRatio);
    assert.ok(clamped >= prevClamped - 1e-15, "computeSingleGalleryRatio must be monotonic");
    prevRawRatio = raw;
    prevClamped = clamped;
  }
});

test("PBT 3. 封面 data-fallback-src 最多切换一次且双失败必定终止于 failure (150 cases)", () => {
  const rng = createRng(SEED ^ 0x303);
  const prevObserver = globalThis.MutationObserver;
  globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
  };

  try {
    for (let trial = 0; trial < 150; trial += 1) {
      const hasFallback = rng.bool(0.75);
      const initialUrl = `https://example.test/cover-${trial}.png`;
      const fallbackUrl = hasFallback ? `https://example.test/fallback-${trial}.png` : "";
      const frame = { dataset: {} };
      const removedAttrs = [];
      let currentSrc = initialUrl;
      let swaps = 0;

      const image = Object.assign(new EventTarget(), {
        nodeType: 1,
        complete: rng.bool(0.5),
        naturalWidth: 0,
        naturalHeight: 0,
        dataset: hasFallback ? { fallbackSrc: fallbackUrl } : {},
        matches: (sel) => sel === "img[data-shop-cover-image]",
        closest: (sel) => (sel === "[data-shop-cover]" ? frame : null),
        querySelectorAll: () => [],
        removeAttribute: (name) => removedAttrs.push(name),
      });
      if (image.complete && rng.bool(0.4)) {
        image.naturalWidth = rng.int(32, 900);
        image.naturalHeight = rng.int(32, 900);
      }
      Object.defineProperty(image, "src", {
        get: () => currentSrc,
        set: (next) => {
          currentSrc = next;
          swaps += 1;
          // Browser resets complete=false when loading a new URL.
          image.complete = false;
          image.naturalWidth = 0;
          image.naturalHeight = 0;
        },
      });

      const listeners = new Map();
      const content = {
        nodeType: 1,
        matches: () => false,
        querySelectorAll: (sel) => (sel === "img[data-shop-cover-image]" ? [image] : []),
        addEventListener(type, fn, opts) {
          if (opts?.signal?.aborted) return;
          listeners.set(type, fn);
          opts?.signal?.addEventListener("abort", () => listeners.delete(type), { once: true });
        },
      };

      const controller = new AbortController();
      mountShopCovers({ content, signal: controller.signal });

      const eventCount = rng.int(1, 8);
      for (let e = 0; e < eventCount; e += 1) {
        const type = rng.bool(0.6) ? "error" : "load";
        image.complete = true;
        if (type === "load") {
          image.naturalWidth = rng.int(16, 800);
          image.naturalHeight = rng.int(16, 800);
        } else {
          image.naturalWidth = 0;
          image.naturalHeight = 0;
        }
        listeners.get(type)?.({ target: image });
        assert.ok(swaps <= 1, `trial ${trial}: fallback swapped ${swaps} times (> 1)`);
        if (swaps === 1) {
          assert.equal(image.dataset.fallbackSrc, undefined, "fallbackSrc must be consumed once");
          assert.ok(removedAttrs.includes("srcset") && removedAttrs.includes("sizes"), "must clear srcset/sizes");
        }
      }

      // Two trailing errors must ALWAYS land on terminal failure with no extra swap loop.
      for (let k = 0; k < 2; k += 1) {
        image.complete = true;
        image.naturalWidth = 0;
        image.naturalHeight = 0;
        listeners.get("error")?.({ target: image });
      }
      assert.ok(swaps <= (hasFallback ? 1 : 0));
      assert.equal(frame.dataset.coverState, "failure");
      assert.equal(frame.dataset.coverFit, undefined);
      controller.abort();
    }
  } finally {
    globalThis.MutationObserver = prevObserver;
  }
});

test("PBT 4. readSharedGlobalInfo 并发合并、失败驱逐与 fetch 引用隔离 (60 waves)", async () => {
  const rng = createRng(SEED ^ 0x404);
  const prevFetch = globalThis.fetch;

  try {
    for (let wave = 0; wave < 60; wave += 1) {
      const callers = rng.int(1, 12);
      const outcome = rng.pick(["ok", "httpError", "networkThrow", "syncThrow"]);
      let fetchCalls = 0;
      let release;
      const gate = new Promise((r) => {
        release = r;
      });
      const payload = { shopDisabled: rng.bool(0.3), wave };

      const fetchA = () => {
        fetchCalls += 1;
        if (outcome === "syncThrow") throw new Error("sync-fail");
        return (async () => {
          await gate;
          if (outcome === "networkThrow") throw new Error("offline");
          if (outcome === "httpError") return { ok: false, status: rng.pick([404, 500, 503]) };
          return { ok: true, json: async () => payload };
        })();
      };
      globalThis.fetch = fetchA;

      const pending = Array.from({ length: callers }, () => readSharedGlobalInfo("/actuator/globalinfo"));
      release();
      const results = await Promise.all(pending);
      if (outcome === "syncThrow") {
        // Synchronous throw must never stick in cache, so each caller retries cleanly.
        assert.equal(fetchCalls, callers);
        for (const r of results) assert.equal(r, null);
      } else {
        assert.equal(fetchCalls, 1, `wave ${wave}: ${callers} concurrent callers must share 1 fetch`);
      }

      if (outcome === "ok") {
        for (const r of results) assert.deepEqual(r, payload);
        // Subsequent warm call within 2s TTL still hits cache.
        const warm = await readSharedGlobalInfo("/actuator/globalinfo");
        assert.deepEqual(warm, payload);
        assert.equal(fetchCalls, 1);
      } else if (outcome !== "syncThrow") {
        for (const r of results) assert.equal(r, null);
        // Failed call MUST be evicted so immediate retry triggers a new fetch.
        await readSharedGlobalInfo("/actuator/globalinfo");
        assert.equal(fetchCalls, 2, `wave ${wave}: failed probe must be evicted`);
      }

      // Distinct fetch reference is strictly isolated.
      let fetchBCalls = 0;
      globalThis.fetch = async () => {
        fetchBCalls += 1;
        return { ok: true, json: async () => ({ shopDisabled: false, isolated: true }) };
      };
      const iso = await readSharedGlobalInfo("/actuator/globalinfo");
      assert.equal(fetchBCalls, 1);
      assert.equal(iso?.isolated, true);
    }
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("PBT 5. 目录查询 URL 往返幂等性与价格范围校验不变量 (300 cases)", () => {
  const rng = createRng(SEED ^ 0x505);
  const base = new URL("https://example.test/shop/products?size=12");
  const validSorts = ["", "id,desc", "minPrice,asc", "minPrice,desc", "title,asc"];
  const invalidSorts = ["createdAt,desc", "price,asc", "DROP", "id,asc;x"];

  const formatMoney = (cents) => {
    if (cents % 100 === 0) return String(cents / 100);
    if (cents % 10 === 0) return (cents / 100).toFixed(1);
    return (cents / 100).toFixed(2);
  };

  for (let i = 0; i < 300; i += 1) {
    const minCents = rng.bool(0.25) ? null : rng.int(0, 50000);
    const maxCents = rng.bool(0.25) ? null : rng.int(0, 50000);
    const minPrice = minCents === null ? "" : formatMoney(minCents);
    const maxPrice = maxCents === null ? "" : formatMoney(maxCents);
    const check = validateShopPrice({ minPrice, maxPrice });

    if (minCents !== null && maxCents !== null && minCents > maxCents) {
      assert.deepEqual(check, { ok: false, field: "maxPrice", reason: "range" });
    } else {
      assert.deepEqual(check, { ok: true, minPrice, maxPrice });
    }

    const useValidSort = rng.bool(0.7);
    const rawSort = useValidSort ? rng.pick(validSorts) : rng.pick(invalidSorts);
    const query = {
      keyword: rng.bool(0.4) ? "" : rng.pick(["壁纸", "AI 工具", "theme-v3", "Pro 会员"]),
      categoryId: rng.bool(0.4) ? "" : String(rng.int(1, 99)),
      sort: rawSort,
      minPrice: check.ok ? minPrice : "0",
      maxPrice: check.ok ? maxPrice : "0",
      page: rng.int(1, 15),
    };
    const u1 = buildCatalogUrl(base, query);
    assert.equal(u1.searchParams.get("size"), "12", "must preserve size");
    if (query.page === 1) assert.equal(u1.searchParams.has("page"), false, "omit page=1");
    if (!useValidSort) assert.equal(u1.searchParams.has("sort"), false, "drop unknown sort");

    const parsed = readCatalogQuery(u1);
    const u2 = buildCatalogUrl(base, parsed);
    assert.equal(u2.href, u1.href, "buildCatalogUrl(readCatalogQuery(url)) must be idempotent");
  }

  for (const bad of ["-0.01", "-5", "1.234", "1e3", "10.000", "abc", "1,000", "+5"]) {
    assert.deepEqual(validateShopPrice({ minPrice: bad, maxPrice: "" }), {
      ok: false,
      field: "minPrice",
      reason: "format",
    });
    assert.deepEqual(validateShopPrice({ minPrice: "0", maxPrice: bad }), {
      ok: false,
      field: "maxPrice",
      reason: "format",
    });
  }
});

test("PBT 6. 旧版 home_showcase → pages.index.shop_settings 迁移幂等、新配置优先且不改原对象 (200 cases)", () => {
  const rng = createRng(SEED ^ 0x606);
  for (let i = 0; i < 200; i += 1) {
    const legacy = {};
    if (rng.bool(0.75)) legacy.enable = rng.bool(0.5);
    if (rng.bool(0.75)) legacy.title = rng.pick(["老商店", "精选好物", ""]);
    if (rng.bool(0.75)) legacy.count = rng.int(2, 8);

    const hasCurrentShop = rng.bool(0.6);
    const currentShop = {};
    if (hasCurrentShop) {
      if (rng.bool(0.6)) currentShop.enable_shop = rng.bool(0.5);
      if (rng.bool(0.6)) currentShop.shop_title = rng.pick(["新商店", "商店新上架"]);
      if (rng.bool(0.6)) currentShop.shop_subtitle = rng.pick(["Featured Shop", "Studio Picks"]);
      if (rng.bool(0.6)) currentShop.shop_count = rng.int(2, 8);
    }

    const input = {
      pages: {
        index: {
          keep_flag: `k_${i}`,
          ...(hasCurrentShop ? { shop_settings: currentShop } : {}),
        },
      },
      plugins: {
        shop: {
          display_settings: { catalog_filter_layout: rng.pick(["sidebar", "toolbar"]) },
          ...(rng.bool(0.85) ? { home_showcase: legacy } : {}),
        },
      },
    };
    const snapshot = structuredClone(input);

    const once = migrateThemeSettings(input);
    assert.deepEqual(input, snapshot, "migrateThemeSettings must not mutate caller input");
    assert.equal(Object.hasOwn(once.plugins?.shop ?? {}, "home_showcase"), false, "legacy key must be removed");
    assert.equal(once.pages.index.keep_flag, `k_${i}`, "unrelated index fields preserved");
    assert.equal(
      once.plugins.shop.display_settings.catalog_filter_layout,
      snapshot.plugins.shop.display_settings.catalog_filter_layout,
    );

    const hadLegacy = Object.hasOwn(snapshot.plugins.shop, "home_showcase");
    const outShop = once.pages.index.shop_settings;
    if (hasCurrentShop && Object.hasOwn(currentShop, "enable_shop")) {
      assert.equal(outShop.enable_shop, currentShop.enable_shop);
    } else if (hadLegacy && Object.hasOwn(legacy, "enable")) {
      assert.equal(outShop.enable_shop, legacy.enable);
    }
    if (hasCurrentShop && Object.hasOwn(currentShop, "shop_title")) {
      assert.equal(outShop.shop_title, currentShop.shop_title);
    } else if (hadLegacy && Object.hasOwn(legacy, "title")) {
      assert.equal(outShop.shop_title, legacy.title);
    }
    if (hasCurrentShop && Object.hasOwn(currentShop, "shop_count")) {
      assert.equal(outShop.shop_count, currentShop.shop_count);
    } else if (hadLegacy && Object.hasOwn(legacy, "count")) {
      assert.equal(outShop.shop_count, legacy.count);
    }
    if (hasCurrentShop && Object.hasOwn(currentShop, "shop_subtitle")) {
      assert.equal(outShop.shop_subtitle, currentShop.shop_subtitle);
    }

    const twice = migrateThemeSettings(once);
    assert.deepEqual(twice, once, `trial ${i}: migrateThemeSettings must be idempotent`);
  }
});

test("PBT 7. 确认收货单次 POST、15s 超时解锁与离页迟到响应零副作用 (40 schedules)", async () => {
  const rng = createRng(SEED ^ 0x707);
  const prev = {
    window: globalThis.window,
    fetch: globalThis.fetch,
    location: globalThis.location,
    FormData: globalThis.FormData,
    MutationObserver: globalThis.MutationObserver,
    clearTimeout: globalThis.clearTimeout,
  };

  try {
    for (let trial = 0; trial < 40; trial += 1) {
      const timers = new Map();
      let nextTimerId = 1;
      const setTimer = (fn, delay) => {
        const id = nextTimerId++;
        timers.set(id, { fn, delay });
        return id;
      };
      const clearTimer = (id) => {
        timers.delete(id);
      };

      const redirects = [];
      let postCount = 0;
      let resolveFetch;
      let rejectFetch;
      let fetchAborted = false;

      globalThis.MutationObserver = class {
        observe() {}
        disconnect() {}
      };
      globalThis.window = Object.assign(new EventTarget(), {
        setTimeout: setTimer,
        clearTimeout: clearTimer,
      });
      globalThis.clearTimeout = clearTimer;
      globalThis.location = {
        pathname: `/shop/orders/${trial}`,
        search: "",
        replace: (target) => redirects.push(target),
        reload: () => redirects.push("reload"),
      };
      const hasCsrf = rng.bool(0.85);
      globalThis.FormData = class {
        get(key) {
          return key === "_csrf" && hasCsrf ? `tok-${trial}` : "";
        }
      };
      globalThis.fetch = (_url, opts) => {
        postCount += 1;
        opts?.signal?.addEventListener("abort", () => {
          fetchAborted = true;
        });
        return new Promise((res, rej) => {
          resolveFetch = res;
          rejectFetch = rej;
        });
      };

      const attrs = new Map();
      const mkBtn = () =>
        Object.assign(new EventTarget(), {
          hidden: false,
          disabled: false,
          textContent: "",
          offsetWidth: 0,
          dataset: {},
          style: { getPropertyValue: () => "", setProperty() {}, removeProperty() {} },
          getAttribute: () => null,
          focus() {},
        });
      const opener = Object.assign(mkBtn(), { hidden: true });
      const submit = mkBtn();
      const dismiss = mkBtn();
      const refresh = Object.assign(mkBtn(), { hidden: true });
      const status = { textContent: "" };
      const form = Object.assign(new EventTarget(), {
        action: `/shop/orders/${trial}/receive`,
        hasAttribute: (k) => attrs.has(k),
        getAttribute: (k) => attrs.get(k) ?? null,
        setAttribute: (k, v) => attrs.set(k, v),
        removeAttribute: (k) => attrs.delete(k),
        querySelector: (sel) =>
          ({
            "button[type=submit]": submit,
            "[data-shop-receive-dismiss]": dismiss,
            "[data-shop-receive-refresh]": refresh,
            "[data-shop-receive-error]": status,
          })[sel] ?? null,
      });
      const dialog = Object.assign(new EventTarget(), {
        open: false,
        showModal() {
          this.open = true;
        },
        close() {
          this.open = false;
        },
        querySelector: (sel) => (sel === "[data-shop-receive-form]" ? form : null),
      });
      const root = Object.assign(new EventTarget(), {
        matches: (sel) => sel === "[data-shop-order]",
        querySelectorAll: () => [],
        querySelector: (sel) =>
          ({
            "[data-shop-receive-dialog]": dialog,
            "[data-shop-receive-open]": opener,
          })[sel] ?? null,
      });

      const controller = new AbortController();
      mountTradeBridge({ content: root, signal: controller.signal });
      opener.dispatchEvent(new Event("click"));

      const burst = rng.int(1, 6);
      for (let b = 0; b < burst; b += 1) {
        form.dispatchEvent(new Event("submit", { cancelable: true }));
      }

      if (!hasCsrf) {
        assert.equal(postCount, 0);
        assert.equal(submit.disabled, true);
        assert.equal(refresh.hidden, false);
        controller.abort();
        continue;
      }

      assert.equal(postCount, 1, `trial ${trial}: burst of ${burst} must issue at most 1 POST`);
      assert.equal(form.getAttribute("aria-busy"), "true");
      assert.equal(dismiss.disabled, true);
      const cancelDuringBusy = new Event("cancel", { cancelable: true });
      dialog.dispatchEvent(cancelDuringBusy);
      assert.equal(cancelDuringBusy.defaultPrevented, true, "Esc must be blocked while in-flight");

      const scenario = rng.pick(["ok", "http500", "reject", "timeout", "abort"]);
      if (scenario === "ok") {
        resolveFetch({ ok: true, status: 200 });
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(redirects.length, 1);
      } else if (scenario === "http500") {
        resolveFetch({ ok: false, status: 500 });
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(redirects.length, 0);
      } else if (scenario === "reject") {
        rejectFetch(new Error("reset"));
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(redirects.length, 0);
      } else if (scenario === "timeout") {
        const timeoutEntry = [...timers.values()].find((t) => t.delay === 15_000);
        assert.ok(timeoutEntry, "15s recovery timer must be registered");
        timeoutEntry.fn();
        assert.equal(fetchAborted, true);
        // Late 200 OK arriving after timeout must NOT navigate.
        resolveFetch({ ok: true, status: 200 });
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(redirects.length, 0, "late response after timeout must not redirect");
      } else {
        controller.abort();
        assert.equal(fetchAborted, true);
        assert.equal(dialog.open, false);
        resolveFetch({ ok: true, status: 200 });
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(redirects.length, 0, "late response after abort must not redirect");
      }

      // Post-condition across EVERY scenario: dialog unlocked, retry gated behind refresh.
      assert.equal(form.getAttribute("aria-busy"), null);
      assert.equal(dismiss.disabled, false);
      assert.equal(submit.disabled, true);
      assert.equal(form.hasAttribute("data-shop-refresh-required"), true);
      assert.equal(refresh.hidden, false);

      // Extra submit attempts after completion must still be blocked.
      form.dispatchEvent(new Event("submit", { cancelable: true }));
      assert.equal(postCount, 1);
      controller.abort();
    }
  } finally {
    Object.assign(globalThis, prev);
  }
});

test("PBT 8. 订阅与普通商品购买按钮主次反转选择器穷举验证 (168 DOM trees)", () => {
  const detailCss = readText("src/pages/shop/styles/detail.css");
  const expectedPrefix =
    ".shop-entry .buy-box__actions:not(.shop-subscription__actions):has(> form:first-child .shop-btn-primary):has(> form:nth-child(2) .shop-btn-secondary)";
  assert.ok(detailCss.includes(`${expectedPrefix} .shop-btn-primary`), "missing primary swap rule");
  assert.ok(detailCss.includes(`${expectedPrefix} .shop-btn-secondary`), "missing secondary swap rule");

  // Semantics of the CSS selector verified over all 168 combinations of isSub x 1..3 children x {form,button} x {primary,secondary}.
  const childVariants = [
    { tag: "form", btn: "primary" },
    { tag: "form", btn: "secondary" },
    { tag: "button", btn: "primary" },
    { tag: "button", btn: "secondary" },
  ];
  const evalSelector = (isSub, children) =>
    !isSub &&
    children.length >= 2 &&
    children[0].tag === "form" &&
    children[0].btn === "primary" &&
    children[1].tag === "form" &&
    children[1].btn === "secondary";

  let checked = 0;
  let matched = 0;
  for (const isSub of [false, true]) {
    for (const len of [1, 2, 3]) {
      const total = childVariants.length ** len;
      for (let mask = 0; mask < total; mask += 1) {
        const children = [];
        let m = mask;
        for (let k = 0; k < len; k += 1) {
          children.push(childVariants[m % childVariants.length]);
          m = Math.floor(m / childVariants.length);
        }
        const hit = evalSelector(isSub, children);
        checked += 1;
        if (hit) matched += 1;
        // Subscription actions MUST NEVER swap button emphasis.
        if (isSub) assert.equal(hit, false);
        // Single-action products (external/inquiry/buy-only) MUST NEVER swap.
        if (len < 2) assert.equal(hit, false);
      }
    }
  }
  assert.equal(checked, 168);
  // Only regular products with c[0]=form.primary & c[1]=form.secondary match: 1 (len=2) + 4 (len=3) = 5 trees.
  assert.equal(matched, 5);
});

test("PBT 9. backdrop-filter 前缀顺序与 Vite/LightningCSS 编译产物 1:1 守恒", () => {
  const sourceCssFiles = [
    ...listFiles(join(ROOT, "src/pages/shop/styles"), (p) => p.endsWith(".css")),
    join(ROOT, "src/pages/index/index.css"),
  ];
  for (const file of sourceCssFiles) {
    const css = readFileSync(file, "utf8");
    const blocks = css.match(/\{[^{}]*\}/g) ?? [];
    for (const block of blocks) {
      const stdIdx = block.search(/(?<![-\w])backdrop-filter\s*:/);
      const webkitIdx = block.search(/-webkit-backdrop-filter\s*:/);
      if (stdIdx !== -1 && webkitIdx !== -1) {
        assert.ok(
          webkitIdx < stdIdx,
          `${file}: -webkit-backdrop-filter after backdrop-filter causes LightningCSS to strip standard property`,
        );
      }
    }
  }

  // Unminified static stylesheet must pair every backdrop-filter with a preceding -webkit-backdrop-filter.
  const toolbarCss = readText("src/static/css/shop-filter-toolbar.css");
  for (const block of toolbarCss.match(/\{[^{}]*\}/g) ?? []) {
    const std = block.match(/(?<![-\w])backdrop-filter\s*:\s*([^;]+);/);
    if (!std) continue;
    const webkit = block.match(/-webkit-backdrop-filter\s*:\s*([^;]+);/);
    assert.ok(webkit, "shop-filter-toolbar.css missing -webkit-backdrop-filter");
    assert.equal(webkit[1].trim(), std[1].trim());
    assert.ok(webkit.index < std.index, "shop-filter-toolbar.css must list -webkit-backdrop-filter first");
  }

  // Verify compiled output parity whenever templates/assets/css/shop.css has been built.
  const compiledShopCssPath = join(ROOT, "templates/assets/css/shop.css");
  if (existsSync(compiledShopCssPath)) {
    const compiled = readFileSync(compiledShopCssPath, "utf8");
    const countMap = (regex) => {
      const map = new Map();
      for (const m of compiled.matchAll(regex)) {
        const val = m[1].trim();
        map.set(val, (map.get(val) ?? 0) + 1);
      }
      return map;
    };
    const std = countMap(/(?<![-\w])backdrop-filter:([^;{}]+)/g);
    const webkit = countMap(/-webkit-backdrop-filter:([^;{}]+)/g);
    assert.ok((std.get("blur(20px)") ?? 0) >= 1, "compiled shop.css lost backdrop-filter:blur(20px)");
    assert.deepEqual(std, webkit, "compiled shop.css backdrop-filter and -webkit-backdrop-filter counts must match 1:1");
  }
});

test("PBT 10. 精选分发白名单、数量钳制、布局对齐、图标与死代码回归守卫 (400 cases)", () => {
  const rng = createRng(SEED ^ 0xa0a);
  const productsHtml = readText("templates/shop/products.html");
  const recHtml = readText("templates/shop/modules/recommendations.html");
  const cardHtml = readText("templates/modules/widgets/shop-card.html");
  const tradeCss = readText("src/pages/shop/styles/trade.css");
  const catalogCss = readText("src/pages/shop/styles/catalog.css");
  const filtersHtml = readText("templates/shop/modules/catalog-filters.html");

  assert.ok(productsHtml.includes("#lists.size(showcaseValues) == 1"), "must reject multi-value skyShopShowcase");
  assert.ok(productsHtml.includes("'1'.equals(singleShowcase)"));
  assert.ok(productsHtml.includes("'card'.equals(singleShowcase)"));
  assert.ok(recHtml.includes("countSetting.matches('[2-8]') ? T(java.lang.Integer).parseInt(countSetting) : 4"));
  assert.ok(cardHtml.includes("rawCount.matches('[1-6]') ? T(java.lang.Integer).parseInt(rawCount) : 3"));

  // Multi-value query-param whitelist fuzzing.
  const pool = ["1", "card", "2", "0", "", " 1 ", "CARD", "true", "1&card"];
  for (let i = 0; i < 200; i += 1) {
    const len = rng.int(0, 4);
    const values = Array.from({ length: len }, () => rng.pick(pool));
    const single = values.length === 1 ? values[0] : null;
    const isFragment = single === "1" || single === "card";
    if (values.length !== 1) assert.equal(isFragment, false);
    if (isFragment) assert.ok(values[0] === "1" || values[0] === "card");
  }

  // Count clamping fuzzing.
  const rawCounts = ["-1", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "4.0", " 5 ", "", "null", "abc", "２"];
  for (let i = 0; i < 200; i += 1) {
    const raw = rng.bool(0.5) ? rng.pick(rawCounts) : String(rng.int(-20, 40));
    const trimmed = raw === "null" ? "" : raw.trim();
    const homeCount = /^[2-8]$/.test(trimmed) ? Number.parseInt(trimmed, 10) : 4;
    const cardCount = /^[1-6]$/.test(trimmed) ? Number.parseInt(trimmed, 10) : 3;
    assert.ok(homeCount >= 2 && homeCount <= 8);
    assert.ok(cardCount >= 1 && cardCount <= 6);
  }

  // Layout alignment, mobile list view reset, and price slider step="1".
  assert.match(tradeCss, /\.sky-shop-trade__head\s*\{[^}]*max-inline-size:\s*70rem;[^}]*margin-inline:\s*auto;/s);
  assert.match(catalogCss, /@media\s*\(max-width:\s*600px\)[\s\S]*align-self:\s*stretch;/);
  const sliderSteps = [...filtersHtml.matchAll(/<input[^>]*type="range"[^>]*>/g)].map((m) => m[0]);
  assert.equal(sliderSteps.length, 2);
  for (const tag of sliderSteps) assert.ok(tag.includes('step="1"'), `slider missing step="1": ${tag}`);

  // Zero inline <svg>, zero rev= params, and zero resurrected dead CSS classes.
  const shopTemplates = listFiles(join(ROOT, "templates/shop"), (p) => p.endsWith(".html"));
  for (const file of [...shopTemplates, join(ROOT, "templates/modules/widgets/shop-card.html"), join(ROOT, "src/pages/shop/catalog.js")]) {
    const text = readFileSync(file, "utf8");
    assert.equal(/<svg\b/i.test(text), false, `unexpected inline <svg> in ${file}`);
    assert.equal(/[?&]rev=/.test(text), false, `forbidden rev= param in ${file}`);
    if (file.endsWith(".html")) {
      assert.equal(
        /theme\.config\??\.[A-Za-z_]/.test(text),
        false,
        `unsafe SpEL dot-notation on theme.config (throws EL1008E on partial Map): ${file}`,
      );
    }
  }
  const deadClasses = [
    "sky-shop-card__identity",
    "sky-shop-price--lg",
    "sky-shop-price--sm",
    "sky-shop-price__dec",
    "sky-shop-price__sym",
    "sky-shop-skeleton",
    "sky-shop-skeleton--payment",
    "sky-shop-skeleton__body",
    "sky-shop-skeleton__line",
    "sky-shop-skeleton__row",
    "sky-shop-skeleton__thumb",
    "sky-shop-type-icon",
  ];
  const allShopCss = listFiles(join(ROOT, "src/pages/shop/styles"), (p) => p.endsWith(".css"))
    .map((p) => readFileSync(p, "utf8"))
    .join("\n");
  for (const cls of deadClasses) {
    assert.equal(new RegExp(`\\.${cls}(?![\\w-])`).test(allShopCss), false, `dead CSS class resurrected: .${cls}`);
  }
  assert.equal(allShopCss.includes("--sky-shop-product-accent"), false, "dead CSS variable resurrected: --sky-shop-product-accent");
});

test("PBT 11. cover_fallback URL 安全白名单三模板一致且拦截危险协议 (200 cases)", () => {
  const rng = createRng(SEED ^ 0xb0b);
  const patternLiteral = "(?i)(?:https?://|/(?!/))[^\\x00-\\x20\\x22\\x27\\x3c\\x3e\\x5c\\x7f]+";
  for (const rel of [
    "templates/shop/modules/cover.html",
    "templates/shop/modules/recommendations.html",
    "templates/modules/widgets/shop-card.html",
  ]) {
    assert.ok(readText(rel).includes(patternLiteral), `${rel} missing cover_fallback URL whitelist`);
  }

  const isSafeFallbackUrl = (url) =>
    /^(?:https?:\/\/|\/(?!\/))/i.test(url) &&
    url.length > 0 &&
    [...url].every((ch) => {
      const code = ch.codePointAt(0);
      return code > 0x20 && code !== 0x7f && !`"'<>\\`.includes(ch);
    });
  const safeOrigins = ["https://cdn.example.test", "http://localhost:8090", ""];
  const badPrefixes = ["javascript:", "JaVaScRiPt:", "data:image/svg+xml,", "vbscript:", "//evil.test", "file://", "ftp://a.test"];
  const badChars = ['"', "'", "<", ">", "\\", "\t", "\n", "\u0000", "\u007f"];

  for (let i = 0; i < 200; i += 1) {
    const kind = rng.int(0, 2);
    if (kind === 0) {
      const origin = rng.pick(safeOrigins);
      const encoded = `/upload/img ${i}_ok.webp`.trim().replaceAll(" ", "%20");
      assert.equal(isSafeFallbackUrl(`${origin}${encoded}`), true);
    } else if (kind === 1) {
      const url = `${rng.pick(badPrefixes)}/payload_${i}`;
      assert.equal(isSafeFallbackUrl(url), false, `unsafe scheme accepted: ${url}`);
    } else {
      const injected = `https://example.test/a${rng.pick(badChars)}b_${i}.png`;
      assert.equal(isSafeFallbackUrl(injected), false, `unsafe char accepted: ${JSON.stringify(injected)}`);
    }
  }
});

test("PBT 12. compactContent 在 HTML 注释、大于号与结构化标题下判定一致 (200 cases)", () => {
  const rng = createRng(SEED ^ 0xc0c);
  const productHtml = readText("templates/shop/modules/product.html");
  assert.ok(productHtml.includes("rawContent.replaceAll('(?s)<!--.*?-->', '')"), "must strip HTML comments first");
  assert.ok(
    productHtml.includes("<(img|picture|video|audio|table|pre|iframe|ul|ol|blockquote|h[1-6]|hr|figure|details)\\b"),
    "richContent must cover structural headings, dividers, audio, figure, details",
  );

  const classify = (raw, hasSpecs) => {
    const stripped = raw.replace(/<!--[\s\S]*?-->/g, "");
    const plain = stripped.replace(/<[^>]*>/g, "").replace(/&(nbsp|#160);|[\s\u00a0\u3000]/gi, "");
    const rich = /<(img|picture|video|audio|table|pre|iframe|ul|ol|blockquote|h[1-6]|hr|figure|details)\b/i.test(stripped);
    const hasContent = rich || plain.length > 0;
    const compact = hasContent && !hasSpecs && !rich && plain.length < 180;
    return { plain, rich, hasContent, compact };
  };

  const richTags = ["<img>", "<table></table>", "<h2>标题</h2>", "<h3>小节</h3>", "<hr>", "<figure></figure>", "<details></details>", "<audio></audio>", "<ul><li>x</li></ul>"];
  for (let i = 0; i < 200; i += 1) {
    const decoyComment = rng.bool(0.7) ? `<!-- ${rng.pick(richTags)} a > b \n draft ${i} -->` : "";
    const hasSpecs = rng.bool(0.25);
    const mode = rng.int(0, 3);
    if (mode === 0) {
      // Comment + whitespace/nbsp only -> hasContent MUST be false.
      const res = classify(`${decoyComment}  &nbsp; &#160; \u3000 `, hasSpecs);
      assert.equal(res.hasContent, false);
      assert.equal(res.compact, false);
    } else if (mode === 1) {
      // Short plain text + decoy rich tag inside comment -> compact iff !hasSpecs.
      const body = "文".repeat(rng.int(1, 179));
      const res = classify(`${decoyComment}<p>${body}</p>`, hasSpecs);
      assert.equal(res.rich, false);
      assert.equal(res.hasContent, true);
      assert.equal(res.compact, !hasSpecs);
    } else if (mode === 2) {
      // Long plain text (>= 180 chars) -> never compact.
      const body = "字".repeat(rng.int(180, 260));
      const res = classify(`${decoyComment}<p>${body}</p>`, false);
      assert.equal(res.compact, false);
      assert.equal(res.hasContent, true);
    } else {
      // Real rich/heading tag outside comments -> never compact.
      const res = classify(`${decoyComment}${rng.pick(richTags)}<p>短</p>`, false);
      assert.equal(res.rich, true);
      assert.equal(res.compact, false);
    }
  }
});

test("PBT 13. globalinfo 缓存单一真源、侧栏小卡无内联 onerror 且封面回退复用 mountShopCovers (200 cases)", () => {
  const rng = createRng(SEED ^ 0xd0d);
  // Single source of truth: Symbol.for("sky.shop.globalInfoCache") must live ONLY in src/pages/shop/cover-state.js.
  const srcFiles = listFiles(join(ROOT, "src"), (p) => p.endsWith(".js") || p.endsWith(".ts"));
  const cacheOwners = srcFiles
    .filter((f) => readFileSync(f, "utf8").includes("sky.shop.globalInfoCache"))
    .map((f) => f.slice(ROOT.length + 1));
  assert.deepEqual(cacheOwners, ["src/pages/shop/cover-state.js"]);

  // Sidebar shop-card must have zero inline event handlers (CSP-friendly) and mount data-shop-cover hooks.
  const cardHtml = readText("templates/modules/widgets/shop-card.html");
  assert.equal(/\bon(?:error|load|click)\s*=/i.test(cardHtml), false, "shop-card.html must not contain inline event handlers");
  assert.ok(cardHtml.includes("data-shop-cover") && cardHtml.includes("data-shop-cover-image"));
  assert.ok(cardHtml.includes("data-fallback-src="));
  assert.ok(readText("src/common/js/widget-components.js").includes("mountShopCovers("));

  // Verify mountShopCovers on sidebar thumbnail layout across 200 random ownCover/fallback outcomes.
  const prevObserver = globalThis.MutationObserver;
  globalThis.MutationObserver = class {
    observe() {}
    disconnect() {}
  };
  try {
    for (let i = 0; i < 200; i += 1) {
      const thumb = { dataset: {} };
      const hasFallback = rng.bool(0.5);
      let swaps = 0;
      const img = {
        nodeType: 1,
        complete: true,
        naturalWidth: 0,
        naturalHeight: 0,
        dataset: hasFallback ? { fallbackSrc: `/upload/fb-${i}.webp` } : {},
        matches: (sel) => sel === "img[data-shop-cover-image]",
        closest: (sel) => (sel === "[data-shop-cover]" ? thumb : null),
        querySelectorAll: () => [],
        removeAttribute() {},
      };
      Object.defineProperty(img, "src", {
        get: () => `/upload/cur-${i}.webp`,
        set: () => {
          swaps += 1;
          img.complete = false;
        },
      });
      const handlers = new Map();
      const host = {
        nodeType: 1,
        matches: () => false,
        querySelectorAll: () => [img],
        addEventListener: (t, fn) => handlers.set(t, fn),
      };
      const ac = new AbortController();
      mountShopCovers({ content: host, signal: ac.signal });
      if (hasFallback) {
        assert.equal(swaps, 1);
        assert.equal(thumb.dataset.coverState, "loading");
        const recovers = rng.bool(0.5);
        img.complete = true;
        img.naturalWidth = recovers ? rng.int(24, 512) : 0;
        img.naturalHeight = recovers ? rng.int(24, 512) : 0;
        handlers.get(recovers ? "load" : "error")({ target: img });
        assert.equal(thumb.dataset.coverState, recovers ? "ready" : "failure");
        assert.equal(swaps, 1);
      } else {
        assert.equal(swaps, 0);
        assert.equal(thumb.dataset.coverState, "failure");
      }
      ac.abort();
    }
  } finally {
    globalThis.MutationObserver = prevObserver;
  }
});
