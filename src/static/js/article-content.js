/* @halo-contract plugin=text-diagram surface=script-injection,color-scheme contract=1.5.2 */
/* @halo-contract plugin=shiki surface=code-dom contract=1.3.1 */
/* @halo-contract plugin=plugin-katex surface=dom-selector contract=3.0.0 */
import { skyDebug } from '../../common/js/debug.js';
import { renderContentMath } from '../../common/js/content-math.js';

/**
 * 在 SSR、Swup 采纳前或客户端水合时为富文本非首屏图片补齐原生懒加载与异步解码。
 * @param {Document | Element} [root]
 */
export function prepareContentLazyImages(root = document) {
  const containers = root.querySelectorAll('#article-content, .sky-rich-content, [data-sky-lazy-content]');
  containers.forEach(function(container) {
    const skipCount =
      container.matches('.shop-product-content__description, [data-sky-lazy-content]') ||
      container.closest('.about-squareform')
        ? 0
        : 1;
    const images = container.querySelectorAll('img');
    images.forEach(function(img, index) {
      if (index < skipCount) return;
      if (!img.hasAttribute('loading') && !img.hasAttribute('data-no-lazy')) {
        img.setAttribute('loading', 'lazy');
      }
      if (img.getAttribute('loading') === 'lazy' && !img.hasAttribute('decoding')) {
        img.setAttribute('decoding', 'async');
      }
    });
  });
}

