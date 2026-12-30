/* @halo-contract plugin=plugin-docsme surface=fragment contract=1.13.0 */
/**
 * 文档页脚本
 * 功能: 目录生成、版本选择器、图片懒加载
 */

import "./doc.css";
import { mountContentDrawer } from "../../common/js/modal-focus.js";
import { loadPluginScript, rememberDocumentPluginScript } from "../../common/js/plugin-assets.js";
import { renderDocsMath } from "./math.js";

// 导入 TOC 公共工具函数
import {
  buildDynamicTocTree,
  createDynamicTocHTML,
  watchTocReadingPosition,
  smoothScrollToHeading,
  restoreReadingPosition,
  isPlainTocClick,
} from "../../common/js/toc-utils.js";

let _pageAbort = null;

function getPageSignal() {
  return _pageAbort?.signal;
}

function on(target, type, handler, options = {}) {
  if (!target) return;
  const opts = { ...options };
  if (!Object.prototype.hasOwnProperty.call(opts, "signal") && getPageSignal()) {
    opts.signal = getPageSignal();
  }
  target.addEventListener(type, handler, opts);
}

function isDocPage() {
  // 目录页没有正文/TOC，但同样需要文档树抽屉和版本选择器。
  return Boolean(document.querySelector(".doc-layout"));
}

function cleanupDocPage() {
  _pageAbort?.abort();
  _pageAbort = null;
}

// 鼠标在同一帧内多次移动时，只按最后的位置更新提示框光效。
function initAdmonitionGlow() {
  const notes = document.querySelectorAll("#article-content .admonition");
  if (!notes.length) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = null;
  let current;
  let x, y;

  function stop() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    current?.style.removeProperty("--glow-opacity");
  }

  function paint() {
    frame = null;
    if (!current?.isConnected || reduced.matches) return;
    const rect = current.getBoundingClientRect();
    current.style.setProperty("--glow-x", x - rect.left + "px");
    current.style.setProperty("--glow-y", y - rect.top + "px");
    if (!current.style.getPropertyValue("--glow-opacity")) current.style.setProperty("--glow-opacity", "1");
  }

  function schedule() {
    if (current && !reduced.matches && frame === null) frame = requestAnimationFrame(paint);
  }

  for (const note of notes) {
    const move = (event) => {
      if (current && current !== note) stop();
      current = note;
      x = event.clientX;
      y = event.clientY;
      schedule();
    };
    on(note, "mouseenter", move);
    on(note, "mousemove", move);
    on(note, "mouseleave", () => {
      if (current !== note) return;
      stop();
      current = null;
    });
  }
  on(reduced, "change", () => (reduced.matches ? stop() : schedule()));
  getPageSignal().addEventListener("abort", stop, { once: true });
}

/**
 * 图片懒加载由 article-content.js 统一处理
 * TOC 函数已从 toc-utils.js 导入
 */

// 目录生成与阅读位置同步
function initTOC() {
  const tocNav = document.getElementById("toc-nav");
  const tocCard = document.getElementById("toc-card");
  const content = document.getElementById("article-content");
  const allHeadings = content?.querySelectorAll("h1, h2, h3, h4, h5, h6") || [];
  const hasHeadings = Boolean(tocNav && allHeadings.length);

  document.querySelectorAll(".doc-toc-drawer-trigger").forEach((trigger) => {
    trigger.hidden = !hasHeadings;
  });
  if (tocCard) tocCard.style.display = hasHeadings ? "" : "none";
  if (tocNav) tocNav.innerHTML = "";
  const tocDrawerNav = document.getElementById("doc-toc-drawer-nav");
  if (tocDrawerNav) tocDrawerNav.innerHTML = "";
  if (!hasHeadings) return;

  const levels = Array.from(allHeadings, (h) => +h.tagName[1]);
  const minLevel = Math.min(...levels);
  const headings = Array.from(allHeadings).filter((h) => +h.tagName[1] <= minLevel + 2);

  if (!headings.length) {
    if (tocCard) tocCard.style.display = "none";
    return;
  }

  // 构建树形目录结构
  const tocTree = buildDynamicTocTree(headings, minLevel);
  const tocList = createDynamicTocHTML(tocTree, {
    onClick: (element, event) => smoothScrollToHeading(element, 80, { focus: event.detail === 0 }),
  });

  // 生成HTML结构
  tocNav.appendChild(tocList);

  return watchTocReadingPosition(headings, tocNav, tocDrawerNav, getPageSignal());
}

