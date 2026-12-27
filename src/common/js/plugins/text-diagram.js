/* @halo-contract plugin=text-diagram surface=script-injection,color-scheme contract=1.6.0 */
import { skyDebug } from "../debug.js";

const TEXT_DIAGRAM_MERMAID_SRC = "/plugins/text-diagram/assets/static/mermaid.min.js";
export const DEFAULT_TEXT_DIAGRAM_MERMAID_SELECTOR = 'text-diagram[data-type="mermaid"]';
const textDiagramSources = new WeakMap();

function findInjectedTextDiagramScript(content) {
  if (!content) return "";
  return (
    Array.from(content.querySelectorAll("script"))
      .map(function (script) {
        return script.textContent || "";
      })
      .find(function (source) {
        return source.includes("mermaid.run") && source.includes("querySelector");
      }) || ""
  );
}

function pluginMatchedDarkTheme(content) {
  const injected = findInjectedTextDiagramScript(content);
  if (!injected) return false;
  if (injected.includes("dataset.theme")) {
    const dataTheme = document.documentElement?.dataset?.theme;
    if (dataTheme === "dark") return true;
    if (dataTheme === "light") return false;
  }
  const match = injected.match(/document\.querySelector\s*\(\s*(['"])((?:\\.|(?!\1).)+)\1\s*\)/);
  if (!match) return false;
  try {
    return Boolean(document.querySelector(match[2].replace(/\\(['"])/g, '$1')));
  } catch {
    return false;
  }
}

function readTextDiagramSelector(content) {
  const injected = findInjectedTextDiagramScript(content);
  const match = injected.match(/querySelector\s*:\s*(['"])((?:\\.|(?!\1).)+)\1/);
  if (!match) return DEFAULT_TEXT_DIAGRAM_MERMAID_SELECTOR;
  try {
    const selector = match[2].replace(/\\(['"])/g, '$1');
    content.querySelector(selector);
    return selector;
  } catch {
    return DEFAULT_TEXT_DIAGRAM_MERMAID_SELECTOR;
  }
}

/**
 * 在插件 DOMContentLoaded 渲染前缓存未处理节点的原始 Mermaid 源码，
 * 以便无 data-content 的节点在明暗切换时仍可安全还原重绘。
 * @param {Document | Element} [root]
 */
export function prepareTextDiagramSources(root = document) {
  const content = root?.id === "article-content" ? root : root?.querySelector?.("#article-content");
  if (!content) return;
  const selector = readTextDiagramSelector(content);
  content.querySelectorAll(selector).forEach(function (node) {
    if (textDiagramSources.has(node)) return;
    if (node.getAttribute("data-processed") || node.querySelector("svg")) return;
    const raw = node.dataset.content || node.textContent || "";
    if (raw.length > 0) textDiagramSources.set(node, raw);
  });
}

function readTextDiagramSource(node) {
  const cached = textDiagramSources.get(node);
  if (typeof cached === "string" && cached.length > 0) return cached;
  const raw = node.dataset.content;
  if (typeof raw === "string" && raw.length > 0) return raw;
  if (node.getAttribute('data-processed') || node.querySelector('svg')) return null;
  return node.textContent || "";
}

function isCompatibleMermaid(candidate) {
  return typeof candidate?.initialize === "function" && typeof candidate?.run === "function";
}

function resolveTextDiagramMermaidSrc(content) {
  const candidates = [
    ...(content ? content.querySelectorAll("script[src]") : []),
    ...document.querySelectorAll("script[src]"),
  ];
  for (const script of candidates) {
    const src = script.getAttribute("src");
    if (!src) continue;
    try {
      const url = new URL(src, window.location.origin);
      if (url.origin === window.location.origin && url.pathname === TEXT_DIAGRAM_MERMAID_SRC) {
        return url.href;
      }
    } catch {
      // 忽略无效 script src，回退至默认插件路径。
    }
  }
  // 上游 text-diagram 1.6.0 的静态资源 URL 仍未附带 ?version= 强缓存刷新参数。
  return new URL(TEXT_DIAGRAM_MERMAID_SRC, window.location.origin).href;
}

function enqueueTextDiagramTask(task) {
  const previousTask = window.__skyTextDiagramRenderQueue || Promise.resolve();
  const currentTask = previousTask
    .catch(function () {
      // 前一个页面的绘图失败不应阻止当前页面继续渲染。
    })
    .then(task);
  window.__skyTextDiagramRenderQueue = currentTask;
  return currentTask;
}

function loadTextDiagramMermaid(content) {
  if (window.__skyTextDiagramMermaidPromise) return window.__skyTextDiagramMermaidPromise;
  if (isCompatibleMermaid(window.__skyTextDiagramMermaidApi)) {
    return Promise.resolve(window.__skyTextDiagramMermaidApi);
  }
  if (isCompatibleMermaid(window.mermaid)) {
    window.__skyTextDiagramMermaidApi = window.mermaid;
    return Promise.resolve(window.__skyTextDiagramMermaidApi);
  }

  const mermaidSrc = resolveTextDiagramMermaidSrc(content);
  window.__skyTextDiagramMermaidPromise = new Promise(function (resolve, reject) {
    const script = document.createElement("script");
    script.src = mermaidSrc;
    script.async = true;
    script.dataset.skyTextDiagramMermaid = "true";
    let settled = false;
    const timer = window.setTimeout(function () {
      if (settled) return;
      settled = true;
      script.remove();
      reject(new Error(`Timed out loading ${script.src}`));
    }, 10000);

    script.addEventListener(
      "load",
      function () {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        if (isCompatibleMermaid(window.mermaid)) {
          window.__skyTextDiagramMermaidApi = window.mermaid;
          resolve(window.__skyTextDiagramMermaidApi);
          return;
        }
        script.remove();
        reject(new Error("Text Diagram Mermaid resource loaded without a runnable API"));
      },
      { once: true },
    );
    script.addEventListener(
      "error",
      function () {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        script.remove();
        reject(new Error(`Unable to load ${script.src}`));
      },
      { once: true },
    );

    document.head.appendChild(script);
  }).catch(function (error) {
    window.__skyTextDiagramMermaidPromise = null;
    throw error;
  });

  return window.__skyTextDiagramMermaidPromise;
}

function isDarkTextDiagramTheme() {
  const html = document.documentElement;
  if (html.dataset.colorScheme === "light") return false;
  if (
    html.dataset.colorScheme === "dark" ||
    html.dataset.theme === "dark" ||
    html.classList.contains("dark") ||
    html.classList.contains("color-scheme-dark")
  )
    return true;
  if (html.dataset.colorScheme === "auto" || html.classList.contains("color-scheme-auto")) {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  return false;
}

async function executeMermaidRun(mermaid, content, nodes) {
  const connectedNodes = nodes.filter(function (node) {
    return node.isConnected && content.contains(node) && !node.getAttribute("data-processed");
  });
  if (connectedNodes.length === 0) return;

  connectedNodes.forEach(function (node) {
    node.dataset.skyMermaidPending = "true";
  });
  try {
    mermaid.initialize({
      startOnLoad: false,
      theme: isDarkTextDiagramTheme() ? "dark" : "default",
    });
    await mermaid.run({ nodes: connectedNodes });
  } finally {
    connectedNodes.forEach(function (node) {
      delete node.dataset.skyMermaidPending;
    });
  }
}

function readTextDiagramThemeKey() {
  const html = document.documentElement;
  return [
    html.getAttribute("data-color-scheme") || "",
    html.getAttribute("data-theme") || "",
    html.classList.contains("dark") ? "1" : "0",
    html.classList.contains("color-scheme-dark") ? "1" : "0",
    html.classList.contains("color-scheme-auto") ? "1" : "0",
  ].join("|");
}

/**
 * Text Diagram 的资源由插件按页面注入，但 Swup 替换正文时不会执行新页面脚本。
 * 仅在检测到尚未处理的 Mermaid 节点时加载插件资源并补跑渲染。
 * @param {HTMLElement} articleContent
 * @param {{ initial?: boolean }} [options]
 */
export function mountTextDiagrams(articleContent, { initial = false } = {}) {
  let textDiagramMermaidSelector = readTextDiagramSelector(articleContent);
  let articleContentGeneration = 0;
  let textDiagramRenderRequest = 0;
  let textDiagramThemeRequest = 0;
  let disposed = false;
  let initialDomReadyHandler = null;
  let pluginWaitObserver = null;
  let pluginWaitTimer = null;

  function cancelPluginWait() {
    if (initialDomReadyHandler) {
      document.removeEventListener("DOMContentLoaded", initialDomReadyHandler);
      initialDomReadyHandler = null;
    }
    pluginWaitObserver?.disconnect();
    pluginWaitObserver = null;
    if (pluginWaitTimer !== null) {
      window.clearTimeout(pluginWaitTimer);
      pluginWaitTimer = null;
    }
  }

  async function renderTextDiagrams(generation) {
    const content = document.getElementById("article-content");
    if (!content) return;

    const nodes = Array.from(
      content.querySelectorAll(`${textDiagramMermaidSelector}:not([data-sky-mermaid-pending="true"])`),
    ).filter(function (node) {
      return !node.getAttribute("data-processed");
    });
    if (nodes.length === 0) return;

    nodes.forEach(function (node) {
      if (!textDiagramSources.has(node)) {
        textDiagramSources.set(node, node.dataset.content || node.textContent || "");
      }
    });

    const request = ++textDiagramRenderRequest;
    try {
      await enqueueTextDiagramTask(async function () {
        if (generation !== articleContentGeneration || request !== textDiagramRenderRequest) return;
        const mermaid = await loadTextDiagramMermaid(content);
        if (generation !== articleContentGeneration || request !== textDiagramRenderRequest) return;
        await executeMermaidRun(mermaid, content, nodes);
      });
    } catch (error) {
      skyDebug.warn("article-content", "Text Diagram 渲染失败", error);
    }
  }

  function rerenderTextDiagramsForTheme() {
    cancelPluginWait();
    const themeRequest = ++textDiagramThemeRequest;
    const generation = ++articleContentGeneration;

    void enqueueTextDiagramTask(async function () {
      if (themeRequest !== textDiagramThemeRequest || generation !== articleContentGeneration) return;

      const content = document.getElementById("article-content");
      if (!content) return;
      textDiagramMermaidSelector = readTextDiagramSelector(content);
      const nodes = Array.from(content.querySelectorAll(textDiagramMermaidSelector));
      if (nodes.length === 0) return;

      const pending = nodes
        .map(function (node) {
          return { node, source: readTextDiagramSource(node) };
        })
        .filter(function (entry) {
          return entry.source !== null;
        });
      if (pending.length === 0) return;

      const request = ++textDiagramRenderRequest;
      // 先确认脚本就绪且请求仍有效，避免加载失败或切页取消时清空已有 SVG。
      const mermaid = await loadTextDiagramMermaid(content);
      if (
        generation !== articleContentGeneration ||
        request !== textDiagramRenderRequest ||
        themeRequest !== textDiagramThemeRequest
      )
        return;

      const rerenderNodes = [];
      pending.forEach(function ({ node, source }) {
        if (!node.isConnected || !content.contains(node)) return;
        textDiagramSources.set(node, source);
        node.replaceChildren(document.createTextNode(source));
        node.removeAttribute('data-processed');
        delete node.dataset.skyMermaidPending;
        rerenderNodes.push(node);
      });
      if (rerenderNodes.length === 0) return;

      await executeMermaidRun(mermaid, content, rerenderNodes);
    }).catch(function (error) {
      skyDebug.warn("article-content", "Text Diagram 渲染失败", error);
    });
  }

  function runAfterPluginInitialRender(content, generation) {
    const settleInitialRender = function () {
      if (disposed || generation !== articleContentGeneration) return;
      const nodes = Array.from(content.querySelectorAll(textDiagramMermaidSelector));
      if (nodes.length === 0) return;
      const processedDiagram = content.querySelector(`${textDiagramMermaidSelector}[data-processed]`);
      if (isDarkTextDiagramTheme() === pluginMatchedDarkTheme(content)) {
        if (isCompatibleMermaid(window.mermaid) || processedDiagram) return;
        void renderTextDiagrams(generation);
        return;
      }
      const allRendered = nodes.every(function (node) {
        return Boolean(node.querySelector("svg"));
      });
      if (allRendered || !isCompatibleMermaid(window.mermaid)) {
        rerenderTextDiagramsForTheme();
        return;
      }
      // 等待插件首屏渲染产出 SVG 后再串行重绘，避免晚到的渲染覆盖主题配色。
      const finishWait = function () {
        cancelPluginWait();
        if (!disposed && generation === articleContentGeneration) rerenderTextDiagramsForTheme();
      };
      pluginWaitObserver = new MutationObserver(function () {
        if (
          nodes.every(function (node) {
            return !node.isConnected || Boolean(node.querySelector("svg"));
          })
        ) {
          finishWait();
        }
      });
      pluginWaitObserver.observe(content, { childList: true, subtree: true });
      pluginWaitTimer = window.setTimeout(finishWait, 1500);
    };

    if (document.readyState === "loading") {
      initialDomReadyHandler = function () {
        initialDomReadyHandler = null;
        queueMicrotask(settleInitialRender);
      };
      document.addEventListener("DOMContentLoaded", initialDomReadyHandler, { once: true });
    } else {
      queueMicrotask(settleInitialRender);
    }
  }

  function observeTextDiagramTheme() {
    let colorScheme = readTextDiagramThemeKey();
    const observer = new MutationObserver(function (mutations) {
      if (
        !mutations.some(function (mutation) {
          return ["data-color-scheme", "data-theme", "class"].includes(mutation.attributeName);
        })
      )
        return;

      const nextColorScheme = readTextDiagramThemeKey();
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

  const themeObserver = observeTextDiagramTheme();
  const generation = ++articleContentGeneration;
  prepareTextDiagramSources(articleContent);
  if (initial && findInjectedTextDiagramScript(articleContent)) {
    runAfterPluginInitialRender(articleContent, generation);
  } else {
    const processedDiagram = articleContent.querySelector(`${textDiagramMermaidSelector}[data-processed]`);
    if (processedDiagram && isDarkTextDiagramTheme() !== pluginMatchedDarkTheme(articleContent)) {
      void rerenderTextDiagramsForTheme();
    } else {
      void renderTextDiagrams(generation);
    }
  }

  return {
    selector: textDiagramMermaidSelector,
    dispose() {
      disposed = true;
      cancelPluginWait();
      articleContentGeneration += 1;
      textDiagramRenderRequest += 1;
      textDiagramThemeRequest += 1;
      themeObserver.disconnect();
    },
  };
}
