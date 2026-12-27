import { loadPluginScript, rememberDocumentPluginScript } from "./plugin-assets.js";
import { skyDebug } from "./debug.js";
import { mountCommentWidgets } from "./comment-widgets.js";

const contactAsset = "/plugins/PluginContactForm/assets/static/contact-form-display.iife.js";
const contactHosts = [
  "halo-contact-form-auto-loader",
  "halo-contact-form-auto-display",
  "halo-contact-form-floating",
  "halo-contact-form-popup",
  "halo-contact-form-trigger",
  "halo-contact-form-single",
  "halo-contact-form-legacy",
  "halo-contact-form-toast",
  "halo-contact-form-toast-container",
]
  .map((tag) => `body > ${tag}`)
  .join(", ");
const restrictionHosts = [
  "content-restrict-answer-modal",
  "content-restrict-base-modal",
  "content-restrict-loading",
  "content-restrict-mp-modal",
  "content-restrict-pay-modal",
  "content-restrict-toast",
  "content-restrict-toast-container",
]
  .map((tag) => `body > ${tag}`)
  .join(", ");
const voteHosts = ["vote-user-modal", "vote-toast-container"].map((tag) => `body > ${tag}`).join(", ");
const ragHosts = [
  "rag-ui",
  "halo-rag-ui",
  "rag-widget",
  "rag-chat-widget",
  "rag-search-widget",
  "ai-rag-widget",
  "ai-assistant-widget",
  "halo-ai-assistant",
  '[id^="rag-ui"]',
  '[id^="halo-ai-assistant"]',
  "[data-rag-ui]",
]
  .map((selector) => `body > ${selector}`)
  .join(", ");
const pluginResources = [
  /^\/plugins\/PluginCommentWidget\/assets\/.*\.js$/,
  /^\/plugins\/PluginSearchWidget\/assets\/.*\.js$/,
  /^\/plugins\/restricted-reading\/assets\/static\/content-restrict-widget\.iife\.js$/,
  /^\/plugins\/ai-assistant\/assets\/static\/ai-summary\/index\.js$/,
  /^\/plugins\/ai-assistant\/assets\/static\/rag-ui\/rag-ui\.js$/,
  /^\/plugins\/(editor-hyperlink-card|vote|lottery)\/assets\/static\/.*\.js$/,
  /^\/plugins\/PluginContactForm\/assets\/static\/contact-form-display\.iife\.js$/,
  /^\/contact-form\/embed\.js$/,
];
/* @halo-contract plugin=shiki surface=code-dom,script-injection contract=1.5.2 */
/* @halo-contract plugin=PluginLightGallery surface=dom-selector,script-injection contract=1.2.1 */
/* @halo-contract plugin=PluginContactForm surface=custom:embed,custom:lifecycle contract=2.1.3 */
/* @halo-contract plugin=ai-assistant surface=custom:summary,custom:rag,custom:lifecycle contract=3.1.0 */
/* @halo-contract plugin=editor-hyperlink-card surface=script-injection contract=1.10.0 */
/* @halo-contract plugin=restricted-reading surface=custom:answer-dialog contract=1.10.0 */
/* @halo-contract plugin=plugin-ncm surface=script-injection,js-api contract=1.0.10 */
const ncmAssets = "/plugins/plugin-ncm/assets/static/";
const ncmScriptAttributes = new Map([
  [ncmAssets + "mini-player/appearance.js", ["data-ncm-appearance-source"]],
  [
    ncmAssets + "mini-player/index.js",
    [
      "data-ncm-mini-player",
      "data-ncm-resume",
      "data-ncm-autoplay-on-entry",
      "data-ncm-floating",
      "data-ncm-position-wide",
      "data-ncm-position-compact",
      "data-position",
      "data-position-compact",
      "data-show-vinyl",
      "data-auto-play",
      "data-resume",
      "data-brand-title",
    ],
  ],
]);

function ncmAttributesFor(script, pathname) {
  if (pathname !== ncmAssets + "card.js") return ncmScriptAttributes.get(pathname);
  if (
    script.getAttribute("data-music-card-api") !== "/music/v1/cards/" ||
    script.getAttribute("data-legacy-card-api") !== "/music/card/"
  )
    return;
  const attrs = ["data-music-card-api", "data-legacy-card-api"];
  const pageEnabled = script.getAttribute("data-music-page-enabled");
  if (pageEnabled === "true" || pageEnabled === "false") attrs.push("data-music-page-enabled");
  return attrs;
}

function sameOriginUrl(value) {
  try {
    const url = new URL(value, location.href);
    if (url.origin === location.origin) return url;
  } catch {
    // The upstream asset declaration may be invalid.
  }
  return null;
}

export function isNcmPlayerStylesheet(element) {
  return (
    element.localName === "link" &&
    element.getAttribute("rel") === "stylesheet" &&
    sameOriginUrl(element.getAttribute("href"))?.pathname === ncmAssets + "mini-player/theme.css"
  );
}