// 版本选择器
function initDropdowns() {
  const selectors = document.querySelectorAll(".doc-version-selector");
  if (!selectors.length) return;
  const currentUrl = new URL(window.location.href);
  let active;
  const closeDropdown = () => {
    if (!active) return;
    const { button, dropdown } = active;
    active = null;
    dropdown.classList.remove("show");
    button.setAttribute("aria-expanded", "false");
  };
  selectors.forEach((selector, index) => {
    const button = selector.querySelector(".doc-version-btn");
    const dropdown = selector.querySelector(".doc-version-dropdown");
    if (button && dropdown) {
      dropdown.id ||= `doc-selector-options-${index + 1}`;
      button.setAttribute("aria-controls", dropdown.id);
      on(button, "click", () => {
        const closing = active?.selector === selector;
        closeDropdown();
        if (closing) return;
        // WebKit 点击按钮时可能仍聚焦在正文，确保 Esc 交给当前菜单。
        if (document.activeElement !== button) button.focus({ preventScroll: true });
        active = { selector, button, dropdown };
        dropdown.classList.add("show");
        button.setAttribute("aria-expanded", "true");
      });
      on(selector, "focusout", (event) => {
        // WebKit 按下指针时可能先聚焦 Swup 外层，留给随后的 click 判断是否点在菜单内。
        const next = event.relatedTarget;
        if (active?.selector !== selector || !next || next.contains?.(selector)) return;
        if (!selector.contains(next)) closeDropdown();
      });
      on(selector, "keydown", (event) => {
        if (event.key !== "Escape" || event.isComposing || active?.selector !== selector) return;
        event.preventDefault();
        event.stopPropagation();
        closeDropdown();
        button.focus({ preventScroll: true });
      });
    }
    const activeLink = selector.querySelector(".doc-version-item.active[href]");
    const baseCandidates = [
      selector.dataset.docBase,
      activeLink?.dataset.docRootHref || activeLink?.getAttribute("href"),
    ].filter(Boolean);
    let matchedBasePath = null;
    for (const candidate of baseCandidates) {
      try {
        const candidateUrl = new URL(candidate, currentUrl);
        const candidatePath = candidateUrl.pathname.replace(/\/+$/, "");
        if (
          candidatePath &&
          candidateUrl.origin === currentUrl.origin &&
          (currentUrl.pathname === candidatePath || currentUrl.pathname.startsWith(`${candidatePath}/`))
        ) {
          matchedBasePath = candidatePath;
          break;
        }
      } catch {
        // 忽略无法解析的候选基路径。
      }
    }
    if (!matchedBasePath) return;
    selector.querySelectorAll(".doc-version-item[href]").forEach((link) => {
      const rootHref = link.dataset.docRootHref || link.getAttribute("href");
      if (!rootHref) return;
      try {
        // Docsme 提供的是版本/语言根链接；保留正文后缀及 Halo LinkBuilder 的预览参数。
        const targetUrl = new URL(rootHref, currentUrl);
        const suffix = currentUrl.pathname.slice(matchedBasePath.length);
        if (suffix) targetUrl.pathname = targetUrl.pathname.replace(/\/+$/, "") + suffix;
        link.dataset.docRootHref = rootHref;
        link.href = targetUrl.href;
      } catch {
        // 无法解析时继续使用插件提供的原始链接。
      }
    });
  });

  on(
    document,
    "click",
    (event) => {
      if (active && !active.selector.contains(event.target)) closeDropdown();
    },
    { passive: true },
  );
  on(window, "blur", closeDropdown);
  getPageSignal().addEventListener("abort", closeDropdown, { once: true });
}

