import { createHistoryRecord, updateHistoryRecord } from "swup";
import { combineSignals, fetchWithTimeout } from "../../common/js/http.js";
import { restoreTriggerFocus } from "../../common/js/modal-focus.js";
import { readSubscriptionUrls, requestLinkCaptcha, submitLinkApplication } from "./application.js";
import { fillApplySubscriptions, mountApplyAvatar, mountApplyFields, saveApplyFields } from "./application-fields.js";
import { mountLinksDialogMotion, mountLinksViewIndicator } from "./visual-motion.js";
import { accessIndicators, unknownAccessIndicator } from "./access-state.js";
import { MANAGED_QUERY_KEYS, isSameLinksResource } from "./history.js";

const VALID_VIEWS = new Set(["friends", "apply", "board"]);
const VALID_SCOPES = new Set(["all", "unread", "favorite", "later"]);
const DIRECTORY_STATUSES = new Set(["unknown", ...Array.from(accessIndicators.keys(), (key) => key.toLowerCase())]);
const PAGE_SIZE = 20;

export const LINK_FEED_API = "/apis/api.link.halo.run/v1alpha1/linkfeeds";
export const LINK_FEED_CONSOLE_API = "/apis/console.api.link.halo.run/v1alpha1/rss/items";
const LINK_FEED_UNREAD_SUMMARY_API = `${LINK_FEED_CONSOLE_API}/-/unread-summary`;
export const LINK_DETAIL_API = "/apis/console.api.link.halo.run/v1alpha1/links/-/detail";
export const LINK_FEED_DISCOVERY_API = "/apis/console.api.link.halo.run/v1alpha1/rss/discovery";
const LINK_AI_STATUS_API = "/apis/console.api.link.halo.run/v1alpha1/links/-/ai-status";
export const LINK_CORE_API = "/apis/core.halo.run/v1alpha1/links";
export const CURRENT_USER_API = "/apis/api.console.halo.run/v1alpha1/users/-";
export const USER_PERMISSIONS_API = "/apis/api.console.halo.run/v1alpha1/users";
export { MANAGED_QUERY_KEYS, PAGE_SIZE };

function stringValue(value) {
  return String(value ?? "").trim();
}

function orderedState(source) {
  const state = {};
  for (const key of MANAGED_QUERY_KEYS) {
    const value = stringValue(source?.[key]);
    if (value) state[key] = value;
  }
  return state;
}

function catalogSet(value) {
  if (value instanceof Set) return value;
  if (Array.isArray(value)) return new Set(value.map(stringValue).filter(Boolean));
  return new Set();
}

function linkCatalog(value) {
  if (value instanceof Map) return value;
  if (!Array.isArray(value)) return new Map();
  return new Map(
    value
      .map((item) => [stringValue(item?.key ?? item?.name), stringValue(item?.groupKey ?? item?.groupName)])
      .filter(([key]) => key),
  );
}

function parseLinksState(source) {
  const base = globalThis.location?.origin || "https://theme.local";
  const url = source instanceof URL ? source : new URL(String(source || "/links"), base);
  const state = {};
  for (const key of MANAGED_QUERY_KEYS) {
    const value = stringValue(url.searchParams.get(key));
    if (value) state[key] = value;
  }
  return orderedState(state);
}

/**
 * 使用服务端提供的目录规范化站点、分组和动态深链。
 */
export function normalizeLinksState(rawState = {}, context = {}) {
  const state = orderedState(rawState);
  const notes = [];
  const groups = catalogSet(context.groups);
  const links = linkCatalog(context.links);
  const feedGroups = catalogSet(context.feedGroups);
  const feedLinks = catalogSet(context.feedLinks);
  const validateGroups = context.groups !== undefined;
  const validateLinks = context.links !== undefined;
  const validateFeedGroups = context.feedGroups !== undefined;
  const validateFeedLinks = context.feedLinks !== undefined;

  if (state.view === "links") {
    delete state.view;
    notes.push("view=links 已还原为默认友链视图");
  } else if (state.view && !VALID_VIEWS.has(state.view)) {
    notes.push(`未知 view=${state.view} 已移除`);
    delete state.view;
  } else if (state.view === "friends" && context.showLinkFeeds === false) {
    notes.push("友链动态暂未开放");
    delete state.view;
  }

  const view = state.view || "links";
  if (view === "apply" || view === "board") {
    for (const key of MANAGED_QUERY_KEYS.slice(1)) {
      if (!state[key]) continue;
      notes.push(`${key} 不适用于 view=${view}，已移除`);
      delete state[key];
    }
    return { state: orderedState(state), notes };
  }

  if (view === "links") {
    for (const key of ["scope", "groupName", "linkName", "itemId"]) {
      if (!state[key]) continue;
      notes.push(`${key} 仅适用于 RSS 视图，已移除`);
      delete state[key];
    }
    if (state.group && validateGroups && !groups.has(state.group)) {
      notes.push(`分组 ${state.group} 不存在，已移除`);
      delete state.group;
    }
    if (state.link && validateLinks && !links.has(state.link)) {
      notes.push(`友链 ${state.link} 不存在，已移除`);
      delete state.link;
    }
    if (state.group && state.link && links.get(state.link) !== state.group) {
      notes.push(`友链不属于分组 ${state.group}，已保留 link 并移除 group`);
      delete state.group;
    }
    const { listView, pagination, statusFilter } = context.directoryCapabilities || {};
    if (state.directoryView !== "list" || listView === false) delete state.directoryView;
    if (!/^[1-9]\d{0,5}$/.test(state.directoryPage) || state.directoryPage === "1" || pagination === false) {
      delete state.directoryPage;
    }
    if (statusFilter === false || context.showLinkStatus === false || !DIRECTORY_STATUSES.has(state.directoryStatus)) {
      delete state.directoryStatus;
    }
    return { state: orderedState(state), notes };
  }

  for (const key of ["group", "link", "directoryView", "directoryPage", "directoryStatus"]) {
    if (!state[key]) continue;
    notes.push(`${key} 不适用于 RSS 视图，已移除`);
    delete state[key];
  }
  if (state.scope && !VALID_SCOPES.has(state.scope)) {
    notes.push(`未知 scope=${state.scope} 已移除`);
    delete state.scope;
  }
  if (state.groupName && validateFeedGroups && !feedGroups.has(state.groupName)) {
    notes.push(`RSS 分组 ${state.groupName} 不存在，已移除`);
    delete state.groupName;
  }
  if (state.linkName && validateFeedLinks && !feedLinks.has(state.linkName)) {
    notes.push(`RSS 来源 ${state.linkName} 不存在，已移除`);
    delete state.linkName;
  }
  if (state.groupName && state.linkName) {
    notes.push("groupName 与 linkName 互斥，已保留 groupName");
    delete state.linkName;
  }
  if (state.itemId && !state.scope && !state.groupName && !state.linkName) {
    state.scope = "all";
  }
  if (context.canReadFeed === false) {
    if (state.scope && state.scope !== "all") {
      notes.push(`scope=${state.scope} 需要 RSS 查看权限，已回退到全部动态`);
      state.scope = "all";
    }
    if (state.itemId) {
      notes.push("RSS 内部详情需要 RSS 查看权限，已移除 itemId");
      delete state.itemId;
    }
  }
  if ((state.groupName || state.linkName) && state.scope === "all") delete state.scope;
  return { state: orderedState(state), notes };
}

export function applyLinksStateToUrl(source, state) {
  const base = globalThis.location?.origin || "https://theme.local";
  const url = source instanceof URL ? new URL(source.href) : new URL(String(source || "/links"), base);
  for (const key of MANAGED_QUERY_KEYS) url.searchParams.delete(key);
  const normalized = orderedState(state);
  for (const key of MANAGED_QUERY_KEYS) {
    if (normalized[key]) url.searchParams.set(key, normalized[key]);
  }
  return url;
}

export function normalizeLinksUrl(source, context = {}) {
  const base = globalThis.location?.origin || "https://theme.local";
  const input = source instanceof URL ? new URL(source.href) : new URL(String(source || "/links"), base);
  const result = normalizeLinksState(parseLinksState(input), context);
  return { ...result, url: applyLinksStateToUrl(input, result.state) };
}

function historyPath(url) {
  return `${url.pathname}${url.search}${url.hash}`;
}

export function normalizeHttpUrl(value) {
  try {
    const url = new URL(stringValue(value));
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function decodeEntities(value) {
  const named = { amp: "&", apos: "'", gt: ">", lt: "<", nbsp: " ", quot: '"' };
  return String(value ?? "")
    .replace(/&#(x[\da-f]+|\d+);/gi, (match, code) => {
      const hex = String(code).toLowerCase().startsWith("x");
      const point = Number.parseInt(hex ? String(code).slice(1) : String(code), hex ? 16 : 10);
      if (!Number.isFinite(point) || point < 0 || point > 0x10ffff) return match;
      try {
        return String.fromCodePoint(point);
      } catch {
        return match;
      }
    })
    .replace(/&(amp|apos|gt|lt|nbsp|quot);/gi, (match, name) => named[name.toLowerCase()] || match);
}

export function sanitizePlainText(value, maxLength = 0) {
  const text = decodeEntities(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/[\s\u00a0]+/g, " ")
    .trim();
  return maxLength > 0 ? text.slice(0, maxLength) : text;
}

export function buildCsrfHeaders(cookie = globalThis.document?.cookie || "") {
  const match = String(cookie).match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);
  if (!match?.[1]) return {};
  let token = match[1];
  try {
    token = decodeURIComponent(token);
  } catch {
    // 异常值交给 Halo 的 CSRF 校验拒绝。
  }
  return { "X-XSRF-TOKEN": token };
}

export function buildLinkFeedApiUrl(
  {
    groupName = "",
    linkName = "",
    scope = "all",
    protectedMode = false,
    beforePublishedAt = "",
    beforeId = "",
    limit = PAGE_SIZE,
  } = {},
  baseUrl = globalThis.location?.origin || "http://localhost",
) {
  const url = new URL(protectedMode ? LINK_FEED_CONSOLE_API : LINK_FEED_API, baseUrl);
  const resolvedGroup = stringValue(groupName);
  const resolvedLink = resolvedGroup ? "" : stringValue(linkName);
  const resolvedScope = VALID_SCOPES.has(scope) ? scope : "all";
  const resolvedLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || PAGE_SIZE));
  if (resolvedGroup) url.searchParams.set("groupName", resolvedGroup);
  if (resolvedLink) url.searchParams.set("linkName", resolvedLink);
  if (protectedMode && resolvedScope === "unread") url.searchParams.set("read", "false");
  if (protectedMode && resolvedScope === "favorite") url.searchParams.set("favorite", "true");
  if (protectedMode && resolvedScope === "later") url.searchParams.set("readLater", "true");
  if (beforePublishedAt) url.searchParams.set("beforePublishedAt", stringValue(beforePublishedAt));
  if (beforeId) url.searchParams.set("beforeId", stringValue(beforeId));
  url.searchParams.set("limit", String(resolvedLimit));
  return url;
}

export function normalizeLinkFeedPage(payload = {}) {
  const items = (Array.isArray(payload.items) ? payload.items : [])
    .map((item) => ({
      id: stringValue(item?.id),
      linkName: stringValue(item?.linkName),
      url: normalizeHttpUrl(item?.url),
      title: sanitizePlainText(item?.title, 300),
      summary: sanitizePlainText(item?.summary, 2000),
      author: sanitizePlainText(item?.author, 160),
      authorUrl: normalizeHttpUrl(item?.authorUrl),
      authorLogo: normalizeHttpUrl(item?.authorLogo),
      publishedAt: stringValue(item?.publishedAt),
      fetchedAt: stringValue(item?.fetchedAt),
      updatedAt: stringValue(item?.updatedAt),
      read: item?.read === true,
      favorite: item?.favorite === true,
      readLater: item?.readLater === true,
    }))
    .filter((item) => item.id && item.url);
  const nextBeforePublishedAt = stringValue(payload.nextBeforePublishedAt);
  const nextBeforeId = stringValue(payload.nextBeforeId);
  return {
    items,
    nextBeforePublishedAt,
    nextBeforeId,
    hasNext: payload.hasNext === true && Boolean(nextBeforePublishedAt || nextBeforeId),
  };
}

export function normalizeLinkCapabilities(payload = {}, user = null) {
  const uiPermissions = new Set(
    (Array.isArray(payload.uiPermissions) ? payload.uiPermissions : []).map(stringValue).filter(Boolean),
  );
  const roles = new Set(
    (Array.isArray(payload.permissions) ? payload.permissions : [])
      .map((role) => stringValue(role?.metadata?.name ?? role?.name))
      .filter(Boolean),
  );
  const canManage = uiPermissions.has("plugin:links:manage") || roles.has("role-template-link-manage");
  return {
    authenticated: Boolean(user),
    username: stringValue(user?.metadata?.name),
    canReadFeed: canManage || uiPermissions.has("plugin:links:view") || roles.has("role-template-link-view"),
    canManage,
  };
}

export function buildPluginLinkPayload(form = {}) {
  const spec = {
    url: normalizeHttpUrl(form.url),
    displayName: sanitizePlainText(form.displayName, 120),
    description: sanitizePlainText(form.description, 500),
  };
  const logo = normalizeHttpUrl(form.logo);
  const feedUrls = readSubscriptionUrls(form.rssUrl).map(normalizeHttpUrl).filter(Boolean);
  const groupName = stringValue(form.groupName);
  const backlink = normalizeHttpUrl(form.backlink);
  if (logo) spec.logo = logo;
  if (groupName) spec.groupName = groupName;
  if (feedUrls.length) spec.rss = { enabled: true, feedUrls };
  if (backlink) spec.verification = { backlinkScanUrl: backlink };
  return {
    apiVersion: "core.halo.run/v1alpha1",
    kind: "Link",
    metadata: { name: "", generateName: "link-", annotations: {} },
    spec,
  };
}

