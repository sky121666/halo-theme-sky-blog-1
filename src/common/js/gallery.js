import GLightbox from "glightbox";
import "glightbox/dist/css/glightbox.css";
import "../css/gallery.css";

// GLightbox 的 Tab 顺序包含隐藏的翻页按钮，且不识别 Shift+Tab。
function cycleGalleryFocus(event) {
  if (event.key !== "Tab" || event.isComposing || event.defaultPrevented) return;
  const dialog = document.getElementById("glightbox-body");
  if (!dialog || (event.target !== document.body && !dialog.contains(event.target))) return;

  event.preventDefault();
  event.stopPropagation();
  const buttons = [...dialog.querySelectorAll(".gbtn[data-taborder]:not(.disabled, :disabled, .glightbox-button-hidden)")]
    .filter((button) => button.getClientRects().length && getComputedStyle(button).visibility !== "hidden")
    .sort((a, b) => Number(a.dataset.taborder) - Number(b.dataset.taborder));
  const current = buttons.indexOf(document.activeElement);
  const next = event.shiftKey ? buttons[current - 1] || buttons.at(-1) : buttons[current + 1] || buttons[0];
  (next || dialog).focus({ preventScroll: true });
}

function readSlides(root, selector) {
  const slides = new Map();
  for (const node of root.querySelectorAll(selector)) {
    const image = node.matches("img") ? node : node.querySelector("img");
    const href = node.getAttribute("data-src") || image?.getAttribute("data-src") ||
      node.getAttribute("href") || image?.getAttribute("src") || image?.currentSrc;
    if (href && !node.closest('[aria-disabled="true"]') && !image?.matches('[aria-disabled="true"]')) {
      slides.set(node, { href, type: "image", alt: image?.alt || "" });
    }
  }
  return slides;
}

function releasePluginGallery(root) {
  const existing = window.lgData?.[root.getAttribute("lg-uid")];
  if (!existing) return;
  const position = { left: window.scrollX, top: window.scrollY };
  existing.destroy(true);
  if (window.scrollX !== position.left || window.scrollY !== position.top) {
    window.scrollTo({ ...position, behavior: "instant" });
  }
}

// 多组图片的旧灯箱销毁开销较高。分批释放，用户先点到的组在事件抵达图片前接管。
function releasePluginGalleries(roots, signal) {
  const pending = new Set([...roots.keys()].filter(root => root.hasAttribute("lg-uid")));
  if (!pending.size) return;
  let timer;
  const onClick = (event) => release(event.currentTarget);
  function release(root) {
    pending.delete(root);
    root.removeEventListener("click", onClick, true);
    releasePluginGallery(root);
  }
  function batch() {
    const start = performance.now();
    for (const root of pending) {
      release(root);
      if (performance.now() - start >= 8) break;
    }
    if (pending.size) timer = setTimeout(batch, 0);
  }
  batch();
  if (!pending.size) return;
  for (const root of pending) root.addEventListener("click", onClick, true);
  signal.addEventListener("abort", () => {
    clearTimeout(timer);
    for (const root of pending) release(root);
  }, { once: true });
}

// 详情主图只有在灯箱接管后才是可操作的控件。
function bindDetailImage(root, selector, signal) {
  const image = root.querySelector("img.photo-detail-image");
  if (!image?.matches(selector) || image.closest('a[href], button, [aria-disabled="true"]')) return;
  image.tabIndex = 0;
  image.setAttribute("role", "button");
  image.setAttribute("aria-label", `打开图片：${image.alt.trim() || "未命名图片"}`);
  image.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (!event.repeat) image.click();
  }, { signal });
  signal.addEventListener("abort", () => {
    image.removeAttribute("role");
    image.removeAttribute("tabindex");
    image.removeAttribute("aria-label");
  }, { once: true });
}

