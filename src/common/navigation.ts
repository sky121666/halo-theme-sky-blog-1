import type { Alpine } from "alpinejs";
import Swup from "swup";
import SwupHeadPlugin from "@swup/head-plugin";
import SwupA11yPlugin from "@swup/a11y-plugin";
import SwupProgressPlugin from "@swup/progress-plugin";
import SwupScrollPlugin from "@swup/scroll-plugin";

import { skyDebug } from "./js/debug.js";
import { mountPageEffects } from "./js/base.js";
import {
  mountArticleContent,
  prepareContentLazyImages,
  prepareTextDiagramSources,
} from "../static/js/article-content.js";
import { ignoreDocumentVisit, resolveThemeUrl } from "./js/navigation-policy.js";
import { prepareWidgets, mountWidgets } from "./js/widgets.js";
import { isNcmPlayerStylesheet, mountPluginPage, preparePluginPage } from "./js/plugin-page.js";
import { collectionCanonical } from "./js/collection-canonical.js";
import { stagePageCover } from "./js/page-cover-transition.js";

export interface PageContext {
  content: HTMLElement;
  extras: HTMLElement;
  signal: AbortSignal;
  initial: boolean;
  historyScrollTop?: number;
}

interface PageModule {
  registerAlpine?(alpine: Alpine): void;
  mount?(context: PageContext): void | (() => void);
}

const containers = ["#swup", "#swup-page-extras"];
const pageStyleSelector = 'link[rel="stylesheet"][data-swup-page-style]';
const entries = new Set([
  "about",
  "archives",
  "author",
  "bangumi",
  "categories",
  "doc",
  "douban",
  "equipment",
  "index",
  "links",
  "moments",
  "page",
  "photos",
  "post",
  "steam",
]);

function getPage(doc: Document) {
  const content = doc.querySelector<HTMLElement>(containers[0]);
  const extras = doc.querySelector<HTMLElement>(containers[1]);
  const page = content?.dataset.page;
  if (!content || !extras || !page || !entries.has(page)) return undefined;
  if (content.hasAttribute("data-plugin-page-layout") && !content.querySelector("[data-theme-swup]")) return undefined;
  return { content, extras, page };
}

type PageTarget = NonNullable<ReturnType<typeof getPage>>;

function pageStylePaths(doc: Document) {
  return new Set(Array.from(doc.head.querySelectorAll(pageStyleSelector), (link) => link.getAttribute("href")));
}

function resolvePageModuleUrl(assetBase: string, { content, page }: PageTarget) {
  const entry = content.dataset.pageEntry ?? page;
  if (entry !== page && !(page === "equipment" && entry === "equipment-tech")) {
    skyDebug.warn("navigation", "页面资源入口声明无效", page);
    return undefined;
  }

  const url = new URL(assetBase);
  // 旧装备页的显式入口也加载同一套收藏卡。
  url.pathname = url.pathname.replace(/[^/]+$/, `${page}.js`);
  const version = page === "links" || page === "equipment" ? content.dataset.pageEntryVersion : undefined;
  if (version !== undefined) {
    if (!version || /[^A-Za-z0-9.+-]/.test(version)) {
      skyDebug.warn("navigation", "页面资源版本声明无效", page);
      return undefined;
    }
    url.searchParams.set("v", version);
  }
  return url.href;
}

function syncCanonical(doc: Document, source: URL) {
  const target = getPage(doc);
  if (!target) return;
  const existing = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel~="canonical"]'));
  const themeOwned = existing.filter(
    (link) => link.hasAttribute("data-theme-seo-canonical") || link.hasAttribute("data-theme-canonical"),
  );
  // 尊重 seo-tools 等插件的 canonical 所有权：仅当当前文档由主题自身输出 canonical 时才更新。
  if (themeOwned.length === 0 || existing.length !== themeOwned.length) return;
  const publicOrigin = doc.documentElement.dataset.siteUrl || document.documentElement.dataset.siteUrl;
  const href = collectionCanonical(target.content, source, publicOrigin);
  if (!href) return;
  themeOwned.slice(1).forEach((link) => link.remove());
  const primary = themeOwned[0];
  primary.href = href;
  primary.setAttribute("data-theme-seo-canonical", "");
}

