import { LINK_DETAIL_API, LINK_FEED_DISCOVERY_API } from "./constants.js";
import {
  httpError,
  normalizeHttpUrl,
  resolveMetadataUrl,
  responseMessage,
  safeJsonResponse,
  sanitizePlainText,
  stringValue,
} from "./format.js";

function metadataValue(documentNode, selectors) {
  for (const selector of selectors) {
    const node = documentNode.querySelector(selector);
    const raw = node?.getAttribute?.("content") || node?.getAttribute?.("href") || node?.textContent || "";
    const value = sanitizePlainText(raw);
    if (value) return value;
  }
  return "";
}

function metadataSubscriptions(documentNode, baseUrl) {
  const feeds = documentNode.querySelectorAll(
    'link[rel~="alternate"][type="application/rss+xml"], link[rel~="alternate"][type="application/atom+xml"]',
  );
  const addresses = Array.from(feeds, (feed) => resolveMetadataUrl(feed.getAttribute("href"), baseUrl)).filter(Boolean);
  return [...new Set(addresses)].join("\n");
}

function parseSiteMetadata(html, baseUrl) {
  if (typeof DOMParser === "undefined") throw new Error("当前浏览器不支持网页元数据解析");
  const documentNode = new DOMParser().parseFromString(String(html || ""), "text/html");
  const generator = metadataValue(documentNode, ['meta[name="generator"]']);
  const normalizedGenerator = generator.toLowerCase();
  const platforms = ["Halo", "WordPress", "Typecho", "Hexo", "Hugo", "Ghost"];
  const platform = platforms.find((name) => normalizedGenerator.includes(name.toLowerCase())) || generator.slice(0, 80);
  return {
    title: metadataValue(documentNode, ['meta[property="og:title"]', 'meta[name="twitter:title"]', "title"]).slice(
      0,
      120,
    ),
    description: metadataValue(documentNode, [
      'meta[property="og:description"]',
      'meta[name="description"]',
      'meta[name="twitter:description"]',
    ]).slice(0, 500),
    logo: resolveMetadataUrl(
      metadataValue(documentNode, [
        'meta[property="og:image"]',
        'meta[name="twitter:image"]',
        'link[rel~="apple-touch-icon"]',
        'link[rel~="icon"]',
      ]),
      baseUrl,
    ),
    rssUrl: metadataSubscriptions(documentNode, baseUrl),
    platform,
  };
}

export function hasSiteMetadata(metadata) {
  return Boolean(metadata?.title || metadata?.description || metadata?.logo);
}

export async function fetchPublicSiteMetadata(url, signal) {
  const target = new URL(url);
  if (globalThis.location?.protocol === "https:" && target.protocol === "http:") {
    const error = new Error("mixed-content");
    error.code = "mixed-content";
    throw error;
  }
  const response = await fetch(url, {
    method: "GET",
    mode: "cors",
    credentials: "omit",
    cache: "no-store",
    redirect: "follow",
    referrerPolicy: "no-referrer",
    headers: { Accept: "text/html,application/xhtml+xml" },
    signal,
  });
  if (!response.ok || response.type === "opaque" || response.status === 0) {
    const error = httpError(response);
    error.code = "request-failed";
    throw error;
  }
  const type = String(response.headers.get("content-type") || "").toLowerCase();
  if (type && !type.includes("text/html") && !type.includes("application/xhtml+xml")) {
    const error = new Error("目标地址没有返回 HTML");
    error.code = "not-html";
    throw error;
  }
  const declaredLength = Number(response.headers.get("content-length") || 0);
  if (declaredLength > 1_500_000) {
    const error = new Error("目标网页内容过大");
    error.code = "too-large";
    throw error;
  }
  const html = await response.text();
  if (new Blob([html]).size > 1_500_000) {
    const error = new Error("目标网页内容过大");
    error.code = "too-large";
    throw error;
  }
  const metadata = parseSiteMetadata(html, normalizeHttpUrl(response.url) || url);
  if (!hasSiteMetadata(metadata) && !metadata.rssUrl) {
    const error = new Error("没有找到可识别的站点信息");
    error.code = "empty";
    throw error;
  }
  return metadata;
}

export async function fetchOfficialSiteMetadata(url, signal) {
  const detailUrl = new URL(LINK_DETAIL_API, window.location.origin);
  detailUrl.searchParams.set("url", url);
  const discoveryUrl = new URL(LINK_FEED_DISCOVERY_API, window.location.origin);
  discoveryUrl.searchParams.set("url", url);
  const request = async (requestUrl) => {
    const response = await fetch(requestUrl, {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal,
    });
    if (!response.ok) throw httpError(response, await responseMessage(response));
    if (!safeJsonResponse(response)) throw httpError(response, "官方识别接口没有返回 JSON");
    return response.json();
  };
  const [detailResult, discoveryResult] = await Promise.allSettled([request(detailUrl), request(discoveryUrl)]);
  const detail = detailResult.status === "fulfilled" ? detailResult.value || {} : {};
  const feeds =
    discoveryResult.status === "fulfilled" && Array.isArray(discoveryResult.value?.feedUrls)
      ? discoveryResult.value.feedUrls.map(normalizeHttpUrl).filter(Boolean)
      : [];
  return {
    title: sanitizePlainText(detail.title, 120),
    description: sanitizePlainText(detail.description, 500),
    logo: normalizeHttpUrl(detail.icon) || normalizeHttpUrl(detail.image),
    rssUrl: [...new Set(feeds)].join("\n"),
    detailError: detailResult.status === "rejected" ? detailResult.reason : null,
    discoveryError: discoveryResult.status === "rejected" ? discoveryResult.reason : null,
  };
}

