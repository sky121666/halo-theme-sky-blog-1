import { combineSignals, createTimeoutSignal } from "../../common/js/http.js";
import { readSubscriptionUrls } from "./application.js";
import {
  DIRECTORY_STATUSES,
  LINK_FEED_API,
  LINK_FEED_CONSOLE_API,
  MANAGED_QUERY_KEYS,
  PAGE_SIZE,
  VALID_SCOPES,
  VALID_VIEWS,
} from "./constants.js";

export function stringValue(value) {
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

export function parseLinksState(source) {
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
    if (
      statusFilter === false ||
      context.showLinkStatus === false ||
      !DIRECTORY_STATUSES.has(state.directoryStatus)
    ) {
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

export function historyPath(url) {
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

export function resolveMetadataUrl(value, baseUrl) {
  const address = stringValue(value);
  if (!address) return "";
  try {
    const url = new URL(address, baseUrl);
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

export function feedKey({ groupName = "", linkName = "", scope = "all", protectedMode = false } = {}) {
  const mode = protectedMode ? "console" : "public";
  const scoped = protectedMode && scope !== "all" ? `:${scope}` : "";
  if (groupName) return `${mode}:group:${groupName}${scoped}`;
  if (linkName) return `${mode}:link:${linkName}${scoped}`;
  return `${mode}:${VALID_SCOPES.has(scope) ? scope : "all"}`;
}

export function routeFeedRequest(state, capabilities) {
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

export function safeJsonResponse(response) {
  return String(response?.headers?.get?.("content-type") || "")
    .toLowerCase()
    .includes("json");
}

export async function responseMessage(response) {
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

export function httpError(response, message = "") {
  const error = new Error(message || `HTTP ${response?.status || 0}`);
  error.status = Number(response?.status || 0);
  return error;
}

export function formatFeedFailure(error) {
  const status = Number(error?.status || 0);
  if (error?.name === "TimeoutError") return "请求超时，请重试。";
  if (status === 404) return "站点暂未开放订阅动态。";
  if (status === 429) return "动态请求过于频繁，请稍后重试。";
  if (status >= 500) return "动态服务暂时不可用，请稍后重试。";
  return "动态加载失败，请重试。";
}

/**
 * 组合可手动取消的 AbortController 与共享 http.js 超时信号。
 */
export function createTaskSignal(timeoutMs, parentSignal) {
  const manual = new AbortController();
  const timeout = createTimeoutSignal(parentSignal, timeoutMs);
  const merged = combineSignals(manual.signal, timeout.signal);
  return {
    controller: manual,
    signal: merged.signal,
    isTimedOut() {
      if (manual.signal.aborted || parentSignal?.aborted) return false;
      return merged.signal?.reason?.name === "TimeoutError" || merged.signal?.aborted === true;
    },
    timeoutError(cause) {
      if (merged.signal?.reason?.name === "TimeoutError") return merged.signal.reason;
      const err =
        cause !== undefined
          ? new Error(`Request timed out after ${timeoutMs}ms`, { cause })
          : new Error(`Request timed out after ${timeoutMs}ms`);
      err.name = "TimeoutError";
      return err;
    },
    dispose() {
      merged.clear();
      timeout.clear();
    },
  };
}

export function resolveTaskError(error, taskOrSignal) {
  if (taskOrSignal && typeof taskOrSignal.isTimedOut === "function") {
    return taskOrSignal.isTimedOut() ? taskOrSignal.timeoutError(error) : error;
  }
  return taskOrSignal?.reason?.name === "TimeoutError" ? taskOrSignal.reason : error;
}

export function formatDate(value) {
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
export const feedClockFormatter = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function feedDay(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.valueOf()) ? feedDayFormatter.format(date) : "";
}

export async function copyText(text, container = document.body) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  const previous = document.activeElement;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "readonly");
  textarea.style.position = "fixed";
  textarea.style.insetInlineStart = "-9999px";
  container.appendChild(textarea);
  try {
    textarea.select();
    if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
    return true;
  } finally {
    const restore = document.activeElement === textarea && previous?.isConnected;
    textarea.remove();
    if (restore) previous.focus({ preventScroll: true });
  }
}

export function icon(className) {
  const node = document.createElement("span");
  node.className = className;
  node.setAttribute("aria-hidden", "true");
  return node;
}

export function avatarInitial(name) {
  return name?.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() || "";
}

export function externalLink(href, className = "") {
  const link = document.createElement("a");
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.className = className;
  return link;
}

export function plainClick(event) {
  return (
    event.button === 0 &&
    !event.defaultPrevented &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}
