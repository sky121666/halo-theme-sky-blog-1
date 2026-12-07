const filterKeys = ["keyword", "categoryId", "sort", "minPrice", "maxPrice"];
const documentedSorts = new Set(["id,desc", "minPrice,asc", "minPrice,desc", "title,asc"]);

export function readCatalogQuery(url) {
  const params = url.searchParams;
  const page = params.get("page") ?? "";
  const number = Number(page);
  const sort = params.get("sort")?.trim();
  return {
    keyword: params.get("keyword") ?? "",
    categoryId: params.get("categoryId") ?? "",
    sort: documentedSorts.has(sort) ? sort : "",
    minPrice: params.get("minPrice") ?? "",
    maxPrice: params.get("maxPrice") ?? "",
    page: /^\d+$/.test(page) && Number.isSafeInteger(number) && number > 0 ? number : 1,
  };
}

export function buildCatalogUrl(base, filter) {
  const url = new URL(base);
  // Rebuild these keys in a stable order and retain the server's page size.
  for (const key of [...filterKeys, "page"]) url.searchParams.delete(key);
  for (const key of filterKeys) {
    const value = filter[key]?.trim();
    if (value && (key !== "sort" || documentedSorts.has(value))) url.searchParams.set(key, value);
  }
  if (filter.page > 1) url.searchParams.set("page", String(filter.page));
  url.hash = "";
  return url;
}

function normalizePrice(raw) {
  const value = raw.trim();
  if (!value) return "";
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value) || !Number.isFinite(Number(value))) return null;
  const [whole, fraction = ""] = value.split(".");
  const cents = fraction.replace(/0+$/, "");
  return (whole.replace(/^0+(?=\d)/, "") || "0") + (cents ? "." + cents : "");
}

export function validateShopPrice({ minPrice, maxPrice }) {
  const min = normalizePrice(minPrice);
  const max = normalizePrice(maxPrice);
  if (min === null) return { ok: false, field: "minPrice", reason: "format" };
  if (max === null) return { ok: false, field: "maxPrice", reason: "format" };
  if (max !== "" && Number(min) > Number(max)) return { ok: false, field: "maxPrice", reason: "range" };
  return { ok: true, minPrice: min, maxPrice: max };
}