function syncThemeShell(alpine: Alpine, incoming: Document) {
  const appearance = incoming.querySelector<HTMLScriptElement>("[data-sky-appearance]");
  if (appearance) window.SkyThemePreference?.sync?.(appearance.dataset);
  window.SkyThemePreference?.activateFonts?.();
  for (const attribute of ["data-sky-nav-settings", "data-sky-footer-settings", "data-sky-ncm-settings"]) {
    const current = document.querySelector<HTMLElement>(`[${attribute}]`);
    const next = incoming.querySelector<HTMLElement>(`[${attribute}]`);
    if (!current || !next || current.getAttribute(attribute) === next.getAttribute(attribute)) continue;
    const replacement = document.importNode(next, true);
    alpine.mutateDom(() => {
      alpine.destroyTree(current);
      current.replaceWith(replacement);
      alpine.initTree(replacement);
    });
    if (attribute === "data-sky-footer-settings") document.dispatchEvent(new Event("sky:footer-updated"));
  }
}

export async function startNavigation(alpine: Alpine, assetBase: string) {
  syncCanonical(document, new URL(window.location.href));
  const registered = new WeakSet<NonNullable<PageModule["registerAlpine"]>>();
  const modules = new Map<string, Promise<PageModule>>();
  let stopMountedPage: (() => void) | undefined;
  let ownedPageStyles = pageStylePaths(document);
  function prunePageStyles() {
    for (const link of document.head.querySelectorAll(pageStyleSelector)) {
      if (!ownedPageStyles.has(link.getAttribute("href"))) link.remove();
    }
  }
  const loadPage = (url: string) => {
    const existing = modules.get(url);
    if (existing) return existing;
    const pending = (import(/* @vite-ignore */ url) as Promise<PageModule>).catch((error: unknown) => {
      modules.delete(url);
      throw error;
    });
    modules.set(url, pending);
    return pending;
  };

  async function prepare(doc: Document, target: PageTarget, initial: boolean, sourceUrl?: URL) {
    syncCanonical(doc, sourceUrl ?? new URL(doc.URL && doc.URL !== "about:blank" ? doc.URL : window.location.href));
    prepareContentLazyImages(doc);
    prepareTextDiagramSources(doc);
    const url = resolvePageModuleUrl(assetBase, target);
    const [page, plugins] = await Promise.all([
      url ? loadPage(url) : undefined,
      preparePluginPage(doc, initial),
      prepareWidgets(doc, alpine),
    ]);
    return { page, plugins };
  }

  function registerPage(page: PageModule | undefined) {
    const register = page?.registerAlpine;
    if (!register || registered.has(register)) return;
    register.call(page, alpine);
    registered.add(register);
  }

  function mount(
    target: PageTarget,
    prepared: Awaited<ReturnType<typeof prepare>>,
    initial: boolean,
    historyScrollTop?: number,
  ) {
    const controller = new AbortController();
    const { signal } = controller;
    const { content, extras } = target;
    let disposeEffects: ReturnType<typeof mountPageEffects> | undefined;
    let disposeArticle: ReturnType<typeof mountArticleContent>;
    let disposePage: void | (() => void);
    let disposePlugins: void | (() => void);
    const stop = () => {
      controller.abort();
      for (const dispose of [disposePage, disposePlugins, disposeArticle, disposeEffects]) {
        if (!dispose) continue;
        try {
          dispose();
        } catch (error) {
          skyDebug.error("navigation", "页面清理失败", error);
        }
      }
    };
    try {
      prepareContentLazyImages(document);
      disposeEffects = mountPageEffects();
      mountWidgets(content, signal);
      mountWidgets(extras, signal);
      disposeArticle = mountArticleContent({ mathAsset: prepared.plugins.mathAsset, initial });
      disposePage = prepared.page?.mount?.({ content, extras, signal, initial, historyScrollTop });
      disposePlugins = mountPluginPage(content, prepared.plugins, signal, initial);
    } catch (error) {
      stop();
      throw error;
    }
    return stop;
  }

  const initial = getPage(document);
  if (!initial) {
    await prepareWidgets(document, alpine);
    alpine.start();
    prepareContentLazyImages(document);
    prepareTextDiagramSources(document);
    mountPageEffects();
    mountWidgets(document, new AbortController().signal);
    mountArticleContent({ initial: true });
    return;
  }
  let prepared: Awaited<ReturnType<typeof prepare>>;
  try {
    prepared = await prepare(document, initial, true);
    registerPage(prepared.page);
  } catch (error) {
    skyDebug.error("navigation", "页面资源初始化失败", error);
    alpine.start();
    return;
  }
  alpine.start();
  try {
    stopMountedPage = mount(initial, prepared, true);
  } catch (error) {
    skyDebug.error("navigation", "页面初始化失败", error);
    return;
  }

  const scroll = new SwupScrollPlugin({
    animateScroll: { betweenPages: false, samePageWithHash: false, samePage: false },
    scrollFunction(element, top, left, animate, start, end) {
      if (animate) return scroll.applyScroll(element, top, left, animate, start, end);
      // 即时定位在当前位置也算完成，不能把 scrollend 和 wheel 留给下一次用户滚动。
      start();
      element.scrollTo({ top, left, behavior: "instant" });
      end();
    },
  });
  const swup = new Swup({
    containers,
    native: true,
    animationSelector: false,
    animateHistoryBrowsing: true,
    requestHeaders: { Accept: "text/html, application/xhtml+xml" },
    cache: false,
    timeout: 12000,
    ignoreVisit: (url, { el, event } = {}) =>
      event?.defaultPrevented === true || ignoreDocumentVisit(url, window.location.href, el),
    resolveUrl: (url) => resolveThemeUrl(url, window.location.origin),
    plugins: [
      new SwupHeadPlugin({
        awaitAssets: true,
        persistTags: (element) =>
          element.matches(pageStyleSelector) ||
          element.hasAttribute("data-theme-plugin-resource") ||
          element.hasAttribute("data-progressbar-styles") ||
          // 站点的点击爱心脚本只注入一次样式，丢失后临时元素会撑高页脚。
          element.matches("style#sky-heart-effect-style") ||
          isNcmPlayerStylesheet(element) ||
          (element instanceof HTMLLinkElement &&
            Boolean(element.href) &&
            /\/assets\/css\/gallery-[^/]+\.css$/.test(new URL(element.href, window.location.origin).pathname)),
      }),
      new SwupA11yPlugin({
        announcements: { visit: "已进入 {title}", url: "已打开 {url}" },
      }),
      scroll,
      new SwupProgressPlugin({ delay: 300, transition: 160 }),
    ],
  });

  // Fetch current server-rendered markup after template reloads.
  swup.hooks.replace("fetch:request", (_visit, { url, options }) => fetch(url, { ...options, cache: "no-store" }));

  // Let only the last link activation in the same turn start a Swup visit.
  let pendingClick: MouseEvent | undefined;
  swup.hooks.replace("link:click", (visit, args, followLink) => {
    const { event } = args;
    event.preventDefault();
    pendingClick = event;
    queueMicrotask(() => {
      if (pendingClick !== event) return;
      pendingClick = undefined;
      followLink?.(visit, args);
    });
  });

  const pending = new WeakMap<Swup["visit"], Awaited<ReturnType<typeof prepare>>>();
  const covers = new WeakMap<Swup["visit"], NonNullable<ReturnType<typeof stagePageCover>>>();
  const cancelled = new WeakSet<Swup["visit"]>();
  const isCurrentVisit = (visit: Swup["visit"]) => !visit.done && swup.visit === visit && !cancelled.has(visit);

  // Chromium 的 RemotePlayback 会持有解析副本。Swup 已克隆正文，只释放无窗口的临时文档。
  const releaseParsedMedia = (visit: Swup["visit"]) => {
    const source = visit.to.document;
    if (!source || source.defaultView) return;
    for (const media of source.querySelectorAll("video, audio")) media.remove();
  };
  swup.hooks.on("visit:end", releaseParsedMedia);
  swup.hooks.replace("page:load", async (visit, args, load) => {
    if (!load) throw new Error("缺少 Swup 页面加载器");
    const page = await load(visit, args);
    // Swup 仍会解析晚到的响应，但不会再触发已取消访问的后续钩子。
    return cancelled.has(visit) ? { ...page, html: "" } : page;
  });

  // Swup awaits abort hooks before marking the visit done.
  swup.hooks.before(
    "visit:abort",
    (visit) => {
      cancelled.add(visit);
      releaseParsedMedia(visit);
      pending.delete(visit);
      covers.get(visit)?.cancel();
      prunePageStyles();
    },
    { priority: -100 },
  );
  swup.hooks.on("visit:start", (visit) => {
    visit.animation.wait = true;
  });

  swup.hooks.replace("visit:transition", async (visit, args, transition) => {
    if (!isCurrentVisit(visit)) return;
    if (visit.meta.ncmMusic === true) {
      // The player opens a dialog over the mounted page and manages its focus.
      visit.scroll.reset = false;
      visit.animation.animate = false;
      visit.a11y.focus = false;
      await transition?.(visit, args);
      return;
    }
    const incoming = visit.to.document;
    const target = incoming && getPage(incoming);
    if (!incoming || !target) throw new Error("目标响应未提供可替换的主题页面");
    visit.a11y.focus = { selector: containers[0], wait: !visit.to.hash };
    const targetUrl = new URL(visit.to.url, window.location.href);
    const cover = target.page === "page" ? stagePageCover(target.content, targetUrl, visit.from.url) : undefined;
    if (cover) covers.set(visit, cover);
    let tabFrom: EventTarget | null = null;
    const trackTab = (event: KeyboardEvent) => {
      if (event.isTrusted && event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey) {
        tabFrom = event.target;
      }
    };
    try {
      const prepared = await Promise.all([prepare(incoming, target, false, targetUrl), cover?.ready]).catch(
        (error: unknown) => {
          if (isCurrentVisit(visit)) throw error;
        },
      );
      if (!prepared || !isCurrentVisit(visit)) return;
      pending.set(visit, prepared[0]);
      if (visit.animation.animate && !visit.to.hash) document.addEventListener("keydown", trackTab, true);
      await transition?.(visit, args);
      // 用户在转场中已用 Tab 选中控件，避免 visit:end 再把焦点移回正文入口。
      const active = document.activeElement;
      if (tabFrom && active !== tabFrom && active?.matches(":focus-visible") && active !== document.body) {
        visit.a11y.focus = false;
      }
    } finally {
      document.removeEventListener("keydown", trackTab, true);
      cover?.cancel();
      covers.delete(visit);
      pending.delete(visit);
    }
  });

  swup.hooks.replace("content:replace", async (visit, args, replaceContent) => {
    if (!isCurrentVisit(visit) || !replaceContent) return;
    if (visit.meta.ncmMusic === true) return replaceContent(visit, args);

    const prepared = pending.get(visit);
    const nextDocument = visit.to.document;
    if (!prepared || !nextDocument?.body) return;
    const outgoing = containers.map((selector) => {
      const root = document.querySelector<HTMLElement>(selector);
      if (!root) throw new Error(`当前文档缺少可替换的主题容器 ${selector}`);
      return root;
    });

    registerPage(prepared.page);
    // The Swup handler swaps the containers synchronously after Head finishes.
    const stop = stopMountedPage;
    stopMountedPage = undefined;
    stop?.();
    for (const name of ["bg-base-100", "bg-base-200", "bg-base-300", "flex", "flex-col", "text-base-content"]) {
      document.body.classList.toggle(name, nextDocument.body.classList.contains(name));
    }
    try {
      const replaced = replaceContent(visit, args);
      ownedPageStyles = pageStylePaths(nextDocument);
      prunePageStyles();
      if (replaced instanceof Promise) await replaced;
      return replaced;
    } finally {
      // Initial SSR containers can hold Alpine components without being Alpine roots.
      // Once Swup has moved persisted nodes, only the detached trees are ours to destroy.
      for (const root of outgoing) {
        if (!root.isConnected) alpine.destroyTree(root);
      }
    }
  });

  swup.hooks.on("content:replace", (visit) => {
    if (!isCurrentVisit(visit) || visit.meta.ncmMusic === true) return;
    const target = getPage(document);
    const prepared = pending.get(visit);
    if (!target || !prepared) return;
    covers.get(visit)?.mount(target.content);
    if (visit.to.document) syncThemeShell(alpine, visit.to.document);
    // A saved reading position takes precedence over the last heading in the URL.
    const historyScrollTop = visit.history.popstate
      ? scroll.getCachedScrollPositions(visit.to.url)?.window.top
      : undefined;
    stopMountedPage = mount(target, prepared, false, historyScrollTop);
  });

  swup.hooks.on("content:scroll", (visit) => {
    if (
      !isCurrentVisit(visit) ||
      !visit.history.popstate ||
      visit.animation.animate ||
      visit.meta.ncmMusic === true ||
      window.history.scrollRestoration !== "manual"
    )
      return;
    // ScrollPlugin defers non-animated history visits to the browser, even in manual mode.
    const position = scroll.getCachedScrollPositions(visit.to.url)?.window;
    if (position) scroll.scrollTo(position, false);
    else if (visit.to.hash) scroll.maybeScrollToAnchor(visit.to.hash, false);
  });

  swup.hooks.replace("visit:fail", (visit, args, fallback) => {
    if (!isCurrentVisit(visit)) return;
    prunePageStyles();
    if (visit.history.popstate || visit.history.action === "replace") {
      window.location.reload();
      return;
    }
    return fallback?.(visit, args);
  });

  const announceSwup = () => document.dispatchEvent(new CustomEvent("ncm:swup-ready", { detail: swup }));
  document.addEventListener("ncm:request-swup", announceSwup);
  swup.hooks.once("disable", () => document.removeEventListener("ncm:request-swup", announceSwup));
  announceSwup();
}
