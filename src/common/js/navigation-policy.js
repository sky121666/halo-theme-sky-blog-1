// /shop 由主题布局整页渲染：官方组件脚本没有 PJAX 生命周期，Swup 不拦截商城地址。
const documentRoutes = ["/login", "/signup", "/logout", "/password-reset", "/uc", "/console",
  "/dishes", "/schedule-calendar", "/maintenance", "/shop"];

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

export function resolveThemeUrl(input, origin) {
  const url = new URL(input, origin);
  const path = url.pathname.replace(/\/$/, "");
  const keys = /^\/equipments(?:\/page\/\d+)?$/.test(path) ? ["piece"] : localQueryKeys[path];
  if (!keys) return input;
  for (const key of keys) url.searchParams.delete(key);
  url.searchParams.sort();
  return url.pathname + url.search;
}
