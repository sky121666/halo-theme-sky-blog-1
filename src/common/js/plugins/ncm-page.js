/* @halo-contract plugin=plugin-ncm surface=script-injection,js-api contract=1.0.12 */
import { sameOriginUrl } from "./url-utils.js";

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

export function ncmAttributesFor(script, pathname) {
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

export function isNcmPlayerStylesheet(element) {
  return (
    element.localName === "link" &&
    element.getAttribute("rel") === "stylesheet" &&
    sameOriginUrl(element.getAttribute("href"))?.pathname === ncmAssets + "mini-player/theme.css"
  );
}
