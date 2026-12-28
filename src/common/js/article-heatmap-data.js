import { fetchWithTimeout } from "./http.js";

const POSTS_API = "/apis/api.content.halo.run/v1alpha1/posts";
const PAGE_SIZE = 100;
const REUSE_MS = 30_000;
const HEATMAP_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const HEATMAP_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
let recent;

export function cssColorToHex(colorStr, defaultHex = "6366f1", onError) {
  if (!colorStr) return defaultHex;
  const rgbMatch = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (rgbMatch) {
    return [rgbMatch[1], rgbMatch[2], rgbMatch[3]]
      .map((value) => parseInt(value, 10).toString(16).padStart(2, "0"))
      .join("");
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d");
    if (!ctx) return defaultHex;
    ctx.fillStyle = colorStr;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("");
  } catch (error) {
    onError?.(error);
    return defaultHex;
  }
}

export function renderArticleHeatmapSvg({
  geometry,
  countFor,
  fillFor,
  svgAttrs = "",
  cellClass = () => "article-heatmap-cell",
  cellAttrs = () => "",
  now = new Date(),
}) {
  const { weeks = 53, days = 7, labelWidth, monthLabelHeight, cellSize, cellGap, width, height } = geometry;
  const { start, end } = annualWindow(now);
  const startDate = new Date(start);
  startDate.setDate(startDate.getDate() - startDate.getDay());

  const monthLabels = [];
  let lastMonth = -1;
  for (let w = 0; w < weeks; w++) {
    const date = new Date(startDate);
    date.setDate(date.getDate() + w * 7);
    const month = date.getMonth();
    if (month !== lastMonth) {
      const x = labelWidth + w * (cellSize + cellGap);
      monthLabels.push(`<text x="${x}" y="10" class="heatmap-month-label">${HEATMAP_MONTHS[month]}</text>`);
      lastMonth = month;
    }
  }

  const weekLabels = [1, 3, 5].map((day) => {
    const y = monthLabelHeight + day * (cellSize + cellGap) + cellSize * 0.75;
    return `<text x="0" y="${y}" class="heatmap-label">${HEATMAP_WEEKDAYS[day]}</text>`;
  });

  const cells = [];
  for (let i = 0; i < weeks * days; i++) {
    const date = new Date(startDate);
    date.setDate(date.getDate() + i);
    if (date < start || date >= end) continue;

    const dateStr = localDateKey(date);
    const count = countFor(dateStr) || 0;
    const week = Math.floor(i / days);
    const day = i % days;
    const x = labelWidth + week * (cellSize + cellGap);
    const y = monthLabelHeight + day * (cellSize + cellGap);
    const extra = cellAttrs({ dateStr, count, index: i });
    const attrs = extra ? ` ${extra}` : "";

    cells.push(
      `<rect x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2" ry="2" fill="${fillFor(count)}" class="${cellClass({ dateStr, count, index: i })}"${attrs} data-date="${dateStr}" data-count="${count}"></rect>`,
    );
  }

  const svgAttrStr = svgAttrs ? ` ${svgAttrs}` : "";
  return `<svg class="article-heatmap-svg"${svgAttrStr} viewBox="0 0 ${width} ${height}"><g>${monthLabels.join("")}</g><g>${weekLabels.join("")}</g><g>${cells.join("")}</g></svg>`;
}

export function localDateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function annualWindow(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 364);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { start, end, startKey: localDateKey(start) };
}

// Halo groups archives in the site's timezone, which can differ from the reader's.
function archiveDateKey(item, publishedAt) {
  const labels = item.metadata?.labels;
  const key = ["year", "month", "day"].map((part) => labels?.[`content.halo.run/archive-${part}`]).join("-");
  if (/^\d{4}-\d{2}-\d{2}$/.test(key)) {
    const date = new Date(`${key}T00:00:00Z`);
    if (Number.isFinite(date.getTime()) && date.toISOString().startsWith(key)) return key;
  }
  return localDateKey(publishedAt);
}

