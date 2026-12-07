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

/** 合并同页并发的 /actuator/globalinfo 探测；按 fetch 引用隔离以保证单测零污染。 */
export async function readSharedGlobalInfo(url = "/actuator/globalinfo", options = {}) {
  const fetchFn = globalThis.fetch;
  if (typeof fetchFn !== "function") return null;
  let store = globalThis[GLOBALINFO_CACHE_KEY];
  if (!(store instanceof WeakMap)) {
    store = new WeakMap();
    globalThis[GLOBALINFO_CACHE_KEY] = store;
  }
  const now = Date.now();
  const cached = store.get(fetchFn);
  if (cached && cached.expiresAt > now) {
    return cached.promise;
  }
  let failed = false;
  let nextEntry;
  const evict = () => {
    failed = true;
    if (nextEntry && store.get(fetchFn) === nextEntry) store.delete(fetchFn);
  };
  const promise = (async () => {
    try {
      const response = await fetchFn(url, {
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: { Accept: "application/json" },
        ...options,
      });
      if (!response?.ok) {
        evict();
        return null;
      }
      return await response.json();
    } catch {
      evict();
      return null;
    }
  })();
  nextEntry = { promise, expiresAt: now + GLOBALINFO_TTL_MS };
  if (!failed) store.set(fetchFn, nextEntry);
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
    if (frame.dataset.coverState !== state) frame.dataset.coverState = state;
    if (state === "ready" && isIntrinsicCover(image.naturalWidth, image.naturalHeight)) {
      frame.dataset.coverFit = "intrinsic";
    } else if (frame.dataset.coverFit) {
      delete frame.dataset.coverFit;
    }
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

/** Lazily load and mount at most one homepage shop showcase fragment per page lifecycle. */
export function mountHomeShowcase({ content, signal }) {
  const showcase = content.querySelector("[data-shop-home-showcase]");
  if (!showcase || signal.aborted) return;
  mountShopCovers({ content: showcase, signal });
  if (showcase.childElementCount || showcase.dataset.shopLoading === "true" || !showcase.dataset.shopSource) return;
  showcase.dataset.shopLoading = "true";

  async function loadShowcase() {
    try {
      const info = await readSharedGlobalInfo("/actuator/globalinfo");
      if (signal.aborted || info?.shopDisabled !== false) return;
      const response = await fetch(showcase.dataset.shopSource, {
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal,
      });
      if (!response.ok) return;
      const html = await response.text();
      if (signal.aborted || showcase.childElementCount) return;
      const fragment = new DOMParser().parseFromString(html, "text/html").querySelector("[data-shop-home-source]");
      if (!fragment?.content.childElementCount) return;
      showcase.append(document.importNode(fragment.content, true));
      showcase.hidden = false;
    } catch {
      // Shop is optional and its status can change between the two requests.
    } finally {
      delete showcase.dataset.shopLoading;
    }
  }

  void loadShowcase();
}
