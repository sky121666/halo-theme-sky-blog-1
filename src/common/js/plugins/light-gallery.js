/* @halo-contract plugin=PluginLightGallery surface=dom-selector,script-injection contract=1.2.1 */

function unescapeJsString(raw) {
  return raw?.replace(/\\([\\'"`])/g, "$1");
}

export function readGallery(source) {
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

export function pruneLightGalleryStyles(doc) {
  doc
    .querySelectorAll('link[href*="/plugins/PluginLightGallery/assets/static/css/"]')
    .forEach((style) => style.remove());
}