/** Fetch every public listed post in the visitor's last 365 calendar days. */
export async function fetchAnnualPublicPosts({ signal, fetchImpl = fetch, now = new Date() } = {}) {
  if (signal?.aborted) throw signal.reason;
  const { start, end } = annualWindow(now);
  // 首页和关于页通过 Swup 共用这份公开数据。只保留最近一个自然日窗口。
  if (
    !recent ||
    recent.start !== start.getTime() ||
    recent.fetchImpl !== fetchImpl ||
    (recent.expires && Date.now() >= recent.expires)
  ) {
    const controller = new AbortController();
    const entry = { start: start.getTime(), fetchImpl, controller, readers: 0, expires: 0 };
    recent = entry;
    entry.result = readPages(start, end, fetchImpl, controller.signal).then(
      (posts) => {
        entry.expires = Date.now() + REUSE_MS;
        return posts;
      },
      (error) => {
        if (recent === entry) recent = undefined;
        throw error;
      },
    );
  }

  // 取消一个组件不应影响其他读者。最后一个读者退出时终止剩余分页。
  const entry = recent;
  if (entry.expires) return entry.result;
  entry.readers++;
  if (!signal) return entry.result;
  return new Promise((resolve, reject) => {
    const abort = () => {
      reject(signal.reason);
      if (--entry.readers || entry.expires) return;
      if (recent === entry) recent = undefined;
      entry.controller.abort();
    };
    signal.addEventListener("abort", abort, { once: true });
    entry.result.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

async function readPages(start, end, fetchImpl, signal) {
  const posts = [];
  const startKey = localDateKey(start);
  const endKey = localDateKey(end);
  const seenNames = new Set();
  const seenRawNames = new Set();
  const MAX_PAGES = 100;
  let page = 1;

  while (page <= MAX_PAGES) {
    const query = new URLSearchParams({ page: String(page), size: String(PAGE_SIZE), sort: "spec.publishTime,desc" });
    const response = await fetchWithTimeout(
      `${POSTS_API}?${query}`,
      {
        signal,
        credentials: "omit",
        headers: { Accept: "application/json" },
      },
      12000,
      fetchImpl,
    );
    if (!response.ok) throw new Error(`文章列表请求失败：HTTP ${response.status}`);

    const result = await response.json();
    if (!Array.isArray(result?.items) || typeof result.hasNext !== "boolean") {
      throw new Error("文章列表响应格式不正确");
    }

    let reachedEarlierPosts = false;
    const beforeRawCount = seenRawNames.size;
    for (const item of result.items) {
      const rawName = item?.metadata?.name;
      if (rawName) seenRawNames.add(rawName);
      const publishedAt = new Date(item?.spec?.publishTime);
      if (Number.isNaN(publishedAt.getTime())) continue;
      const dateKey = archiveDateKey(item, publishedAt);
      if (dateKey < startKey) {
        reachedEarlierPosts = true;
        break;
      }
      if (
        dateKey >= endKey ||
        item.spec.visible !== "PUBLIC" ||
        item.spec.publish !== true ||
        item.spec.deleted === true ||
        item.status?.hideFromList === true
      )
        continue;
      if (!rawName || seenNames.has(rawName)) continue;
      seenNames.add(rawName);
      posts.push({
        name: rawName,
        title: String(item.spec.title || ""),
        slug: String(item.spec.slug || ""),
        date: item.spec.publishTime,
        dateKey,
      });
    }

    if (reachedEarlierPosts || !result.hasNext) return posts;
    if (
      result.items.length === 0 ||
      (seenRawNames.size === beforeRawCount && page > 1) ||
      (Number.isInteger(result.totalPages) && page >= result.totalPages) ||
      page >= MAX_PAGES
    ) {
      throw new Error("文章列表分页状态不一致");
    }
    page += 1;
  }
  return posts;
}
