import { mountTabIndicator } from "./tab-indicator.js";
import { mountArchiveSidebar } from "./archive-sidebar.js";

const widgetRegistrations = new Set();

export async function prepareWidgets(doc, alpine) {
  const requested = new Set(Array.from(doc.querySelectorAll("[data-widget]"),
    (element) => element.dataset.widget).filter((name) => !widgetRegistrations.has(name)));
  if (requested.delete("bangumiCarousel")) {
    const { bangumiCarousel } = await import("./bangumi-carousel.js");
    if (!widgetRegistrations.has("bangumiCarousel")) {
      alpine.data("bangumiCarousel", bangumiCarousel);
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
  if (!requested.size) return;
  const { registerGithubHeatmap, registerArticleHeatmap, registerSteamCard } = await import("./widget-components.js");
  const widgets = {
    githubHeatmap: registerGithubHeatmap,
    articleHeatmap: registerArticleHeatmap,
    steamCard: registerSteamCard,
  };
  for (const name of requested) {
    if (!Object.hasOwn(widgets, name) || widgetRegistrations.has(name)) continue;
    widgets[name](alpine);
    widgetRegistrations.add(name);
  }
}

export function mountWidgets(root, signal) {
  for (const group of root.querySelectorAll("[data-motion-tabs]")) mountTabIndicator(group, signal);
  for (const widget of root.querySelectorAll(".archive-sidebar-widget")) {
    mountArchiveSidebar(widget, signal);
  }
}
