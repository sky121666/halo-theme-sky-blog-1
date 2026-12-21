/* @halo-contract plugin=PluginCommentWidget surface=template-tag contract=3.6.0 */
import { skyDebug } from "./debug.js";

// Halo renders a container followed by the comment plugin's module declaration.
// Extract the subject and asset without evaluating the script.
const declaration = new RegExp([
  String.raw`^\s*import\s*\{\s*init\s*\}\s*from\s*"(?<asset>/plugins/PluginCommentWidget/assets/static/comment-widget\.js\?version=[\w.+-]+)"\s*;`,
  String.raw`\s*init\s*\(\s*"#(?<id>comment-[\w-]+)"\s*,\s*\{`,
  String.raw`\s*group:\s*"(?<group>[\w.-]*)"\s*,\s*kind:\s*"(?<kind>[\w-]+)"\s*,`,
  String.raw`\s*name:\s*"(?<name>[\w.-]+)"\s*,?\s*\}\s*,?\s*\)\s*;?\s*$`,
].join(""));

export function mountCommentWidgets(content, signal) {
  const hosts = new Map();
  for (const script of content.querySelectorAll('script[type="module"][data-pjax]:not([src])')) {
    const config = declaration.exec(script.textContent)?.groups;
    const host = script.previousElementSibling;
    if (config && host?.localName === "div" && host.id === config.id && !host.firstElementChild) {
      hosts.set(host, config);
    }
  }
  if (!hosts.size || signal.aborted) return;

  const linkedHost = hosts.size === 1 ? hosts.keys().next().value : null;
  let disposed = false;
  let observer;
  let panels;
  async function mount(host) {
    const config = hosts.get(host);
    if (disposed || signal.aborted || !config || !host.isConnected) return;
    hosts.delete(host);
    observer?.unobserve(host);
    if (!hosts.size) panels?.disconnect();
    const { asset, group, kind, name } = config;
    try {
      const url = new URL(asset, location.origin);
      await import(/* @vite-ignore */ url.href);
      if (disposed || signal.aborted || !host.isConnected || host.firstElementChild) return;
      const widget = document.createElement("comment-widget");
      Object.assign(widget, { group, kind, name, version: "v1alpha1" });
      host.append(widget);
      if (location.hash === "#halo-comment") host.scrollIntoView({ block: "start" });
    } catch (error) {
      if (!disposed && !signal.aborted) skyDebug.warn("plugin", "评论组件初始化失败", error);
    }
  }

  // Keep hidden and offscreen comments lazy and release their observers on navigation.
  if (typeof IntersectionObserver === "function") {
    observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) void mount(target);
      }
    });
    for (const host of hosts.keys()) observer.observe(host);
  } else {
    // 无法按视口加载时，仍等瞬间、友链等折叠区域展开后再挂载。
    const mountVisible = () => {
      for (const host of hosts.keys()) {
        if (host.getClientRects().length) void mount(host);
      }
    };
    panels = new MutationObserver(mountVisible);
    for (const host of hosts.keys()) {
      const panel = host.closest("[x-show], [hidden]");
      if (panel) panels.observe(panel, { attributes: true, attributeFilter: ["hidden", "style", "x-cloak"] });
    }
    mountVisible();
  }

  const followCommentLink = () => {
    const hash = location.hash;
    const hasCommentHash = new URLSearchParams(hash.slice(1)).has("halo-comment");
    const hasCommentPage = new URLSearchParams(location.search).has("comment-page");
    if (!hasCommentHash && !hasCommentPage) return;
    if (hash === "#halo-comment" && linkedHost.firstElementChild) {
      linkedHost.scrollIntoView({ block: "start" });
    } else if (!linkedHost.firstElementChild) {
      void mount(linkedHost);
    }
  };
  if (linkedHost) {
    window.addEventListener("hashchange", followCommentLink);
    window.addEventListener("popstate", followCommentLink);
    followCommentLink();
  }

  return () => {
    disposed = true;
    observer?.disconnect();
    panels?.disconnect();
    hosts.clear();
    window.removeEventListener("hashchange", followCommentLink);
    window.removeEventListener("popstate", followCommentLink);
  };
}
