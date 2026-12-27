import { renderContentMath } from "../../common/js/content-math.js";
import { isNestedShikiNode, normalizeNestedShikiBlocks } from "../../common/js/plugins/shiki.js";
import {
  DEFAULT_TEXT_DIAGRAM_MERMAID_SELECTOR,
  mountTextDiagrams,
  prepareTextDiagramSources,
} from "../../common/js/plugins/text-diagram.js";

export { prepareTextDiagramSources };

/**
 * 在 SSR、Swup 采纳前或客户端水合时为富文本非首屏图片补齐原生懒加载与异步解码。
 * @param {Document | Element} [root]
 */
export function prepareContentLazyImages(root = document) {
  const containers = root.querySelectorAll('#article-content, .sky-rich-content, [data-sky-lazy-content]');
  containers.forEach(function (container) {
    const skipCount =
      container.matches(".shop-product-content__description, [data-sky-lazy-content]") ||
      container.closest(".about-squareform")
        ? 0
        : 1;
    const images = container.querySelectorAll("img");
    images.forEach(function (img, index) {
      if (index < skipCount) return;
      if (!img.hasAttribute("loading") && !img.hasAttribute("data-no-lazy")) {
        img.setAttribute("loading", "lazy");
      }
      if (img.getAttribute("loading") === "lazy" && !img.hasAttribute("decoding")) {
        img.setAttribute("decoding", "async");
      }
    });
  });
}

/**
 * @param {{ mathAsset?: string, initial?: boolean }} [options]
 */
export function mountArticleContent({ mathAsset, initial = false } = {}) {
  const richContainers = Array.from(document.querySelectorAll('#article-content, .sky-rich-content'));
  const articleContent = document.getElementById("article-content");
  if (!articleContent && richContainers.length === 0) return;

  let textDiagramMermaidSelector = DEFAULT_TEXT_DIAGRAM_MERMAID_SELECTOR;
  let shikiStructureObserver = null;
  let shikiNormalizeQueued = false;
  let tableSizes;
  const scrollableTables = new Set();

  function releaseTableFocus(wrap) {
    if (!scrollableTables.delete(wrap)) return;
    wrap.removeEventListener("keydown", scrollTable);
    wrap.removeEventListener("blur", onTableBlur);
    wrap.removeAttribute("tabindex");
  }

  function onTableBlur(event) {
    if (event.target.tabIndex === -1) releaseTableFocus(event.target);
  }

  function syncTableFocus(wrap) {
    const width = wrap.clientWidth;
    // 保留正文作者指定的焦点顺序。
    if (!scrollableTables.has(wrap) && wrap.hasAttribute("tabindex")) return;
    if (!width || wrap.scrollWidth <= width) {
      // 旋转屏幕或放大窗口时，等用户移开焦点再撤掉入口。
      if (document.activeElement === wrap && scrollableTables.has(wrap)) wrap.tabIndex = -1;
      else releaseTableFocus(wrap);
      return;
    }
    if (wrap.tabIndex === 0) return;
    wrap.tabIndex = 0;
    wrap.addEventListener("keydown", scrollTable);
    wrap.addEventListener("blur", onTableBlur);
    scrollableTables.add(wrap);
  }

  function scrollTable(event) {
    if (
      event.target !== event.currentTarget ||
      event.target.tabIndex !== 0 ||
      event.defaultPrevented ||
      event.isComposing ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey ||
      event.shiftKey
    )
      return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    event.currentTarget.scrollBy({ left: event.key === "ArrowRight" ? 40 : -40, behavior: "instant" });
  }

  function observeTable(table) {
    if (typeof ResizeObserver !== "function") return syncTableFocus(table.parentElement);
    if (!tableSizes) {
      // 容器缩放和表格内容变化都可能改变是否需要横向滚动。
      tableSizes = new ResizeObserver((entries) => {
        const wraps = new Set(
          entries.map(({ target }) => (target.localName === "table" ? target.parentElement : target)),
        );
        for (const wrap of wraps) {
          if (wrap?.matches(".sky-table-wrap, .tableWrapper")) syncTableFocus(wrap);
        }
      });
    }
    tableSizes.observe(table.parentElement);
    tableSizes.observe(table);
  }

  /**
   * 为正文表格包裹独立横向滚动容器，保持 table 自身为 display: table，
   * 兼顾窄表 100% 满宽与宽表溢出滚动。
   */
  function wrapResponsiveTables(tables) {
    tables.forEach(function (table) {
      if (table.classList.contains("shop-product-content__specs")) return;
      const parent = table.parentElement;
      if (!parent || parent.closest("table")) return;
      if (parent.matches(".sky-table-wrap, .tableWrapper")) return observeTable(table);
      if (
        !parent.matches("#article-content, .sky-rich-content") &&
        parent.tagName === "DIV" &&
        parent.childElementCount === 1 &&
        parent.firstElementChild === table &&
        /(?:^|;)\s*overflow(?:-x)?\s*:\s*auto\b/i.test(parent.getAttribute("style") || "")
      ) {
        parent.classList.add("sky-table-wrap");
        return observeTable(table);
      }
      if (!table.parentNode) return;
      const wrap = document.createElement("div");
      wrap.className = "sky-table-wrap";
      table.parentNode.insertBefore(wrap, table);
      wrap.appendChild(table);
      observeTable(table);
    });
  }

  /**
   * 图片懒加载设置
   * 与 SSR 片段保持一致：保留首屏图片，后续图片补齐 loading="lazy" 与 decoding="async"
   */
  function setupContentLazyLoad() {
    prepareContentLazyImages(document);
  }

  function observeShikiStructure() {
    shikiStructureObserver?.disconnect();
    shikiStructureObserver = null;
    shikiNormalizeQueued = false;

    const content = document.getElementById("article-content");
    if (!content) return;

    normalizeNestedShikiBlocks(content);
    shikiStructureObserver = new MutationObserver(function (mutations) {
      // 正文插件会反复插入图标、文字和预览，只处理新增子树中的表格与嵌套代码块。
      const tables = new Set();
      let nested = false;
      function collect(node) {
        if (node.localName === "table") tables.add(node);
        else if (isNestedShikiNode(node)) nested = true;
      }
      for (const mutation of mutations) {
        if (!mutation.addedNodes.length || mutation.target.closest(textDiagramMermaidSelector)) continue;
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element) || !content.contains(node)) continue;
          collect(node);
          if (node.firstElementChild) node.querySelectorAll("table, shiki-code > shiki-code").forEach(collect);
        }
      }
      if (tables.size) wrapResponsiveTables(tables);
      if (!nested || shikiNormalizeQueued) return;
      shikiNormalizeQueued = true;
      queueMicrotask(function () {
        shikiNormalizeQueued = false;
        if (content.isConnected && shikiStructureObserver) normalizeNestedShikiBlocks(content);
      });
    });
    shikiStructureObserver.observe(content, { childList: true, subtree: true });
  }

  richContainers.forEach((container) => wrapResponsiveTables(container.querySelectorAll("table")));
  const textDiagram = articleContent ? mountTextDiagrams(articleContent, { initial }) : null;
  if (textDiagram) {
    textDiagramMermaidSelector = textDiagram.selector;
    observeShikiStructure();
    setupContentLazyLoad();
    void renderContentMath({ content: articleContent, source: mathAsset });
  }

  return () => {
    textDiagram?.dispose();
    shikiStructureObserver?.disconnect();
    shikiStructureObserver = null;
    tableSizes?.disconnect();
    scrollableTables.forEach(releaseTableFocus);
  };
}