// 侧边栏与 Footer 碰撞检测
function initSidebarFooterCollision() {
  const sidebar = document.querySelector(".doc-sidebar");
  const toc = document.querySelector(".doc-toc");
  const footer = document.querySelector("footer");
  const docLayout = document.querySelector(".doc-layout");

  if (!footer || (!sidebar && !toc)) return;

  // 获取导航栏高度，默认为 64
  let navHeight = 64;
  if (docLayout) {
    const val = getComputedStyle(docLayout).getPropertyValue("--doc-nav-height");
    if (val) navHeight = parseInt(val);
  } else {
    // 尝试从 root 获取或直接使用默认
    const val = getComputedStyle(document.documentElement).getPropertyValue("--doc-nav-height");
    if (val) navHeight = parseInt(val);
  }

  const offset = navHeight + 16; // nav + 1rem
  // 与 doc.css 的抽屉断点一致，窄屏不为隐藏的侧栏安排滚动帧。
  const sidebarHidden = window.matchMedia("(max-width: 1024px)");
  const tocHidden = window.matchMedia("(max-width: 1280px)");

  function updateSidebarPositions() {
    if (sidebarHidden.matches) return;
    const footerTop = footer.getBoundingClientRect().top;
    const nearFooter = footerTop < window.innerHeight;
    // 让文档树在可用空间内自行滚动，展开时不推走顶部的版本入口。
    // 剩余空间不足以放下操作区和几行目录时，再随页脚上移。
    const minHeight = Math.min(240, Math.max(0, window.innerHeight - offset - 16));
    const sidebarBottom = Math.floor(footerTop) - 16;
    const sidebarTop = nearFooter ? Math.min(offset, sidebarBottom - minHeight) : offset;
    const sidebarHeight = nearFooter ? `${sidebarBottom - sidebarTop}px` : "";
    const tocTop =
      nearFooter && toc && !tocHidden.matches ? Math.min(offset, footerTop - 16 - toc.offsetHeight) : offset;
    if (sidebar && sidebar.style.top !== `${sidebarTop}px`) sidebar.style.top = `${sidebarTop}px`;
    if (sidebar && sidebar.style.maxHeight !== sidebarHeight) sidebar.style.maxHeight = sidebarHeight;
    if (toc && !tocHidden.matches && toc.style.top !== `${tocTop}px`) toc.style.top = `${tocTop}px`;
  }

  // 使用 passive 事件和 requestAnimationFrame 优化性能，离页时取消挂起帧
  let scrollFrame = null;
  const pageSignal = getPageSignal();
  const schedule = () => {
    if (scrollFrame !== null || sidebarHidden.matches) return;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = null;
      if (!pageSignal?.aborted) updateSidebarPositions();
    });
  };

  pageSignal.addEventListener(
    "abort",
    () => {
      if (scrollFrame !== null) window.cancelAnimationFrame(scrollFrame);
    },
    { once: true },
  );
  on(window, "scroll", schedule, { passive: true });
  on(window, "resize", schedule);

  updateSidebarPositions();
}

// 初始化抽屉
function initDrawers(revealCurrentToc) {
  const tocDrawerNav = document.getElementById("doc-toc-drawer-nav");
  const signal = getPageSignal();
  const sidebar = mountContentDrawer({
    id: "doc-sidebar-drawer",
    backdropId: "doc-sidebar-overlay",
    desktopLinks: ".doc-sidebar .doc-nav-tree a[href]",
    signal,
    beforeOpen: () => toc?.close({ restoreFocus: false }),
  });
  // 选择当前文档只会回到页首，不触发 Swup 离页清理。
  on(document.getElementById("doc-sidebar-drawer"), "click", (event) => {
    if (!isPlainTocClick(event)) return;
    const link = event.target.closest("a[href]");
    if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
    if (link.origin !== location.origin || link.pathname !== location.pathname || link.search !== location.search)
      return;
    sidebar?.close({ restoreFocus: false });
    if (!event.detail && !link.hash) {
      const heading = document.querySelector(".doc-main h1");
      if (heading && !heading.hasAttribute("tabindex")) heading.tabIndex = -1;
      heading?.focus({ preventScroll: true });
    }
  });

  const toc = mountContentDrawer({
    id: "doc-toc-drawer",
    backdropId: "doc-toc-overlay",
    desktopLinks: "#toc-nav .toc-link",
    signal,
    beforeOpen: () => {
      const tocNav = document.getElementById("toc-nav");
      if (!tocDrawerNav || !tocNav?.querySelector(".toc-link")) return false;
      sidebar?.close({ restoreFocus: false });
      if (!tocDrawerNav.querySelector(".toc-list")) {
        tocDrawerNav.replaceChildren(...Array.from(tocNav.childNodes, (n) => n.cloneNode(true)));
        bindTocDrawerEvents(tocDrawerNav, () => toc.close({ restoreFocus: false }));
      }
      revealCurrentToc?.();
    },
  });
}

function bindTocDrawerEvents(container, close) {
  const links = container.querySelectorAll(".toc-link");
  links.forEach((link) => {
    link.setAttribute("data-no-swup", "");
    on(link, "click", (e) => {
      if (!isPlainTocClick(e)) return;
      e.preventDefault();
      const headingId = link.getAttribute("data-heading-id") || link.getAttribute("href").slice(1);
      const heading = document.getElementById(headingId);
      if (heading) {
        close();
        smoothScrollToHeading(heading, 80, { focus: true });
      }
    });
  });
}

// 文档树目录折叠/展开（独立按钮托管，避免 <summary> 内嵌链接冲突）
function setFolderOpen(folder, toggle, list, open) {
  toggle.setAttribute("aria-expanded", String(open));
  list.hidden = !open;
  if (folder) folder.dataset.open = String(open);
}

