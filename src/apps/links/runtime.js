/**
 * 友链中心运行时编排入口。
 * 常量、格式化/路由规范化、目录/元数据抓取、RSS 动态、申请表单与详情弹窗已拆分至同目录子模块。
 */

import { createHistoryRecord, updateHistoryRecord } from "swup";
import { combineSignals } from "../../common/js/http.js";
import { mountApplyAvatar, mountApplyFields } from "./application-fields.js";
import { createLinksApplyController } from "./apply-view.js";
import { gatherRouteContext, readFeedSources, readLinkCatalog, readPrefetchedFeed } from "./catalog.js";
import {
  CURRENT_USER_API,
  LINK_AI_STATUS_API,
  LINK_CORE_API,
  LINK_DETAIL_API,
  LINK_FEED_API,
  LINK_FEED_CONSOLE_API,
  LINK_FEED_DISCOVERY_API,
  MANAGED_QUERY_KEYS,
  PAGE_SIZE,
  USER_PERMISSIONS_API,
} from "./constants.js";
import { createLinksDialogs } from "./dialogs.js";
import { bindLinksEvents } from "./events.js";
import { createLinksFeedController } from "./feed-view.js";
import { isSameLinksResource } from "./history.js";
import {
  applyLinksStateToUrl,
  buildCsrfHeaders,
  buildLinkFeedApiUrl,
  buildPluginLinkPayload,
  createTaskSignal,
  feedKey,
  historyPath,
  httpError,
  normalizeHttpUrl,
  normalizeLinkCapabilities,
  normalizeLinkFeedPage,
  normalizeLinksState,
  normalizeLinksUrl,
  parseLinksState,
  resolveTaskError,
  responseMessage,
  safeJsonResponse,
  sanitizePlainText,
  stringValue,
} from "./format.js";
import { mountLinksDialogMotion, mountLinksViewIndicator } from "./visual-motion.js";

export {
  CURRENT_USER_API,
  LINK_CORE_API,
  LINK_DETAIL_API,
  LINK_FEED_API,
  LINK_FEED_CONSOLE_API,
  LINK_FEED_DISCOVERY_API,
  MANAGED_QUERY_KEYS,
  PAGE_SIZE,
  USER_PERMISSIONS_API,
  applyLinksStateToUrl,
  buildCsrfHeaders,
  buildLinkFeedApiUrl,
  buildPluginLinkPayload,
  normalizeHttpUrl,
  normalizeLinkCapabilities,
  normalizeLinkFeedPage,
  normalizeLinksState,
  normalizeLinksUrl,
  sanitizePlainText,
};