function feedKey({ groupName = "", linkName = "", scope = "all", protectedMode = false } = {}) {
  const mode = protectedMode ? "console" : "public";
  const scoped = protectedMode && scope !== "all" ? `:${scope}` : "";
  if (groupName) return `${mode}:group:${groupName}${scoped}`;
  if (linkName) return `${mode}:link:${linkName}${scoped}`;
  return `${mode}:${VALID_SCOPES.has(scope) ? scope : "all"}`;
}

function safeJsonResponse(response) {
  return String(response?.headers?.get?.("content-type") || "")
    .toLowerCase()
    .includes("json");
}

async function responseMessage(response) {
  try {
    const raw = await response.text();
    if (!raw) return "";
    try {
      const value = JSON.parse(raw);
      return stringValue(value?.detail || value?.message || value?.title);
    } catch {
      return stringValue(raw);
    }
  } catch {
    return "";
  }
}

function httpError(response, message = "") {
  const error = new Error(message || `HTTP ${response?.status || 0}`);
  error.status = Number(response?.status || 0);
  return error;
}

function formatFeedFailure(error) {
  const status = Number(error?.status || 0);
  if (error?.name === "TimeoutError") return "请求超时，请重试。";
  if (status === 404) return "站点暂未开放订阅动态。";
  if (status === 429) return "动态请求过于频繁，请稍后重试。";
  if (status >= 500) return "动态服务暂时不可用，请稍后重试。";
  return "动态加载失败，请重试。";
}

function timeoutController(timeoutMs, parentSignal) {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(
    () => controller.abort(new DOMException("请求超时", "TimeoutError")),
    timeoutMs,
  );
  const abort = () => controller.abort(parentSignal.reason);
  if (parentSignal?.aborted) abort();
  else parentSignal?.addEventListener("abort", abort, { once: true });
  return {
    controller,
    dispose() {
      globalThis.clearTimeout(timeout);
      parentSignal?.removeEventListener("abort", abort);
    },
  };
}

function metadataValue(documentNode, selectors) {
  for (const selector of selectors) {
    const node = documentNode.querySelector(selector);
    const raw = node?.getAttribute?.("content") || node?.getAttribute?.("href") || node?.textContent || "";
    const value = sanitizePlainText(raw);
    if (value) return value;
  }
  return "";
}