function initDocNavTree() {
  document.querySelectorAll(".doc-nav-tree").forEach((tree) => {
    tree.querySelectorAll(".active").forEach((activeEl) => {
      let folder = activeEl.closest(".doc-nav-folder");
      while (folder && tree.contains(folder)) {
        const toggle = folder.querySelector(":scope > .doc-nav-folder-row > .doc-nav-folder-toggle");
        const controlsId = toggle?.getAttribute("aria-controls");
        const list = (controlsId && document.getElementById(controlsId)) || folder.querySelector(":scope > ul");
        if (toggle && list && toggle.getAttribute("aria-expanded") !== "true") {
          setFolderOpen(folder, toggle, list, true);
        }
        folder = folder.parentElement?.closest(".doc-nav-folder") || null;
      }
    });

    on(tree, "click", (event) => {
      const toggle = event.target instanceof Element ? event.target.closest(".doc-nav-folder-toggle") : null;
      if (!toggle || !tree.contains(toggle)) return;
      const folder = toggle.closest(".doc-nav-folder");
      const controlsId = toggle.getAttribute("aria-controls");
      const list = (controlsId && document.getElementById(controlsId)) || folder?.querySelector(":scope > ul");
      if (!list) return;
      setFolderOpen(folder, toggle, list, toggle.getAttribute("aria-expanded") !== "true");
    });
  });
}

const EXECUTABLE_SCRIPT_TYPES = new Set(["", "text/javascript", "application/javascript", "module"]);
const DOCS_SKIP_INLINE_RE =
  /^\s*(?:var|let|const)\s+docsme\s*=\s*\{\s*disableThemeFunction\s*:\s*true\s*,?\s*\}\s*;?\s*$/;

function ensureDocsmeConfig() {
  window.docsme = { ...(window.docsme || {}), disableThemeFunction: true };
}

function isManagedDocAsset(pathname) {
  return (
    pathname === "/plugins/plugin-katex/assets/static/katex.min.js" ||
    pathname.startsWith("/plugins/plugin-katex/assets/static/contrib/auto-render")
  );
}

function bridgeDocPluginScripts(signal, initial) {
  const container = document.querySelector("#swup [data-doc-plugin-scripts]");
  if (!container) return;

  const scripts = Array.from(container.querySelectorAll("script"));
  if (!scripts.length) return;

  if (initial) {
    for (const script of scripts) {
      script.dataset.docScriptExecuted = "true";
      const src = script.getAttribute("src");
      if (src) rememberDocumentPluginScript(src);
    }
    return;
  }

  void (async () => {
    for (const script of scripts) {
      if (signal?.aborted || !script.isConnected) return;
      if (script.dataset.docScriptExecuted === "true") continue;

      const type = (script.getAttribute("type") || "").trim().toLowerCase();
      if (!EXECUTABLE_SCRIPT_TYPES.has(type)) continue;

      const src = script.getAttribute("src");
      if (src) {
        script.dataset.docScriptExecuted = "true";
        try {
          const url = new URL(src, window.location.href);
          if (url.origin !== window.location.origin || isManagedDocAsset(url.pathname)) continue;
          const attrs = {};
          for (const attr of script.attributes) {
            if (attr.name !== "src" && attr.name !== "type" && !attr.name.startsWith("data-doc-script-")) {
              attrs[attr.name] = attr.value;
            }
          }
          await loadPluginScript(url.href, type === "module" ? "module" : "", attrs);
        } catch {
          // 忽略非同源或加载失败的可选文档插件脚本，避免阻塞后续文档交互。
        }
        continue;
      }

      if (type === "module" && script.hasAttribute("data-pjax")) continue;
      const source = script.textContent || "";
      if (!source.trim() || DOCS_SKIP_INLINE_RE.test(source)) {
        script.dataset.docScriptExecuted = "true";
        continue;
      }
      // KaTeX 与 Mermaid 分别由 doc.js / article-content.js 托管，避免重复初始化。
      if (/\brenderMathInElement\b|\bmermaid\.initialize\b/.test(source)) {
        script.dataset.docScriptExecuted = "true";
        continue;
      }

      const fresh = document.createElement("script");
      if (type) fresh.type = type;
      fresh.dataset.docScriptExecuted = "true";
      fresh.textContent = source;
      script.replaceWith(fresh);
    }
  })();
}

// 初始化
function init() {
  cleanupDocPage();
  _pageAbort = new AbortController();
  // initLazyLoad(); - 已由 article-content.js 统一处理
  const revealCurrentToc = initTOC();
  initDropdowns();
  initDocNavTree();
  initAdmonitionGlow();
  initSidebarFooterCollision();
  initDrawers(revealCurrentToc);
}

export function mount({ initial, historyScrollTop }) {
  if (!isDocPage()) return;
  ensureDocsmeConfig();
  init();
  bridgeDocPluginScripts(getPageSignal(), initial);
  void restoreReadingPosition(document.getElementById("article-content"), getPageSignal(), historyScrollTop);
  // 正文通用挂载负责首屏公式，文档页保留这里的补跑以覆盖 Docsme 的
  // 文档切换路径。渲染器会跳过已生成的节点，不会重复把公式当作 TeX。
  if (!initial) {
    void renderDocsMath({ signal: getPageSignal() });
  }
  return cleanupDocPage;
}