export function formatMetadataFailure(error) {
  if (error?.code === "mixed-content") return "HTTPS 页面不能读取 HTTP 站点";
  if (error?.code === "not-html") return "目标地址没有返回可识别的网页";
  if (error?.code === "too-large") return "目标网页内容过大，已停止识别";
  if (error?.name === "TimeoutError" || error?.code === "timeout") return "目标站点响应超时";
  return "暂时无法识别站点信息";
}

export function gatherRouteContext(root, links, feedSources) {
  const groups = new Set(
    Array.from(root.querySelectorAll("[data-link-group-section]"), (node) => node.dataset.linkGroupSection).filter(
      Boolean,
    ),
  );
  const feedCatalog = root.querySelector("template[data-feed-source-catalog]");
  const feedGroups = new Set(Array.from(feedCatalog?.content.children ?? [], (group) => group.dataset.feedGroupKey));
  return {
    groups,
    links,
    feedGroups,
    feedLinks: new Set(feedSources.keys()),
    showLinkFeeds: root.dataset.linksFeedsEnabled !== "false",
    showLinkStatus: root.dataset.linksStatusEnabled !== "false",
  };
}

export function readLinkCatalog(root) {
  const catalog = new Map();
  const source = root.querySelector("template[data-link-catalog]");
  for (const group of source?.content.children ?? []) {
    const { catalogGroup: groupKey, catalogLabel: rawLabel } = group.dataset;
    const groupLabel = sanitizePlainText(rawLabel) || (groupKey === "ungrouped" ? "未分组" : groupKey);
    for (const batch of group.children) {
      let rows;
      try {
        rows = JSON.parse(batch.textContent || "[]");
      } catch {
        continue;
      }
      if (!Array.isArray(rows)) continue;
      for (const entry of rows) {
        if (!Array.isArray(entry)) continue;
        const [key, name, url, logo, description, accessState, accessCheckedAt, backlinkState] = entry;
        catalog.set(key, {
          key,
          groupKey,
          groupLabel,
          name: sanitizePlainText(name) || "未命名友链",
          description: sanitizePlainText(description),
          url: normalizeHttpUrl(url),
          logo: resolveMetadataUrl(logo, window.location.origin),
          accessState: stringValue(accessState),
          accessCheckedAt: stringValue(accessCheckedAt),
          backlinkState: stringValue(backlinkState),
        });
      }
    }
  }
  return catalog;
}

export function readFeedSources(root) {
  const sources = new Map();
  const catalog = root.querySelector("template[data-feed-source-catalog]");
  for (const group of catalog?.content.children ?? []) {
    const { feedGroupKey: groupKey } = group.dataset;
    for (const batch of group.children) {
      let rows;
      try {
        rows = JSON.parse(batch.textContent || "[]");
      } catch {
        continue;
      }
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        if (!Array.isArray(row) || !row[0]) continue;
        const [key, name, logo] = row;
        sources.set(key, { key, groupKey, name: sanitizePlainText(name), logo: normalizeHttpUrl(logo) });
      }
    }
  }
  return sources;
}

export function readPrefetchedFeed(root) {
  const items = Array.from(root.querySelectorAll("[data-feed-prefetch-item]"), (node) => ({
    id: stringValue(node.dataset.feedId),
    linkName: stringValue(node.dataset.feedLinkName),
    url: normalizeHttpUrl(node.dataset.feedUrl),
    title: sanitizePlainText(node.dataset.feedTitle, 300),
    summary: sanitizePlainText(node.dataset.feedSummary, 2000),
    author: sanitizePlainText(node.dataset.feedAuthor, 160),
    authorUrl: normalizeHttpUrl(node.dataset.feedAuthorUrl),
    authorLogo: normalizeHttpUrl(node.dataset.feedAuthorLogo),
    publishedAt: stringValue(node.dataset.feedPublishedAt),
    fetchedAt: stringValue(node.dataset.feedFetchedAt),
    updatedAt: stringValue(node.dataset.feedUpdatedAt),
    read: node.dataset.feedRead === "true",
    favorite: node.dataset.feedFavorite === "true",
    readLater: node.dataset.feedReadLater === "true",
  })).filter((item) => item.id && item.url);
  return {
    key: stringValue(root.dataset.feedPrefetchKey),
    items,
    hasNext: root.dataset.feedPrefetchHasNext === "true",
    nextBeforePublishedAt: stringValue(root.dataset.feedPrefetchNextPublishedAt),
    nextBeforeId: stringValue(root.dataset.feedPrefetchNextId),
  };
}
