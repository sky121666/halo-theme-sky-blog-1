import { skyDebug } from '../../common/js/debug.js';
import { decorateExternalLinks } from '../../common/js/external-links.js';

export function mountArticleContent() {
  const richContainers = Array.from(document.querySelectorAll('#article-content, .sky-rich-content'));
  const articleContent = document.getElementById('article-content');
  if (!articleContent && richContainers.length === 0) return;

  const TEXT_DIAGRAM_MERMAID_SRC = '/plugins/text-diagram/assets/static/mermaid.min.js';
  const TEXT_DIAGRAM_MERMAID_SELECTOR = 'text-diagram[data-type="mermaid"]';
  const textDiagramSources = new WeakMap();
  let articleContentGeneration = 0;
  let textDiagramRenderRequest = 0;
  let textDiagramThemeRequest = 0;
  let shikiStructureObserver = null;
  let shikiNormalizeQueued = false;

  /**
   * 为正文表格包裹独立横向滚动容器，保持 table 自身为 display: table，
   * 兼顾窄表 100% 满宽与宽表溢出滚动。
   */
  function wrapResponsiveTables(containers) {
    containers.forEach(function(container) {
      if (!container) return;
      const tables = container.querySelectorAll('table');
      tables.forEach(function(table) {
        if (table.classList.contains('shop-product-content__specs')) return;
        const parent = table.parentElement;
        if (!parent || parent.matches('.sky-table-wrap, .tableWrapper')) return;
        if (parent.closest('table')) return;
        if (
          parent !== container &&
          !parent.matches('#article-content, .sky-rich-content') &&
          parent.tagName === 'DIV' &&
          parent.childElementCount === 1 &&
          parent.firstElementChild === table &&
          /(?:^|;)\s*overflow(?:-x)?\s*:\s*auto\b/i.test(parent.getAttribute('style') || '')
        ) {
          parent.classList.add('sky-table-wrap');
          return;
        }
        if (!table.parentNode) return;

        const wrap = document.createElement('div');
        wrap.className = 'sky-table-wrap';
        table.parentNode.insertBefore(wrap, table);
        wrap.appendChild(table);
      });
    });
  }

  /**
   * 图片懒加载设置
   * 跳过首屏前 N 张图片，后续图片添加 loading="lazy"
   */
  function setupContentLazyLoad() {
    const content = document.getElementById('article-content');
    if (!content) return;

    const images = content.querySelectorAll('img:not([loading])');
    const skipCount = 2; // 跳过前2张（首屏可能可见）

    images.forEach(function(img, index) {
      if (index >= skipCount) {
        img.setAttribute('loading', 'lazy');
      }
    });
  }

  /**
   * Admonition 鼠标跟随发光效果
   */
  function initAdmonitionGlow() {
    const admonitions = document.querySelectorAll('#article-content .admonition');

    admonitions.forEach(function(admonition) {
      if (admonition.dataset.skyAdmonitionGlow === 'true') return;
      admonition.dataset.skyAdmonitionGlow = 'true';

      admonition.addEventListener('mouseenter', function() {
        admonition.style.setProperty('--glow-opacity', '1');
      });

      admonition.addEventListener('mouseleave', function() {
        admonition.style.setProperty('--glow-opacity', '0');
      });

      admonition.addEventListener('mousemove', function(e) {
        const rect = admonition.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        admonition.style.setProperty('--glow-x', x + 'px');
        admonition.style.setProperty('--glow-y', y + 'px');
      });
    });
  }

  /**
   * Shiki 1.4.1 在 站内返回已含服务端 <shiki-code> 的正文时，会再次把其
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
      if (
        shikiNormalizeQueued ||
        !mutations.some(function(mutation) {
          return mutation.addedNodes.length > 0;
        })
      ) return;

      shikiNormalizeQueued = true;
      queueMicrotask(function() {
        shikiNormalizeQueued = false;
        if (content.isConnected) {
          normalizeNestedShikiBlocks();
          wrapResponsiveTables([content]);
        }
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

  async function renderTextDiagrams(generation) {
    const content = document.getElementById('article-content');
    if (!content) return;

    const nodes = Array.from(
      content.querySelectorAll(`${TEXT_DIAGRAM_MERMAID_SELECTOR}:not([data-sky-mermaid-pending="true"])`)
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
            theme: document.documentElement.getAttribute('data-color-scheme') === 'dark' ? 'dark' : 'default',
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
      const nodes = Array.from(content.querySelectorAll(TEXT_DIAGRAM_MERMAID_SELECTOR));
      if (nodes.length === 0) return;

      nodes.forEach(function(node) {
        const source = textDiagramSources.get(node) || node.dataset.content || node.textContent || '';
        textDiagramSources.set(node, source);
        node.replaceChildren(document.createTextNode(source));
        node.removeAttribute('data-processed');
        delete node.dataset.skyMermaidPending;
      });

      const generation = ++articleContentGeneration;
      void renderTextDiagrams(generation);
    });
  }

  function observeTextDiagramTheme() {
    let colorScheme = document.documentElement.getAttribute('data-color-scheme');
    const observer = new MutationObserver(function(mutations) {
      if (!mutations.some(function(mutation) {
        return mutation.attributeName === 'data-color-scheme';
      })) return;

      const nextColorScheme = document.documentElement.getAttribute('data-color-scheme');
      if (nextColorScheme === colorScheme) return;
      colorScheme = nextColorScheme;
      rerenderTextDiagramsForTheme();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-scheme'],
    });
    return observer;
  }

  /**
   * 初始化所有文章内容处理
   */
  function initArticleContent() {
    const generation = ++articleContentGeneration;
    wrapResponsiveTables(richContainers);
    if (!articleContent) return;
    observeShikiStructure();
    setupContentLazyLoad();
    decorateExternalLinks(articleContent, window.location);
    initAdmonitionGlow();
    void renderTextDiagrams(generation);
  }

  const themeObserver = articleContent ? observeTextDiagramTheme() : null;
  initArticleContent();
  return () => {
    articleContentGeneration += 1;
    textDiagramRenderRequest += 1;
    textDiagramThemeRequest += 1;
    shikiStructureObserver?.disconnect();
    themeObserver?.disconnect();
  };
}