export function mountLinksApp({ content, extras, signal: pageSignal }, { mountDirectory, directoryCapabilities }) {
  const root = content.querySelector("[data-links-page]");
  if (!root || pageSignal.aborted) return undefined;
  const mountedUrl = window.location.href;

  const lifecycle = new AbortController();
  const mergedSignal = combineSignals(pageSignal, lifecycle.signal);
  const { signal } = mergedSignal;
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
  const linkDialog = root.querySelector("[data-link-detail-dialog]");
  const feedDialog = root.querySelector("[data-feed-detail-dialog]");
  const applyDialog = root.querySelector("[data-apply-dialog]");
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

  const sourceContext = gatherRouteContext(root, linkGroups, feedSources);
  const routeContext = () => ({
    ...sourceContext,
    canReadFeed: capabilities.status === "checking" ? undefined : capabilities.canReadFeed,
  });
  let directoryBeforeSearch;
  let searchTimer;

  function writeRoute(route, replace) {
    const current = new URL(window.location.href);
    const path = historyPath(applyLinksStateToUrl(current, route));
    if (historyPath(current) === path) return;
    if (replace) updateHistoryRecord(path);
    else createHistoryRecord(path);
  }

  // 输入时立即筛选，只合并地址栏写入，避免连续退格耗尽 WebKit 的历史写入额度。
  function cancelSearchWrite() {
    globalThis.clearTimeout(searchTimer);
    searchTimer = undefined;
  }

  function flushSearchWrite() {
    if (searchTimer === undefined) return;
    cancelSearchWrite();
    if (isSameLinksResource(mountedUrl, window.location.href)) writeRoute(state.route, true);
  }

  window.addEventListener("popstate", cancelSearchWrite, { signal });
  document.addEventListener("swup:visit:start", flushSearchWrite, { signal });
  signal.addEventListener("abort", cancelSearchWrite, { once: true });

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

  let feedController;
  const dialogs = createLinksDialogs({
    root,
    signal,
    motion,
    links,
    feedSources,
    feed,
    capabilities,
    state,
    onSetFeedFlag: (...args) => feedController.setFeedFlag(...args),
  });

  feedController = createLinksFeedController({
    root,
    signal,
    feedSources,
    feed,
    capabilities,
    state,
    syncFeedDialog: dialogs.syncFeedDialog,
    toast,
    normalizeLocation,
    render,
  });

  const applyController = createLinksApplyController({
    root,
    signal,
    applyDialog,
    capabilities,
    state,
    manualSubmitLabel,
    updateApplyAvatar,
    setText: dialogs.setText,
  });

  function setRoute(nextRoute) {
    if (nextRoute.view !== state.route.view && applyDialog?.open) applyDialog.close();
    state.route = nextRoute;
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
    if (notice) {
      const hidden = Boolean(result.state.view || !requestedGroup || context.groups.has(requestedGroup));
      if (notice.hidden !== hidden) notice.hidden = hidden;
    }
    return result;
  }

  function normalizeLocation({ announce = false } = {}) {
    const result = normalizeRoute(parseLinksState(window.location.href));
    writeRoute(result.state, true);
    setRoute(result.state);
    if (announce) result.notes.forEach((note) => toast(note));
    return result;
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

  function commitRoute(nextState, { replace = false, scroll = false, announce = true, search = false } = {}) {
    if (replace) cancelSearchWrite();
    else flushSearchWrite();
    const result = normalizeRoute(nextState);
    if (search && result.state.q) searchTimer = globalThis.setTimeout(flushSearchWrite, 160);
    else writeRoute(result.state, replace);
    const directoryOnly = search && !state.route.view && !state.route.link;
    if (scroll && applyDialog?.open) applyDialog.close();
    setRoute(result.state);
    if (announce) result.notes.forEach((note) => toast(note));
    if (directoryOnly) directory?.render(state.route, { searchOnly: true });
    else render();
    if (scroll) {
      if (result.state.view === "board") focusBoard({ smooth: true, moveFocus: true });
      else {
        schedulePageFrame(() => {
          if (signal.aborted || state.route.view !== result.state.view) return;
          if (result.state.view === "apply") {
            root.querySelector("#links-apply-title")?.focus({ preventScroll: true });
          }
          root.scrollIntoView({ behavior: scrollBehavior(true), block: "start" });
        });
      }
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
    if (q === (route.q || "") || !isSameLinksResource(mountedUrl, window.location.href)) return;
    if (!route.q) directoryBeforeSearch = route;
    const restore =
      !q &&
      directoryBeforeSearch?.group === route.group &&
      directoryBeforeSearch?.directoryView === route.directoryView &&
      directoryBeforeSearch?.directoryStatus === route.directoryStatus;
    navigate(
      { view: null, q, link: null, directoryPage: restore ? directoryBeforeSearch?.directoryPage : null },
      { replace: true, announce: false, search: true },
    );
    if (!q) directoryBeforeSearch = undefined;
  }

  function filterDirectoryStatus(directoryStatus) {
    navigate(
      {
        view: null,
        directoryStatus,
        directoryPage: null,
        link: null,
        directoryView: state.route.group ? state.route.directoryView : "list",
      },
      { announce: false },
    );
  }

  function renderPanels() {
    const view = state.route.view === "friends" || state.route.view === "apply" ? state.route.view : "links";
    const activeTab =
      state.route.view === "board" && tabs.some((tab) => tab.dataset.linksViewLink === "board") ? "board" : view;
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
    dialogs.syncLinkDialog();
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
      dialogs.syncLinkDialog();
      feedController.renderFeedView();
    } else {
      dialogs.syncFeedDialog(null);
      if (view === "apply") dialogs.syncLinkDialog();
      else renderLinksView();
    }
    applyController.renderApplyReceipt();
    applyController.renderApplyCapability();
  }

  async function refreshLinkAiStatus() {
    const status = root.querySelector("[data-links-ai-status]");
    if (!status || !capabilities.canManage || state.aiStatusResolved) return;
    state.aiStatusResolved = true;
    const task = createTaskSignal(10000, signal);
    try {
      const response = await fetch(LINK_AI_STATUS_API, {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: task.signal,
      });
      if (signal.aborted || task.controller.signal.aborted) return;
      if (task.isTimedOut()) throw task.timeoutError();
      if (!response.ok || !safeJsonResponse(response)) return;
      const payload = await response.json();
      if (signal.aborted || task.controller.signal.aborted) return;
      if (task.isTimedOut()) throw task.timeoutError();
      if (!capabilities.canManage || !payload?.commentApplicationRecognitionEnabled) return;
      const copy = root.querySelector("[data-links-ai-status-copy]");
      if (copy) {
        copy.textContent = payload.commentApplicationRecognitionOperational
          ? "AI 评论识别已开启"
          : "AI 评论识别已开启，模型暂不可用";
      }
      status.hidden = false;
    } catch (error) {
      const failure = resolveTaskError(error, task);
      if (failure?.name !== "AbortError") state.aiStatusResolved = false;
    } finally {
      task.dispose();
    }
  }

  async function resolveCapabilities() {
    if (state.capabilityPromise) return state.capabilityPromise;
    let currentTask;
    const promise = (async () => {
      const task = createTaskSignal(6000, signal);
      currentTask = task;
      try {
        const userResponse = await fetch(CURRENT_USER_API, {
          credentials: "same-origin",
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: task.signal,
        });
        if (signal.aborted) return null;
        if (task.isTimedOut()) throw task.timeoutError();
        if (userResponse.status === 401 || userResponse.status === 403 || userResponse.redirected) return null;
        if (!userResponse.ok) throw httpError(userResponse, await responseMessage(userResponse));
        if (!safeJsonResponse(userResponse)) throw httpError(userResponse, "当前用户接口没有返回 JSON");
        const payload = await userResponse.json();
        if (signal.aborted) return null;
        if (task.isTimedOut()) throw task.timeoutError();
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
          signal: task.signal,
        });
        if (signal.aborted) return null;
        if (task.isTimedOut()) throw task.timeoutError();
        if (!permissionResponse.ok) throw httpError(permissionResponse, await responseMessage(permissionResponse));
        if (!safeJsonResponse(permissionResponse)) throw httpError(permissionResponse, "权限接口没有返回 JSON");
        const permissions = await permissionResponse.json();
        if (signal.aborted) return null;
        if (task.isTimedOut()) throw task.timeoutError();
        return normalizeLinkCapabilities(permissions, user);
      } finally {
        task.dispose();
      }
    })();
    state.capabilityPromise = promise;
    try {
      const result = await promise;
      if (signal.aborted || state.capabilityPromise !== promise) return;
      if (currentTask?.isTimedOut()) throw currentTask.timeoutError();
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
        if (normalized.state.view === "friends" && !capabilities.canReadFeed && normalized.notes.length) {
          toast("当前仅可查看公开动态");
        }
      } else {
        render();
      }
      if (capabilities.canReadFeed) feedController.refreshUnreadCount();
      void refreshLinkAiStatus();
      const request = feedController.activeFeedRequest();
      if (request && (capabilities.canReadFeed || feed.key !== feedKey(request))) {
        feedController.ensureFeed(request);
      }
    } catch (error) {
      const failure = resolveTaskError(error, currentTask);
      if (signal.aborted || failure?.name === "AbortError") return;
      Object.assign(capabilities, {
        status: Number(failure?.status || 0) === 403 ? "denied" : "error",
        authenticated: Number(failure?.status || 0) !== 401,
        canReadFeed: false,
        canManage: false,
        error: failure?.message || String(failure),
      });
      const normalized = normalizeLinksState(state.route, routeContext());
      commitRoute(normalized.state, { replace: true, announce: false });
      const request = feedController.activeFeedRequest();
      if (request) feedController.ensureFeed(request);
    } finally {
      state.capabilityPromise = null;
    }
  }

  bindLinksEvents({
    root,
    dock,
    mountedUrl,
    signal,
    motion,
    directory,
    feed,
    capabilities,
    state,
    dialogs,
    feedController,
    applyController,
    linkDialog,
    feedDialog,
    applyDialog,
    schedulePageTimer,
    toast,
    normalizeLocation,
    commitRoute,
    navigate,
    focusBoard,
    render,
  });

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
    state.boardInteractionController?.abort();
  };
}
