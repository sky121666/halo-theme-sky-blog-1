import { createTimeoutSignal, fetchWithTimeout } from "../../common/js/http.js";

const imageSelector = "img[data-shop-cover-image]";
const GLOBALINFO_CACHE_KEY = Symbol.for("sky.shop.globalInfoCache");
const GLOBALINFO_TTL_MS = 2000;

export const INTRINSIC_COVER_MAX_PX = 180;
export const SINGLE_RATIO_MIN = 0.8;
export const SINGLE_RATIO_MAX = 1.65;
export const SINGLE_COVER_TOLERANCE = 0.04;

export function resolveCoverState(image) {
  if (!image) return "missing";
  if (!image.complete) return "loading";
  return image.naturalWidth > 0 ? "ready" : "failure";
}

export function isIntrinsicCover(naturalWidth, naturalHeight) {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight)) return false;
  if (!(naturalWidth > 0) || !(naturalHeight > 0)) return false;
  return Math.max(naturalWidth, naturalHeight) < INTRINSIC_COVER_MAX_PX;
}

export function computeSingleGalleryRatio(naturalWidth, naturalHeight) {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight)) return null;
  if (!(naturalWidth > 0) || !(naturalHeight > 0)) return null;
  const raw = naturalWidth / naturalHeight;
  if (!Number.isFinite(raw) || raw <= 0) return null;
  return Math.min(SINGLE_RATIO_MAX, Math.max(SINGLE_RATIO_MIN, raw));
}

export function computeSingleGalleryFit(naturalWidth, naturalHeight, frameWidth, frameHeight) {
  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    !Number.isFinite(frameWidth) ||
    !Number.isFinite(frameHeight)
  ) {
    return null;
  }
  if (!(naturalWidth > 0) || !(naturalHeight > 0) || !(frameWidth > 0) || !(frameHeight > 0)) return null;
  const naturalRatio = naturalWidth / naturalHeight;
  const frameRatio = frameWidth / frameHeight;
  if (!Number.isFinite(naturalRatio) || !Number.isFinite(frameRatio) || naturalRatio <= 0 || frameRatio <= 0) return null;
  return Math.abs(frameRatio - naturalRatio) / naturalRatio <= SINGLE_COVER_TOLERANCE ? "cover" : "contain";
}

export function computeIntrinsicScale(naturalWidth, naturalHeight) {
  if (!Number.isFinite(naturalWidth) || !Number.isFinite(naturalHeight)) return 1;
  if (!(naturalWidth > 0) || !(naturalHeight > 0)) return 1;
  const longest = Math.max(naturalWidth, naturalHeight);
  return Math.max(1, Math.min(2, 144 / longest));
}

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

/** 合并同页并发的 /actuator/globalinfo 探测；按 fetch 引用与规范化 URL 隔离以保证单测零污染。 */
export async function readSharedGlobalInfo(url = "/actuator/globalinfo", options = {}) {
  const fetchFn = globalThis.fetch;
  if (typeof fetchFn !== "function") return null;
  let store = globalThis[GLOBALINFO_CACHE_KEY];
  if (!(store instanceof WeakMap)) {
    store = new WeakMap();
    globalThis[GLOBALINFO_CACHE_KEY] = store;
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
      return await response.json();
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

/** Keep one media slot even when a published cover cannot be decoded. */
export function mountShopCovers({ content, signal }) {
  if (signal.aborted) return;

  function sync(image) {
    const frame = image.closest("[data-shop-cover]");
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

  function inspect(node) {
    if (node.nodeType !== 1) return;
    if (node.matches(imageSelector)) sync(node);
    for (const image of node.querySelectorAll(imageSelector)) sync(image);
  }

  for (const type of ["load", "error"]) {
    content.addEventListener(type, (event) => {
      if (event.target.matches?.(imageSelector)) sync(event.target);
    }, { capture: true, signal });
  }
  // Includes freshly replaced catalog results and an optional server-rendered showcase.
  const records = new MutationObserver((changes) => {
    for (const change of changes) for (const node of change.addedNodes) inspect(node);
  });
  records.observe(content, { childList: true, subtree: true });
  signal.addEventListener("abort", () => records.disconnect(), { once: true });
  inspect(content);
}

/** Observe when a target (even if currently [hidden]) nears the viewport, once. */
export function observeNearViewport(target, onEnter, { rootMargin = "260px 0px", signal } = {}) {
  if (!target || signal?.aborted) return () => {};
  if (typeof IntersectionObserver !== "function") {
    onEnter();
    return () => {};
  }
  const useSentinel = Boolean(target.hidden && target.parentNode && target.ownerDocument?.createElement);
  let anchor = target;
  let sentinel = null;
  if (useSentinel) {
    sentinel = target.ownerDocument.createElement("span");
    sentinel.setAttribute("aria-hidden", "true");
    sentinel.dataset.skyLazySentinel = "";
    sentinel.style.cssText = "display:block;height:1px;width:100%;margin:0;margin-top:-1px;padding:0;pointer-events:none;";
    target.parentNode.insertBefore(sentinel, target);
    anchor = sentinel;
  }
  let done = false;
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

/** Lazily load and mount at most one homepage shop showcase fragment per page lifecycle. */
export function mountHomeShowcase({ content, signal }) {
  const showcase = content.querySelector("[data-shop-home-showcase]");
  if (!showcase || signal.aborted) return;
  mountShopCovers({ content: showcase, signal });
  const reserve = showcase.firstElementChild?.hasAttribute("data-shop-reserve") ? showcase.firstElementChild : null;
  if ((!reserve && showcase.childElementCount) || showcase.dataset.shopLoading === "true" || !showcase.dataset.shopSource) return;
  // Reserve the configured grid before observing it. Without JS the host stays hidden.
  if (reserve) showcase.hidden = false;

  function settle(fragment) {
    // WebKit can change scrollY during replaceChildren even when both grids have identical heights.
    const anchor = reserve && (showcase.nextElementSibling || document.querySelector("[data-sky-footer]"));
    const rect = anchor && window.scrollY > 0 ? anchor.getBoundingClientRect() : null;
    if (fragment) showcase.replaceChildren(document.importNode(fragment, true));
    showcase.hidden = !fragment;
    if (rect && rect.bottom > 0 && rect.top < window.innerHeight) {
      const delta = anchor.getBoundingClientRect().top - rect.top;
      if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "instant" });
    }
  }

  async function loadShowcase() {
    if (signal.aborted || showcase.dataset.shopLoading === "true") return;
    showcase.dataset.shopLoading = "true";
    let fragment;
    try {
      const info = await readSharedGlobalInfo("/actuator/globalinfo");
      if (signal.aborted || info?.shopDisabled !== false) return;
      const sourceUrl = new URL(showcase.dataset.shopSource, window.location.origin);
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
      const source = new DOMParser().parseFromString(html, "text/html").querySelector("[data-shop-home-source]");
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

  observeNearViewport(showcase, () => {
    void loadShowcase();
  }, { rootMargin: "260px 0px", signal });
}
