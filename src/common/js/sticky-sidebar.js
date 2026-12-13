// @ts-check

const DEFAULT_BOTTOM_GAP = 24;
const EPS = 0.5;

/** @param {number} value */
function roundHalf(value) {
  return Math.round(value * 2) / 2;
}

/**
 * @param {number} value
 * @param {number} min
 * @param {number} max
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * @param {CSSStyleDeclaration} sidebarStyle
 * @param {CSSStyleDeclaration} rootStyle
 */
function resolveBaseTop(sidebarStyle, rootStyle) {
  const rootFont = Number.parseFloat(rootStyle.fontSize) || 16;
  const raw = sidebarStyle.getPropertyValue("--sky-sidebar-base-top").trim();
  if (raw.endsWith("px")) {
    const px = Number.parseFloat(raw);
    if (Number.isFinite(px) && px >= 0) return px;
  }
  if (raw.endsWith("rem")) {
    const rem = Number.parseFloat(raw);
    if (Number.isFinite(rem) && rem >= 0) return rem * rootFont;
  }
  return 5 * rootFont;
}

/**
 * @typedef {{freeOffset: number, prevScrollY: number} & (
 *   | {mode: "inactive", stickyTop?: null}
 *   | {mode: "top" | "free", stickyTop: null}
 *   | {mode: "bottom", stickyTop: number}
 * )} StickyState
 *
 * @typedef {object} StickyMetrics
 * @property {boolean} enabled
 * @property {number} viewportHeight
 * @property {number} sidebarHeight
 * @property {number} trackTop
 * @property {number} trackHeight
 * @property {number} topGap
 * @property {number} [bottomGap]
 * @property {number} scrollY
 * @property {boolean} [forceReset]
 */

/**
 * Compute the next bidirectional sticky sidebar state from layout metrics.
 * @param {StickyState} state
 * @param {StickyMetrics} metrics
 * @returns {StickyState & {stickyTop: number | null}}
 */
export function stepStickySidebar(state, metrics) {
  const {
    enabled,
    viewportHeight,
    sidebarHeight,
    trackTop,
    trackHeight,
    topGap,
    bottomGap = DEFAULT_BOTTOM_GAP,
    scrollY,
    forceReset = false,
  } = metrics;

  if (!enabled || !(sidebarHeight > 0) || !(viewportHeight > 0) || !Number.isFinite(topGap) || topGap < 0) {
    return { mode: "inactive", stickyTop: null, freeOffset: 0, prevScrollY: scrollY };
  }

  const effectiveBottomGap = Number.isFinite(bottomGap) ? bottomGap : DEFAULT_BOTTOM_GAP;
  const maxOffset = Math.max(0, trackHeight - sidebarHeight);
  if (topGap + sidebarHeight + effectiveBottomGap <= viewportHeight + EPS || maxOffset <= 1) {
    return { mode: "top", stickyTop: null, freeOffset: 0, prevScrollY: scrollY };
  }

  const minTop = roundHalf(viewportHeight - sidebarHeight - effectiveBottomGap);
  if (forceReset || state.mode === "inactive") {
    const initialOffset = clamp(scrollY + topGap - trackTop, 0, maxOffset);
    const initialY = trackTop + initialOffset - scrollY;
    if (initialY <= minTop + EPS) {
      return { mode: "bottom", stickyTop: minTop, freeOffset: roundHalf(maxOffset), prevScrollY: scrollY };
    }
    return { mode: "top", stickyTop: null, freeOffset: 0, prevScrollY: scrollY };
  }

  let anchorOffset;
  if (state.mode === "top") {
    anchorOffset = clamp(state.prevScrollY + topGap - trackTop, 0, maxOffset);
  } else if (state.mode === "bottom") {
    anchorOffset = clamp(state.prevScrollY + minTop - trackTop, 0, maxOffset);
  } else {
    anchorOffset = clamp(state.freeOffset, 0, maxOffset);
  }

  const freeY = trackTop + anchorOffset - scrollY;
  if (freeY >= topGap - EPS) {
    return { mode: "top", stickyTop: null, freeOffset: 0, prevScrollY: scrollY };
  }
  if (freeY <= minTop + EPS) {
    return { mode: "bottom", stickyTop: minTop, freeOffset: roundHalf(maxOffset), prevScrollY: scrollY };
  }
  return { mode: "free", stickyTop: null, freeOffset: roundHalf(anchorOffset), prevScrollY: scrollY };
}

/**
 * Mount bidirectional sticky behavior for a shared sidebar rail and clean up on abort.
 * @param {HTMLElement} sidebar
 * @param {AbortSignal} signal
 * @returns {void}
 */
