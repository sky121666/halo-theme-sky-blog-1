import { loadPluginScript, rememberDocumentPluginScript } from "./plugin-assets.js";
import { skyDebug } from "./debug.js";
import { mountCommentWidgets } from "./comment-widgets.js";
import { sameOriginUrl } from "./plugins/url-utils.js";
import { SHIKI_SCRIPT_PATTERN, readShiki, renderExtraShiki } from "./plugins/shiki.js";
import { pruneLightGalleryStyles, readGallery } from "./plugins/light-gallery.js";
import {
  CONTACT_FORM_RESOURCE_PATTERNS,
  cleanupContactFormHosts,
  readContacts,
  showContactForms,
} from "./plugins/contact-form.js";
import {
  AI_ASSISTANT_RESOURCE_PATTERNS,
  cleanupAiAssistantHosts,
  readOfficialModuleImports,
} from "./plugins/ai-assistant.js";
import {
  RESTRICTED_READING_RESOURCE_PATTERN,
  mountRestrictedReadingThemeSync,
} from "./plugins/restricted-reading.js";
import { ncmAttributesFor } from "./plugins/ncm-page.js";
import { HYPERLINK_CARD_RESOURCE_PATTERN } from "./plugins/hyperlink-card.js";
import { VOTE_RESOURCE_PATTERN, cleanupVoteHosts } from "./plugins/vote-page.js";

export { isNcmPlayerStylesheet } from "./plugins/ncm-page.js";

const pluginResources = [
  /^\/plugins\/PluginCommentWidget\/assets\/.*\.js$/,
  /^\/plugins\/PluginSearchWidget\/assets\/.*\.js$/,
  RESTRICTED_READING_RESOURCE_PATTERN,
  ...AI_ASSISTANT_RESOURCE_PATTERNS,
  HYPERLINK_CARD_RESOURCE_PATTERN,
  VOTE_RESOURCE_PATTERN,
  /^\/plugins\/lottery\/assets\/static\/.*\.js$/,
  ...CONTACT_FORM_RESOURCE_PATTERNS,
];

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
      } else if (SHIKI_SCRIPT_PATTERN.test(pathname)) {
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
    pruneLightGalleryStyles(doc);
  }
  return { galleries, shiki, contacts, assets, mathAsset };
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

  const disposeRestrictedReading = mountRestrictedReadingThemeSync();

  return () => {
    disposeComments?.();
    disposeRestrictedReading();
    cleanupVoteHosts();
    cleanupAiAssistantHosts();
    cleanupContactFormHosts();
  };
}