function mountGallery(roots, signal) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const gallery = GLightbox({
    selector: null,
    closeEffect: "none",
    loop: true,
  });
  const syncMotion = () => {
    gallery.settings.openEffect = reduced.matches ? "none" : "fade";
    gallery.settings.slideEffect = reduced.matches ? "none" : "slide";
  };
  syncMotion();
  reduced.addEventListener("change", syncMotion, { signal });

  // GLightbox 3.3.1 的图片加载和延迟 resize 在翻页、关闭后仍会执行。
  // 只保护当前实例，避免旧图重新成为 current，或离页后写回 body 的移动端类。
  const animateIn = gallery.slideAnimateIn.bind(gallery);
  gallery.slideAnimateIn = (slide, first) => {
    if (slide.isConnected && slide === gallery.getActiveSlide()) animateIn(slide, first);
  };
  const resize = gallery.resize.bind(gallery);
  gallery.resize = (slide) => {
    if (!slide || slide.isConnected) resize(slide);
  };

  let openRoot;
  let openSlides;
  let trigger;
  let counter;

  function updateCounter() {
    if (!counter) return;
    counter.textContent = `${gallery.getActiveSlideIndex() + 1} / ${openSlides.size}`;
  }
  gallery.on("slide_before_change", updateCounter);

  gallery.on("open", () => {
    // GLightbox 在移动端打开时会强制把 slideEffect 改回 slide。
    syncMotion();
    const dialog = document.getElementById("glightbox-body");
    dialog.setAttribute("aria-label", "图片预览");
    dialog.setAttribute("aria-modal", "true");
    dialog.querySelector(".gclose")?.setAttribute("aria-label", "关闭图片预览");
    dialog.querySelector(".gprev")?.setAttribute("aria-label", "上一张");
    dialog.querySelector(".gnext")?.setAttribute("aria-label", "下一张");
    if (openRoot.matches(".moment-media") && openSlides.size > 1) {
      counter = document.createElement("span");
      counter.className = "moment-gallery-count";
      counter.setAttribute("role", "status");
      dialog.append(counter);
      updateCounter();
    }
    document.addEventListener("keydown", cycleGalleryFocus, { signal });
    dialog.focus({ preventScroll: true });
  });
  gallery.on("close", () => {
    document.removeEventListener("keydown", cycleGalleryFocus);
    if (!signal.aborted && trigger?.isConnected && !document.activeElement?.closest?.("[inert]")) {
      trigger.focus({ preventScroll: true });
      // 灯箱打开期间瀑布流可能已换列，关闭时只纠正完全离屏的键盘焦点。
      if (trigger.matches("[data-photo-lightbox-trigger]:focus-visible")) {
        const rect = trigger.getBoundingClientRect();
        if (rect.bottom <= 0 || rect.top >= window.innerHeight) {
          trigger.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
        }
      }
    }
    openRoot = openSlides = trigger = counter = undefined;
  });

  releasePluginGalleries(roots, signal);
  for (const [root, selector] of roots) {
    if (root.matches(".photo-detail-viewer")) bindDetailImage(root, selector, signal);
    root.addEventListener("click", (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      let node = event.target.closest?.(selector);
      // 键盘激活图片链接时，点击目标是外层链接而非插件选择器匹配的图片。
      if (!node && event.detail === 0 && event.target.matches?.("a[href][data-src][data-no-swup]")) {
        node = event.target.querySelector(selector);
      }
      if (!node || !root.contains(node)) return;
      if (openRoot || event.target.closest?.('[aria-disabled="true"]')) {
        event.preventDefault();
        return;
      }
      const slides = readSlides(root, selector);
      const index = Array.from(slides.keys()).indexOf(node);
      if (index === -1) return;

      event.preventDefault();
      trigger = node.tabIndex >= 0 ? node : node.closest("a[href]") || document.activeElement;
      openRoot = root;
      openSlides = slides;
      gallery.setElements(Array.from(slides.values()));
      gallery.openAt(index);
    }, { signal });

    root.addEventListener("sky:gallery-items", () => {
      if (openRoot !== root) return;
      const hadOneImage = openSlides.size === 1;
      for (const [node, slide] of readSlides(root, selector)) {
        if (openSlides.has(node)) continue;
        gallery.insertSlide(slide);
        openSlides.set(node, slide);
      }
      if (hadOneImage && openSlides.size > 1) {
        document.querySelectorAll("#glightbox-body :is(.gprev, .gnext)").forEach(
          (button) => button.classList.remove("glightbox-button-hidden"));
      }
    }, { signal });
  }

  signal.addEventListener("abort", () => {
    const openDialog = document.getElementById("glightbox-body");
    if (openDialog && trigger?.isConnected) trigger.focus({ preventScroll: true });
    gallery.destroy();
  }, { once: true });
}

export function mountGalleries(content, specs, signal, initial) {
  const refreshable = content.dataset.page === "moments" && content.querySelector("#moments-list");
  let listGallery;
  const mount = () => {
    if (signal.aborted) return;
    const roots = new Map();
    for (const { root, selector } of specs) {
      for (const element of content.querySelectorAll(root)) {
        if (!roots.has(element)) roots.set(element, selector);
      }
    }
    if (refreshable) {
      listGallery?.abort();
      listGallery = new AbortController();
    }
    if (roots.size) mountGallery(roots, listGallery?.signal ?? signal);
  };
  if (refreshable) {
    document.addEventListener("sky:moments-list-refreshed", mount, { signal });
    signal.addEventListener("abort", () => listGallery?.abort(), { once: true });
  }
  if (initial && !performance.getEntriesByType("navigation")[0]?.domContentLoadedEventStart) {
    document.addEventListener("DOMContentLoaded", mount, { once: true, signal });
  } else {
    mount();
  }
}
