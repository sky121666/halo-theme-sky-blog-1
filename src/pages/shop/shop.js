import "./shop.css";
import { createPage } from "../../common/js/page.js";
import { skyDebug } from "../../common/js/debug.js";
import { mountCatalog } from "./catalog.js";
import { mountGallery } from "./gallery.js";
import { mountDetail } from "./detail.js";
import { mountTradeBridge } from "./trade-bridge.js";
import { mountShopCovers } from "./cover-state.js";

const page = createPage();
page.onMount(mountShopCovers);
page.onMount(mountCatalog);
page.onMount(mountGallery);
page.onMount(mountDetail);
page.onMount(mountTradeBridge);
export const { mount, registerAlpine } = page;

// 商城页由主题布局整页渲染，没有 Swup 实例：页面入口不会被导航按需导入，
// createPage 的清理函数也没有调用方。所以这里自建 AbortController，
// 在 pagehide 时中止，并在浏览器从 bfcache 恢复页面时重新挂载。
let controller = null;
let cleanup = null;

function nameTransition(event, url) {
  const transition = event.viewTransition;
  if (!transition) return;
  // The target may be a redirect or a route without the transition stylesheet.
  void transition.ready.catch(() => {});
  if (!url || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    transition.skipTransition();
    return;
  }
  const other = new URL(url);
  const catalogue = document.querySelector("[data-shop-catalog]");
  const hero = document.querySelector('[data-shop-product] [data-cover-state="ready"] [data-shop-gallery-active] img');
  const catalogueUrl = /\/shop\/products\/?$/.test(other.pathname);
  const card = catalogue && [...catalogue.querySelectorAll("a.sky-shop-card")]
    .find((item) => new URL(item.href).pathname === other.pathname);
  const cover = card?.querySelector('[data-cover-state="ready"] [data-shop-transition-cover]');
  const media = catalogueUrl && hero?.naturalWidth > 0 ? hero : cover;
  if (other.origin !== location.origin || !media) {
    transition.skipTransition();
    return;
  }
  media.style.viewTransitionName = "sky-shop-hero-cover";
  const clear = () => media.style.removeProperty("view-transition-name");
  void transition.finished.then(clear, clear);
}

window.addEventListener("pageswap", (event) => nameTransition(event, event.activation?.entry?.url));
window.addEventListener("pagereveal", (event) => nameTransition(event, window.navigation?.activation?.from?.url));

function unmount() {
  cleanup?.();
  cleanup = null;
  controller?.abort();
  controller = null;
}

function mountShop() {
  const content = document.querySelector(".shop-entry");
  if (!content) return;
  controller = new AbortController();
  try {
    cleanup = page.mount({ content, extras: content, signal: controller.signal, initial: true });
  } catch (error) {
    controller.abort();
    controller = null;
    skyDebug.error("shop", "商城页面初始化失败", error);
  }
}

window.addEventListener("pagehide", unmount);
window.addEventListener("pageshow", (event) => {
  if (event.persisted) mountShop();
});

mountShop();