export function mountArticleContent({ mathAsset } = {}) {
  const richContainers = Array.from(document.querySelectorAll('#article-content, .sky-rich-content'));
  const articleContent = document.getElementById('article-content');
  if (!articleContent && richContainers.length === 0) return;

  const TEXT_DIAGRAM_MERMAID_SRC = '/plugins/text-diagram/assets/static/mermaid.min.js';
  const DEFAULT_TEXT_DIAGRAM_MERMAID_SELECTOR = 'text-diagram[data-type="mermaid"]';
  let textDiagramMermaidSelector = DEFAULT_TEXT_DIAGRAM_MERMAID_SELECTOR;
  const textDiagramSources = new WeakMap();
  let articleContentGeneration = 0;
  let textDiagramRenderRequest = 0;
  let textDiagramThemeRequest = 0;
  let shikiStructureObserver = null;
  let shikiNormalizeQueued = false;
  let tableSizes;
  const scrollableTables = new Set();

  function readTextDiagramSource(node) {
    const cached = textDiagramSources.get(node);
    if (typeof cached === 'string' && cached.length > 0) return cached;
    const raw = node.dataset.content;
    if (typeof raw === 'string' && raw.length > 0) return raw;
    if (node.getAttribute('data-processed') || node.querySelector('svg')) return null;
    return node.textContent || '';
  }

  function pluginMatchedDarkTheme(content) {
    const injected = Array.from(content.querySelectorAll('script'))
      .map(function(script) { return script.textContent || ''; })
      .find(function(source) { return source.includes('mermaid.run') && source.includes('querySelector'); });
    const match = injected?.match(/document\.querySelector\s*\(\s*(['"])((?:\\.|(?!\1).)+)\1\s*\)/);
    if (!match) return false;
    try {
      return Boolean(document.querySelector(match[2].replace(/\\(['"])/g, '$1')));
    } catch {
      return false;
    }
  }

  function readTextDiagramSelector(content) {
    const injected = Array.from(content.querySelectorAll('script'))
      .map(function(script) { return script.textContent || ''; })
      .find(function(source) { return source.includes('mermaid.run') && source.includes('querySelector'); });
    const match = injected?.match(/querySelector\s*:\s*(['"])((?:\\.|(?!\1).)+)\1/);
    if (!match) return DEFAULT_TEXT_DIAGRAM_MERMAID_SELECTOR;
    try {
      const selector = match[2].replace(/\\(['"])/g, '$1');
      content.querySelector(selector);
      return selector;
    } catch {
      return DEFAULT_TEXT_DIAGRAM_MERMAID_SELECTOR;
    }
  }

  function releaseTableFocus(wrap) {
    if (!scrollableTables.delete(wrap)) return;
    wrap.removeEventListener('keydown', scrollTable);
    wrap.removeEventListener('blur', onTableBlur);
    wrap.removeAttribute('tabindex');
  }

  function onTableBlur(event) {
    if (event.target.tabIndex === -1) releaseTableFocus(event.target);
  }

  function syncTableFocus(wrap) {
    const width = wrap.clientWidth;
    // 保留正文作者指定的焦点顺序。
    if (!scrollableTables.has(wrap) && wrap.hasAttribute('tabindex')) return;
    if (!width || wrap.scrollWidth <= width) {
      // 旋转屏幕或放大窗口时，等用户移开焦点再撤掉入口。
      if (document.activeElement === wrap && scrollableTables.has(wrap)) wrap.tabIndex = -1;
      else releaseTableFocus(wrap);
      return;
    }
    if (wrap.tabIndex === 0) return;
    wrap.tabIndex = 0;
    wrap.addEventListener('keydown', scrollTable);
    wrap.addEventListener('blur', onTableBlur);
    scrollableTables.add(wrap);
  }

  function scrollTable(event) {
    if (event.target !== event.currentTarget || event.target.tabIndex !== 0 || event.defaultPrevented || event.isComposing ||
        event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.currentTarget.scrollBy({ left: event.key === 'ArrowRight' ? 40 : -40, behavior: 'instant' });
  }

  function observeTable(table) {
    if (typeof ResizeObserver !== 'function') return syncTableFocus(table.parentElement);
    if (!tableSizes) {
      // 容器缩放和表格内容变化都可能改变是否需要横向滚动。
      tableSizes = new ResizeObserver(entries => {
        const wraps = new Set(entries.map(({ target }) => target.localName === 'table' ? target.parentElement : target));
        for (const wrap of wraps) {
          if (wrap?.matches('.sky-table-wrap, .tableWrapper')) syncTableFocus(wrap);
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
    tables.forEach(function(table) {
      if (table.classList.contains('shop-product-content__specs')) return;
      const parent = table.parentElement;
      if (!parent || parent.closest('table')) return;
      if (parent.matches('.sky-table-wrap, .tableWrapper')) return observeTable(table);
      if (
        !parent.matches('#article-content, .sky-rich-content') &&
        parent.tagName === 'DIV' &&
        parent.childElementCount === 1 &&
        parent.firstElementChild === table &&
        /(?:^|;)\s*overflow(?:-x)?\s*:\s*auto\b/i.test(parent.getAttribute('style') || '')
      ) {
        parent.classList.add('sky-table-wrap');
        return observeTable(table);
      }
      if (!table.parentNode) return;
      const wrap = document.createElement('div');
      wrap.className = 'sky-table-wrap';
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

  /**
   * Shiki 1.5.2 在站内返回已含服务端 <shiki-code> 的正文时，会再次把其
   * 直属 pre 包成新的 <shiki-code>。仅保留持有真实 pre 的内层宿主，避免
   * 每次往返都新增一层 Shadow DOM 和重复渲染。
   */
  function normalizeNestedShikiBlocks() {
    const content = document.getElementById('article-content');
    if (!content) return;

    let normalizedCount = 0;
    let nestedBlocks = Array.from(content.querySelectorAll('shiki-code > shiki-code'));

    while (nestedBlocks.length > 0) {
      const previousCount = normalizedCount;
      nestedBlocks.forEach(function(inner) {
        const outer = inner.parentElement;
        if (
          outer?.tagName === 'SHIKI-CODE' &&
          outer.childElementCount === 1 &&
          outer.firstElementChild === inner
        ) {
          outer.replaceWith(inner);
          normalizedCount += 1;
        }
      });
      // 多子节点宿主不能安全解包；本轮无进展时保留原结构并停止。
      if (normalizedCount === previousCount) break;
      nestedBlocks = Array.from(content.querySelectorAll('shiki-code > shiki-code'));
    }

    if (normalizedCount > 0) {
      skyDebug.warn('shiki', '已归一化 重复代码块包装', { count: normalizedCount });
    }
  }

  function observeShikiStructure() {
    shikiStructureObserver?.disconnect();
    shikiStructureObserver = null;
    shikiNormalizeQueued = false;

    const content = document.getElementById('article-content');
    if (!content) return;

    normalizeNestedShikiBlocks();
    shikiStructureObserver = new MutationObserver(function(mutations) {
      // 正文插件会反复插入图标、文字和预览，只处理新增子树中的表格与嵌套代码块。
      const tables = new Set();
      let nested = false;
      function collect(node) {
        if (node.localName === 'table') tables.add(node);
        else if (node.localName === 'shiki-code' && node.parentElement?.localName === 'shiki-code') nested = true;
      }
      for (const mutation of mutations) {
        if (!mutation.addedNodes.length || mutation.target.closest(textDiagramMermaidSelector)) continue;
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element) || !content.contains(node)) continue;
          collect(node);
          if (node.firstElementChild) node.querySelectorAll('table, shiki-code > shiki-code').forEach(collect);
        }
      }
      if (tables.size) wrapResponsiveTables(tables);
      if (!nested || shikiNormalizeQueued) return;
      shikiNormalizeQueued = true;
      queueMicrotask(function() {
        shikiNormalizeQueued = false;
        if (content.isConnected && shikiStructureObserver) normalizeNestedShikiBlocks();
      });
    });
    shikiStructureObserver.observe(content, { childList: true, subtree: true });
  }

  /**
   * Text Diagram 的资源由插件按页面注入，但 Swup 替换正文时不会执行新页面脚本。
   * 仅在检测到尚未处理的 Mermaid 节点时加载插件资源并补跑渲染。
   */
  function isCompatibleMermaid(candidate) {
    return typeof candidate?.initialize === 'function' && typeof candidate?.run === 'function';
  }

  function loadTextDiagramMermaid() {
    if (window.__skyTextDiagramMermaidPromise) return window.__skyTextDiagramMermaidPromise;
    if (isCompatibleMermaid(window.__skyTextDiagramMermaidApi)) {
      return Promise.resolve(window.__skyTextDiagramMermaidApi);
    }
    if (isCompatibleMermaid(window.mermaid)) {
      window.__skyTextDiagramMermaidApi = window.mermaid;
      return Promise.resolve(window.__skyTextDiagramMermaidApi);
    }

    window.__skyTextDiagramMermaidPromise = new Promise(function(resolve, reject) {
      const script = document.createElement('script');
      script.src = new URL(TEXT_DIAGRAM_MERMAID_SRC, window.location.origin).href;
      script.async = true;
      script.dataset.skyTextDiagramMermaid = 'true';
      let settled = false;
      const timer = window.setTimeout(function() {
        if (settled) return;
        settled = true;
        script.remove();
        reject(new Error(`Timed out loading ${script.src}`));
      }, 10000);

      script.addEventListener('load', function() {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (isCompatibleMermaid(window.mermaid)) {
          window.__skyTextDiagramMermaidApi = window.mermaid;
          resolve(window.__skyTextDiagramMermaidApi);
          return;
        }
        script.remove();
        reject(new Error('Text Diagram Mermaid resource loaded without a runnable API'));
      }, { once: true });
      script.addEventListener('error', function() {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        script.remove();
        reject(new Error(`Unable to load ${script.src}`));
      }, { once: true });

      document.head.appendChild(script);
    }).catch(function(error) {
      window.__skyTextDiagramMermaidPromise = null;
      throw error;
    });

    return window.__skyTextDiagramMermaidPromise;
  }

  function isDarkTextDiagramTheme() {
    const html = document.documentElement;
    if (html.dataset.colorScheme === 'dark' || html.dataset.theme === 'dark' ||
        html.classList.contains('dark') || html.classList.contains('color-scheme-dark')) return true;
    if (html.dataset.colorScheme === 'auto' || html.classList.contains('color-scheme-auto')) {
      return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  }

  async function renderTextDiagrams(generation) {
    const content = document.getElementById('article-content');
    if (!content) return;

    const nodes = Array.from(
      content.querySelectorAll(`${textDiagramMermaidSelector}:not([data-sky-mermaid-pending="true"])`)
    ).filter(function(node) {
      return !node.getAttribute('data-processed');
    });
    if (nodes.length === 0) return;

    nodes.forEach(function(node) {
      if (!textDiagramSources.has(node)) {
        textDiagramSources.set(node, node.dataset.content || node.textContent || '');
      }
    });

    const request = ++textDiagramRenderRequest;
    try {
      const mermaid = await loadTextDiagramMermaid();
      const previousTask = window.__skyTextDiagramRenderQueue || Promise.resolve();
      const currentTask = previousTask.catch(function() {
        // 前一个页面的绘图失败不应阻止当前页面继续渲染。
      }).then(async function() {
        if (generation !== articleContentGeneration || request !== textDiagramRenderRequest) return;

        const connectedNodes = nodes.filter(function(node) {
          return node.isConnected && content.contains(node) && !node.getAttribute('data-processed');
        });
        if (connectedNodes.length === 0) return;

        connectedNodes.forEach(function(node) {
          node.dataset.skyMermaidPending = 'true';
        });
        try {
          mermaid.initialize({
            startOnLoad: false,
            theme: isDarkTextDiagramTheme() ? 'dark' : 'default',
          });
          await mermaid.run({ nodes: connectedNodes });
        } finally {
          connectedNodes.forEach(function(node) {
            delete node.dataset.skyMermaidPending;
          });
        }
      });
      window.__skyTextDiagramRenderQueue = currentTask;
      await currentTask;
    } catch (error) {
      skyDebug.warn('article-content', 'Text Diagram 渲染失败', error);
    }
  }

  function rerenderTextDiagramsForTheme() {
    const themeRequest = ++textDiagramThemeRequest;
    const previousTask = window.__skyTextDiagramRenderQueue || Promise.resolve();

    void previousTask.catch(function() {
      // 即使上一轮渲染失败，也要允许按新主题重试。
    }).then(function() {
      if (themeRequest !== textDiagramThemeRequest) return;

      const content = document.getElementById('article-content');
      if (!content) return;
      textDiagramMermaidSelector = readTextDiagramSelector(content);
      const nodes = Array.from(content.querySelectorAll(textDiagramMermaidSelector));
      if (nodes.length === 0) return;

      const rerenderNodes = [];
      nodes.forEach(function(node) {
        const source = readTextDiagramSource(node);
        if (source === null) return;
        textDiagramSources.set(node, source);
        node.replaceChildren(document.createTextNode(source));
        node.removeAttribute('data-processed');
        delete node.dataset.skyMermaidPending;
        rerenderNodes.push(node);
      });
      if (rerenderNodes.length === 0) return;

      const generation = ++articleContentGeneration;
      void renderTextDiagrams(generation);
    });
  }

  function observeTextDiagramTheme() {
    let colorScheme = [
      document.documentElement.getAttribute('data-color-scheme'),
      document.documentElement.getAttribute('data-theme'),
      document.documentElement.className,
    ].join('|');
    const observer = new MutationObserver(function(mutations) {
      if (!mutations.some(function(mutation) {
        return ['data-color-scheme', 'data-theme', 'class'].includes(mutation.attributeName);
      })) return;

      const nextColorScheme = [
        document.documentElement.getAttribute('data-color-scheme'),
        document.documentElement.getAttribute('data-theme'),
        document.documentElement.className,
      ].join('|');
      if (nextColorScheme === colorScheme) return;
      colorScheme = nextColorScheme;
      rerenderTextDiagramsForTheme();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-scheme', 'data-theme', 'class'],
    });
    return observer;
  }

  /**
   * 初始化所有文章内容处理
   */
  function initArticleContent() {
    const generation = ++articleContentGeneration;
    if (articleContent) textDiagramMermaidSelector = readTextDiagramSelector(articleContent);
    richContainers.forEach((container) => wrapResponsiveTables(container.querySelectorAll('table')));
    if (!articleContent) return;
    observeShikiStructure();
    setupContentLazyLoad();
    const processedDiagram = articleContent.querySelector(`${textDiagramMermaidSelector}[data-processed]`);
    if (processedDiagram && isDarkTextDiagramTheme() !== pluginMatchedDarkTheme(articleContent)) {
      void rerenderTextDiagramsForTheme();
    } else {
      void renderTextDiagrams(generation);
    }
    void renderContentMath({ content: articleContent, source: mathAsset });
  }

  const themeObserver = articleContent ? observeTextDiagramTheme() : null;
  initArticleContent();
  return () => {
    articleContentGeneration += 1;
    textDiagramRenderRequest += 1;
    textDiagramThemeRequest += 1;
    shikiStructureObserver?.disconnect();
    shikiStructureObserver = null;
    themeObserver?.disconnect();
    tableSizes?.disconnect();
    scrollableTables.forEach(releaseTableFocus);
  };
}
