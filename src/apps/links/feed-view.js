import { fetchWithTimeout } from "../../common/js/http.js";
import { LINK_FEED_CONSOLE_API, LINK_FEED_UNREAD_SUMMARY_API, PAGE_SIZE } from "./constants.js";
import {
  avatarInitial,
  buildCsrfHeaders,
  buildLinkFeedApiUrl,
  createTaskSignal,
  externalLink,
  feedClockFormatter,
  feedDay,
  feedKey,
  formatFeedFailure,
  httpError,
  icon,
  normalizeLinkFeedPage,
  resolveTaskError,
  responseMessage,
  routeFeedRequest,
  safeJsonResponse,
} from "./format.js";

// 一个标记的写入会影响当前筛选结果。详情保留与在途写入仍由各调用方判断。
function excludedFeedField(scope, item) {
  if (!item) return "";
  if (scope === "unread" && item.read) return "read";
  if (scope === "favorite" && !item.favorite) return "favorite";
  if (scope === "later" && !item.readLater) return "later";
  return "";
}

export function createLinksFeedController({
  root,
  signal,
  feedSources,
  feed,
  capabilities,
  state,
  syncFeedDialog,
  toast,
  normalizeLocation,
  render,
}) {
  let unreadSeq = 0;

  function activeFeedRequest() {
    return routeFeedRequest(state.route, capabilities);
  }

  function syncFeedAvatar(image) {
    if (signal.aborted || !image?.matches?.("[data-feed-avatar-image]") || !root.contains(image) || !image.complete) {
      return;
    }
    const loaded = image.naturalWidth > 0;
    image.hidden = !loaded;
    image.style.opacity = loaded ? "1" : "0";
    const fallback = image.nextElementSibling;
    if (fallback?.matches("[data-feed-avatar-fallback]")) fallback.hidden = loaded;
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
    const task = createTaskSignal(12000, signal);
    const { controller } = task;
    feed.controller = controller;
    const generation = ++feed.generation;
    const append = !replace;
    const isCurrentRequest = () => {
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
      const keepPublic =
        request.protectedMode &&
        request.scope === "all" &&
        feed.items.length > 0 &&
        (feed.publicPreviewKey || feed.key) === publicKey;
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
        signal: task.signal,
      });
      if (!isCurrentRequest()) return;
      if (task.isTimedOut()) throw task.timeoutError();
      if (!response.ok) throw httpError(response, await responseMessage(response));
      if (!safeJsonResponse(response)) throw httpError(response, "动态接口没有返回 JSON");
      const payload = await response.json();
      const page = normalizeLinkFeedPage(payload);
      if (!isCurrentRequest()) return;
      if (task.isTimedOut()) throw task.timeoutError();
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
          const field = excludedFeedField(request.scope, item);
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
      const failure = resolveTaskError(error, task);
      if (failure?.name === "AbortError") return;
      if (signal.aborted || controller.signal.aborted || generation !== feed.generation) return;
      feed.status = Number(failure?.status || 0) === 404 ? "disabled" : "error";
      feed.message = formatFeedFailure(failure);
      if (request.protectedMode && [401, 403].includes(Number(failure?.status || 0))) {
        capabilities.canReadFeed = false;
        capabilities.canManage = false;
        capabilities.status = Number(failure.status) === 401 ? "guest" : "denied";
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
        if (!signal.aborted) renderFeedResults(activeFeedRequest());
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

  function createFeedRow(item, request, day = "", startsDay = false, startsYear = false) {
    const row = document.createElement("li");
    row.className = "links-feed-row";
    row.dataset.feedItem = "";
    row.dataset.feedId = item.id;
    row.dataset.active = String(state.route.itemId === item.id);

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

  function renderFeedRows(list, request) {
    const rendered = (feed.renderedRows ??= []);
    let previousDay = null;
    let previousYear = "";
    feed.items.forEach((item, index) => {
      const day = feedDay(item.publishedAt);
      const year = day.slice(0, 4);
      const startsDay = day !== previousDay;
      const startsYear = year !== previousYear;
      previousDay = day;
      if (year) previousYear = year;
      const controls = request.protectedMode
        ? [
            item.read,
            item.favorite,
            item.readLater,
            state.route.itemId === item.id,
            ...["read", "favorite", "later"].map((field) => state.feedActionBusy.has(`${item.id}:${field}`)),
          ].join("/")
        : "public";
      const old = rendered[index];
      if (old?.item === item && old.controls === controls && old.startsDay === startsDay && old.startsYear === startsYear)
        return;
      const row = createFeedRow(item, request, day, startsDay, startsYear);
      if (list.children[index]) list.replaceChild(row, list.children[index]);
      else list.appendChild(row);
      for (const image of row.querySelectorAll("[data-feed-avatar-image]")) syncFeedAvatar(image);
      rendered[index] = { item, controls, startsDay, startsYear };
    });
    while (list.children.length > feed.items.length) list.removeChild(list.lastElementChild);
    rendered.length = feed.items.length;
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
      const field = excludedFeedField(state.route.scope, previous);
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
    const active = document.activeElement;
    const rowCount = list?.childElementCount ?? 0;
    const keyboard = active?.matches(":focus-visible");
    const appendFocused =
      keyboard && (active === loadMore || (active.matches("[data-feed-more-retry]") && root.contains(active)));
    const retryFocused = keyboard && (active === retry || active === stateTitle);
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
    const showState =
      (!appendError && ["error", "disabled", "empty"].includes(feed.status)) || (waiting && feed.items.length === 0);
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
      if (stateDescription && stateDescription.textContent !== panelDescription)
        stateDescription.textContent = panelDescription;
      if (spinner) spinner.hidden = !["loading", "permission"].includes(feed.status);
      if (clearFilter) clearFilter.hidden = !(feed.status === "empty" && (request.groupName || request.linkName));
      if (retry) retry.hidden = !["error", "disabled"].includes(feed.status);
    }
    if (list) {
      const keepServerRows =
        list.dataset.feedSsrKey &&
        list.dataset.feedSsrKey === (feed.publicPreviewKey || feed.key) &&
        (capabilities.status === "checking" || feed.publicPreviewKey) &&
        list.children.length === feed.items.length;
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
      // 请求中保留键盘焦点，loadFeed 的并发保护负责拦截重复激活。
      loadMore.disabled = feed.status === "loading" && !appendFocused;
      if (feed.status === "loading") loadMore.setAttribute("aria-disabled", "true");
      else loadMore.removeAttribute("aria-disabled");
      const label = feed.status === "loading" && !feed.replacing ? "正在加载…" : "加载更多";
      if (loadMore.textContent !== label) loadMore.textContent = label;
    }
    restoreFeedFocus(list, previousFocus);
    if ((appendFocused || retryFocused) && !signal.aborted) {
      let next;
      if (showState) {
        next = retry && !retry.hidden ? retry : stateTitle;
        if (next === stateTitle && stateTitle) stateTitle.tabIndex = -1;
      } else if (appendError) {
        next = appendStatus?.querySelector("[data-feed-more-retry]");
      } else if (appendFocused && !loadMore?.hidden && rowCount === list?.childElementCount) {
        next = loadMore;
      } else {
        const row = list?.children[retryFocused ? 0 : rowCount] || list?.lastElementChild;
        next = row?.querySelector(".links-feed-title");
      }
      if (next && next !== active) next.focus();
    }
    syncFeedDialog(
      feed.publicPreviewKey ||
        (request.protectedMode && feed.key !== feedKey(request) && !state.feedDetails?.has(state.route.itemId))
        ? null
        : request,
    );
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
        const options = document.createDocumentFragment();
        for (const source of feedSources.values()) {
          if (!groupKey || source.groupKey === groupKey) {
            const option = new Option(source.name || "未命名友链", source.key);
            option.title = option.text;
            options.append(option);
          }
        }
        filter.length = 1;
        filter.append(options);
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
        const filterField = excludedFeedField(state.route.scope, current);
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

  return {
    activeFeedRequest,
    syncFeedAvatar,
    renderFeedView,
    refreshUnreadCount,
    ensureFeed,
    loadFeed,
    restoreFeedFocus,
    renderFeedResults,
    setFeedFlag,
  };
}
