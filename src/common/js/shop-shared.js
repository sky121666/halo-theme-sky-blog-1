// @ts-check

import { createTimeoutSignal, fetchWithTimeout } from "./http.js";

const imageSelector = "img[data-shop-cover-image]";
const GLOBALINFO_CACHE_KEY = Symbol.for("sky.shop.globalInfoCache");
const GLOBALINFO_TTL_MS = 2000;

export const INTRINSIC_COVER_MAX_PX = 180;

/**
 * @param {{ complete?: boolean, naturalWidth: number } | null | undefined} image
 * @returns {"missing" | "loading" | "ready" | "failure"}
 */
export function resolveCoverState(image) {
  if (!image) return "missing";
  if (!image.complete) return "loading";
  return image.naturalWidth > 0 ? "ready" : "failure";
}

/**
 * @param {number} naturalWidth
 * @param {number} naturalHeight
 * @returns {boolean}
 */
export function isIntrinsicCover(naturalWidth, naturalHeight) {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight)) return false;
  if (!(naturalWidth > 0) || !(naturalHeight > 0)) return false;
  return Math.max(naturalWidth, naturalHeight) < INTRINSIC_COVER_MAX_PX;
}

/**
 * @param {string | URL} url
 * @returns {string}
 */
function normalizeGlobalInfoKey(url) {
  const raw = String(url);
  const base = globalThis.location?.href;
  if (!base) return raw;
  try {
    return new URL(raw, base).href;
  } catch {
    return raw;
  }
}

/**
 * 合并同页并发的 /actuator/globalinfo 探测；按 fetch 引用与规范化 URL 隔离以保证单测零污染。
 * @param {string | URL} [url]
 * @param {RequestInit} [options]
 * @returns {Promise<Record<string, unknown> | null>}
 */
export async function readSharedGlobalInfo(url = "/actuator/globalinfo", options = {}) {
  const fetchFn = globalThis.fetch;
  if (typeof fetchFn !== "function") return null;
  const globalStoreHost = /** @type {Record<symbol, unknown>} */ (/** @type {unknown} */ (globalThis));
  /** @type {WeakMap<typeof fetch, Map<string, { promise: Promise<Record<string, unknown> | null>, expiresAt: number }>>} */
  let store;
  if (globalStoreHost[GLOBALINFO_CACHE_KEY] instanceof WeakMap) {
    store = /** @type {WeakMap<typeof fetch, Map<string, { promise: Promise<Record<string, unknown> | null>, expiresAt: number }>>} */ (
      globalStoreHost[GLOBALINFO_CACHE_KEY]
    );
  } else {
    store = new WeakMap();
    globalStoreHost[GLOBALINFO_CACHE_KEY] = store;
  }
  const now = Date.now();
  let byUrl = store.get(fetchFn);
  if (!(byUrl instanceof Map)) {
    byUrl = new Map();
    store.set(fetchFn, byUrl);
  }
  const cacheKey = normalizeGlobalInfoKey(url);
  const cached = byUrl.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.promise;
  }
  let failed = false;
  /** @type {{ promise: Promise<Record<string, unknown> | null>, expiresAt: number } | undefined} */
  let nextEntry;
  const evict = () => {
    failed = true;
    if (nextEntry && byUrl.get(cacheKey) === nextEntry) byUrl.delete(cacheKey);
  };
  const promise = (async () => {
    const { signal: parentSignal, ...restOptions } = options || {};
    const timeout = createTimeoutSignal(parentSignal, 8000);
    try {
      const response = await fetchFn(url, {
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: { Accept: "application/json" },
        ...restOptions,
        signal: timeout.signal,
      });
      if (!response?.ok) {
        evict();
        return null;
      }
      return /** @type {Record<string, unknown> | null} */ (await response.json());
    } catch {
      evict();
      return null;
    } finally {
      timeout.clear();
    }
  })();
  nextEntry = { promise, expiresAt: now + GLOBALINFO_TTL_MS };
  if (!failed) byUrl.set(cacheKey, nextEntry);
  return promise;
}

/**
 * Keep one media slot even when a published cover cannot be decoded.
 * @param {{ content: ParentNode & EventTarget, signal: AbortSignal }} params
 */
export function mountShopCovers({ content, signal }) {
  if (signal.aborted) return;

  /** @param {HTMLImageElement} image */
  function sync(image) {
    const frame = /** @type {HTMLElement | null} */ (image.closest("[data-shop-cover]"));
    if (!frame) return;
    const state = resolveCoverState(image);
    if (state === "failure" && image.dataset?.fallbackSrc) {
      const fallbackUrl = image.dataset.fallbackSrc;
      delete image.dataset.fallbackSrc;
      image.removeAttribute?.("srcset");
      image.removeAttribute?.("sizes");
      image.src = fallbackUrl;
      frame.dataset.coverState = "loading";
      return;
    }
    if (state === "ready" && isIntrinsicCover(image.naturalWidth, image.naturalHeight)) {
      frame.dataset.coverFit = "intrinsic";
    } else if (frame.dataset.coverFit) {
      delete frame.dataset.coverFit;
    }
    if (frame.dataset.coverState !== state) frame.dataset.coverState = state;
  }

  /** @param {Node} node */
  function inspect(node) {
    if (node.nodeType !== 1) return;
    const element = /** @type {Element} */ (node);
    if (element.matches(imageSelector)) sync(/** @type {HTMLImageElement} */ (element));
    for (const image of element.querySelectorAll(imageSelector)) {
      sync(/** @type {HTMLImageElement} */ (image));
    }
  }

  for (const type of ["load", "error"]) {
    content.addEventListener(
      type,
      (event) => {
        const target = /** @type {Element | null} */ (event.target);
        if (target?.matches?.(imageSelector)) sync(/** @type {HTMLImageElement} */ (target));
      },
      { capture: true, signal },
    );
  }
  // Includes freshly replaced catalog results and an optional server-rendered showcase.
  const records = new MutationObserver((changes) => {
    for (const change of changes) for (const node of change.addedNodes) inspect(node);
  });
  records.observe(/** @type {Node} */ (content), { childList: true, subtree: true });
  signal.addEventListener("abort", () => records.disconnect(), { once: true });
  inspect(/** @type {Node} */ (content));
}

