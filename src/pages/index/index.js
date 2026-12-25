/**
 * Sky Theme - 首页特定脚本
 * 天气背景状态与场景渲染已拆分至 ./weather-state.js 与 ./weather-effects.js。
 */

import "./index.css";
import { beginLinkRestore, createPage } from "../../common/js/page.js";
import { mountHomeShowcase } from "../../common/js/shop-shared.js";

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
  if (host.querySelector("[data-hshop-root]")) promoteHero();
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
      window.history.replaceState({ ...window.history.state, skyHomeTab: tab, skyHomeMoment: null, skyHomeFocus: null }, "");
    },
    moveTab(event) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key) || !event.target.matches('[role="tab"]')) return;
      const tabs = [...event.target.parentElement.querySelectorAll('[role="tab"]')];
      const current = tabs.indexOf(event.target);
      const next = {
        ArrowRight: (current + 1) % tabs.length,
        ArrowLeft: (current + tabs.length - 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      }[event.key];
      event.preventDefault();
      tabs[next]?.focus();
    },
  }));
});

// 返回时保留瞬间位置。键盘打开的文章或瞬间同时恢复原链接的焦点。
page.onMount(({ content, signal }) => {
  const posts = content.querySelector("#home-panel-site");
  const moments = content.querySelector("#home-panel-moments");
  if (!posts && !moments) return;

  content.addEventListener(
    "click",
    (event) => {
      const link = event.target.closest("a[href]");
      if (
        !link ||
        link.origin !== location.origin ||
        link.hasAttribute("download") ||
        (link.target && link.target !== "_self") ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const moment = moments?.contains(link) && link.hasAttribute("data-home-moment-link");
      if (!moment && !posts?.contains(link)) return;
      const keyboard = event.detail === 0 && document.activeElement === link;
      if (!keyboard && !moment && !history.state?.skyHomeFocus) return;
      history.replaceState({
        ...history.state,
        skyHomeTab: moment ? "moments" : "site",
        skyHomeMoment: moment ? { path: link.pathname, top: link.getBoundingClientRect().top } : null,
        skyHomeFocus: keyboard ? link.pathname : null,
      }, "");
    },
    { signal },
  );

  const saved = window.history.state?.skyHomeMoment;
  const focusPath = window.history.state?.skyHomeFocus;
  const path = saved?.path || focusPath;
  if (!path) return;
  const links = saved ? moments?.querySelectorAll("a[data-home-moment-link]") : posts?.querySelectorAll("a[href]");
  const link = Array.from(links || []).find(
    (item) => item.pathname === path && item.origin === location.origin && (saved || item.tabIndex >= 0),
  );
  if (!link) return;

  const restore = beginLinkRestore(signal, link, saved?.top);
  document.addEventListener(
    "swup:page:view",
    ({ detail: { visit } }) => {
      if (!visit.history.popstate || visit.to.hash || new URL(visit.from.url, location.href).pathname !== path) {
        restore.cancel();
        return;
      }
      if (saved) requestAnimationFrame(restore.align);
      document.addEventListener(
        "swup:visit:end",
        () => {
          restore.align();
          if (focusPath === path && (document.activeElement === content || document.activeElement === document.body)) {
            link.focus({ preventScroll: true });
          }
          restore.cancel();
        },
        { once: true, signal: restore.signal },
      );
    },
    { once: true, signal: restore.signal },
  );
});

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

// 只暂停首屏循环装饰，离屏后仍让一次性的文字入场正常结束。
page.onMount(({ content, signal }) => {
  const hero = content.querySelector(".index-hero");
  if (!hero || typeof IntersectionObserver !== "function") return;

  let visible = true;
  const sync = () => hero.toggleAttribute("data-effects-paused", !visible || document.hidden);
  const observer = new IntersectionObserver((entries) => {
    if (signal.aborted) return;
    visible = entries[entries.length - 1].isIntersecting;
    sync();
  });
  observer.observe(hero);
  document.addEventListener("visibilitychange", sync, { signal });
  return () => {
    observer.disconnect();
    hero.removeAttribute("data-effects-paused");
  };
});