function resolveMetadataUrl(value, baseUrl) {
  const address = stringValue(value);
  if (!address) return "";
  try {
    const url = new URL(address, baseUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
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

function hasSiteMetadata(metadata) {
  return Boolean(metadata?.title || metadata?.description || metadata?.logo);
}

async function fetchPublicSiteMetadata(url, signal) {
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

async function fetchOfficialSiteMetadata(url, signal) {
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

function formatMetadataFailure(error) {
  if (error?.code === "mixed-content") return "HTTPS 页面不能读取 HTTP 站点";
  if (error?.code === "not-html") return "目标地址没有返回可识别的网页";
  if (error?.code === "too-large") return "目标网页内容过大，已停止识别";
  if (error?.name === "TimeoutError" || error?.code === "timeout") return "目标站点响应超时";
  return "暂时无法识别站点信息";
}

function formatDate(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

const feedDayFormatter = new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit" });
const feedClockFormatter = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function feedDay(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.valueOf()) ? feedDayFormatter.format(date) : "";
}

async function copyText(text, container = document.body) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "readonly");
  textarea.style.position = "fixed";
  textarea.style.insetInlineStart = "-9999px";
  container.appendChild(textarea);
  textarea.select();
  try {
    if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
    return true;
  } finally {
    textarea.remove();
  }
}

function gatherRouteContext(root, canReadFeed, links) {
  const groups = new Set(
    Array.from(root.querySelectorAll("[data-link-group-section]"), (node) => node.dataset.linkGroupSection).filter(
      Boolean,
    ),
  );
  const feedGroups = new Set(
    Array.from(root.querySelectorAll("[data-feed-group-key]"), (node) => node.dataset.feedGroupKey).filter(Boolean),
  );
  const feedLinks = new Set(
    Array.from(root.querySelectorAll("[data-feed-source]"), (node) => node.dataset.feedLinkKey).filter(Boolean),
  );
  return {
    groups,
    links,
    feedGroups,
    feedLinks,
    canReadFeed,
    showLinkFeeds: root.dataset.linksFeedsEnabled !== "false",
    showLinkStatus: root.dataset.linksStatusEnabled !== "false",
  };
}

function readLinkCatalog(root) {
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

function readFeedSources(root) {
  return new Map(
    Array.from(root.querySelectorAll("[data-feed-source]"), (node) => [
      node.dataset.feedLinkKey,
      {
        key: node.dataset.feedLinkKey,
        groupKey: node.dataset.feedGroup,
        groupLabel: sanitizePlainText(node.dataset.feedGroupLabel),
        name: sanitizePlainText(node.dataset.feedLinkLabel),
        description: sanitizePlainText(node.dataset.feedLinkDescription),
        url: normalizeHttpUrl(node.dataset.feedLinkUrl),
        logo: normalizeHttpUrl(node.dataset.feedLinkLogo),
      },
    ]).filter(([key]) => key),
  );
}

function readPrefetchedFeed(root) {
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

function routeFeedRequest(state, capabilities) {
  if (state.view !== "friends") return null;
  const protectedMode = capabilities.canReadFeed === true;
  const requestedScope = state.scope || "all";
  return {
    groupName: state.groupName || "",
    linkName: state.linkName || "",
    scope: protectedMode ? requestedScope : "all",
    protectedMode,
  };
}

function icon(className) {
  const node = document.createElement("span");
  node.className = className;
  node.setAttribute("aria-hidden", "true");
  return node;
}

function avatarInitial(name) {
  return name?.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() || "";
}

function externalLink(href, className = "") {
  const link = document.createElement("a");
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.className = className;
  return link;
}

export function mountLinksApp({ content, extras, signal: pageSignal }, { mountDirectory, directoryCapabilities }) {
  const root = content.querySelector("[data-links-page]");
  if (!root || pageSignal.aborted) return undefined;
  const mountedUrl = window.location.href;

  const lifecycle = new AbortController();
  const mergedSignal = combineSignals(pageSignal, lifecycle.signal);
  const { signal } = mergedSignal;
  const programmaticDialogCloses = new WeakMap();
  const siteCopyTimers = new Map();
  const links = readLinkCatalog(root);
  const linkGroups = new Map(Array.from(links, ([key, site]) => [key, site.groupKey]));
  const motion = mountLinksDialogMotion(root, signal);
  const directory = mountDirectory(root, links, signal, {
    onSearch: searchDirectory,
    onStatus: filterDirectoryStatus,
    toUrl: (route) => applyLinksStateToUrl(window.location.href, route).href,
  });
  mountLinksViewIndicator(root, signal);
  const feedSources = readFeedSources(root);
  const prefetched = readPrefetchedFeed(root);
  const panels = Array.from(root.querySelectorAll("[data-links-view-panel]"));
  const dock = extras?.querySelector("[data-sky-dock]");
  const tabs = [
    ...root.querySelectorAll("[data-links-view-link]"),
    ...(dock?.querySelectorAll("[data-links-view-link]") ?? []),
  ];
  const comments = root.querySelector("#links-comments:not([data-links-board-unavailable])");
  const applyForm = root.querySelector("[data-link-apply-form]");
  const updateApplyAvatar = mountApplyAvatar(applyForm, normalizeHttpUrl, signal);
  const manualSubmitLabel = root.querySelector("[data-apply-destination]")
    ? "提交入口"
    : root.dataset.linksCommentsEnabled === "true"
      ? "留言板"
      : "";
  const feed = {
    key: prefetched.key,
    publicPreviewKey: "",
    items: prefetched.items,
    hasNext: prefetched.hasNext,
    nextBeforePublishedAt: prefetched.nextBeforePublishedAt,
    nextBeforeId: prefetched.nextBeforeId,
    status: prefetched.key ? (prefetched.items.length ? "ready" : "empty") : "idle",
    message: "",
    replacing: false,
    retryReplace: true,
    controller: null,
    generation: 0,
    cursors: new Set(),
  };
  const capabilities = {
    status: "checking",
    authenticated: false,
    canReadFeed: false,
    canManage: false,
    username: "",
    error: "",
  };
  const state = {
    route: {},
    capabilityPromise: null,
    unreadCount: 0,
    feedActionBusy: new Set(),
    feedFlagChanges: new Map(),
    feedFlagRevision: 0,
    autoMarked: new Set(),
    feedDetails: new Map(),
    feedDetailItemId: "",
    feedReturnFocus: null,
    identifyController: null,
    boardFocusTimer: 0,
    boardSettleTimer: 0,
    boardFinalSettleTimer: 0,
    boardInteractionController: null,
    applyBusy: false,
    applyReturnFocus: null,
    applyDraft: false,
    applyComplete: false,
    applyResult: "",
    applyInvalidField: "",
    captchaAttempted: false,
    captchaId: "",
    captchaController: null,
    aiStatusResolved: false,
  };

  const routeContext = () =>
    gatherRouteContext(root, capabilities.status === "checking" ? undefined : capabilities.canReadFeed, linkGroups);
  let directoryBeforeSearch;

  const transientTimers = new Set();
  const pendingFrames = new Set();

  function schedulePageTimer(callback, delay = 0) {
    const timer = globalThis.setTimeout(() => {
      transientTimers.delete(timer);
      if (!signal.aborted) callback();
    }, delay);
    transientTimers.add(timer);
  }

  function schedulePageFrame(callback) {
    const frame = requestAnimationFrame(() => {
      pendingFrames.delete(frame);
      if (!signal.aborted) callback();
    });
    pendingFrames.add(frame);
  }

  function toast(message, type = "info") {
    const container = root.querySelector("[data-links-toast]");
    if (!container || !message) return;
    const toastClasses = {
      error:
        "links-toast pointer-events-none alert alert-error min-h-0 px-3.5 py-2.5 text-xs leading-6 shadow-[0_10px_30px_-12px_rgb(0_0_0/50%)] backdrop-blur-xl transition duration-300 motion-reduce:transition-none",
      success:
        "links-toast pointer-events-none alert alert-success min-h-0 px-3.5 py-2.5 text-xs leading-6 shadow-[0_10px_30px_-12px_rgb(0_0_0/50%)] backdrop-blur-xl transition duration-300 motion-reduce:transition-none",
      info: "links-toast pointer-events-none alert alert-info min-h-0 px-3.5 py-2.5 text-xs leading-6 shadow-[0_10px_30px_-12px_rgb(0_0_0/50%)] backdrop-blur-xl transition duration-300 motion-reduce:transition-none",
    };
    const alert = document.createElement("div");
    alert.className = toastClasses[type] || toastClasses.info;
    alert.setAttribute("role", type === "error" ? "alert" : "status");
    alert.textContent = message;
    container.appendChild(alert);
    schedulePageTimer(() => {
      alert.dataset.leaving = "true";
      alert.classList.add("-translate-y-1.5", "opacity-0");
      schedulePageTimer(() => alert.remove(), 240);
    }, 3600);
  }

  function normalizeLocation({ announce = false } = {}) {
    const current = new URL(window.location.href);
    const result = normalizeRoute(parseLinksState(current));
    const nextPath = historyPath(applyLinksStateToUrl(current, result.state));
    if (historyPath(current) !== nextPath) updateHistoryRecord(nextPath);
    setRoute(result.state);
    if (announce) result.notes.forEach((note) => toast(note));
    return result;
  }

  function normalizeRoute(rawState) {
    const context = { ...routeContext(), directoryCapabilities };
    const result = normalizeLinksState(rawState, context);
    if (directory?.pageFor && result.state.directoryPage) {
      const page = directory.pageFor(result.state);
      if (page > 1) result.state.directoryPage = String(page);
      else delete result.state.directoryPage;
    }
    const requestedGroup = stringValue(rawState.group);
    const notice = root.querySelector("[data-links-filter-empty]");
    if (notice) notice.hidden = Boolean(result.state.view || !requestedGroup || context.groups.has(requestedGroup));
    return result;
  }

  function setRoute(nextRoute) {
    if (nextRoute.view !== state.route.view && applyDialog?.open) applyDialog.close();
    state.route = nextRoute;
  }

  function scrollBehavior(smooth) {
    return smooth && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant";
  }

  function focusBoard({ smooth = false, moveFocus = false } = {}) {
    const board = root.querySelector("#links-comments");
    if (!board) return;
    state.boardInteractionController?.abort();
    const interactionController = new AbortController();
    state.boardInteractionController = interactionController;
    const cancelSettledScroll = () => interactionController.abort();
    for (const eventName of ["pointerdown", "touchstart", "wheel", "keydown"]) {
      root.addEventListener(eventName, cancelSettledScroll, {
        once: true,
        passive: eventName !== "keydown",
        signal: interactionController.signal,
      });
    }
    const scrollBoardToStart = (behavior, preferDraft = true) => {
      const target = (preferDraft && board.querySelector("[data-links-board-draft]:not([hidden])")) || board;
      const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - 80);
      window.scrollTo({ top, behavior });
    };
    const draft = board.querySelector("[data-links-board-draft]:not([hidden])");
    const heading = (draft || board).querySelector("[data-links-board-focus]");
    root.addEventListener(
      "focusin",
      (event) => {
        if (event.target === heading || !board.contains(event.target) || interactionController.signal.aborted) return;
        schedulePageFrame(() => {
          if (!interactionController.signal.aborted && state.route.view === "board") {
            scrollBoardToStart("instant");
          }
        });
      },
      { signal: interactionController.signal },
    );
    schedulePageFrame(() => {
      if (signal.aborted || interactionController.signal.aborted || state.route.view !== "board") return;
      if (moveFocus) heading?.focus({ preventScroll: true });
      scrollBoardToStart(scrollBehavior(smooth));
      board.dataset.focused = "true";
      globalThis.clearTimeout(state.boardFocusTimer);
      state.boardFocusTimer = globalThis.setTimeout(() => delete board.dataset.focused, 1600);
      globalThis.clearTimeout(state.boardSettleTimer);
      state.boardSettleTimer = globalThis.setTimeout(() => {
        if (signal.aborted || interactionController.signal.aborted || state.route.view !== "board") return;
        scrollBoardToStart("instant");
      }, 850);
      globalThis.clearTimeout(state.boardFinalSettleTimer);
      state.boardFinalSettleTimer = globalThis.setTimeout(() => {
        if (signal.aborted || interactionController.signal.aborted || state.route.view !== "board") return;
        scrollBoardToStart("instant", false);
      }, 1600);
    });
  }

  function commitRoute(nextState, { replace = false, scroll = false, announce = true } = {}) {
    const result = normalizeRoute(nextState);
    const url = applyLinksStateToUrl(new URL(window.location.href), result.state);
    const nextPath = historyPath(url);
    const currentPath = historyPath(new URL(window.location.href));
    if (nextPath !== currentPath) {
      if (replace) updateHistoryRecord(nextPath);
      else createHistoryRecord(nextPath);
    }
    if (scroll && applyDialog?.open) applyDialog.close();
    setRoute(result.state);
    if (announce) result.notes.forEach((note) => toast(note));
    render();
    if (scroll) {
      if (result.state.view === "board") focusBoard({ smooth: true, moveFocus: true });
      else
        schedulePageFrame(() => {
          if (signal.aborted || state.route.view !== result.state.view) return;
          if (result.state.view === "apply") {
            root.querySelector("#links-apply-title")?.focus({ preventScroll: true });
          }
          root.scrollIntoView({ behavior: scrollBehavior(true), block: "start" });
        });
    }
  }

  function navigate(patch, options = {}) {
    const next = { ...state.route };
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined || value === null || value === "") delete next[key];
      else next[key] = String(value);
    }
    commitRoute(next, options);
  }

  function searchDirectory(q) {
    const route = state.route;
    if (q === (route.q || "")) return;
    if (!route.q) directoryBeforeSearch = route;
    const restore = !q && directoryBeforeSearch?.group === route.group &&
      directoryBeforeSearch?.directoryView === route.directoryView &&
      directoryBeforeSearch?.directoryStatus === route.directoryStatus;
    navigate({ q, link: null, directoryPage: restore ? directoryBeforeSearch?.directoryPage : null }, {
      replace: true,
      announce: false,
    });
    if (!q) directoryBeforeSearch = undefined;
  }

  function filterDirectoryStatus(directoryStatus) {
    navigate({
      directoryStatus, directoryPage: null, link: null,
      directoryView: state.route.group ? state.route.directoryView : "list",
    }, { announce: false });
  }

  function renderPanels() {
    const view = state.route.view === "friends" || state.route.view === "apply" ? state.route.view : "links";
    const activeTab = state.route.view === "board" && tabs.some((tab) => tab.dataset.linksViewLink === "board") ? "board" : view;
    root.dataset.linksActiveView = view;
    for (const panel of panels) panel.hidden = panel.dataset.linksViewPanel !== view;
    for (const tab of tabs) {
      const active = tab.dataset.linksViewLink === activeTab;
      if (active) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    }
    if (comments) comments.hidden = view !== "links";
  }

  function renderLinksView() {
    const selectedGroup = state.route.group || "";
    for (const filter of root.querySelectorAll("[data-link-group-filter]")) {
      const key = filter.dataset.linkGroupFilter === "all" ? "" : filter.dataset.linkGroupFilter;
      const active = key === selectedGroup;
      filter.classList.toggle("links-filter-active", active);
      filter.dataset.active = String(active);
      if (active) filter.setAttribute("aria-current", "page");
      else filter.removeAttribute("aria-current");
    }
    directory?.render(state.route);
    syncLinkDialog();
  }

  function activeFeedRequest() {
    return routeFeedRequest(state.route, capabilities);
  }

  function renderCapability() {
    const status = root.querySelector("[data-links-capability-status]");
    const statusCopy = status?.querySelector("[data-links-capability-copy]");
    const scopeNavigation = root.querySelector("[data-feed-scope-navigation]");
    if (capabilities.status !== "checking") scopeNavigation?.parentElement.removeAttribute("data-feed-checking");
    if (scopeNavigation) scopeNavigation.hidden = !capabilities.canReadFeed;
    const protectedControls = root.querySelectorAll("[data-links-protected-control]");
    for (const control of protectedControls) control.hidden = !capabilities.canReadFeed;
    if (!status) return;
    status.hidden = capabilities.status !== "error";
    if (statusCopy) statusCopy.textContent = status.hidden ? "" : "权限检查失败，当前显示公开动态。";
  }

  function renderFeedView() {
    const route = state.route;
    const request = activeFeedRequest();
    renderCapability();
    const activeScope = route.scope || "all";
    for (const button of root.querySelectorAll("[data-feed-scope]")) {
      const active = button.dataset.feedScope === activeScope;
      button.classList.toggle("links-filter-active", active);
      button.dataset.active = String(active);
      button.setAttribute("aria-pressed", String(active));
    }
    const unreadBadge = root.querySelector("[data-feed-unread-count]");
    if (unreadBadge) {
      unreadBadge.hidden = !capabilities.canReadFeed || state.unreadCount < 1;
      unreadBadge.textContent = state.unreadCount > 99 ? "99+" : String(state.unreadCount);
    }
    const source = feedSources.get(route.linkName);
    const groupKey = route.groupName || source?.groupKey || "";
    const groupFilter = root.querySelector("[data-feed-group-filter]");
    if (groupFilter && groupFilter.value !== groupKey) groupFilter.value = groupKey;
    const filter = root.querySelector("[data-feed-filter]");
    if (filter) {
      if (filter.dataset.filteredGroup !== groupKey) {
        for (const option of filter.options) {
          const excluded = Boolean(option.value && groupKey && option.dataset.feedOptionGroup !== groupKey);
          option.hidden = excluded;
          option.disabled = excluded;
        }
        filter.dataset.filteredGroup = groupKey;
      }
      if (filter.value !== (route.linkName || "")) filter.value = route.linkName || "";
    }
    const filtered = Boolean(route.groupName || route.linkName || activeScope !== "all");
    const clear = root.querySelector("[data-feed-clear]");
    if (clear) clear.hidden = !filtered;
    ensureFeed(request);
    renderFeedResults(request);
  }

  function renderApplyCapability() {
    const form = root.querySelector("[data-link-apply-form]");
    const primaryLabel = form?.querySelector("[data-apply-submit-label]");
    const submit = form?.querySelector("[data-apply-submit]");
    const actionHint = form?.querySelector("[data-apply-action-hint]");
    const type = form ? new FormData(form).get("type") || "add" : "add";
    const updating = type === "update";
    const guestApplication = canSubmitGuestApplication(type);
    const adminApplication = capabilities.canManage && !updating;
    const checking = !updating && capabilities.status === "checking";
    if (submit) submit.disabled = state.applyBusy || checking;
    if (primaryLabel) {
      primaryLabel.textContent = updating ? "生成更新内容"
        : adminApplication ? "直接添加"
        : guestApplication || checking ? "提交申请" : "生成申请草稿";
    }
    const submission = form?.querySelector("[data-apply-submission]");
    if (submission) submission.dataset.role = guestApplication ? "visitor" : adminApplication ? "admin" : "manual";
    const heading = root.querySelector("[data-apply-dialog-title]");
    if (heading) {
      const resultTitle = state.applyComplete ? root.querySelector("[data-apply-receipt-title]")
        : state.applyDraft ? root.querySelector("[data-apply-draft-title]") : null;
      heading.textContent = resultTitle?.textContent || (updating ? "更新已有友链" : heading.dataset.applyDialogTitle);
    }
    const urlLabel = form?.querySelector("[data-apply-url-label]");
    if (urlLabel) urlLabel.textContent = updating ? "原网站地址" : "网站地址";
    const identify = form?.querySelector("[data-apply-identify]");
    if (identify) {
      identify.hidden = !adminApplication;
      identify.disabled = !adminApplication || state.applyBusy || Boolean(state.identifyController);
    }
    const edit = form?.querySelector("[data-apply-admin-edit]");
    if (edit) edit.hidden = !capabilities.canManage || !updating;
    if (actionHint) {
      actionHint.textContent = checking ? "正在确认申请方式"
        : adminApplication ? ""
        : guestApplication ? "由站长审核"
        : manualSubmitLabel ? `生成后前往${manualSubmitLabel}` : "生成后可复制保存";
      actionHint.hidden = !actionHint.textContent;
    }
    const switchType = form?.querySelector("[data-apply-switch-type]");
    if (switchType) {
      switchType.dataset.applySwitchType = updating ? "add" : "update";
      switchType.textContent = updating ? "申请新友链" : "更新已有友链";
      switchType.disabled = state.applyBusy;
    }
    for (const [selector, visible] of [
      ["[data-apply-create-fields], [data-apply-intro]", !updating],
      ["[data-apply-update-field]", updating],
      ["[data-apply-guest-field]", guestApplication],
      ["[data-apply-group-field]", adminApplication],
      ["[data-apply-email-field]", !updating && !adminApplication && (guestApplication || manualSubmitLabel === "提交入口")],
    ]) {
      for (const field of form?.querySelectorAll(selector) || []) {
        field.hidden = !visible;
        if (field.tagName === "FIELDSET") field.disabled = !visible;
        else for (const input of field.querySelectorAll("input, select, textarea")) input.disabled = !visible;
      }
    }
    updateApplyAvatar();
    if (guestApplication && applyDialog?.open && !state.applyComplete && !state.applyDraft && !state.captchaAttempted) {
      void refreshApplyCaptcha();
    }
  }

  function canSubmitGuestApplication(type) {
    return (
      type === "add" &&
      !capabilities.canManage &&
      capabilities.status !== "checking" &&
      root.dataset.linkApplicationEnabled === "true"
    );
  }

  function showCaptchaError(message) {
    const error = root.querySelector("[data-apply-captcha-error]");
    const input = root.querySelector('[name="captchaCode"]');
    if (error) {
      error.textContent = message;
      error.hidden = !message;
    }
    if (message) input?.setAttribute("aria-invalid", "true");
    else input?.removeAttribute("aria-invalid");
  }

  async function refreshApplyCaptcha({ preserveError = false } = {}) {
    if (!applyDialog?.open || state.applyComplete || state.applyBusy) return;
    state.captchaAttempted = true;
    state.captchaController?.abort();
    state.captchaId = "";
    const task = timeoutController(10000, signal);
    state.captchaController = task.controller;
    const image = root.querySelector("[data-apply-captcha-image]");
    const status = root.querySelector("[data-apply-captcha-status]");
    const input = root.querySelector('[name="captchaCode"]');
    if (input) input.value = "";
    if (image) {
      image.hidden = true;
      image.removeAttribute("src");
    }
    if (!preserveError) showCaptchaError("");
    if (status) status.textContent = "正在加载验证码…";
    try {
      const captcha = await requestLinkCaptcha({ signal: task.controller.signal });
      if (task.controller.signal.aborted) return;
      state.captchaId = captcha.challengeId;
      if (image) {
        image.src = captcha.image;
        image.hidden = false;
      }
      if (status) status.textContent = "";
    } catch (error) {
      if (!signal.aborted && state.captchaController === task.controller) {
        if (error?.type === "link-application-disabled" || error?.status === 404) {
          root.dataset.linkApplicationEnabled = "false";
          renderApplyCapability();
        } else if (status) status.textContent = "验证码加载失败，请点击换一张重试。";
      }
    } finally {
      task.dispose();
      if (state.captchaController === task.controller) state.captchaController = null;
    }
  }

  function renderApplyReceipt() {
    const form = root.querySelector("[data-link-apply-form]");
    const receipt = root.querySelector("[data-apply-receipt]");
    if (!form || !receipt) return;
    const newlyVisible = state.applyComplete && receipt.hidden;
    form.hidden = state.applyComplete || state.applyDraft;
    const draft = root.querySelector("[data-apply-output]");
    if (draft) draft.hidden = !state.applyDraft;
    receipt.hidden = !state.applyComplete;
    setText("[data-apply-open-label]", state.applyComplete ? "查看申请结果" : state.applyDraft ? "继续填写" : "填写申请");
    setText("[data-apply-entry-label]", state.applyComplete ? "查看申请结果" : "申请友链");
    const again = receipt.querySelector("[data-apply-again-label]");
    if (again) again.textContent = state.applyResult === "added" ? "继续添加" : "继续申请";
    if (newlyVisible && applyDialog?.open) receipt.focus({ preventScroll: true });
  }

  function completeApplication(form, values, result) {
    const added = result === "added";
    const copy = {
      title: added ? "友链已添加" : "申请已提交",
      description: added ? "网站资料已保存到友链目录。" : "站长审核通过后，站点会显示在友链目录。",
      name: values.displayName,
      url: values.url,
      time: formatDate(new Date()),
      state: added ? "已添加" : "待审核",
    };
    for (const [field, value] of Object.entries(copy)) setText(`[data-apply-receipt-${field}]`, value);
    state.applyComplete = true;
    state.applyResult = result;
    form.reset();
    renderApplyReceipt();
  }

  function render() {
    renderPanels();
    const boardUnavailable = root.querySelector("[data-links-board-unavailable]");
    if (boardUnavailable) boardUnavailable.hidden = state.route.view !== "board";
    if (!capabilities.canManage) root.querySelector("[data-links-ai-status]")?.setAttribute("hidden", "");
    const view = state.route.view;
    if (view !== "friends" && feed.controller) {
      feed.controller.abort();
      feed.controller = null;
      feed.generation++;
      if (feed.status === "loading") feed.status = feed.items.length && !feed.publicPreviewKey ? "ready" : "idle";
    }
    if (view === "friends") {
      syncLinkDialog();
      renderFeedView();
    } else {
      syncFeedDialog(null);
      if (view === "apply") syncLinkDialog();
      else renderLinksView();
    }
    renderApplyReceipt();
    renderApplyCapability();
  }

  async function resolveCapabilities() {
    if (state.capabilityPromise) return state.capabilityPromise;
    state.capabilityPromise = (async () => {
      const task = timeoutController(6000, signal);
      try {
        const userResponse = await fetch(CURRENT_USER_API, {
          credentials: "same-origin",
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: task.controller.signal,
        });
        if (userResponse.status === 401 || userResponse.status === 403 || userResponse.redirected) return null;
        if (!userResponse.ok) throw httpError(userResponse, await responseMessage(userResponse));
        if (!safeJsonResponse(userResponse)) throw httpError(userResponse, "当前用户接口没有返回 JSON");
        const payload = await userResponse.json();
        const user = payload?.user || payload;
        const username = stringValue(user?.metadata?.name);
        if (!username || username === "anonymousUser" || user?.spec?.disabled === true) return null;
        const permissionUrl = new URL(
          `${USER_PERMISSIONS_API}/${encodeURIComponent(username)}/permissions`,
          window.location.origin,
        );
        const permissionResponse = await fetch(permissionUrl, {
          credentials: "same-origin",
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: task.controller.signal,
        });
        if (!permissionResponse.ok) throw httpError(permissionResponse, await responseMessage(permissionResponse));
        if (!safeJsonResponse(permissionResponse)) throw httpError(permissionResponse, "权限接口没有返回 JSON");
        return normalizeLinkCapabilities(await permissionResponse.json(), user);
      } finally {
        task.dispose();
      }
    })();
    try {
      const result = await state.capabilityPromise;
      if (signal.aborted) return;
      if (!result?.canReadFeed || result.username !== capabilities.username) {
        state.feedDetails.clear();
        state.autoMarked.clear();
        state.feedFlagChanges.clear();
      }
      Object.assign(capabilities, result || normalizeLinkCapabilities({}, null), {
        status: result?.authenticated ? "ready" : "guest",
        error: "",
      });
      const normalized = normalizeLinksState(state.route, routeContext());
      if (JSON.stringify(normalized.state) !== JSON.stringify(state.route)) {
        commitRoute(normalized.state, { replace: true });
      } else {
        render();
      }
      if (capabilities.canReadFeed) refreshUnreadCount();
      void refreshLinkAiStatus();
      const request = activeFeedRequest();
      if (request && (capabilities.canReadFeed || feed.key !== feedKey(request))) {
        // render/commitRoute already starts the active page. Reuse that request.
        ensureFeed(request);
      }
    } catch (error) {
      if (error?.name === "AbortError") return;
      Object.assign(capabilities, {
        status: Number(error?.status || 0) === 403 ? "denied" : "error",
        authenticated: Number(error?.status || 0) !== 401,
        canReadFeed: false,
        canManage: false,
        error: error?.message || String(error),
      });
      const normalized = normalizeLinksState(state.route, routeContext());
      commitRoute(normalized.state, { replace: true, announce: false });
      const request = activeFeedRequest();
      if (request) ensureFeed(request);
    } finally {
      state.capabilityPromise = null;
    }
  }

  let unreadSeq = 0;
  async function refreshUnreadCount() {
    if (!capabilities.canReadFeed || root.dataset.linksFeedsEnabled === "false") return;
    const seq = ++unreadSeq;
    try {
      const response = await fetchWithTimeout(
        LINK_FEED_UNREAD_SUMMARY_API,
        {
          credentials: "same-origin",
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal,
        },
        10000,
      );
      if (!response.ok) throw httpError(response, await responseMessage(response));
      const payload = await response.json();
      if (signal.aborted || seq !== unreadSeq) return;
      state.unreadCount = Math.max(0, Number(payload?.totalUnreadCount || 0));
      render();
    } catch (error) {
      if (signal.aborted || seq !== unreadSeq) return;
      if (error?.name !== "AbortError" && [401, 403].includes(Number(error?.status || 0))) {
        capabilities.canReadFeed = false;
        capabilities.canManage = false;
        normalizeLocation();
        render();
      }
    }
  }

  async function refreshLinkAiStatus() {
    const status = root.querySelector("[data-links-ai-status]");
    if (!status || !capabilities.canManage || state.aiStatusResolved) return;
    state.aiStatusResolved = true;
    try {
      const response = await fetchWithTimeout(
        LINK_AI_STATUS_API,
        {
          credentials: "same-origin",
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal,
        },
        10000,
      );
      if (!response.ok) return;
      if (!safeJsonResponse(response)) return;
      const payload = await response.json();
      if (signal.aborted || !capabilities.canManage || !payload?.commentApplicationRecognitionEnabled) return;
      const copy = root.querySelector("[data-links-ai-status-copy]");
      if (copy) {
        copy.textContent = payload.commentApplicationRecognitionOperational
          ? "AI 评论识别已开启"
          : "AI 评论识别已开启，模型暂不可用";
      }
      status.hidden = false;
    } catch (error) {
      if (error?.name !== "AbortError") state.aiStatusResolved = false;
    }
  }

  function ensureFeed(request) {
    if (!request || signal.aborted) return;
    if (
      capabilities.status === "checking" &&
      (state.route.itemId || ["unread", "favorite", "later"].includes(state.route.scope))
    ) {
      if (feed.controller) {
        feed.controller.abort();
        feed.controller = null;
        feed.generation++;
      }
      if (state.route.scope && state.route.scope !== "all") {
        feed.items = [];
        feed.key = feed.publicPreviewKey = "";
        feed.hasNext = false;
      }
      feed.status = "permission";
      renderFeedResults(request);
      return;
    }
    const key = feedKey(request);
    if (feed.key === key && ["ready", "empty", "loading", "disabled", "error"].includes(feed.status)) {
      return;
    }
    loadFeed(request, { replace: true });
  }

  async function loadFeed(request, { replace = true, force = false } = {}) {
    if (!request || signal.aborted) return;
    const key = feedKey(request);
    if (!force && feed.key === key && feed.status === "loading") return;
    feed.controller?.abort();
    const task = timeoutController(12000, signal);
    const { controller } = task;
    feed.controller = controller;
    const generation = ++feed.generation;
    const append = !replace;
    const isCurrent = () => {
      const current = activeFeedRequest();
      return (
        generation === feed.generation &&
        !signal.aborted &&
        !controller.signal.aborted &&
        current &&
        feedKey(current) === key
      );
    };
    feed.replacing = replace;
    feed.retryReplace = replace;
    feed.status = "loading";
    feed.message = "";
    if (replace) {
      // Only public results for the exact same source may remain visible while personal flags load.
      const publicKey = feedKey({ ...request, protectedMode: false });
      const keepPublic = request.protectedMode && request.scope === "all" && feed.items.length > 0
        && (feed.publicPreviewKey || feed.key) === publicKey;
      feed.publicPreviewKey = keepPublic ? publicKey : "";
      feed.key = key;
      if (!keepPublic) {
        feed.items = [];
        feed.hasNext = false;
        feed.nextBeforePublishedAt = "";
        feed.nextBeforeId = "";
        feed.cursors = new Set();
      }
    }
    renderFeedResults(request);
    const beforePublishedAt = append ? feed.nextBeforePublishedAt : "";
    const beforeId = append ? feed.nextBeforeId : "";
    const cursors = new Set(append ? feed.cursors : []);
    try {
      // The official API is cursor-based, not a single-item lookup. Each explicit
      // load consumes one page; an unresolved itemId must not trigger a full scan.
      const cursor = JSON.stringify([key, beforePublishedAt, beforeId]);
      if (cursors.has(cursor)) throw new Error("动态分页游标重复，请重试。");
      cursors.add(cursor);
      const url = buildLinkFeedApiUrl({ ...request, beforePublishedAt, beforeId, limit: PAGE_SIZE });
      const flagRevision = state.feedFlagRevision;
      const response = await fetch(url, {
        credentials: request.protectedMode ? "same-origin" : "omit",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (!isCurrent()) return;
      if (!response.ok) throw httpError(response, await responseMessage(response));
      if (!safeJsonResponse(response)) throw httpError(response, "动态接口没有返回 JSON");
      const payload = await response.json();
      const page = normalizeLinkFeedPage(payload);
      if (!isCurrent()) return;
      if (payload.hasNext === true && !page.hasNext) throw new Error("动态分页游标缺失，请重试。");
      const nextCursor = JSON.stringify([key, page.nextBeforePublishedAt, page.nextBeforeId]);
      if (page.hasNext && cursors.has(nextCursor)) throw new Error("动态分页游标重复，请重试。");
      // Preserve writes that were pending or completed after this list request started.
      for (const item of page.items) {
        const changes = state.feedFlagChanges?.get(item.id);
        for (const [property, change] of Object.entries(changes || {})) {
          if (change.pending || change.revision > flagRevision) item[property] = change.value;
        }
      }
      const seen = new Set(append ? feed.items.map((item) => item.id) : []);
      feed.publicPreviewKey = "";
      feed.items = append ? feed.items.concat(page.items.filter((item) => !seen.has(item.id))) : page.items;
      if (request.protectedMode) {
        feed.items = feed.items.filter((item) => {
          const field =
            request.scope === "unread" && item.read
              ? "read"
              : request.scope === "favorite" && !item.favorite
                ? "favorite"
                : request.scope === "later" && !item.readLater
                  ? "later"
                  : "";
          return !field || item.id === state.route.itemId || state.feedActionBusy.has(`${item.id}:${field}`);
        });
      }
      feed.hasNext = page.hasNext;
      feed.nextBeforePublishedAt = page.nextBeforePublishedAt;
      feed.nextBeforeId = page.nextBeforeId;
      feed.cursors = cursors;
      feed.status = feed.items.length || feed.hasNext ? "ready" : "empty";
      feed.message = "";
    } catch (error) {
      if (error?.name === "AbortError") return;
      if (generation !== feed.generation) return;
      feed.status = Number(error?.status || 0) === 404 ? "disabled" : "error";
      feed.message = formatFeedFailure(error);
      if (request.protectedMode && [401, 403].includes(Number(error?.status || 0))) {
        capabilities.canReadFeed = false;
        capabilities.canManage = false;
        capabilities.status = Number(error.status) === 401 ? "guest" : "denied";
        if (feed.publicPreviewKey) {
          feed.key = feed.publicPreviewKey;
          feed.publicPreviewKey = "";
          feed.status = "ready";
        }
        normalizeLocation();
        render();
      }
    } finally {
      task.dispose();
      if (generation === feed.generation) {
        if (feed.status === "loading") feed.status = feed.items.length ? "ready" : "idle";
        feed.replacing = false;
        if (feed.controller === controller) feed.controller = null;
        renderFeedResults(activeFeedRequest());
      }
    }
  }

  function captureFeedFocus(list) {
    if (!list || !list.contains(document.activeElement)) return null;
    const control = document.activeElement.closest("button, a");
    const row = control?.closest("[data-feed-item]");
    if (!row) return null;
    return {
      itemId: row.dataset.feedId,
      action: control.dataset.feedToggle || (control.matches(".links-feed-title") ? "open" : "visit"),
      index: Array.from(list.querySelectorAll("[data-feed-item]")).indexOf(row),
    };
  }

  function restoreFeedFocus(list, previous) {
    if (!previous || signal.aborted || state.route.view !== "friends") return;
    const rows = list && !list.hidden ? Array.from(list.querySelectorAll("[data-feed-item]")) : [];
    const sameRow = rows.find((row) => row.dataset.feedId === previous.itemId);
    const row = sameRow || rows[Math.min(Math.max(previous.index, 0), rows.length - 1)];
    let target;
    if (sameRow) {
      target =
        previous.action === "open"
          ? sameRow.querySelector(".links-feed-title")
          : previous.action === "visit"
            ? sameRow.querySelector("[data-feed-original]") || sameRow.querySelector("a")
            : Array.from(sameRow.querySelectorAll("[data-feed-toggle]")).find(
                (button) => button.dataset.feedToggle === previous.action,
              );
    }
    target ||= row?.querySelector(".links-feed-title");
    target ||= Array.from(root.querySelectorAll("[data-feed-scope]"))
      .filter((button) => !button.closest("[hidden]"))
      .find((button) => button.classList.contains("links-filter-active"));
    target ||= root.querySelector("[data-feed-filter]");
    if (target && document.activeElement !== target) target.focus({ preventScroll: true });
  }

  function renderFeedResults(request) {
    const list = root.querySelector("[data-feed-list]");
    // Capture only the focus present now, so a late response never pulls a user
    // back after they have moved to another control or opened the detail dialog.
    const previousFocus = captureFeedFocus(list);
    if (request?.protectedMode && state.route.itemId && state.feedDetailItemId !== state.route.itemId) {
      state.feedReturnFocus = previousFocus || {
        itemId: state.route.itemId,
        action: "open",
        index: Math.max(
          0,
          feed.items.findIndex((item) => item.id === state.route.itemId),
        ),
      };
    }
    if (state.feedDetailItemId && state.feedDetailItemId !== state.route.itemId) {
      const previousId = state.feedDetailItemId;
      const previous = feed.items.find((item) => item.id === previousId) || state.feedDetails?.get(previousId);
      const field =
        state.route.scope === "unread" && previous?.read
          ? "read"
          : state.route.scope === "favorite" && previous && !previous.favorite
            ? "favorite"
            : state.route.scope === "later" && previous && !previous.readLater
              ? "later"
              : "";
      if (request?.protectedMode && field && !state.feedActionBusy.has(`${previousId}:${field}`)) {
        feed.items = feed.items.filter((item) => item.id !== previousId);
        if (!feed.items.length && !feed.hasNext && feed.status === "ready") feed.status = "empty";
      }
      state.autoMarked.delete(previousId);
      state.feedDetailItemId = "";
    }
    const statePanel = root.querySelector("[data-feed-state]");
    const stateTitle = statePanel?.querySelector("[data-feed-state-title]");
    const stateDescription = statePanel?.querySelector("[data-feed-state-description]");
    const spinner = statePanel?.querySelector("[data-feed-state-loading]");
    const clearFilter = statePanel?.querySelector("[data-feed-back]");
    const retry = statePanel?.querySelector("[data-feed-retry]");
    const loadMore = root.querySelector("[data-feed-load-more]");
    const detailNotice = root.querySelector("[data-feed-detail-notice]");
    const unresolved =
      request?.protectedMode &&
      state.route.itemId &&
      feed.key === feedKey(request) &&
      ["ready", "empty"].includes(feed.status) &&
      !feed.items.some((item) => item.id === state.route.itemId) &&
      !state.feedDetails.has(state.route.itemId);
    if (detailNotice) {
      detailNotice.hidden = !unresolved;
      detailNotice.textContent = unresolved
        ? feed.hasNext
          ? "目标动态尚未加载，可继续加载列表查找。"
          : "当前列表未包含目标动态，可切换筛选查看其他动态。"
        : "";
    }
    if (!request) {
      if (list) list.replaceChildren();
      feed.renderedRows = [];
      syncFeedDialog(null);
      return;
    }

    const appendError = feed.status === "error" && feed.retryReplace === false && feed.items.length > 0;
    const appendStatus = root.querySelector("[data-feed-append-status]");
    if (appendStatus) {
      appendStatus.hidden = !appendError;
      const message = appendStatus.querySelector("[data-feed-append-message]");
      if (message) message.textContent = appendError ? feed.message || "暂时无法加载下一页。" : "";
    }
    const waiting = feed.status === "permission" || (feed.status === "loading" && feed.replacing);
    const showState = (!appendError && ["error", "disabled", "empty"].includes(feed.status)) ||
      (waiting && feed.items.length === 0);
    if (statePanel) statePanel.hidden = !showState;
    if (list) {
      list.hidden = showState && feed.items.length === 0;
      list.setAttribute("aria-busy", String(feed.status === "loading" || feed.status === "permission"));
    }
    if (showState) {
      let panelTitle = "正在加载动态";
      let panelDescription = "";
      if (feed.status === "permission") {
        panelTitle = "正在检查阅读权限";
      } else if (feed.status === "empty") {
        panelTitle = "暂无动态";
      } else if (feed.status === "disabled") {
        panelTitle = "公开动态未启用";
        panelDescription = feed.message;
      } else if (feed.status === "error") {
        panelTitle = "动态加载失败";
        panelDescription = feed.message;
      }
      if (feed.publicPreviewKey && ["error", "disabled"].includes(feed.status)) {
        panelTitle = "个人阅读状态暂时无法加载";
        panelDescription = "仍可打开下方的公开动态。";
      }
      if (stateTitle && stateTitle.textContent !== panelTitle) stateTitle.textContent = panelTitle;
      if (stateDescription && stateDescription.textContent !== panelDescription) stateDescription.textContent = panelDescription;
      if (spinner) spinner.hidden = !["loading", "permission"].includes(feed.status);
      if (clearFilter) clearFilter.hidden = !(feed.status === "empty" && (request.groupName || request.linkName));
      if (retry) retry.hidden = !["error", "disabled"].includes(feed.status);
    }
    if (list) {
      const keepServerRows = list.dataset.feedSsrKey && list.dataset.feedSsrKey === (feed.publicPreviewKey || feed.key)
        && (capabilities.status === "checking" || feed.publicPreviewKey) && list.children.length === feed.items.length;
      if (!keepServerRows) {
        delete list.dataset.feedSsrKey;
        const personal = request.protectedMode && !feed.publicPreviewKey && feed.key === feedKey(request);
        renderFeedRows(list, { ...request, protectedMode: personal });
      }
    }
    const shown = root.querySelector("[data-feed-count]");
    if (shown) {
      shown.hidden = feed.items.length === 0;
      const count = `已显示 ${feed.items.length} 篇`;
      if (shown.textContent !== count) shown.textContent = count;
    }
    if (loadMore) {
      loadMore.hidden = !feed.hasNext || !(feed.status === "ready" || (feed.status === "loading" && !feed.replacing));
      loadMore.disabled = feed.status === "loading";
      loadMore.textContent = feed.status === "loading" && !feed.replacing ? "正在加载…" : "加载更多";
    }
    restoreFeedFocus(list, previousFocus);
    syncFeedDialog(
      feed.publicPreviewKey || (request.protectedMode && feed.key !== feedKey(request) && !state.feedDetails?.has(state.route.itemId))
        ? null
        : request,
    );
  }

  function renderFeedRows(list, request) {
    const rendered = feed.renderedRows ??= [];
    let previousDay = null;
    let previousYear = "";
    feed.items.forEach((item, index) => {
      const day = feedDay(item.publishedAt);
      const year = day.slice(0, 4);
      const startsDay = day !== previousDay;
      const startsYear = year !== previousYear;
      previousDay = day;
      if (year) previousYear = year;
      const controls = request.protectedMode ? [
        item.read, item.favorite, item.readLater, state.route.itemId === item.id,
        ...["read", "favorite", "later"].map(field => state.feedActionBusy.has(`${item.id}:${field}`)),
      ].join("/") : "public";
      const old = rendered[index];
      if (old?.item === item && old.controls === controls && old.startsDay === startsDay && old.startsYear === startsYear) return;
      const row = createFeedRow(item, request, day, startsDay, startsYear);
      if (list.children[index]) list.replaceChild(row, list.children[index]);
      else list.appendChild(row);
      for (const image of row.querySelectorAll("[data-feed-avatar-image]")) syncFeedAvatar(image);
      rendered[index] = { item, controls, startsDay, startsYear };
    });
    while (list.children.length > feed.items.length) list.removeChild(list.lastElementChild);
    rendered.length = feed.items.length;
  }

  function createFeedRow(item, request, day = "", startsDay = false, startsYear = false) {
    const row = document.createElement("li");
    row.className = "links-feed-row";
    row.dataset.feedItem = "";
    row.dataset.feedId = item.id;
    const active = state.route.itemId === item.id;
    row.dataset.active = String(active);
    const dateCell = document.createElement("div");
    dateCell.className = "links-feed-date";
    row.dataset.feedDayStart = String(startsDay);
    if (startsDay) {
      const date = document.createElement(day ? "time" : "span");
      if (day) {
        date.dateTime = day;
        const dateLabel = document.createElement("span");
        dateLabel.textContent = day.slice(5).replace("-", ".");
        date.appendChild(dateLabel);
        if (startsYear) {
          const year = document.createElement("small");
          year.textContent = day.slice(0, 4);
          date.appendChild(year);
        }
      } else {
        date.textContent = "日期未知";
      }
      dateCell.appendChild(date);
    }
    const story = document.createElement("article");
    story.className = "links-feed-story";

    const source = feedSources.get(item.linkName);
    const logo = item.authorLogo || source?.logo;
    const initial = avatarInitial(source?.name);
    const avatar = document.createElement("div");
    avatar.className = "links-feed-avatar";
    if (logo) {
      const image = document.createElement("img");
      image.alt = "";
      image.loading = "lazy";
      image.width = 24;
      image.height = 24;
      image.className = "absolute inset-0 h-full w-full object-cover";
      image.style.opacity = "0";
      image.dataset.feedAvatarImage = "";
      avatar.appendChild(image);
      image.src = logo;
    }
    const fallback = icon(
      initial
        ? "links-avatar-initial text-xs font-semibold text-base-content/70"
        : "icon-[heroicons--rss] size-3.5 text-base-content/65",
    );
    fallback.textContent = initial;
    fallback.dataset.feedAvatarFallback = "";
    avatar.appendChild(fallback);

    const title = document.createElement(request.protectedMode ? "button" : "a");
    title.className = "links-feed-title";
    const headline = document.createElement("span");
    headline.className = "links-feed-headline";
    headline.textContent = item.title || "未命名动态";
    title.appendChild(headline);
    if (request.protectedMode) {
      title.type = "button";
      title.dataset.feedOpen = item.id;
    } else {
      title.href = item.url;
      title.target = "_blank";
      title.rel = "noopener noreferrer";
      title.dataset.feedOriginal = "";
      title.appendChild(icon("links-feed-outbound icon-[heroicons--arrow-up-right] size-4"));
    }
    const meta = document.createElement("p");
    meta.className = "links-feed-meta";
    const sourceLabel = source?.name || item.author || "友链来源";
    const byline = document.createElement("span");
    byline.className = "links-feed-source";
    byline.textContent = item.author && item.author !== sourceLabel ? `${sourceLabel} · ${item.author}` : sourceLabel;
    byline.title = byline.textContent;
    meta.appendChild(byline);
    if (request.protectedMode && !item.read) {
      const unread = document.createElement("span");
      unread.className = "links-dot-unread flex shrink-0 items-center gap-1 text-xs font-medium text-base-content/75";
      unread.append(icon("status status-xs status-primary"), document.createTextNode("未读"));
      meta.appendChild(unread);
    }
    if (day) {
      const time = document.createElement("time");
      time.dateTime = item.publishedAt;
      time.textContent = feedClockFormatter.format(new Date(item.publishedAt));
      meta.appendChild(time);
    }
    const bylineRow = document.createElement("div");
    bylineRow.className = "links-feed-byline";
    bylineRow.append(avatar, meta);
    const heading = document.createElement("h3");
    heading.appendChild(title);
    story.appendChild(heading);
    if (item.summary) {
      const summary = document.createElement("p");
      summary.className = "links-feed-summary";
      summary.textContent = item.summary;
      story.appendChild(summary);
    }
    story.appendChild(bylineRow);
    if (request.protectedMode) {
      const actions = document.createElement("div");
      actions.className = "links-feed-actions";
      const outbound = externalLink(item.url, "links-feed-visit");
      outbound.dataset.feedOriginal = "";
      outbound.title = "阅读原文";
      outbound.setAttribute("aria-label", "阅读原文");
      const visitLabel = document.createElement("span");
      visitLabel.textContent = "阅读原文";
      outbound.appendChild(visitLabel);
      outbound.appendChild(icon("icon-[heroicons--arrow-up-right] size-3.5"));
      actions.appendChild(outbound);
      for (const [field, active, label, iconName] of [
        ["favorite", item.favorite, item.favorite ? "取消收藏" : "收藏", "icon-[heroicons--star]"],
        ["later", item.readLater, item.readLater ? "移出稍后阅读" : "稍后阅读", "icon-[heroicons--clock]"],
        ["read", item.read, item.read ? "标记未读" : "标记已读", "icon-[heroicons--check]"],
      ]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "links-feed-action";
        button.dataset.feedToggle = field;
        button.dataset.feedId = item.id;
        button.title = label;
        button.setAttribute("aria-label", label);
        button.setAttribute("aria-pressed", String(active));
        button.setAttribute("aria-disabled", String(state.feedActionBusy.has(`${item.id}:${field}`)));
        button.appendChild(icon(`${iconName} h-4 w-4`));
        actions.appendChild(button);
      }
      story.appendChild(actions);
    }
    row.append(dateCell, story);
    return row;
  }

  function setText(selector, value) {
    const node = root.querySelector(selector);
    if (node) node.textContent = value || "";
  }

  function setLink(selector, href) {
    const node = root.querySelector(selector);
    if (!node) return;
    const value = normalizeHttpUrl(href);
    node.hidden = !value;
    if (value) node.href = value;
  }

  function showDialog(dialog) {
    if (!dialog) return false;
    if (dialog.open) return true;
    try {
      dialog.showModal();
    } catch {
      try {
        dialog.setAttribute("open", "");
      } catch {
        return false;
      }
    }
    return dialog.open;
  }

  function closeDialog(dialog) {
    if (!dialog?.open) return;
    programmaticDialogCloses.set(dialog, (programmaticDialogCloses.get(dialog) || 0) + 1);
    dialog.close();
  }

  function consumeProgrammaticDialogClose(dialog) {
    const count = programmaticDialogCloses.get(dialog) || 0;
    if (!count) return false;
    if (count === 1) programmaticDialogCloses.delete(dialog);
    else programmaticDialogCloses.set(dialog, count - 1);
    return true;
  }

  function syncLinkDialog() {
    const dialog = root.querySelector("[data-link-detail-dialog]");
    const link = links.get(state.route.link);
    if (!link || (state.route.view && state.route.view !== "links")) {
      closeDialog(dialog);
      return;
    }
    const name = link.name || "未命名友链";
    const description = link.description || "";
    const groupLabel = link.groupLabel || "未分组";
    setText("[data-link-detail-name]", name);
    setText("[data-link-detail-description]", description);
    const descriptionNode = root.querySelector("[data-link-detail-description]");
    if (descriptionNode) descriptionNode.hidden = !description;
    setText("[data-link-detail-group]", groupLabel);
    setText("[data-link-detail-url]", link.url);
    const access = root.querySelector("[data-link-detail-access]");
    if (access) {
      access.hidden = root.dataset.linksStatusEnabled === "false";
      if (!access.hidden) {
        const [label, color] = accessIndicators.get(link.accessState) ?? unknownAccessIndicator;
        setText("[data-link-detail-status]", label);
        access.querySelector("[data-link-detail-status-dot]").className = `status status-sm ${color}`;
        const checked = access.querySelector("[data-link-detail-checked]");
        const time = checked?.querySelector("time");
        const date = formatDate(link.accessCheckedAt);
        if (checked) checked.hidden = !date;
        if (date && time) {
          time.dateTime = link.accessCheckedAt;
          time.textContent = date;
        }
      }
    }
    const backlink = root.querySelector("[data-link-detail-backlink-row]");
    if (backlink) {
      const backlinkLabel = {
        CHECKING: "检测中",
        FOUND: "已链回本站",
        MISSING: "未发现本站链接",
        FAILED: "暂时无法验证",
      }[link.backlinkState];
      backlink.hidden = root.dataset.linksStatusEnabled === "false" || !backlinkLabel;
      setText("[data-link-detail-backlink]", backlinkLabel);
    }
    const detailUrl = applyLinksStateToUrl(window.location.href, { link: link.key });
    detailUrl.hash = "";
    const copyValues = {
      name, url: link.url, description, group: groupLabel,
      site: [name, link.url, description].filter(Boolean).join("\n"),
      detail: detailUrl.href,
    };
    for (const button of root.querySelectorAll("[data-link-detail-copy]")) {
      const value = copyValues[button.dataset.linkDetailCopy] || "";
      button.dataset.linksCopy = value;
      button.hidden = !value;
    }
    setLink("[data-link-detail-visit]", link.url);
    const feedButton = root.querySelector("[data-link-detail-feed]");
    if (feedButton) {
      feedButton.hidden = !feedSources.has(link.key);
      feedButton.dataset.linkDetailFeed = link.key;
    }
    const previousImage = root.querySelector("[data-link-detail-logo]");
    const fallback = root.querySelector("[data-link-detail-logo-fallback]");
    if (previousImage) previousImage.alt = name;
    if (previousImage && previousImage.dataset.linkDetailLogoUrl !== link.logo) {
      // Give each request its own node so a late event from another selection
      // cannot replace the current logo or hide its fallback.
      const image = document.createElement("img");
      image.className = previousImage.className;
      image.width = previousImage.width;
      image.height = previousImage.height;
      image.setAttribute("data-link-detail-logo", "");
      image.dataset.linkDetailLogoUrl = link.logo;
      image.alt = name;
      image.hidden = true;
      if (fallback) fallback.hidden = false;
      image.onload = () => {
        if (signal.aborted || !image.isConnected) return;
        image.hidden = false;
        if (fallback) fallback.hidden = true;
      };
      image.onerror = () => {
        if (signal.aborted || !image.isConnected) return;
        image.hidden = true;
        if (fallback) fallback.hidden = false;
      };
      previousImage.replaceWith(image);
      if (link.logo) image.src = link.logo;
    }
    const opening = !dialog?.open;
    if (showDialog(dialog) && opening) motion.revealDialog(dialog);
  }

  function syncFeedDialog(request) {
    const dialog = root.querySelector("[data-feed-detail-dialog]");
    if (!capabilities.canReadFeed || signal.aborted) {
      state.feedDetails.clear();
      state.autoMarked.clear();
      state.feedFlagChanges?.clear();
      state.feedDetailItemId = "";
      closeDialog(dialog);
      return;
    }
    const item =
      request?.protectedMode && capabilities.canReadFeed
        ? feed.items.find((entry) => entry.id === state.route.itemId) || state.feedDetails.get(state.route.itemId)
        : null;
    if (
      !item ||
      !dialog?.isConnected ||
      !root.contains(dialog) ||
      !root.querySelector("[data-feed-detail-title]") ||
      !root.querySelector("[data-feed-detail-summary]") ||
      !root.querySelector("[data-feed-detail-visit]")
    ) {
      closeDialog(dialog);
      if (state.feedDetailItemId) state.autoMarked.delete(state.feedDetailItemId);
      state.feedDetailItemId = "";
      return;
    }
    setText("[data-feed-detail-title]", item.title || "未命名动态");
    const sourceName = feedSources.get(item.linkName)?.name;
    const byline = [sourceName, item.author].filter((label, index, names) => label && names.indexOf(label) === index);
    setText("[data-feed-detail-author]", byline.join(" · ") || "友链来源");
    setText("[data-feed-detail-time]", formatDate(item.publishedAt));
    setText("[data-feed-detail-summary]", item.summary || "暂无摘要，可前往原文阅读。");
    const time = root.querySelector("[data-feed-detail-time]");
    if (time) {
      time.dateTime = item.publishedAt || "";
      time.hidden = !item.publishedAt;
    }
    setLink("[data-feed-detail-visit]", item.url);
    for (const button of root.querySelectorAll("[data-feed-detail-toggle]")) {
      const field = button.dataset.feedDetailToggle;
      const active = field === "favorite" ? item.favorite : field === "later" ? item.readLater : item.read;
      const label =
        field === "favorite"
          ? active
            ? "取消收藏"
            : "收藏"
          : field === "later"
            ? active
              ? "移出稍后阅读"
              : "稍后阅读"
            : active
              ? "标记未读"
              : "标记已读";
      button.dataset.feedId = item.id;
      button.setAttribute("aria-pressed", String(active));
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-disabled", String(state.feedActionBusy.has(`${item.id}:${field}`)));
      const labelNode = button.querySelector("[data-feed-detail-toggle-label]");
      if (labelNode) labelNode.textContent = label;
    }
    const opening = !dialog.open;
    if (!showDialog(dialog)) return;
    if (opening) motion.revealDialog(dialog);
    state.feedDetails.set(item.id, item);
    state.feedDetailItemId = item.id;
    if (!state.autoMarked.has(item.id) && (!item.read || item.readLater)) {
      state.autoMarked.add(item.id);
      if (!item.read) setFeedFlag(item.id, "read", true, { quiet: true });
      if (item.readLater) setFeedFlag(item.id, "later", false, { quiet: true });
    }
  }

  async function setFeedFlag(itemId, field, value, { quiet = false } = {}) {
    if (!capabilities.canReadFeed || signal.aborted) return;
    const item = feed.items.find((entry) => entry.id === itemId) || state.feedDetails.get(itemId);
    if (!item) return;
    const busyKey = `${itemId}:${field}`;
    if (state.feedActionBusy.has(busyKey)) return;
    const map = {
      read: { path: "read", query: "read", property: "read" },
      favorite: { path: "favorite", query: "favorite", property: "favorite" },
      later: { path: "read-later", query: "readLater", property: "readLater" },
    };
    const config = map[field];
    if (!config) return;
    const previous = item[config.property];
    const changes = state.feedFlagChanges.get(itemId) || {};
    const change = {};
    changes[config.property] = change;
    state.feedFlagChanges.set(itemId, changes);
    const updateValue = (next, pending) => {
      Object.assign(change, { value: next, pending, revision: ++state.feedFlagRevision });
      item[config.property] = next;
      // A list refresh can replace the object while this state write is pending.
      const current = feed.items.find((entry) => entry.id === itemId);
      if (current) current[config.property] = next;
      const detail = state.feedDetails?.get(itemId);
      if (detail) detail[config.property] = next;
    };
    updateValue(value, true);
    state.feedActionBusy.add(busyKey);
    renderFeedResults(activeFeedRequest());
    const url = new URL(
      `${LINK_FEED_CONSOLE_API}/${encodeURIComponent(itemId)}/${config.path}`,
      window.location.origin,
    );
    url.searchParams.set(config.query, String(value));
    try {
      const response = await fetchWithTimeout(
        url,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { Accept: "application/json", ...buildCsrfHeaders() },
          signal,
        },
        12000,
      );
      if (!response.ok) throw httpError(response, await responseMessage(response));
      if (signal.aborted || !capabilities.canReadFeed) return;
      updateValue(value, false);
      if (!quiet) toast("动态状态已保存", "success");
      if (field === "read") refreshUnreadCount();
    } catch (error) {
      updateValue(previous, false);
      if (signal.aborted) return;
      if (error?.name !== "AbortError") toast("状态保存失败，请稍后重试", "error");
      if ([401, 403].includes(Number(error?.status || 0))) {
        capabilities.canReadFeed = false;
        capabilities.canManage = false;
        capabilities.status = Number(error.status) === 401 ? "guest" : "denied";
        normalizeLocation();
        render();
      }
    } finally {
      state.feedActionBusy.delete(busyKey);
      if (!signal.aborted) {
        const current = feed.items.find((entry) => entry.id === itemId);
        const scope = state.route.scope;
        const filterField =
          scope === "unread" && current?.read
            ? "read"
            : scope === "favorite" && current && !current.favorite
              ? "favorite"
              : scope === "later" && current && !current.readLater
                ? "later"
                : "";
        // An unrelated save must not apply a filter whose own write is still pending.
        if (
          capabilities.canReadFeed &&
          filterField &&
          state.route.itemId !== itemId &&
          !state.feedActionBusy.has(`${itemId}:${filterField}`)
        ) {
          feed.items = feed.items.filter((entry) => entry.id !== itemId);
          feed.status = feed.items.length || feed.hasNext ? "ready" : "empty";
        }
        renderFeedResults(activeFeedRequest());
      }
    }
  }

  function applyFormValues(form) {
    const data = new FormData(form);
    return {
      type: data.get("type") === "update" ? "update" : "add",
      displayName: stringValue(data.get("displayName")),
      url: stringValue(data.get("url")),
      logo: stringValue(data.get("logo")),
      description: stringValue(data.get("description")),
      groupName: stringValue(data.get("groupName")),
      rssUrl: stringValue(data.get("rssUrl")),
      email: stringValue(data.get("email")),
      updateDescription: stringValue(data.get("updateDescription")),
      backlink: stringValue(data.get("backlink")),
      captchaCode: stringValue(data.get("captchaCode")),
    };
  }

  function validateApplyForm(values, form) {
    if (!normalizeHttpUrl(values.url)) return { field: "url", message: "请填写有效的 HTTP 或 HTTPS 网站地址。" };
    if (values.type === "update") {
      return values.updateDescription ? null : { field: "updateDescription", message: "请填写修改说明。" };
    }
    if (!values.displayName) return { field: "displayName", message: "请填写站点名称。" };
    if (values.logo && !normalizeHttpUrl(values.logo)) {
      return { field: "logo", message: "Logo 必须是有效的 HTTP 或 HTTPS 地址。" };
    }
    if (values.email && form.elements.email?.validity.typeMismatch) {
      return { field: "email", message: "请检查联系邮箱格式。" };
    }
    if (readSubscriptionUrls(values.rssUrl).some((url) => !normalizeHttpUrl(url))) {
      return { field: "rssUrl", message: "每行填写一个有效的 HTTP 或 HTTPS 订阅地址。" };
    }
    if (values.backlink && !normalizeHttpUrl(values.backlink)) {
      return { field: "backlink", message: "反链必须是有效的 HTTP 或 HTTPS 地址。" };
    }
    return null;
  }

  function buildApplyMarkdown(values, { includeEmail = manualSubmitLabel !== "留言板" } = {}) {
    const url = normalizeHttpUrl(values.url) || values.url;
    if (values.type === "update") {
      return ["申请更新友链", "", `- 原网站地址：${url}`, `- 修改说明：${values.updateDescription}`].join("\n");
    }
    const lines = ["申请交换友链", "", `- 网站名称：${values.displayName}`, `- 网站地址：${url}`];
    if (values.logo) lines.push(`- Logo：${normalizeHttpUrl(values.logo)}`);
    if (values.description) lines.push(`- 网站描述：${values.description}`);
    if (values.groupName) {
      const group = Array.from(root.querySelectorAll('[data-link-apply-form] [name="groupName"] option'))
        .find((option) => option.value === values.groupName);
      lines.push(`- 申请分组：${group?.textContent?.trim() || values.groupName}`);
    }
    for (const feed of readSubscriptionUrls(values.rssUrl)) {
      lines.push(`- RSS 链接：${normalizeHttpUrl(feed) || feed}`);
    }
    if (values.backlink) lines.push(`- 反链地址：${normalizeHttpUrl(values.backlink)}`);
    if (includeEmail && values.email) lines.push(`- 联系邮箱：${values.email}`);
    return lines.join("\n");
  }

  function applyStatus(message, type = "info") {
    const status = root.querySelector(state.applyDraft ? "[data-apply-draft-status]" : "[data-apply-status]");
    if (!status) return;
    status.hidden = !message;
    status.dataset.applyTone = type;
    status.textContent = message;
  }

  function cancelApplyIdentification() {
    state.identifyController?.abort();
    state.identifyController = null;
    applyIdentificationStatus();
  }

  function applyIdentificationStatus(message = "", type = "info", { invalid = false, busy = false } = {}) {
    const status = root.querySelector("[data-apply-identify-status]");
    if (status) {
      status.hidden = !message;
      status.dataset.applyTone = type;
      status.textContent = message;
    }
    const input = root.querySelector('[data-link-apply-form] [name="url"]');
    if (invalid) input?.setAttribute("aria-invalid", "true");
    else input?.removeAttribute("aria-invalid");
    const button = root.querySelector("[data-apply-identify]");
    if (button) {
      button.disabled = busy;
      button.setAttribute("aria-busy", String(busy));
    }
  }

  async function identifyApplySite() {
    const form = root.querySelector("[data-link-apply-form]");
    const button = form?.querySelector("[data-apply-identify]");
    if (!form || !button) return;
    const values = applyFormValues(form);
    const url = normalizeHttpUrl(values.url);
    cancelApplyIdentification();
    if (!url) {
      applyIdentificationStatus("请先输入有效的 HTTP 或 HTTPS 网站地址。", "error", { invalid: true });
      form.elements.url?.focus();
      return;
    }
    const task = timeoutController(8000, signal);
    state.identifyController = task.controller;
    applyIdentificationStatus("正在识别…", "info", { busy: true });
    const ownsRequest = () =>
      !signal.aborted &&
      state.identifyController === task.controller &&
      normalizeHttpUrl(form.elements.url?.value) === url;
    try {
      // A capability lookup failure leaves public/manual identification available.
      if (state.capabilityPromise) await state.capabilityPromise.catch(() => {});
      if (!ownsRequest()) return;
      if (task.controller.signal.aborted) throw task.controller.signal.reason;
      let metadata = null;
      if (capabilities.canManage) {
        metadata = await fetchOfficialSiteMetadata(url, task.controller.signal);
        if (!ownsRequest()) return;
        const status = Number(metadata.detailError?.status || 0);
        if (status === 401 || status === 403) {
          capabilities.canManage = false;
          capabilities.canReadFeed = false;
          capabilities.status = status === 401 ? "guest" : "denied";
          throw metadata.detailError;
        }
      }
      if (!hasSiteMetadata(metadata) && !metadata?.rssUrl) {
        if (task.controller.signal.aborted) throw task.controller.signal.reason;
        if (metadata && capabilities.canManage && new URL(url).origin !== window.location.origin) {
          throw metadata.detailError || metadata.discoveryError || new Error("未找到站点资料");
        }
        metadata = await fetchPublicSiteMetadata(url, task.controller.signal);
        if (task.controller.signal.aborted) throw task.controller.signal.reason;
      }
      if (!ownsRequest()) return;
      const assignments = {
        displayName: metadata.title,
        description: metadata.description,
        logo: metadata.logo,
      };
      for (const [name, value] of Object.entries(assignments)) {
        const field = form.elements[name];
        if (field && value && !stringValue(field.value)) field.value = value;
      }
      fillApplySubscriptions(form, metadata.rssUrl);
      saveApplyFields(form);
      if (!hasSiteMetadata(metadata)) {
        applyIdentificationStatus("已找到订阅，请补写网站资料。");
      } else if (metadata.discoveryError) {
        applyIdentificationStatus("已识别网站资料，订阅可手动填写。");
      } else {
        applyIdentificationStatus("识别完成", "success");
      }
    } catch (error) {
      if (!ownsRequest()) return;
      if (error?.name === "AbortError" && task.controller.signal.reason?.name !== "TimeoutError") return;
      const failure = task.controller.signal.reason?.name === "TimeoutError" ? task.controller.signal.reason : error;
      applyIdentificationStatus(`${formatMetadataFailure(failure)}，可重试或手动填写。`, "error");
    } finally {
      task.dispose();
      if (state.identifyController === task.controller) {
        if (!signal.aborted && !ownsRequest()) applyIdentificationStatus();
        state.identifyController = null;
        button.disabled = false;
        button.setAttribute("aria-busy", "false");
        if (!signal.aborted) renderApplyCapability();
      }
    }
  }

  function revealApplyDraft(values) {
    const markdown = buildApplyMarkdown(values);
    const output = root.querySelector("[data-apply-markdown]");
    const outputPanel = root.querySelector("[data-apply-output]");
    const boardPanel = root.querySelector("[data-links-board-draft]");
    const boardOutput = root.querySelector("[data-links-board-markdown]");
    const boardCopy = root.querySelector("[data-links-board-copy]");
    if (output) output.value = markdown;
    state.applyDraft = true;
    setText("[data-apply-draft-title]", values.type === "update" ? "友链更新内容" : "友链申请草稿");
    renderApplyReceipt();
    renderApplyCapability();
    const emailNote = root.querySelector("[data-apply-draft-email-note]");
    if (emailNote) emailNote.hidden = !values.email || manualSubmitLabel === "留言板";
    const fallbackLink = root.querySelector("[data-apply-destination-fallback]");
    if (fallbackLink) fallbackLink.hidden = true;
    if (boardPanel && boardOutput && boardCopy) {
      const boardText = buildApplyMarkdown(values, { includeEmail: false }).slice(0, 8000);
      boardPanel.hidden = !boardText;
      boardOutput.textContent = boardText;
      boardCopy.dataset.linksCopy = boardText;
    }
    applyStatus(
      manualSubmitLabel ? `复制后到${manualSubmitLabel}提交。` : "可以复制内容，交给站长处理。",
    );
    if (applyDialog?.open) outputPanel?.focus();
  }

  async function submitApplyForm(form) {
    if (state.applyBusy || state.applyComplete || state.applyDraft) return;
    // Capability failures already clear elevated permissions in resolveCapabilities.
    // Continue with the existing public/draft flow instead of rejecting the first submit.
    if (state.capabilityPromise && form.elements.type?.value !== "update") await state.capabilityPromise.catch(() => {});
    if (state.applyBusy || state.applyComplete || state.applyDraft || signal.aborted) return;
    const values = applyFormValues(form);
    const validation = validateApplyForm(values, form);
    if (validation) {
      const input = form.elements.namedItem(validation.field);
      state.applyInvalidField = validation.field;
      input?.setAttribute("aria-invalid", "true");
      const error = form.querySelector(`[data-apply-field-error="${validation.field}"]`);
      if (error) {
        error.textContent = validation.message;
        applyStatus("");
      } else applyStatus(validation.message, "error");
      input?.focus();
      return;
    }
    const guestApplication = canSubmitGuestApplication(values.type);
    if (!guestApplication && (values.type !== "add" || !capabilities.canManage)) {
      revealApplyDraft(values);
      return;
    }
    if (guestApplication && (!state.captchaId || values.captchaCode.length !== 5)) {
      showCaptchaError(state.captchaId ? "请输入图片中的五位字符。" : "请先加载验证码。");
      form.elements.captchaCode?.focus();
      return;
    }
    const button = form.querySelector("[data-apply-submit]");
    state.applyBusy = true;
    if (button) button.disabled = true;
    renderApplyCapability();
    if (guestApplication) {
      applyStatus("正在提交友链申请…");
      const task = timeoutController(10000, signal);
      let invalidCaptcha = false;
      try {
        await submitLinkApplication(values, state.captchaId, { signal: task.controller.signal });
        if (signal.aborted) return;
        completeApplication(form, values, "pending");
      } catch (error) {
        if (signal.aborted) return;
        invalidCaptcha = error?.type === "invalid-link-application-captcha";
        if (invalidCaptcha) {
          applyStatus("");
          showCaptchaError("验证码错误或已过期，请输入新的验证码。");
          if (applyDialog?.open) form.elements.captchaCode?.focus();
        } else if (error?.type === "link-application-disabled") {
          root.dataset.linkApplicationEnabled = "false";
          revealApplyDraft(values);
        } else {
          applyStatus(
            error?.name === "TimeoutError" ? "提交超时，请稍后重试。" : error?.message || "提交失败，请稍后重试。",
            "error",
          );
        }
      } finally {
        task.dispose();
        state.applyBusy = false;
        // Every decoded attempt consumes the challenge, including validation failures.
        state.captchaId = "";
        if (!signal.aborted) {
          if (!state.applyComplete && canSubmitGuestApplication(values.type)) {
            void refreshApplyCaptcha({ preserveError: invalidCaptcha });
          }
          renderApplyCapability();
        }
      }
      return;
    }
    applyStatus("正在添加友链…");
    try {
      const response = await fetchWithTimeout(
        LINK_CORE_API,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            ...buildCsrfHeaders(),
          },
          body: JSON.stringify(buildPluginLinkPayload(values)),
          signal,
        },
        15000,
      );
      if (!response.ok) throw httpError(response, await responseMessage(response));
      if (!safeJsonResponse(response)) throw httpError(response, "添加友链接口没有返回 JSON");
      const created = await response.json();
      if (signal.aborted) return;
      if (!created?.metadata?.name) throw new Error("未获得新友链的保存结果，请到后台确认。");
      completeApplication(form, values, "added");
    } catch (error) {
      if (signal.aborted) return;
      const status = Number(error?.status || 0);
      if (status === 401 || status === 403) {
        capabilities.canManage = false;
        capabilities.canReadFeed = false;
        capabilities.status = status === 401 ? "guest" : "denied";
        if (canSubmitGuestApplication(values.type)) applyStatus("权限已变化，请完成验证码后提交申请。");
        else revealApplyDraft(values);
      } else {
        const detail = sanitizePlainText(error?.message);
        applyStatus(
          error?.name === "TimeoutError"
            ? "添加友链超时，记录可能已写入，请先到后台确认后再重试。"
            : status === 409
              ? "该网址或友链已经存在，请选择「更新已有友链」。"
            : status >= 500
              ? "链接管理服务暂时异常，请稍后重试。"
              : detail || "友链创建失败，请检查填写内容。",
          "error",
        );
      }
    } finally {
      state.applyBusy = false;
      if (button) button.disabled = false;
      renderApplyCapability();
    }
  }

  function plainClick(event) {
    return (
      event.button === 0 &&
      !event.defaultPrevented &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey
    );
  }

  function followApplyDestination(link) {
    if (link.getAttribute("href")?.startsWith("#")) {
      const hash = new URL(link.href).hash;
      applyDialog?.close();
      commitRoute({}, { replace: true, announce: false });
      window.location.hash = hash;
    } else {
      window.location.assign(link.href);
    }
  }

  document.addEventListener(
    "click",
    (event) => {
      if (!plainClick(event)) return;
      const link = event.target.closest?.("a[href]");
      if (
        !link ||
        root.contains(link) ||
        link.closest("[data-no-swup]") ||
        link.hasAttribute("download") ||
        (link.target && link.target.toLowerCase() !== "_self")
      )
        return;
      const target = new URL(link.href, window.location.href);
      if (
        target.hash ||
        !isSameLinksResource(mountedUrl, target.href) ||
        !isSameLinksResource(mountedUrl, window.location.href)
      )
        return;
      event.preventDefault();
      commitRoute(parseLinksState(target), { scroll: true });
    },
    { capture: true, signal },
  );

  function syncFeedAvatar(image) {
    if (signal.aborted || !image?.matches?.("[data-feed-avatar-image]") || !root.contains(image) || !image.complete)
      return;
    const loaded = image.naturalWidth > 0;
    image.hidden = !loaded;
    image.style.opacity = loaded ? "1" : "0";
    const fallback = image.nextElementSibling;
    if (fallback?.matches("[data-feed-avatar-fallback]")) fallback.hidden = loaded;
  }

  for (const type of ["load", "error"]) {
    root.addEventListener(type, (event) => syncFeedAvatar(event.target), { capture: true, signal });
  }
  for (const image of root.querySelectorAll("[data-feed-avatar-image]")) syncFeedAvatar(image);

  root.addEventListener(
    "click",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target || handleViewAction(event, target)) return;
      const viewTrigger = target.closest("[data-links-view-trigger]");
      if (viewTrigger && (viewTrigger.tagName !== "A" || plainClick(event))) {
        event.preventDefault();
        const view = viewTrigger.dataset.linksViewTrigger;
        if (viewTrigger.matches("[data-apply-receipt-return]") && state.applyResult === "added") {
          window.location.assign(viewTrigger.href);
          return;
        }
        commitRoute(view === "links" ? {} : { view }, { scroll: true, announce: false });
        if (view === "links") root.querySelector('[data-links-view-link="links"]')?.focus({ preventScroll: true });
        return;
      }
      const indexNavigation = target.closest("[data-link-index-view], [data-link-index-page], [data-link-index-open-group], [data-link-index-return]");
      if (indexNavigation && plainClick(event)) {
        event.preventDefault();
        const { linkIndexView, linkIndexPage, linkIndexOpenGroup } = indexNavigation.dataset;
        if (indexNavigation.hasAttribute("data-link-index-return")) {
          navigate({ group: null, q: null, directoryView: null, directoryPage: null, directoryStatus: null, link: null });
          directory?.restoreOverview?.({ focusFallback: true });
        } else if (linkIndexView) {
          navigate({
            directoryView: linkIndexView === "list" ? "list" : null,
            ...(!state.route.group ? { directoryPage: null, directoryStatus: null } : {}),
            link: null,
          });
        } else if (linkIndexOpenGroup) {
          directory?.rememberOverview?.(indexNavigation);
          navigate({ group: linkIndexOpenGroup, directoryPage: null, link: null });
          directory?.focusHeading?.();
        } else {
          navigate({ directoryPage: linkIndexPage, link: null });
          directory?.focusHeading?.();
        }
        return;
      }
      const groupFilter = target.closest("[data-link-group-filter]");
      if (groupFilter && plainClick(event)) {
        event.preventDefault();
        const group = groupFilter.dataset.linkGroupFilter === "all" ? null : groupFilter.dataset.linkGroupFilter;
        if (group) directory?.rememberOverview?.(groupFilter);
        else directory?.forgetOverview?.();
        navigate({
          view: null,
          group,
          directoryPage: null,
          link: null,
        });
        return;
      }
      const detailTrigger = target.closest("[data-link-detail-key]");
      if (detailTrigger && plainClick(event)) {
        event.preventDefault();
        // A touch-generated click may leave the trigger unfocused.
        detailTrigger.focus({ preventScroll: true });
        navigate({ view: null, link: detailTrigger.dataset.linkDetailKey });
        return;
      }
      const detailFeed = target.closest("[data-link-detail-feed]");
      if (detailFeed) {
        event.preventDefault();
        navigate(
          {
            view: "friends",
            linkName: detailFeed.dataset.linkDetailFeed,
            groupName: null,
            scope: null,
            itemId: null,
            link: null,
          },
          { announce: false },
        );
        return;
      }
      const feedScope = target.closest("[data-feed-scope]");
      if (feedScope) {
        event.preventDefault();
        if (feedScope.getAttribute("aria-pressed") === "true") return;
        navigate({
          view: "friends",
          scope: feedScope.dataset.feedScope,
          itemId: null,
        });
        return;
      }
      const feedSource = target.closest("[data-feed-source-action]");
      if (feedSource) {
        event.preventDefault();
        navigate({
          view: "friends",
            linkName: feedSource.dataset.feedSourceAction,
          groupName: null,
          itemId: null,
        });
        return;
      }
      if (target.closest("[data-feed-back], [data-feed-clear]")) {
        event.preventDefault();
        const scope = target.closest("[data-feed-back]") ? state.route.scope : null;
        navigate({ view: "friends", scope, groupName: null, linkName: null, itemId: null });
        const fallback = root.querySelector("[data-feed-group-filter]") || root.querySelector('[data-feed-scope="all"]');
        fallback?.focus({ preventScroll: true });
        return;
      }
      if (target.closest("[data-feed-load-more]")) {
        event.preventDefault();
        const request = activeFeedRequest();
        if (request && feed.hasNext) loadFeed(request, { replace: false });
        return;
      }
      if (target.closest("[data-feed-retry], [data-feed-more-retry]")) {
        event.preventDefault();
        const request = activeFeedRequest();
        if (request) loadFeed(request, { replace: feed.retryReplace, force: true });
        return;
      }
      const feedOpen = target.closest("[data-feed-open]");
      if (feedOpen) {
        event.preventDefault();
        feedOpen.focus({ preventScroll: true });
        navigate({ itemId: feedOpen.dataset.feedOpen });
        return;
      }
      const feedToggle = target.closest("[data-feed-toggle], [data-feed-detail-toggle]");
      if (feedToggle) {
        event.preventDefault();
        const item =
          feed.items.find((entry) => entry.id === feedToggle.dataset.feedId) ||
          state.feedDetails.get(feedToggle.dataset.feedId);
        const field = feedToggle.dataset.feedToggle || feedToggle.dataset.feedDetailToggle;
        if (!item) return;
        const next = field === "favorite" ? !item.favorite : field === "later" ? !item.readLater : !item.read;
        setFeedFlag(item.id, field, next);
        return;
      }
      const openDialogButton = target.closest("[data-links-open-dialog]");
      if (openDialogButton) {
        event.preventDefault();
        showDialog(document.getElementById(openDialogButton.dataset.linksOpenDialog));
        return;
      }
      const copyButton = target.closest("[data-links-copy]");
      if (copyButton) {
        event.preventDefault();
        const label = copyButton.querySelector("[data-apply-site-copy-label]");
        const result = (message, type) => {
          if (signal.aborted) return;
          if (!label) return toast(message, type);
          const status = copyButton.closest("[data-apply-site-copy]")?.querySelector("[data-apply-site-copy-status]");
          label.textContent = message;
          if (status) status.textContent = message;
          globalThis.clearTimeout(siteCopyTimers.get(copyButton));
          const timer = globalThis.setTimeout(() => {
            label.textContent = label.dataset.applySiteCopyLabel;
            if (status) status.textContent = "";
            siteCopyTimers.delete(copyButton);
          }, 1800);
          siteCopyTimers.set(copyButton, timer);
        };
        copyText(copyButton.dataset.linksCopy || "", copyButton.closest("dialog") || undefined)
          .then(() => result("已复制", "success"), () => result("复制失败", "error"));
        return;
      }
      const switchType = target.closest("[data-apply-switch-type]");
      if (switchType) {
        const form = switchType.closest("[data-link-apply-form]");
        if (!form || state.applyBusy) return;
        const type = form.elements.namedItem("type");
        if (type.value === switchType.dataset.applySwitchType) return;
        type.value = switchType.dataset.applySwitchType;
        cancelApplyIdentification();
        saveApplyFields(form);
        for (const entry of form.querySelectorAll("[data-apply-field-error]")) entry.textContent = "";
        for (const entry of form.querySelectorAll('[aria-invalid="true"]')) entry.removeAttribute("aria-invalid");
        state.applyInvalidField = "";
        applyStatus("");
        showCaptchaError("");
        renderApplyCapability();
        root.querySelector("[data-apply-scroll]")?.scrollTo({ top: 0 });
        root.querySelector("[data-apply-dialog-title]")?.focus({ preventScroll: true });
        return;
      }
      if (target.closest("[data-apply-draft-edit]")) {
        state.applyDraft = false;
        root.querySelector("[data-links-board-draft]")?.setAttribute("hidden", "");
        applyStatus("");
        renderApplyReceipt();
        renderApplyCapability();
        root.querySelector("[data-apply-scroll]")?.scrollTo({ top: 0 });
        root.querySelector('#links-apply-url')?.focus({ preventScroll: true });
        return;
      }
      if (target.closest("[data-apply-again]")) {
        state.applyComplete = false;
        state.applyResult = "";
        state.captchaAttempted = false;
        renderApplyReceipt();
        renderApplyCapability();
        root.querySelector("[data-apply-scroll]")?.scrollTo({ top: 0 });
        root.querySelector('[data-link-apply-form] [name="url"]')?.focus({ preventScroll: true });
        return;
      }
      if (capabilities.canManage && target.closest("[data-apply-identify]:not([hidden]):not(:disabled)")) {
        event.preventDefault();
        identifyApplySite();
        return;
      }
      if (target.closest("[data-apply-captcha-refresh]")) {
        event.preventDefault();
        if (!state.applyBusy) refreshApplyCaptcha();
        return;
      }
      const draftAction = target.closest("[data-apply-copy], [data-apply-destination-fallback]");
      if (draftAction && (draftAction.tagName !== "A" || plainClick(event))) {
        event.preventDefault();
        if (draftAction.matches("[data-apply-destination-fallback]")) {
          followApplyDestination(draftAction);
          return;
        }
        const output = root.querySelector("[data-apply-markdown]");
        if (!output?.value) return;
        copyText(output.value, draftAction.closest("dialog") || undefined)
          .then(() => {
            if (signal.aborted || !applyDialog?.open || !state.applyDraft) return;
            if (draftAction.matches("[data-apply-board]") && root.dataset.linksCommentsEnabled === "true") {
              navigate({ view: "board" }, { scroll: true });
            } else if (draftAction.matches("[data-apply-destination]")) {
              followApplyDestination(draftAction);
            } else {
              applyStatus("申请内容已复制。", "success");
            }
          })
          .catch(() => {
            if (signal.aborted || !applyDialog?.open || !state.applyDraft) return;
            if (draftAction.matches("[data-apply-board]")) {
              navigate({ view: "board" }, { scroll: true });
              toast("复制失败，请在留言板手动复制申请内容。", "error");
              return;
            }
            const fallbackLink = root.querySelector("[data-apply-destination-fallback]");
            if (fallbackLink) fallbackLink.hidden = false;
            applyStatus("复制失败，已选中申请内容，可手动复制。", "error");
            output.focus();
            output.select();
          });
      }
    },
    { signal },
  );

  function handleViewAction(event, target) {
    const viewLink = target.closest("[data-links-view-link]");
    if (viewLink && plainClick(event)) {
      event.preventDefault();
      const view = viewLink.dataset.linksViewLink;
      navigate({ view: view === "links" ? null : view }, { announce: false, scroll: view === "board" });
      return true;
    }
    const applyOpener = target.closest("[data-apply-open]");
    if (applyOpener && (applyOpener.tagName !== "A" || plainClick(event))) {
      if (!applyDialog) return true;
      if (!applyDialog.open) {
        applyOpener.focus({ preventScroll: true });
        if (!showDialog(applyDialog)) return true;
        state.applyReturnFocus = applyOpener;
        motion.revealDialog(applyDialog);
        renderApplyCapability();
        const initialFocus = state.applyComplete ? "[data-apply-receipt]" : state.applyDraft ? "[data-apply-output]" : "[autofocus]";
        applyDialog.querySelector(initialFocus)?.focus({ preventScroll: true });
      }
      event.preventDefault();
      return true;
    }
    return false;
  }

  dock?.addEventListener("click", (event) => {
    if (event.target instanceof Element) handleViewAction(event, event.target);
  }, { signal });

  root.addEventListener(
    "input",
    (event) => {
      const form = event.target.closest?.("[data-link-apply-form]");
      if (form) {
        const error = form.querySelector(`[data-apply-field-error="${CSS.escape(event.target.name || "")}"]`);
        if (error) error.textContent = "";
        if (state.applyInvalidField && event.target.name === state.applyInvalidField) {
          state.applyInvalidField = "";
          applyStatus("");
        }
        event.target.removeAttribute("aria-invalid");
        if (event.target.matches('[name="url"]')) {
          cancelApplyIdentification();
        }
        if (event.target.matches('[name="captchaCode"]')) showCaptchaError("");
        if (!event.target.matches('[name="captchaCode"]')) saveApplyFields(form);
      }
    },
    { signal },
  );

  root.addEventListener(
    "change",
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLSelectElement || target instanceof HTMLInputElement)) return;
      if (target.matches("[data-feed-group-filter]")) {
        navigate({ view: "friends", groupName: target.value, linkName: null, itemId: null });
      } else if (target.matches("[data-feed-filter]")) {
        const group = root.querySelector("[data-feed-group-filter]")?.value;
        navigate({
          view: "friends",
          groupName: target.value ? null : group,
          linkName: target.value,
          itemId: null,
        });
      } else {
        const form = target.closest("[data-link-apply-form]");
        if (form) {
          if (!target.matches('[name="captchaCode"]')) saveApplyFields(form);
        }
      }
    },
    { signal },
  );

  root.addEventListener(
    "submit",
    (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || !form.matches("[data-link-apply-form]")) return;
      event.preventDefault();
      submitApplyForm(form);
    },
    { signal },
  );

  root.addEventListener(
    "reset",
    (event) => {
      if (!(event.target instanceof HTMLFormElement) || !event.target.matches("[data-link-apply-form]")) return;
      cancelApplyIdentification();
      const form = event.target;
      schedulePageTimer(() => {
        for (const entry of form.querySelectorAll("[data-apply-field-error]")) entry.textContent = "";
        for (const entry of form.querySelectorAll('[aria-invalid="true"]')) entry.removeAttribute("aria-invalid");
        saveApplyFields(form);
        const status = root.querySelector("[data-apply-status]");
        if (status) status.hidden = true;
        renderApplyCapability();
      });
    },
    { signal },
  );

  const linkDialog = root.querySelector("[data-link-detail-dialog]");
  linkDialog?.addEventListener(
    "close",
    () => {
      if (!consumeProgrammaticDialogClose(linkDialog) && state.route.link)
        navigate({ link: null }, { announce: false });
    },
    { signal },
  );
  const feedDialog = root.querySelector("[data-feed-detail-dialog]");
  const applyDialog = root.querySelector("[data-apply-dialog]");
  for (const dialog of [linkDialog, feedDialog, applyDialog]) {
    dialog?.addEventListener("submit", (event) => {
      if (event.target.method !== "dialog") return;
      event.preventDefault();
      motion.closeDialog(dialog);
    }, { signal });
    dialog?.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented || !dialog.open) return;
      event.preventDefault();
      motion.closeDialog(dialog);
    }, { signal });
  }
  feedDialog?.addEventListener(
    "close",
    () => {
      const programmatic = consumeProgrammaticDialogClose(feedDialog);
      if (feedDialog.open) return;
      const previousFocus = state.feedReturnFocus;
      state.feedReturnFocus = null;
      if (!programmatic && state.route.itemId) navigate({ itemId: null }, { announce: false });
      // Native dialog focus restoration may target a row replaced while the
      // dialog was open. Restore only an orphaned/dialog focus, never another control.
      const active = document.activeElement;
      if (!active || active === document.body || feedDialog.contains(active)) {
        restoreFeedFocus(root.querySelector("[data-feed-list]"), previousFocus);
      }
    },
    { signal },
  );
  applyDialog?.addEventListener("close", () => {
    if (applyDialog.open) return;
    state.captchaAttempted = false;
    state.captchaId = "";
    state.captchaController?.abort();
    state.captchaController = null;
    cancelApplyIdentification();
    showCaptchaError("");
    const active = document.activeElement;
    const opener = state.applyReturnFocus;
    state.applyReturnFocus = null;
    if (active === document.body || applyDialog.contains(active)) {
      restoreTriggerFocus(opener);
    }
  }, { signal });
  applyDialog?.querySelector("[data-apply-scroll]")?.addEventListener("mousedown", (event) => {
    if (!plainClick(event)) return;
    // Let the click run before a focus change can scroll the WebKit dialog.
    if (event.target.closest?.("button:not(:disabled), a[href]")) event.preventDefault();
  }, { signal });
  window.addEventListener(
    "popstate",
    () => {
      if (!isSameLinksResource(mountedUrl, window.location.href)) return;
      if (applyDialog?.open) applyDialog.close();
      normalizeLocation();
      render();
      if (state.route.view === "board") focusBoard();
      else directory?.restoreOverview?.();
    },
    { signal },
  );

  mountApplyFields(applyForm);
  root.querySelector("button[data-apply-open]")?.removeAttribute("hidden");
  const initial = normalizeLocation();
  render();
  if (state.route.view === "board") focusBoard();
  if (initial.notes.length) schedulePageTimer(() => initial.notes.forEach((note) => toast(note)), 240);
  resolveCapabilities();

  return () => {
    lifecycle.abort();
    mergedSignal.clear();
    for (const timer of transientTimers) globalThis.clearTimeout(timer);
    for (const frame of pendingFrames) cancelAnimationFrame(frame);
    for (const dialog of [applyDialog, linkDialog, feedDialog]) {
      if (dialog?.open) dialog.close();
    }
    state.feedDetails.clear();
    state.autoMarked.clear();
    state.feedFlagChanges.clear();
    feed.controller?.abort();
    state.identifyController?.abort();
    state.captchaController?.abort();
    globalThis.clearTimeout(state.boardFocusTimer);
    globalThis.clearTimeout(state.boardSettleTimer);
    globalThis.clearTimeout(state.boardFinalSettleTimer);
    for (const timer of siteCopyTimers.values()) globalThis.clearTimeout(timer);
    state.boardInteractionController?.abort();
  };
}