/**
 * Observe when a target (even if currently [hidden]) nears the viewport, once.
 * @param {HTMLElement | null | undefined} target
 * @param {() => void} onEnter
 * @param {{ rootMargin?: string, signal?: AbortSignal }} [options]
 * @returns {() => void}
 */
export function observeNearViewport(target, onEnter, { rootMargin = "260px 0px", signal } = {}) {
  if (!target || signal?.aborted) return () => {};
  if (typeof IntersectionObserver !== "function") {
    onEnter();
    return () => {};
  }
  const useSentinel = Boolean(target.hidden && target.parentNode && target.ownerDocument?.createElement);
  /** @type {Element} */
  let anchor = target;
  /** @type {HTMLSpanElement | null} */
  let sentinel = null;
  if (useSentinel && target.parentNode && target.ownerDocument) {
    sentinel = target.ownerDocument.createElement("span");
    sentinel.setAttribute("aria-hidden", "true");
    sentinel.dataset.skyLazySentinel = "";
    sentinel.style.cssText =
      "display:block;height:1px;width:100%;margin:0;margin-top:-1px;padding:0;pointer-events:none;";
    target.parentNode.insertBefore(sentinel, target);
    anchor = sentinel;
  }
  let done = false;
  /** @type {IntersectionObserver | null} */
  let observer = null;
  const cleanup = () => {
    if (done) return;
    done = true;
    observer?.disconnect();
    observer = null;
    sentinel?.remove();
    sentinel = null;
  };
  observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      cleanup();
      if (!signal?.aborted) onEnter();
    },
    { rootMargin },
  );
  observer.observe(anchor);
  signal?.addEventListener("abort", cleanup, { once: true });
  return cleanup;
}

/**
 * Lazily load and mount at most one homepage shop showcase fragment per page lifecycle.
 * @param {{ content: ParentNode, signal: AbortSignal }} params
 */
export function mountHomeShowcase({ content, signal }) {
  const showcase = /** @type {HTMLElement | null} */ (content.querySelector("[data-shop-home-showcase]"));
  if (!showcase || signal.aborted) return;
  mountShopCovers({ content: showcase, signal });
  const reserve = showcase.firstElementChild?.hasAttribute("data-shop-reserve") ? showcase.firstElementChild : null;
  if ((!reserve && showcase.childElementCount) || showcase.dataset.shopLoading === "true" || !showcase.dataset.shopSource) {
    return;
  }
  // Reserve the configured grid before observing it. Without JS the host stays hidden.
  if (reserve) showcase.hidden = false;

  /** @param {DocumentFragment | undefined} fragment */
  function settle(fragment) {
    if (!showcase) return;
    // WebKit can change scrollY during replaceChildren even when both grids have identical heights.
    const anchor = reserve && (showcase.nextElementSibling || document.querySelector("[data-sky-footer]"));
    const rect = anchor && window.scrollY > 0 ? anchor.getBoundingClientRect() : null;
    if (fragment) showcase.replaceChildren(document.importNode(fragment, true));
    showcase.hidden = !fragment;
    if (anchor && rect && rect.bottom > 0 && rect.top < window.innerHeight) {
      const delta = anchor.getBoundingClientRect().top - rect.top;
      if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "instant" });
    }
  }

  async function loadShowcase() {
    if (!showcase || signal.aborted || showcase.dataset.shopLoading === "true") return;
    showcase.dataset.shopLoading = "true";
    /** @type {DocumentFragment | undefined} */
    let fragment;
    try {
      const info = await readSharedGlobalInfo("/actuator/globalinfo");
      if (signal.aborted || info?.shopDisabled !== false) return;
      const sourceUrl = new URL(showcase.dataset.shopSource || "", window.location.origin);
      if (sourceUrl.origin !== window.location.origin) return;
      const response = await fetchWithTimeout(
        sourceUrl.href,
        {
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal,
        },
        8000,
        globalThis.fetch,
      );
      if (!response.ok) return;
      const html = await response.text();
      if (signal.aborted) return;
      const source = /** @type {HTMLTemplateElement | null} */ (
        new DOMParser().parseFromString(html, "text/html").querySelector("[data-shop-home-source]")
      );
      if (source?.content.childElementCount) fragment = source.content;
    } catch {
      // Shop is optional and its status can change between the two requests.
    } finally {
      delete showcase.dataset.shopLoading;
      if (!signal.aborted) {
        settle(fragment);
        if (fragment) {
          showcase.classList.add("sky-widget-reveal");
          showcase.dispatchEvent(new CustomEvent("sky:shop-home-ready", { bubbles: false }));
        }
      }
    }
  }

  observeNearViewport(
    showcase,
    () => {
      void loadShowcase();
    },
    { rootMargin: "260px 0px", signal },
  );
}
