/* @halo-contract plugin=PluginCommentWidget surface=permalink contract=3.6.0 */
// @ts-check

// /shop 由主题布局整页渲染：官方组件脚本没有 PJAX 生命周期，Swup 不拦截商城地址。
/* @halo-contract plugin=dishes surface=route contract=1.0.5 */
/* @halo-contract plugin=schedule-calendar surface=route contract=3.6.0 */
const documentRoutes = [
  "/login",
  "/signup",
  "/logout",
  "/password-reset",
  "/uc",
  "/console",
  "/dishes",
  "/schedule-calendar",
  "/maintenance",
  "/shop",
];

/** @type {Partial<Record<string, readonly string[]>>} */
const localQueryKeys = {
  "/links": [
    "view",
    "scope",
    "groupName",
    "linkName",
    "itemId",
    "group",
    "link",
    "q",
    "directoryView",
    "directoryPage",
    "directoryStatus",
  ],
  "/douban": ["dataType", "genre", "page", "size", "type", "status", "view"],
  "/equipments": ["piece"],
};

/**
 * @param {string | URL} url
 * @param {string | URL} base
 * @param {Element | null} [element]
 * @returns {boolean}
 */
export function ignoreDocumentVisit(url, base, element) {
  if (element?.closest("[data-no-swup]")) return true;
  const target = new URL(url, base);
  const origin = new URL(base).origin;
  return (
    target.origin !== origin ||
    /\.(?:xml|rss|atom)$/i.test(target.pathname) ||
    documentRoutes.some((path) => target.pathname === path || target.pathname.startsWith(path + "/"))
  );
}

/**
 * @param {string} input
 * @param {string | URL} origin
 * @returns {string}
 */
export function resolveThemeUrl(input, origin) {
  const url = new URL(input, origin);
  const path = url.pathname.replace(/\/$/, "");
  const keys = /^\/equipments(?:\/page\/\d+)?$/.test(path) ? ["piece"] : localQueryKeys[path];
  if (!keys) return input;
  for (const key of keys) url.searchParams.delete(key);
  url.searchParams.sort();
  return url.pathname + url.search;
}
