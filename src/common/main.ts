/* @halo-contract plugin=PluginSearchWidget surface=js-api contract=1.8.0 */
import "./css/tailwind.css";
import "./css/nav-enhancements.css";
import "./css/base.css";
import "./css/card-glow.css";
import "./css/floating-dock.css";
import "./css/toc.css";
import "./css/navigation.css";

import Alpine from "alpinejs";
import { initializeAll } from "./js/alpine-modules.js";
import { startNavigation } from "./navigation.js";

window.Alpine = Alpine;
initializeAll();

const hiddenByFallback = new WeakSet<HTMLImageElement>();

function handleFallbackImage(img: HTMLImageElement, phase: "load" | "error"): void {
  const mode = img.dataset.skyImgFallback;
  if (!mode) return;
  const next = img.nextElementSibling instanceof HTMLElement ? img.nextElementSibling : null;
  const prev = img.previousElementSibling instanceof HTMLElement ? img.previousElementSibling : null;

  if (phase === "load") {
    if (mode === "next" && img.naturalWidth > 0 && hiddenByFallback.delete(img)) {
      // srcset 在视口变化后可能选中可用的新图，只撤销本处理器设置的隐藏状态。
      img.hidden = false;
      if (next) next.hidden = true;
    } else if (mode === "reveal-next") {
      if (img.naturalWidth > 0) {
        img.style.opacity = "1";
        if (next) next.hidden = true;
      }
    } else if (mode === "logo-index") {
      const ready = img.naturalWidth > 1 && img.naturalHeight > 1;
      img.hidden = !ready;
      img.toggleAttribute("data-loaded", ready);
      if (prev) prev.hidden = ready;
    } else if (mode === "logo-card") {
      if (img.naturalWidth > 1 && img.naturalHeight > 1) {
        img.classList.remove("opacity-0");
        if (prev) prev.hidden = true;
      } else {
        img.hidden = true;
      }
    }
    return;
  }

  if (mode === "remove") {
    img.remove();
  } else if (mode === "strip-src") {
    img.removeAttribute("src");
  } else if (mode === "next") {
    if (!img.hidden) hiddenByFallback.add(img);
    img.hidden = true;
    if (next) next.hidden = false;
  } else if (mode === "links-scene") {
    if (img.parentElement) img.parentElement.dataset.linksSceneSource = "layout";
    img.remove();
  } else if (mode === "logo-index") {
    img.hidden = true;
    img.removeAttribute("data-loaded");
    if (prev) prev.hidden = false;
  } else if (mode === "logo-card") {
    img.hidden = true;
  } else if (mode === "wallpaper") {
    const layer = img.parentElement;
    if (!layer) return;
    delete img.dataset.swupPersist;
    if (layer.dataset.fallback) {
      const fallback = layer.dataset.fallback;
      delete layer.dataset.fallback;
      if (layer.dataset.fallbackFocus !== undefined) layer.dataset.wallpaperFocus = layer.dataset.fallbackFocus;
      if (layer.dataset.fallbackMobileFocus !== undefined) {
        layer.dataset.wallpaperMobileFocus = layer.dataset.fallbackMobileFocus;
      }
      layer.style.setProperty("--wallpaper-light", layer.dataset.fallbackLight ?? "");
      layer.style.setProperty("--wallpaper-dark", layer.dataset.fallbackDark ?? "");
      layer.toggleAttribute("data-shared-banner", layer.hasAttribute("data-fallback-shared"));
      img.removeAttribute("srcset");
      img.removeAttribute("sizes");
      img.src = fallback;
    } else {
      img.hidden = true;
      layer.dataset.failed = "";
      if (layer.hasAttribute("data-fallback-grid")) layer.classList.add("bg-grid-pattern");
    }
  }
}

function syncFallbackImages(root: ParentNode = document): void {
  for (const img of root.querySelectorAll<HTMLImageElement>("img[data-sky-img-fallback]")) {
    if (!img.getAttribute("src") || !img.complete) continue;
    handleFallbackImage(img, img.naturalWidth > 0 ? "load" : "error");
  }
}

document.addEventListener(
  "load",
  (event) => {
    if (event.target instanceof HTMLImageElement && event.target.dataset.skyImgFallback) {
      handleFallbackImage(event.target, "load");
    }
  },
  true,
);
document.addEventListener(
  "error",
  (event) => {
    if (event.target instanceof HTMLImageElement && event.target.dataset.skyImgFallback) {
      handleFallbackImage(event.target, "error");
    }
  },
  true,
);
document.addEventListener("click", (event) => {
  const target = event.target instanceof Element ? event.target.closest("[data-sky-action]") : null;
  const action = target?.getAttribute("data-sky-action");
  if (action === "open-search") {
    (window as Window & { SearchWidget?: { open?: () => void } }).SearchWidget?.open?.();
  } else if (action === "history-back") {
    if (window.history.length > 1) window.history.back();
    else document.getElementById("error-home-link")?.click();
  }
});
document.addEventListener("swup:page:view", () => syncFallbackImages());
syncFallbackImages();

void startNavigation(Alpine, import.meta.url);
