import { restoreTriggerFocus } from "../../common/js/modal-focus.js";
import {
  computeIntrinsicScale,
  computeSingleGalleryFit,
  computeSingleGalleryRatio,
  isIntrinsicCover,
  resolveCoverState,
} from "./cover-state.js";

/** 商品详情图库：相同的媒体框承载商品图片、读取状态与回退。 */
export function mountGallery({ content, signal }) {
  const root = content.matches?.("[data-shop-gallery]") ? content : content.querySelector("[data-shop-gallery]");
  const frame = root?.querySelector("[data-shop-cf]");
  if (!frame) return;

  const thumbs = [...root.querySelectorAll("[data-shop-gallery-thumb]")];
  const photos = [...frame.querySelectorAll("[data-shop-gallery-slide]")].map((slide, index) => ({
    slide,
    image: slide.querySelector("img"),
    thumb: thumbs[index],
    thumbImage: thumbs[index]?.querySelector("img"),
  }));
  if (!photos.length) return;

  const cover = photos.find(({ slide }) => slide.hasAttribute("data-shop-gallery-cover"));
  const gallery = photos.filter((photo) => photo !== cover);
  const fallback = frame.querySelector("[data-shop-gallery-fallback]");
  const status = frame.querySelector("[data-shop-gallery-status]");
  const openButton = frame.querySelector("[data-shop-gallery-open]");
  const caption = frame.querySelector("[data-shop-gallery-caption]");
  const prevButton = frame.querySelector("[data-shop-cf-prev]");
  const nextButton = frame.querySelector("[data-shop-cf-next]");
  const dialog = root.querySelector("[data-shop-gallery-dialog]");
  const preview = dialog?.querySelector("[data-shop-gallery-preview]");
  const prevDialogBtn = dialog?.querySelector("[data-shop-gallery-prev]");
  const nextDialogBtn = dialog?.querySelector("[data-shop-gallery-next]");
  const closeButton = dialog?.querySelector("[data-shop-gallery-close]");
  const count = dialog?.querySelector("[data-shop-gallery-count]");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const wide = matchMedia("(width > 900px) and (hover: hover) and (pointer: fine)");

  let available = [];
  let ready = [];
  let active = photos.find(({ slide }) => slide.hasAttribute("data-shop-gallery-active"));
  let dragOffset = 0;
  let suppressClickUntil = 0;
  let transition;
  let opener;
  let closing = false;

  function syncPreview() {
    const source = active?.image;
    if (!preview || !source || active.state !== "ready") return;
    const url = source.currentSrc || source.src;
    if (preview.src !== url) {
      // 首图解码期间切图时，旧回调会跳过，不能让新图继承隐藏状态。
      preview.style.removeProperty("visibility");
      preview.src = url;
    }
    preview.alt = source.alt;
    const isTiny = isIntrinsicCover(source.naturalWidth, source.naturalHeight);
    if (isTiny) {
      const targetScale = Math.min(3, Math.max(1, 192 / Math.max(source.naturalWidth, source.naturalHeight)));
      preview.dataset.previewFit = "intrinsic";
      preview.style.setProperty("--sky-shop-preview-w", `${Math.round(source.naturalWidth * targetScale)}px`);
      preview.style.setProperty("--sky-shop-preview-h", `${Math.round(source.naturalHeight * targetScale)}px`);
    } else {
      delete preview.dataset.previewFit;
      preview.style.removeProperty("--sky-shop-preview-w");
      preview.style.removeProperty("--sky-shop-preview-h");
    }
    const multiple = ready.length > 1;
    prevDialogBtn.hidden = !multiple;
    nextDialogBtn.hidden = !multiple;
    count.hidden = !multiple;
    count.textContent = `${ready.indexOf(active) + 1} / ${ready.length}`;
  }

  function positionSlides() {
    const index = available.indexOf(active);
    const depth = frame.hasAttribute("data-gallery-depth");
    for (const [position, { slide }] of available.entries()) {
      let offset = position - index;
      if (offset > available.length / 2) offset -= available.length;
      if (offset < -available.length / 2) offset += available.length;
      const distance = Math.abs(offset);
      const angle = (offset + dragOffset) * 0.68;
      const x = depth ? Math.sin(angle) * 102 : (offset + dragOffset) * 100;
      const z = depth ? (Math.cos(angle) - 1) * 760 : 0;
      slide.style.transform = `translate3d(${x}%,0,${z}px) rotateY(${depth ? -angle * 37 : 0}deg)`;
      slide.style.opacity = distance > 1 ? "0" : offset && depth ? "0.56" : "1";
      slide.style.zIndex = String(10 - distance);
      slide.style.pointerEvents = distance > 1 || (offset && !depth) ? "none" : "";
    }
  }

  function syncSingleFit() {
    if (available.length !== 1 || active?.state !== "ready" || active.slide.dataset.imageFit === "intrinsic") {
      delete frame.dataset.singleFit;
      return;
    }
    const fit = computeSingleGalleryFit(
      active.image.naturalWidth,
      active.image.naturalHeight,
      frame.clientWidth,
      frame.clientHeight,
    );
    if (fit) frame.dataset.singleFit = fit;
    else delete frame.dataset.singleFit;
  }

  function render() {
    const focused = document.activeElement;
    const state = active?.state ?? "failure";
    const multiple = available.length > 1;
    const isReady = state === "ready";
    const depth = frame.dataset.ring === "true" && wide.matches && !reduced.matches &&
      ready.length >= 3 && ready.length === available.length;

    frame.dataset.coverState = state;
    frame.toggleAttribute("data-gallery-depth", depth);
    frame.dataset.multi = String(multiple);
    if (fallback) fallback.hidden = state !== "failure";
    const message = state === "failure" ? "图片暂不可用" : state === "loading" ? "正在加载商品图片" : "";
    if (status && status.textContent !== message) status.textContent = message;
    if (openButton) openButton.hidden = !isReady;
    if (prevButton) prevButton.hidden = !multiple;
    if (nextButton) nextButton.hidden = !multiple;
    if (caption) {
      caption.hidden = !multiple;
      caption.textContent = `${available.indexOf(active) + 1} / ${available.length}`;
    }
    if (active?.image.loading === "lazy") active.image.loading = "eager";

    for (const photo of photos) {
      const { slide, image, thumb } = photo;
      const selected = photo === active;
      slide.hidden = !available.includes(photo);
      slide.dataset.imageState = photo.state;
      if (photo.state === "ready" && isIntrinsicCover(image.naturalWidth, image.naturalHeight)) {
        slide.dataset.imageFit = "intrinsic";
        const scale = computeIntrinsicScale(image.naturalWidth, image.naturalHeight);
        slide.style.setProperty("--sky-shop-intrinsic-w", `${Math.round(image.naturalWidth * scale)}px`);
        slide.style.setProperty("--sky-shop-intrinsic-h", `${Math.round(image.naturalHeight * scale)}px`);
      } else if (slide.dataset.imageFit) {
        delete slide.dataset.imageFit;
        slide.style.removeProperty("--sky-shop-intrinsic-w");
        slide.style.removeProperty("--sky-shop-intrinsic-h");
      }
      slide.dataset.side = String(!selected);
      slide.toggleAttribute("data-shop-gallery-active", selected);
      slide.setAttribute("aria-hidden", String(!selected || !isReady));
      slide.tabIndex = selected && isReady ? 0 : -1;
      if (thumb) {
        thumb.hidden = !multiple || slide.hidden;
        thumb.dataset.imageState = photo.state;
        thumb.setAttribute("aria-pressed", String(selected));
        if (!thumb.hidden) thumb.setAttribute("aria-label", `查看第 ${available.indexOf(photo) + 1} 张图片`);
      }
    }
    const singleRatio = !multiple && isReady && active.slide.dataset.imageFit !== "intrinsic"
      ? computeSingleGalleryRatio(active.image.naturalWidth, active.image.naturalHeight)
      : null;
    if (singleRatio !== null) {
      frame.style.setProperty("--sky-shop-cf-ratio", singleRatio.toFixed(4));
    } else {
      frame.style.removeProperty("--sky-shop-cf-ratio");
    }
    syncSingleFit();
    positionSlides();
    if (dialog?.open) {
      if (isReady) {
        syncPreview();
        if (dialog.contains(focused) && focused.hidden) restoreTriggerFocus(closeButton);
      } else {
        dialog.close();
      }
    } else if (root.contains(focused) && (focused.hidden || focused.matches('[data-shop-gallery-slide][aria-hidden="true"]'))) {
      restoreTriggerFocus(isReady ? active.slide : frame);
    }
  }

  function syncMedia() {
    for (const photo of gallery) {
      const { image, thumbImage } = photo;
      photo.state = resolveCoverState(image);
      // 按钮先占位。主图可用后复用它实际选中的资源，避免缩略图再请求失败的地址。
      if (thumbImage && photo.state === "ready") {
        const source = image.currentSrc || image.src;
        if (thumbImage.src !== source) {
          thumbImage.loading = image.loading;
          thumbImage.src = source;
        }
      }
    }
    available = gallery.filter(({ state }) => state !== "failure");
    if (cover) {
      if (!available.length && cover.image.dataset.src) {
        cover.image.src = cover.image.dataset.src;
        delete cover.image.dataset.src;
      }
      cover.state = resolveCoverState(cover.image);
      if (!available.length && cover.state !== "failure") available = [cover];
    }
    ready = available.filter(({ state }) => state === "ready");
    if (!available.includes(active)) active = ready[0] ?? available[0];
    render();
  }

  function select(photo) {
    if (!available.includes(photo)) return;
    dragOffset = 0;
    active = photo;
    transition?.cancel();
    if (dialog?.open) {
      // 灯箱内切图时同步让底层图库立即落位，避免关闭灯箱时 FLIP 飞向偏离位置
      frame.dataset.dragging = "true";
      render();
      void frame.offsetWidth;
      delete frame.dataset.dragging;
      return;
    }
    render();
  }

  function step(delta, pool = available) {
    if (pool.length < 2) return;
    const index = pool.indexOf(active);
    select(pool[(index + delta + pool.length) % pool.length]);
  }

  function handleArrows(event, pool) {
    if (event.defaultPrevented || pool.length < 2) return;
    const delta = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!delta) return;
    event.preventDefault();
    step(delta, pool);
  }

  for (const photo of photos) {
    const { slide, image, thumb } = photo;
    image.addEventListener("load", syncMedia, { signal });
    image.addEventListener("error", syncMedia, { signal });
    slide.setAttribute("role", "button");
    slide.setAttribute("aria-label", `放大查看 ${image.alt}`);
    slide.addEventListener("keydown", (event) => {
      if (photo !== active || !["Enter", " "].includes(event.key)) return;
      event.preventDefault();
      openDialog(event);
    }, { signal });
    slide.addEventListener("click", (event) => {
      if (performance.now() < suppressClickUntil) return;
      if (photo === active) openDialog(event);
      else select(photo);
    }, { signal });
    thumb?.addEventListener("click", () => select(photo), { signal });
  }

  prevButton?.addEventListener("click", () => step(-1), { signal });
  nextButton?.addEventListener("click", () => step(1), { signal });
  frame.addEventListener("keydown", (event) => handleArrows(event, available), { signal });

  // 仅在发生水平拖拽时接管手势，保留页面纵向滚动。
  let activePointerId = null;
  let startX = 0;
  let startY = 0;
  let dragDeltaX = 0;
  let isDragging = false;

  function endDrag(commit) {
    if (activePointerId === null) return;
    const pointerId = activePointerId;
    activePointerId = null;
    if (frame.hasPointerCapture(pointerId)) frame.releasePointerCapture(pointerId);
    delete frame.dataset.dragging;
    if (!isDragging) return;
    isDragging = false;
    dragOffset = 0;
    suppressClickUntil = performance.now() + 100;
    const threshold = Math.min(72, Math.max(36, frame.clientWidth * 0.14));
    if (commit && available.length > 1 && Math.abs(dragDeltaX) > threshold) step(dragDeltaX < 0 ? 1 : -1);
    else positionSlides();
  }

  frame.addEventListener("pointerdown", (event) => {
    if (available.length < 2 || activePointerId !== null || !event.isPrimary) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (event.target.closest("button")) return;
    activePointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    dragDeltaX = 0;
  }, { signal });

  frame.addEventListener("pointermove", (event) => {
    if (event.pointerId !== activePointerId) return;
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (!isDragging) {
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
        activePointerId = null;
        return;
      }
      if (Math.abs(dx) < 6) return;
      isDragging = true;
      frame.dataset.dragging = "true";
      frame.setPointerCapture(event.pointerId);
    }
    dragDeltaX = dx;
    dragOffset = Math.max(-0.38, Math.min(0.38, dx / frame.clientWidth));
    positionSlides();
  }, { signal });

  frame.addEventListener("pointerup", (event) => {
    if (event.pointerId === activePointerId) endDrag(true);
  }, { signal });
  frame.addEventListener("pointercancel", (event) => {
    if (event.pointerId === activePointerId) endDrag(false);
  }, { signal });
  frame.addEventListener("lostpointercapture", (event) => {
    // 转移隐式触屏捕获时，原图片也会冒泡释放事件。
    if (event.target === frame && event.pointerId === activePointerId) endDrag(false);
  }, { signal });
  frame.addEventListener("pointerleave", (event) => {
    if (!isDragging && event.pointerId === activePointerId) endDrag(false);
  }, { signal });

  function animatePreview(reverse = false) {
    if (reduced.matches || !preview?.animate) return null;
    const source = active?.image;
    if (!source || active.state !== "ready") return null;
    const currentTransform = transition?.playState === "running" ? getComputedStyle(preview).transform : "none";
    transition?.cancel();
    const start = imageRect(source);
    const end = imageRect(preview);
    if (!start.width || !start.height || !end.width || !end.height || start.left >= innerWidth || start.top >= innerHeight ||
      start.left + start.width <= 0 || start.top + start.height <= 0) return null;

    const dx = start.left + start.width / 2 - end.left - end.width / 2;
    const dy = start.top + start.height / 2 - end.top - end.height / 2;
    const sx = start.width / end.width;
    const sy = start.height / end.height;
    const bridge = {
      transform: `translate3d(${dx}px,${dy}px,0) scale(${sx},${sy})`,
      borderRadius: "10px",
    };
    const rest = { transform: "translate3d(0,0,0) scale(1,1)", borderRadius: "var(--sky-shop-r-inner)" };
    transition = preview.animate(reverse ? [{ ...rest, transform: currentTransform }, bridge] : [bridge, rest], {
      duration: reverse ? 220 : 300,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: reverse ? "forwards" : "none",
    });
    return transition;
  }

  function openDialog(event) {
    if (!dialog || dialog.open || closing || active?.state !== "ready") return;
    opener = event.currentTarget;
    syncPreview();
    dialog.showModal();
    if (preview && (!preview.complete || !preview.naturalWidth)) {
      const targetSrc = preview.src;
      preview.style.visibility = "hidden";
      const run = () => {
        if (!dialog.open || closing || preview.src !== targetSrc || preview.style.visibility !== "hidden") return;
        preview.style.removeProperty("visibility");
        animatePreview();
      };
      if (typeof preview.decode === "function") {
        preview.decode().then(run, run);
      } else {
        preview.addEventListener("load", run, { once: true, signal });
        preview.addEventListener("error", run, { once: true, signal });
      }
      return;
    }
    animatePreview();
  }

  async function closeDialog() {
    if (!dialog?.open || closing) return;
    closing = true;
    dialog.dataset.closing = "true";
    const animation = animatePreview(true);
    if (animation) await animation.finished.catch(() => {});
    if (dialog.open) dialog.close();
    delete dialog.dataset.closing;
    animation?.cancel();
    closing = false;
  }

  openButton?.addEventListener("click", openDialog, { signal });
  prevDialogBtn?.addEventListener("click", () => { if (!closing) step(-1, ready); }, { signal });
  nextDialogBtn?.addEventListener("click", () => { if (!closing) step(1, ready); }, { signal });
  closeButton?.addEventListener("click", closeDialog, { signal });
  dialog?.addEventListener("keydown", (event) => {
    if (!closing) handleArrows(event, ready);
  }, { signal });
  dialog?.addEventListener("cancel", (event) => {
    event.preventDefault();
    void closeDialog();
  }, { signal });
  dialog?.addEventListener("click", (event) => {
    if (event.target === dialog || event.target.classList?.contains("sky-shop-lightbox__stage")) {
      void closeDialog();
    }
  }, { signal });
  dialog?.addEventListener("close", () => {
    if (dialog.open) return;
    delete dialog.dataset.closing;
    preview?.style.removeProperty("visibility");
    const target = opener === openButton || opener === active?.slide ? opener : openButton;
    restoreTriggerFocus(target && !target.hidden ? target : frame);
  }, { signal });
  preview?.addEventListener("error", () => {
    if (dialog.open) dialog.close();
  }, { signal });

  signal.addEventListener("abort", () => {
    endDrag(false);
    transition?.cancel();
    if (dialog?.open) dialog.close();
  }, { once: true });
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(syncSingleFit);
    observer.observe(frame);
    signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  }
  reduced.addEventListener("change", () => {
    if (reduced.matches) transition?.cancel();
    render();
  }, { signal });
  wide.addEventListener("change", render, { signal });
  frame.dataset.galleryReady = "true";
  syncMedia();
}

/* Measure the contained image, excluding letterboxing and padding inside its element. */
function imageRect(image) {
  const box = image.getBoundingClientRect();
  if (!image.naturalWidth || !image.naturalHeight) return box;
  const style = image.dataset?.previewFit === "intrinsic" ? getComputedStyle(image) : null;
  const padL = style ? parseFloat(style.paddingLeft) || 0 : 0;
  const padR = style ? parseFloat(style.paddingRight) || 0 : 0;
  const padT = style ? parseFloat(style.paddingTop) || 0 : 0;
  const padB = style ? parseFloat(style.paddingBottom) || 0 : 0;
  const innerW = Math.max(0, box.width - padL - padR);
  const innerH = Math.max(0, box.height - padT - padB);
  const ratio = Math.min(innerW / image.naturalWidth, innerH / image.naturalHeight);
  const width = image.naturalWidth * ratio;
  const height = image.naturalHeight * ratio;
  return { left: box.left + padL + (innerW - width) / 2, top: box.top + padT + (innerH - height) / 2, width, height };
}
