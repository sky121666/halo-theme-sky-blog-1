/* @halo-contract plugin=PluginLightGallery surface=dom-selector contract=1.2.1 */
/**
 * 图库页面脚本
 * - JS 物理分列瀑布流（基于宽高比预估高度）
 * - IntersectionObserver 无限滚动懒加载
 */
import "./photos.css";
import { skyDebug } from "../../common/js/debug.js";
import { fetchWithTimeout } from "../../common/js/http.js";

export function mount() {
  const photoGrid = document.getElementById("photo-grid");
  if (!photoGrid) return;

  let disposed = false;
  const requestController = new AbortController();
  const cleanupTasks = [];
  const addCleanupTask = (task) => {
    if (typeof task === "function") cleanupTasks.push(task);
  };

  // 从模板注入的 data-* 属性读取后端配置
  const parseNonNeg = (raw, fallback, min = 0) => {
    const n = Number.parseInt(raw ?? "", 10);
    return Number.isFinite(n) && n >= min ? n : fallback;
  };
  const GAP = parseNonNeg(photoGrid.dataset.gap, 16, 0);
  const maxCols = parseNonNeg(photoGrid.dataset.maxCols, 4, 1);
  const borderRadius = parseNonNeg(photoGrid.dataset.borderRadius, 12, 0);

  // 将圆角以 CSS 变量方式注入，所有 photo-item（含无限滚动加载的）自动继承
  photoGrid.style.setProperty("--photo-radius", borderRadius + "px");
  const handleGridKeydown = (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;

    const trigger = event.target.closest("img[data-photo-lightbox-trigger]");
    if (!trigger || !photoGrid.contains(trigger)) return;

    event.preventDefault();
    trigger.click();
  };
  photoGrid.addEventListener("keydown", handleGridKeydown);

  function ensureLightGalleryImageContract(item) {
    const img = item?.matches?.("img") ? item : item?.querySelector?.("img");
    if (!img) return null;

    const src = img.getAttribute("data-src") || img.getAttribute("src") || img.currentSrc || "";
    if (src && !img.getAttribute("data-src")) {
      img.setAttribute("data-src", src);
    }

    img.setAttribute("data-photo-lightbox-trigger", "");
    img.setAttribute("role", "button");
    img.tabIndex = img.getAttribute("aria-disabled") === "true" ? -1 : 0;
    if (!img.getAttribute("aria-label")) {
      img.setAttribute("aria-label", `打开图片：${img.alt?.trim() || "未命名图片"}`);
    }

    return img;
  }

  function syncLightGalleryItems() {
    if (!disposed) photoGrid.dispatchEvent(new Event("sky:gallery-items"));
  }

  let masonryCols = 0;
  let columnWidth = 0;
  let masonryColNodes = [];
  let colHeights = [];
  const itemHeights = new Map();
  let allPhotoItems = [];

  function getColCount() {
    const w = window.innerWidth;
    // 根据 maxCols 动态计算各断点应显示的列数
    if (maxCols >= 6 && w >= 1536) return 6;
    if (maxCols >= 5 && w >= 1280) return 5;
    if (maxCols >= 4 && w >= 1024) return Math.min(maxCols, 4);
    if (maxCols >= 3 && w >= 768) return Math.min(maxCols, 3);
    if (maxCols >= 2 && w >= 640) return Math.min(maxCols, 2);
    return 1;
  }

  function initMasonry() {
    masonryCols = getColCount();
    photoGrid.className = "flex items-start w-full";
    photoGrid.style.gap = GAP + "px";
    photoGrid.innerHTML = "";
    masonryColNodes = [];
    colHeights = new Array(masonryCols).fill(0);
    itemHeights.clear();

    for (let i = 0; i < masonryCols; i++) {
      const col = document.createElement("div");
      col.className = "flex-1 flex flex-col min-w-0";
      col.style.gap = GAP + "px";
      photoGrid.appendChild(col);
      masonryColNodes.push(col);
    }
    columnWidth = measureColumnWidth();
  }

  // 同一批图片共用列宽，避免在逐张写入 DOM 后反复触发布局测量。
  function measureColumnWidth() {
    return (photoGrid.offsetWidth - GAP * (masonryCols - 1)) / masonryCols;
  }

  function estimateHeight(img) {
    const dimensions = getImageDimensions(img);
    if (dimensions) {
      const { width, height } = dimensions;
      return (height / width) * columnWidth;
    }
    return 200;
  }

  function getImageDimensions(img) {
    const width = Number(img?._nw || img?.naturalWidth || img?.getAttribute?.("width"));
    const height = Number(img?._nh || img?.naturalHeight || img?.getAttribute?.("height"));
    return Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0
      ? { width, height }
      : null;
  }

  function reserveImageDimensions(item) {
    const img = item?.querySelector("img");
    const dimensions = getImageDimensions(img);
    if (!dimensions) return;
    // Native width/height reserve the lazy image's aspect ratio. Updating only
    // the column estimate leaves the DOM at its 180px skeleton until decoding.
    if (img.getAttribute("width") !== String(dimensions.width)) img.setAttribute("width", String(dimensions.width));
    if (img.getAttribute("height") !== String(dimensions.height)) img.setAttribute("height", String(dimensions.height));
  }

  function shortestColumn(heights) {
    let minIdx = 0;
    for (let i = 1; i < heights.length; i++) {
      if (heights[i] < heights[minIdx]) minIdx = i;
    }
    return minIdx;
  }

  function appendToShortest(item) {
    if (!masonryColNodes.length) return;
    reserveImageDimensions(item);
    const minIdx = shortestColumn(colHeights);
    masonryColNodes[minIdx].appendChild(item);
    const height = estimateHeight(item.querySelector("img")) + GAP;
    itemHeights.set(item, height);
    colHeights[minIdx] += height;
  }

  // 更新估算值而不移动已有卡片，避免重试或迟到的图片加载打断焦点和滚动。
  function updateItemHeight(item) {
    reserveImageDimensions(item);
    const col = masonryColNodes.indexOf(item?.parentElement);
    if (col < 0 || !itemHeights.has(item)) return;
    const height = estimateHeight(item.querySelector("img")) + GAP;
    colHeights[col] += height - itemHeights.get(item);
    itemHeights.set(item, height);
  }

  // 每张图仅通知一次首次结算，尺寸更新与首次结算计数相互独立。
  function bindImageLoad(img, onSettled) {
    if (!img) return;
    const card = img.closest(".photo-item");
    const errorState = card?.querySelector(".photo-load-error");
    const status = errorState?.querySelector('[role="status"]');
    const retry = card?.querySelector(".photo-image-retry");
    const originalSource = img.getAttribute("src") || img.currentSrc || img.getAttribute("data-src") || "";
    let settled = false;
    let notified = false;

    const removeImageListeners = () => {
      img.removeEventListener("load", handleLoad);
      img.removeEventListener("error", handleError);
    };
    const settle = (success) => {
      if (disposed || settled) return;
      settled = true;
      removeImageListeners();
      img.dataset.settled = "1";
      const focused = document.activeElement;
      img.classList.toggle("loaded", success);
      card?.classList.toggle("loaded", success);
      card?.classList.toggle("load-error", !success);
      if (errorState) errorState.hidden = success;
      retry?.removeAttribute("aria-disabled");
      img.tabIndex = success ? 0 : -1;
      if (success) {
        img._nw = img.naturalWidth;
        img._nh = img.naturalHeight;
        card?.style.removeProperty("--photo-fallback-ratio");
        img.removeAttribute("aria-disabled");
        if (focused === retry) img.focus({ preventScroll: true });
      } else {
        delete img._nw;
        delete img._nh;
        const size = getImageDimensions(img);
        if (size) card?.style.setProperty("--photo-fallback-ratio", `${size.width} / ${size.height}`);
        img.setAttribute("aria-disabled", "true");
        if (status) status.textContent = "图片加载失败";
        if (focused === img) retry?.focus({ preventScroll: true });
      }
      updateItemHeight(card);
      if (!notified) {
        notified = true;
        onSettled?.();
      }
    };
    const handleLoad = () => settle(img.naturalWidth > 0);
    const handleError = () => settle(false);
    const listen = () => {
      img.addEventListener("load", handleLoad, { once: true });
      img.addEventListener("error", handleError, { once: true });
    };
    const handleImageRetry = (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (disposed || !settled || !card?.classList.contains("load-error") || !originalSource) return;

      settled = false;
      delete img.dataset.settled;
      // 保留原按钮，避免请求期间焦点丢失或再次失败时卡片跳动。
      retry.setAttribute("aria-disabled", "true");
      if (status) status.textContent = "正在加载图片";
      // 重新请求原 URL，保留签名与查询参数；仅由用户触发，不自动循环重试。
      img.removeAttribute("src");
      listen();
      img.src = originalSource;
      if (img.complete) settle(img.naturalWidth > 0);
    };

    retry?.addEventListener("click", handleImageRetry);
    addCleanupTask(() => {
      removeImageListeners();
      retry?.removeEventListener("click", handleImageRetry);
    });
    listen();
    if (img.complete) settle(img.naturalWidth > 0);
  }

  // ========================================
  // 首屏
  // ========================================

  // 首屏先按估算值分列，全部结算后按已知尺寸做一次均衡重排。
  allPhotoItems = Array.from(photoGrid.querySelectorAll(".photo-item"));
  const firstScreenImages = allPhotoItems.map((item) => item.querySelector("img")).filter(Boolean);
  let loadedCount = 0;
  const totalFirst = firstScreenImages.length;

  function checkFirstScreenDone() {
    if (disposed) return;
    loadedCount++;
    if (loadedCount !== totalFirst || masonryCols === 1) return;
    // 用已结算的高度按原顺序试排。列归属不变时保留节点、焦点和已加载的图片。
    const heights = new Array(masonryCols).fill(0);
    for (const item of allPhotoItems) {
      const index = shortestColumn(heights);
      if (item.parentElement !== masonryColNodes[index]) return reflowMasonry();
      heights[index] += itemHeights.get(item);
    }
    colHeights = heights;
  }

  function reflowMasonry() {
    const activeElement = photoGrid.contains(document.activeElement) ? document.activeElement : null;
    const keepInView = activeElement?.matches(":focus-visible") && getColCount() !== masonryCols;
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    initMasonry();
    allPhotoItems.forEach((item) => appendToShortest(item));
    if (activeElement && document.activeElement !== activeElement) activeElement.focus({ preventScroll: true });
    if (window.scrollX !== scrollX || window.scrollY !== scrollY) {
      window.scrollTo({ left: scrollX, top: scrollY, behavior: "instant" });
    }
    // 换列后同一张照片可能已在数屏之外。仅为键盘焦点纠偏，普通浏览保留滚动位置。
    if (keepInView) {
      const rect = activeElement.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) {
        activeElement.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
      }
    }
  }

  initMasonry();
  allPhotoItems.forEach((item) => {
    appendToShortest(item);
    bindImageLoad(ensureLightGalleryImageContract(item), checkFirstScreenDone);
  });

  // 响应式重排
  let resizeTimer;
  const handleResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (getColCount() !== masonryCols) {
        reflowMasonry();
      } else {
        const width = measureColumnWidth();
        if (width === columnWidth) return;
        columnWidth = width;
        allPhotoItems.forEach((item) => updateItemHeight(item));
      }
    }, 200);
  };
  window.addEventListener("resize", handleResize);

  // ========================================
  // 无限滚动
  // ========================================

  let nextUrlEl = document.getElementById("next-page-url");
  const loadingSpinner = document.getElementById("loading-spinner");
  const noMoreData = document.getElementById("no-more-data");
  const loadError = document.getElementById("photos-load-error");
  const errorMessage = loadError?.querySelector("span");
  const retryButton = document.getElementById("photos-load-retry");
  let observer = null;
  let handleRetry = null;

  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    disposed = true;
    requestController.abort();
    clearTimeout(resizeTimer);
    cleanupTasks.splice(0).forEach((task) => task());
    photoGrid.removeEventListener("keydown", handleGridKeydown);
    window.removeEventListener("resize", handleResize);
    if (handleRetry) retryButton?.removeEventListener("click", handleRetry);
    observer?.disconnect();
  };

  const pageKey = (href) => {
    const url = new URL(href, window.location.href);
    url.hash = "";
    url.searchParams.sort();
    return url.href;
  };
  const loadedPages = new Set([pageKey(window.location.href)]);

  // Swup 首次恢复滚动时只有第一页，超出部分会被浏览器截断。仅记住当前历史项的阅读深度。
  const { signal } = requestController;
  document.addEventListener("swup:visit:start", ({ detail: { visit } }) => {
    if (visit.history.popstate) return;
    const link = visit.trigger.el?.closest(".photo-detail-btn, #photos-groups a[href]");
    const keyboard = visit.trigger.event?.detail === 0 && document.activeElement === link;
    const groupHref = keyboard && link?.closest("#photos-groups") ? link.href : null;
    const top = window.scrollY;
    const anchor = link && photoGrid.contains(link) ? {
      href: link.getAttribute("href"),
      offset: link.getBoundingClientRect().top,
      keyboard,
    } : null;
    const remember = anchor || groupHref || (loadedPages.size > 1 && top > 0);
    if (!remember && !history.state?.skyPhotos) return;
    const end = !nextUrlEl && top + window.innerHeight >= document.documentElement.scrollHeight - 1;
    const skyPhotos = remember ? { top, end, pages: loadedPages.size, anchor, groupHref } : null;
    history.replaceState({ ...history.state, skyPhotos }, "");
  }, { signal });

  const saved = history.state?.skyPhotos;
  if (Number.isFinite(saved?.top) && !location.hash && typeof ResizeObserver === "function") {
    const restore = new AbortController();
    const stop = () => restore.abort();
    addCleanupTask(stop);
    for (const type of ["pointerdown", "wheel", "touchstart", "keydown", "resize", "swup:visit:start"]) {
      window.addEventListener(type, stop, { capture: true, passive: true, signal: restore.signal });
    }
    document.addEventListener("swup:visit:end", ({ detail: { visit } }) => {
      if (!visit.history.popstate) return stop();
      const from = new URL(visit.from.url, location.href);
      const canFocus = () => document.activeElement === document.body || document.activeElement.id === "swup";
      if (saved.groupHref && pageKey(saved.groupHref) === pageKey(from) && canFocus()) {
        const group = [...document.querySelectorAll("#photos-groups a[href]")].find(link => link.href === saved.groupHref);
        group?.focus({ preventScroll: true });
      }
      if (!saved.anchor && saved.pages === 1) return stop();
      const anchor = saved.anchor && new URL(saved.anchor.href, location.href).pathname === from.pathname
        ? saved.anchor : null;
      const selector = anchor && `.photo-detail-btn[href="${CSS.escape(anchor.href)}"]`;
      // 懒加载图片的原始尺寸可能稍后才到。跟随网格增高，沿用页尾哨兵加载，不另开请求。
      const sizes = new ResizeObserver(() => {
        if (restore.signal.aborted) return;
        const link = selector && photoGrid.querySelector(selector);
        // 换列或图片尺寸变化后，以进入详情的原图为准。鼠标浏览不接管焦点。
        if (link) {
          const offset = Math.max(0, Math.min(anchor.offset, window.innerHeight - link.offsetHeight));
          const delta = link.getBoundingClientRect().top - offset;
          if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "instant" });
          if (anchor.keyboard && canFocus()) {
            link.focus({ preventScroll: true });
          }
          return;
        }
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const more = nextUrlEl && loadedPages.size < saved.pages;
        const followEnd = (saved.end && !nextUrlEl) || (more && (saved.end || anchor));
        const top = followEnd ? max : Math.min(saved.top, max);
        if (Math.abs(top - window.scrollY) > 1) window.scrollTo({ top, behavior: "instant" });
        if (!followEnd && max >= saved.top) stop();
      });
      const timeout = setTimeout(stop, 4000);
      restore.signal.addEventListener("abort", () => {
        clearTimeout(timeout);
        sizes.disconnect();
      }, { once: true });
      sizes.observe(photoGrid);
    }, { once: true, signal: restore.signal });
  }

  if (!nextUrlEl) {
    if (noMoreData) {
      noMoreData.classList.remove("hidden");
      noMoreData.classList.add("flex");
    }
    return cleanup;
  }

  if (!("IntersectionObserver" in window)) return cleanup;
  const sentinel = nextUrlEl.parentElement;
  nextUrlEl.hidden = true;
  let isLoading = false;
  const loadMorePhotos = async (retrying = false) => {
    if (disposed || isLoading || !nextUrlEl) return;
    isLoading = true;
    if (retrying) {
      retryButton?.setAttribute("aria-disabled", "true");
      if (errorMessage) errorMessage.textContent = "正在加载更多照片";
    } else {
      loadingSpinner?.classList.remove("hidden");
    }

    try {
      const nextUrl = new URL(nextUrlEl.href, window.location.origin);
      if (nextUrl.origin !== window.location.origin) throw new Error("Cross-origin photo page URL");
      const requestedPage = pageKey(nextUrl.href);
      if (loadedPages.has(requestedPage)) throw new Error("Repeated photo page URL");
      const response = await fetchWithTimeout(nextUrl.href, { credentials: "same-origin", signal: requestController.signal }, 15000);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      if (disposed) return;
      const newItems = doc.querySelectorAll("#photo-grid .photo-item");
      if (!newItems.length) throw new Error("Missing photo page items");

      const newNextUrlEl = doc.querySelector("#next-page-url");
      let validatedNextHref = null;
      if (newNextUrlEl?.href) {
        const candidateUrl = new URL(newNextUrlEl.href, window.location.origin);
        if (candidateUrl.origin !== window.location.origin) throw new Error("Cross-origin photo next-page URL");
        const candidateKey = pageKey(candidateUrl.href);
        if (candidateKey === requestedPage || loadedPages.has(candidateKey)) {
          throw new Error("Repeated photo next-page URL");
        }
        validatedNextHref = candidateUrl.href;
      }

      for (const item of newItems) {
        item.style.animationDelay = "";
        item.dataset.photoAppended = "";
        const image = ensureLightGalleryImageContract(item);
        allPhotoItems.push(item);
        appendToShortest(item);
        bindImageLoad(image);
      }
      syncLightGalleryItems();
      if (retrying && document.activeElement === retryButton) {
        newItems[0].querySelector(".load-error .photo-image-retry, img:not([aria-disabled])")?.focus();
      }
      loadError?.classList.add("hidden");

      loadedPages.add(requestedPage);
      if (validatedNextHref) {
        nextUrlEl.href = validatedNextHref;
        // 小分页或历史位置恢复时，哨兵可能一直在视口内。重新观察，让浏览器按布局完成后的位置判断一次。
        observer.unobserve(sentinel);
        observer.observe(sentinel);
      } else {
        nextUrlEl.remove();
        nextUrlEl = null;
        observer?.disconnect();
        if (noMoreData) {
          noMoreData.classList.remove("hidden");
          noMoreData.classList.add("flex");
        }
      }
    } catch (e) {
      if (disposed || requestController.signal.aborted) return;
      skyDebug.error("photos", "加载失败", e);
      observer?.disconnect();
      if (errorMessage) errorMessage.textContent = "更多照片加载失败";
      loadError?.classList.remove("hidden");
    } finally {
      isLoading = false;
      retryButton?.removeAttribute("aria-disabled");
      if (loadingSpinner) loadingSpinner.classList.add("hidden");
    }
  };

  observer = new IntersectionObserver(
    (entries) => {
      if (entries[0].isIntersecting && !isLoading) loadMorePhotos();
    },
    { rootMargin: "300px" },
  );

  handleRetry = () => {
    if (disposed || isLoading || !nextUrlEl) return;
    if (sentinel) observer?.observe(sentinel);
    void loadMorePhotos(true);
  };
  retryButton?.addEventListener("click", handleRetry);

  observer.observe(sentinel);
  return cleanup;
}