export function mountStickySidebar(sidebar, signal) {
  if (!sidebar || signal?.aborted) return;
  // Both references are guarded before any nested function can run.
  const parent = /** @type {HTMLElement} */ (sidebar.parentElement);
  const { defaultView: view, documentElement } = /** @type {Document & {defaultView: Window & typeof globalThis}} */ (sidebar.ownerDocument);
  if (!parent || !view?.ResizeObserver) return;

  /** @type {StickyState} */
  let state = { mode: "inactive", freeOffset: 0, prevScrollY: 0 };
  let cached = {
    enabled: false,
    topGap: 80,
    padTop: 0,
    padBottom: 0,
    viewportHeight: 0,
    sidebarHeight: 0,
    trackTop: 0,
    trackHeight: 0,
  };
  /** @type {"bottom" | "free" | null} */
  let appliedMode = null;
  /** @type {string | null} */
  let appliedTop = null;
  /** @type {string | null} */
  let appliedOffset = null;

  /** @param {StickyState} next */
  function apply(next) {
    /** @type {"bottom" | "free" | null} */
    let nextMode = null;
    let nextTop = null;
    let nextOffset = null;

    if (next.mode === "bottom" && next.stickyTop !== null) {
      nextMode = "bottom";
      nextTop = `${next.stickyTop}px`;
    } else if (next.mode === "free") {
      nextMode = "free";
      nextOffset = `${next.freeOffset}px`;
    }

    if (nextOffset !== appliedOffset) {
      if (nextOffset === null) sidebar.style.removeProperty("--sky-sidebar-offset");
      else sidebar.style.setProperty("--sky-sidebar-offset", nextOffset);
      appliedOffset = nextOffset;
    }

    if (nextTop !== appliedTop) {
      if (nextTop === null) sidebar.style.removeProperty("--sky-sidebar-top");
      else sidebar.style.setProperty("--sky-sidebar-top", nextTop);
      appliedTop = nextTop;
    }

    if (nextMode !== appliedMode) {
      if (nextMode === null) sidebar.removeAttribute("data-sticky-mode");
      else sidebar.setAttribute("data-sticky-mode", nextMode);
      appliedMode = nextMode;
    }
  }

  /** @param {number} viewportHeight */
  function readClampedScrollY(viewportHeight) {
    const raw = Math.max(0, view.scrollY);
    const maxScroll = Math.max(0, documentElement.scrollHeight - viewportHeight);
    return clamp(raw, 0, maxScroll);
  }

  function sync(forceReset = false) {
    if (signal.aborted) return;
    const sidebarStyle = view.getComputedStyle(sidebar);
    const enabled = sidebarStyle.display !== "none" && sidebarStyle.getPropertyValue("--sky-sticky-enabled").trim() === "1";
    if (!enabled) {
      if (cached.enabled) {
        cached.enabled = false;
        state = { mode: "inactive", freeOffset: 0, prevScrollY: 0 };
        apply(state);
      }
      return;
    }

    const parentStyle = view.getComputedStyle(parent);
    const rootStyle = view.getComputedStyle(documentElement);
    const viewportHeight = Math.min(documentElement.clientHeight, view.visualViewport?.height ?? Infinity);
    const sidebarHeight = sidebar.getBoundingClientRect().height;
    const parentRect = parent.getBoundingClientRect();
    const padTop = Number.parseFloat(parentStyle.paddingTop) || 0;
    const padBottom = Number.parseFloat(parentStyle.paddingBottom) || 0;
    const rawScrollY = view.scrollY;
    const scrollY = readClampedScrollY(viewportHeight);
    const trackTop = parentRect.top + rawScrollY + padTop;
    const trackHeight = Math.max(0, parentRect.height - padTop - padBottom);
    const topGap = resolveBaseTop(sidebarStyle, rootStyle);

    cached = {
      enabled,
      topGap,
      padTop,
      padBottom,
      viewportHeight,
      sidebarHeight,
      trackTop,
      trackHeight,
    };

    state = stepStickySidebar(state, {
      ...cached,
      bottomGap: DEFAULT_BOTTOM_GAP,
      scrollY,
      forceReset,
    });
    apply(state);
  }

  function onScroll() {
    if (signal.aborted || !cached.enabled) return;
    if (
      cached.topGap + cached.sidebarHeight + DEFAULT_BOTTOM_GAP <= cached.viewportHeight + EPS ||
      cached.trackHeight - cached.sidebarHeight <= 1
    ) {
      return;
    }

    const scrollY = readClampedScrollY(cached.viewportHeight);
    if (Math.abs(scrollY - state.prevScrollY) < EPS) return;

    const parentRect = parent.getBoundingClientRect();
    const trackTop = parentRect.top + view.scrollY + cached.padTop;
    const trackHeight = Math.max(0, parentRect.height - cached.padTop - cached.padBottom);
    cached.trackTop = trackTop;
    cached.trackHeight = trackHeight;

    state = stepStickySidebar(state, {
      ...cached,
      bottomGap: DEFAULT_BOTTOM_GAP,
      scrollY,
    });
    apply(state);
  }

  /** @type {number | null} */
  let resizeFrame = null;
  const sizeObserver = new view.ResizeObserver(() => {
    if (resizeFrame !== null) return;
    if (state.mode !== "free") return sync(false);
    // 自由移动时改相对偏移会让 WebKit 在同一轮重新计算屏外列表的尺寸。
    resizeFrame = view.requestAnimationFrame(() => {
      resizeFrame = null;
      sync(false);
    });
  });
  sizeObserver.observe(sidebar, { box: "border-box" });
  sizeObserver.observe(parent, { box: "border-box" });
  view.addEventListener("scroll", onScroll, { passive: true, signal });
  view.addEventListener("resize", () => sync(false), { signal });
  view.visualViewport?.addEventListener("resize", () => sync(false), { signal });
  sidebar.ownerDocument.addEventListener("swup:visit:end", () => sync(true), { signal });
  signal.addEventListener(
    "abort",
    () => {
      sizeObserver.disconnect();
      if (resizeFrame !== null) view.cancelAnimationFrame(resizeFrame);
      sidebar.removeAttribute("data-sticky-mode");
      sidebar.style.removeProperty("--sky-sidebar-top");
      sidebar.style.removeProperty("--sky-sidebar-offset");
    },
    { once: true },
  );

  sync(true);
}
