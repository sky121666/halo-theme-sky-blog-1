import { mountTabIndicator } from "./tab-indicator.js";
import { mountArchiveSidebar } from "./archive-sidebar.js";
import { mountStickySidebar } from "./sticky-sidebar.js";
import { watchFloatingLayout } from "./floating-dock.js";

const widgetRegistrations = new Set();

export async function prepareWidgets(doc, alpine) {
  const requested = new Set(Array.from(doc.querySelectorAll("[data-widget]"),
    (element) => element.dataset.widget).filter((name) => !widgetRegistrations.has(name)));
  const needsBangumiSidebar = requested.delete("bangumiSidebar");
  if (requested.delete("bangumiCarousel") || needsBangumiSidebar) {
    const { registerBangumiWidgets } = await import("./bangumi-sidebar.js");
    if (!widgetRegistrations.has("bangumiSidebar")) {
      registerBangumiWidgets(alpine);
      widgetRegistrations.add("bangumiSidebar");
      widgetRegistrations.add("bangumiCarousel");
    }
  }
  if (requested.delete("ncmSidebarPlayer")) {
    const { ncmSidebarPlayer } = await import("./ncm-sidebar-player.js");
    if (!widgetRegistrations.has("ncmSidebarPlayer")) {
      alpine.data("ncmSidebarPlayer", ncmSidebarPlayer);
      widgetRegistrations.add("ncmSidebarPlayer");
    }
  }
  if (requested.delete("ncmLyricsCapsule")) {
    const { ncmLyricsCapsule } = await import("./ncm-lyrics-capsule.js");
    if (!widgetRegistrations.has("ncmLyricsCapsule")) {
      alpine.data("ncmLyricsCapsule", ncmLyricsCapsule);
      widgetRegistrations.add("ncmLyricsCapsule");
    }
  }
  if (requested.delete("onlineStats")) {
    const { onlineStats } = await import("./online-stats.js");
    if (!widgetRegistrations.has("onlineStats")) {
      alpine.data("onlineStats", onlineStats);
      widgetRegistrations.add("onlineStats");
    }
  }
  if (!requested.size) return;
  const { registerGithubHeatmap, registerArticleHeatmap, registerSteamCard, registerShopCard } = await import(
    "./widget-components.js"
  );
  const widgets = {
    githubHeatmap: registerGithubHeatmap,
    articleHeatmap: registerArticleHeatmap,
    steamCard: registerSteamCard,
    shopCard: registerShopCard,
  };
  for (const name of requested) {
    if (!Object.hasOwn(widgets, name) || widgetRegistrations.has(name)) continue;
    widgets[name](alpine);
    widgetRegistrations.add(name);
  }
}

function revealCoverImage(image, signal) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  if (image.complete || reduced.matches || !image.animate) return;
  let reveal;
  const show = () => image.removeAttribute("data-sky-art-pending");
  image.setAttribute("data-sky-art-pending", "");
  image.addEventListener("load", async () => {
    try { await image.decode(); } catch { /* The browser may have switched sources. */ }
    if (signal.aborted) return;
    show();
    if (image.naturalWidth && !reduced.matches) {
      // The final opacity belongs to the page or its light/dark wallpaper setting.
      reveal = image.animate([{ opacity: 0 }, {}], { duration: 280, easing: "ease-out" });
    }
  }, { once: true, signal });
  image.addEventListener("error", show, { once: true, signal });
  signal.addEventListener("abort", () => { reveal?.cancel(); show(); }, { once: true });
}

export function mountWidgets(root, signal) {
  if (root.querySelector("#moments-list, [data-sky-dock-clearance]") && !document.querySelector("[data-sky-dock]")) {
    watchFloatingLayout(root, signal);
  }
  for (const image of root.querySelectorAll("img[data-sky-cover-image], .sky-wallpaper[data-shared-banner] > img")) {
    revealCoverImage(image, signal);
  }
  for (const group of root.querySelectorAll("[data-motion-tabs]")) mountTabIndicator(group, signal);
  for (const widget of root.querySelectorAll(".archive-sidebar-widget")) {
    mountArchiveSidebar(widget, signal);
  }
  for (const sidebar of root.querySelectorAll("[data-sky-sticky-sidebar]")) {
    mountStickySidebar(sidebar, signal);
  }
}