function extractJsonArray(source, startIndex) {
  if (source[startIndex] !== "[") return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return source.slice(startIndex, i + 1);
    }
  }
  return null;
}

function unescapeJsString(raw) {
  return raw?.replace(/\\([\\'"`])/g, "$1");
}

function readShiki(source) {
  if (!source.includes("renderCodeBlock(")) return undefined;
  const path = source.match(/from\s+(['"])([^'"]+\/shiki-code\.js(?:\?[^'"]*)?)\1/);
  if (!path) return undefined;
  const options = {};
  for (const name of ["lightTheme", "darkTheme", "variant", "fontSize"]) {
    const value = source.match(new RegExp(`(?:(['"])${name}\\1|\\b${name})\\s*:\\s*(['"])([^'"]+)\\2`));
    if (value) options[name] = value[3];
  }
  const excluded = source.match(/(?:(['"])excludedLanguages\1|\bexcludedLanguages)\s*:\s*\[([^\]]*)\]/)?.[2] || "";
  const excludedLanguages = Array.from(excluded.matchAll(/(['"])([^'"]+)\1/g), (item) => item[2].toLowerCase());
  return { path: path[2], options, excludedLanguages };
}

function readContacts(source) {
  const match = /(?:^|[;\r\n])\s*(?:(?:var|let|const)\s+|window\.)autoContactFrom\s*=\s*/.exec(source);
  if (!match) return [];
  const data = extractJsonArray(source, match.index + match[0].length);
  if (!data) return [];
  try {
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readGallery(source) {
  if (!source.includes("lightGallery(node")) return undefined;
  const rootMatch = source.match(
    /const galleries\s*=\s*document\.querySelectorAll\(\s*(?:"((?:\\.|[^"\\])+)"|'((?:\\.|[^'\\])+)'|`((?:\\.|[^`\\])+)`)\s*\)/,
  );
  const selectorMatch = source.match(
    /(?:(['"])selector\1|\bselector)\s*:\s*(?:"((?:\\.|[^"\\])+)"|'((?:\\.|[^'\\])+)'|`((?:\\.|[^`\\])+)`)/,
  );
  const root = unescapeJsString(rootMatch?.[1] ?? rootMatch?.[2] ?? rootMatch?.[3]);
  const selector = unescapeJsString(selectorMatch?.[2] ?? selectorMatch?.[3] ?? selectorMatch?.[4]);
  if (!root || !selector) return undefined;
  try {
    document.createDocumentFragment().querySelector(root);
    document.createDocumentFragment().querySelector(selector);
    return { root, selector };
  } catch {
    return undefined;
  }
}

function readOfficialModuleImports(source) {
  const imports = Array.from(source.matchAll(/(?:import\s+|import\s*\()(['"])([^'"]+)\1/g), (match) => match[2]);
  return imports.filter((path) => /^\/plugins\/ai-assistant\/assets\/static\/rag-ui\/rag-ui\.js(?:\?.*)?$/.test(path));
}

export function preparePluginPage(doc, initial) {
  let shiki;
  const galleries = [];
  const contacts = [];
  const assets = [];
  let mathAsset;
  for (const script of doc.querySelectorAll("script")) {
    if (script.hasAttribute("src")) {
      const url = sameOriginUrl(script.getAttribute("src"));
      if (!url) continue;
      const { pathname } = url;
      if (pathname === "/plugins/plugin-katex/assets/static/katex.min.js") {
        mathAsset = url.href;
        continue;
      }
      const ncmAttributes = script.parentElement === doc.head ? ncmAttributesFor(script, pathname) : undefined;
      if (ncmAttributes && script.hasAttribute(ncmAttributes[0])) {
        const attributes = Object.fromEntries(
          ncmAttributes.filter((name) => script.hasAttribute(name)).map((name) => [name, script.getAttribute(name)]),
        );
        assets.push({ url: url.href, type: script.type === "module" ? "module" : "", attributes });
        if (initial) script.setAttribute("data-theme-plugin-resource", "");
        else script.remove();
      } else if (/^\/plugins\/shiki\/assets\/static\/shiki-code\.js$/.test(pathname)) {
        assets.push({ url: url.href, type: "module" });
      } else if (pluginResources.some((match) => match.test(pathname))) {
        assets.push({ url: url.href, type: script.type === "module" ? "module" : "" });
      }
      continue;
    }
    const source = script.textContent || "";
    shiki ||= readShiki(source);
    contacts.push(...readContacts(source));
    for (const path of readOfficialModuleImports(source)) {
      const url = sameOriginUrl(path);
      if (url) assets.push({ url: url.href, type: "module", attributes: {} });
    }
    const gallery = readGallery(source);
    if (gallery) galleries.push(gallery);
  }
  if (!initial && galleries.length) {
    doc
      .querySelectorAll('link[href*="/plugins/PluginLightGallery/assets/static/css/"]')
      .forEach((style) => style.remove());
  }
  return { galleries, shiki, contacts, assets, mathAsset };
}

async function renderExtraShiki(content, options, signal) {
  const url = sameOriginUrl(options.path);
  if (!url || !/^\/plugins\/shiki\/assets\/static\/shiki-code\.js$/.test(url.pathname)) return;
  await import(/* @vite-ignore */ url.href);
  if (signal.aborted || !content.isConnected) return;
  for (const code of content.querySelectorAll("pre > code")) {
    if (code.closest("shiki-code") || !code.parentElement?.parentNode) continue;
    const lang = Array.from(code.classList).find((name) => /^(lang|language)-/.test(name));
    if (lang && options.excludedLanguages.includes(lang.replace(/^(lang|language)-/, "").toLowerCase())) continue;
    const block = document.createElement("shiki-code");
    for (const [name, value] of Object.entries(options.options)) {
      block.setAttribute(
        name.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase()),
        value,
      );
    }
    const pre = code.parentElement;
    pre.before(block);
    block.append(pre);
  }
}

async function showContactForms(contacts, signal) {
  if (!customElements.get("halo-contact-form-auto-display")) await loadPluginScript(contactAsset);
  if (signal.aborted) return;
  const positions = new Map();
  let popup = false;
  for (const config of contacts) {
    const options = config?.displayFormConfig;
    const mode = options?.displayForm;
    if (mode !== "aside_button" && mode !== "page_popup") continue;
    if (mode === "page_popup" && popup) continue;
    if (mode === "page_popup") popup = true;
    const position = options.displayPosition || "right_center";
    const offset = positions.get(position) || 0;
    positions.set(position, offset + 56);
    const element = document.createElement("halo-contact-form-auto-display");
    element.style.setProperty("--halo-contact-form-stack-offset", offset + "px");
    element.config = config;
    document.body.append(element);
  }
}

export function mountPluginPage(content, settings, signal, initial) {
  const run = (label, pending) => {
    void pending.catch((error) => {
      if (!signal.aborted) skyDebug.warn("plugin", label, error);
    });
  };
  if (initial) {
    for (const asset of settings.assets) rememberDocumentPluginScript(asset.url);
  } else {
    for (const asset of settings.assets)
      run("资源初始化失败", loadPluginScript(asset.url, asset.type, asset.attributes));
    if (settings.shiki) run("代码高亮初始化失败", renderExtraShiki(content, settings.shiki, signal));
    if (settings.contacts.length) run("联系表单初始化失败", showContactForms(settings.contacts, signal));
  }

  if (settings.galleries.length) {
    run(
      "图片灯箱初始化失败",
      import("./gallery.js").then(({ mountGalleries }) => {
        if (!signal.aborted) mountGalleries(content, settings.galleries, signal, initial);
      }),
    );
  }

  // The first document uses the plugin initializer, which requires IntersectionObserver.
  // PluginCommentWidget's native initializer ignores ?comment-page=, while its mount guard
  // (`0 === childElementCount`) prevents duplicate widgets if the theme mounts early.
  const hasCommentPage = new URLSearchParams(location.search).has("comment-page");
  const nativeComments = initial && typeof IntersectionObserver === "function" && !hasCommentPage;
  let disposeComments = nativeComments ? undefined : mountCommentWidgets(content, signal);
  const momentsList = content.dataset?.page === "moments" ? content.querySelector("#moments-list") : null;
  if (momentsList) {
    document.addEventListener(
      "sky:moments-list-refreshed",
      () => {
        disposeComments?.();
        disposeComments = mountCommentWidgets(momentsList, signal);
      },
      { signal },
    );
  }

  const syncRestrictedTheme = () => {
    const dark = document.documentElement.dataset.colorScheme === "dark";
    document.documentElement.classList?.toggle("color-scheme-dark", dark);
    document.querySelectorAll("content-restrict-widget").forEach((widget) => {
      widget.classList.toggle("color-scheme-dark", dark);
    });
    document.querySelectorAll(restrictionHosts).forEach((modal) => {
      modal.classList.toggle("color-scheme-dark", dark);
      modal.querySelectorAll("content-restrict-base-modal").forEach((inner) => {
        inner.classList.toggle("color-scheme-dark", dark);
      });
    });
  };
  const observer = new MutationObserver(syncRestrictedTheme);
  observer.observe(document.body, { childList: true });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-color-scheme"] });
  syncRestrictedTheme();

  return () => {
    disposeComments?.();
    observer.disconnect();
    document.querySelectorAll(restrictionHosts).forEach((modal) => {
      modal.close?.();
      modal.remove();
    });
    document.querySelectorAll(voteHosts).forEach((host) => {
      host.close?.();
      host.remove();
    });
    document.querySelectorAll(ragHosts).forEach((host) => {
      host.close?.();
      host.remove();
    });
    document.querySelectorAll(contactHosts).forEach((host) => host.remove());
    if ("autoContactFrom" in window) window.autoContactFrom = [];
    if ("contactFormTracking" in window) window.contactFormTracking = [];
  };
}
