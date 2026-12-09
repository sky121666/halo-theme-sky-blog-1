/**
 * Sky Theme - 首页特定脚本
 * 天气背景状态与场景渲染已拆分至 ./weather-state.js 与 ./weather-effects.js。
 */

import "./index.css";
import { createPage } from "../../common/js/page.js";
import { mountStickySidebar } from "../../common/js/sticky-sidebar.js";
import { mountHomeShowcase } from "../shop/cover-state.js";

const page = createPage();
export const { mount, registerAlpine } = page;

// 首页商城 Bento 精选展示与主舞台卡片提拔
page.onMount(mountHomeShowcase);
page.onMount(({ content, signal }) => {
  const host = content.querySelector("[data-shop-home-showcase]");
  if (!host) return;
  const promoteHero = () => {
    const bento = host.querySelector("[data-hshop-bento]");
    if (!bento || bento.dataset.hshopOrdered === "true" || signal.aborted) return;
    bento.dataset.hshopOrdered = "true";
    const cards = [...bento.querySelectorAll("[data-shop-home-card]")];
    if (cards.length < 3) return;
    // 优先将多图商品（其次真实非 data: 封面商品）提拔到 Bento 左侧主舞台
    const hero =
      cards.find((el) => Number(el.dataset.hshopGallery) > 1) ||
      cards.find((el) => el.dataset.hshopOwnCover === "true");
    if (hero && hero !== bento.firstElementChild) bento.prepend(hero);
    // 4 卡 Bento 的第 2 格为宽幅横条：若落入极小 data: 图标则与第 3 格近方卡互换
    const ordered = [...bento.querySelectorAll("[data-shop-home-card]")];
    if (ordered.length === 4 && ordered[1].dataset.hshopDataCover === "true") {
      const swap = ordered.slice(2).find((el) => el.dataset.hshopDataCover !== "true");
      if (swap) bento.insertBefore(swap, ordered[1]);
    }
  };
  host.addEventListener("sky:shop-home-ready", promoteHero, { signal });
  if (host.childElementCount) promoteHero();
});

// 首页内容 Tab 切换（记住历史状态）
page.useAlpine((Alpine) => {
  Alpine.data("homeContentTabs", (defaultTab) => ({
    tab: defaultTab,
    init() {
      const saved = window.history.state?.skyHomeTab;
      if ((saved === "site" || saved === "moments") && this.$el.querySelector(`#home-tab-${saved}`)) {
        this.tab = saved;
      }
    },
    selectTab(tab) {
      if (this.tab === tab) return;
      this.tab = tab;
      window.history.replaceState({ ...window.history.state, skyHomeTab: tab, skyHomeMoment: null }, "");
    },
  }));
});

// 瞬间详情返回首页时恢复卡片位置
page.onMount(({ content, signal }) => {
  const panel = content.querySelector("#home-panel-moments");
  if (!panel) return;

  panel.addEventListener(
    "click",
    (event) => {
      const link = event.target.closest("a[data-home-moment-link]");
      if (
        !link ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const moment = { path: link.pathname, top: link.getBoundingClientRect().top };
      window.history.replaceState({ ...window.history.state, skyHomeTab: "moments", skyHomeMoment: moment }, "");
    },
    { signal },
  );

  const saved = window.history.state?.skyHomeMoment;
  if (!saved || !Number.isFinite(saved.top)) return;
  const link = Array.from(panel.querySelectorAll("a[data-home-moment-link]")).find(
    (item) => item.pathname === saved.path,
  );
  if (!link) return;

  const restore = new AbortController();
  const cancel = () => restore.abort();
  signal.addEventListener("abort", cancel, { once: true });
  for (const type of ["pointerdown", "wheel", "keydown"]) {
    window.addEventListener(type, cancel, { signal: restore.signal, passive: true, capture: true });
  }
  const align = () => {
    if (restore.signal.aborted || !link.getClientRects().length) return;
    const top = Math.max(0, Math.min(saved.top, window.innerHeight - link.offsetHeight));
    const delta = link.getBoundingClientRect().top - top;
    if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "instant" });
  };
  document.addEventListener(
    "swup:page:view",
    ({ detail: { visit } }) => {
      if (!visit.history.popstate || visit.to.hash || new URL(visit.from.url, location.href).pathname !== saved.path) {
        cancel();
        return;
      }
      requestAnimationFrame(align);
      document.addEventListener(
        "swup:visit:end",
        () => {
          align();
          cancel();
        },
        { once: true, signal: restore.signal },
      );
    },
    { once: true, signal: restore.signal },
  );
});

page.onMount(({ content, signal }) => mountStickySidebar(content.querySelector("[data-index-sidebar]"), signal));
page.onMount(({ content, signal }) => {
  const root = content.querySelector("#weather-effect-root");
  if (!root) return undefined;
  let disposed = false;
  let cleanupWeather;
  import("./weather-effects.js")
    .then(({ mountWeatherBackground }) => {
      if (disposed || signal.aborted || !root.isConnected) return;
      cleanupWeather = mountWeatherBackground(root);
    })
    .catch(() => {});
  return () => {
    disposed = true;
    cleanupWeather?.();
    cleanupWeather = undefined;
  };
});

// 首页标题特效控制器
function mountTitleEffects() {
  const titleElement = document.getElementById("main-title");
  if (!titleElement) return;

  const decorationEffect = titleElement.dataset.decorationEffect || "none";
  const styleEffect = titleElement.dataset.styleEffect || "none";
  const originalText = titleElement.dataset.originalText || titleElement.textContent.trim();

  if (decorationEffect !== "none") {
    if (decorationEffect === "effect-particles" || decorationEffect === "effect-starlight") {
      const outer = document.createElement("span");
      const middle = document.createElement("span");
      const inner = document.createElement("span");
      inner.textContent = originalText;
      middle.append(inner);
      outer.append(middle);
      titleElement.replaceChildren(outer);
    }
    titleElement.classList.add(decorationEffect);
    if (decorationEffect === "effect-neon-edge") {
      titleElement.setAttribute("data-text", originalText);
    }
  }

  if (styleEffect !== "none") {
    titleElement.classList.add(styleEffect);
    if (styleEffect === "effect-marker-pop" || styleEffect === "effect-diagonal-split") {
      titleElement.setAttribute("data-text", originalText);
    }
  }
}

page.onMount(mountTitleEffects);
