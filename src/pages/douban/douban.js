import { createHistoryRecord, updateHistoryRecord } from "swup";
import "./douban.css";
import { skyDebug } from "../../common/js/debug.js";
import { fetchWithTimeout } from "../../common/js/http.js";
import { createPage } from "../../common/js/page.js";
import { MEDIA, createCard, createEl, icon, showReader } from "./exhibit.js";

const page = createPage();
export const { mount, registerAlpine } = page;

const API_BASE = "/apis/api.douban.moony.la/v1alpha1/doubanmovies";
const API_KEYS = ["dataType", "genre", "page", "size", "type", "status"];
const QUERY_KEYS = [...API_KEYS, "view"];
const JAVA_INT_MAX = 2147483647;
const MAX_PAGE_SIZE = 1000;
const DEFAULT_PAGE_SIZE = 11;
const STATUSES = ["done", "doing", "mark"];
const DEFAULT_STATUS_LABELS = ["已完成", "进行中", "计划中"];
const FEATURE_POSITIONS = ["lead", "second", "third", "fourth", "fifth"];

function defaults() {
  return { dataType: "", genre: "", page: 1, size: DEFAULT_PAGE_SIZE, type: "", status: "done", view: "gallery" };
}

function normalizeListResult(data) {
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    page: Number(data?.page || 1),
    totalPages: Number(data?.totalPages || 1),
    total: Number(data?.total || 0),
    hasPrevious: Boolean(data?.hasPrevious),
    hasNext: Boolean(data?.hasNext),
  };
}

function setHidden(el, hidden) {
  el.hidden = hidden;
}

function buildUrl(path, params) {
  const url = new URL(path, window.location.origin);
  Object.entries(params).forEach(([key, value]) => {
    if (value != null && value !== "") url.searchParams.set(key, value);
  });
  return url;
}

function parseBoundedPositiveInteger(value, fallback, max) {
  if (value == null || value === "") return { value: fallback, normalized: false };

  const raw = String(value);
  if (!/^[1-9]\d*$/.test(raw)) return { value: fallback, normalized: true };

  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed > max) return { value: fallback, normalized: true };
  return { value: parsed, normalized: false };
}

function maxPageForSize(size) {
  return Math.floor(JAVA_INT_MAX / size) + 1;
}

function readQueryState() {
  const params = new URL(window.location.href).searchParams;
  const sizeResult = parseBoundedPositiveInteger(params.get("size"), DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  const pageResult = parseBoundedPositiveInteger(params.get("page"), 1, maxPageForSize(sizeResult.value));
  const requestedStatus = params.get("status") || "done";
  const requestedView = params.get("view") || "gallery";
  const status = STATUSES.includes(requestedStatus) ? requestedStatus : "done";
  const view = requestedView === "list" ? "list" : "gallery";

  return {
    state: {
      dataType: params.get("dataType") || "",
      genre: params.get("genre") || "",
      page: pageResult.value,
      size: sizeResult.value,
      type: params.get("type") || "",
      status,
      view,
    },
    normalized: sizeResult.normalized || pageResult.normalized || status !== requestedStatus || view !== requestedView,
  };
}

function syncQueryState(state, method = "push") {
  const url = new URL(window.location.href);
  for (const key of QUERY_KEYS) {
    const value = state[key];
    if (value == null || value === "" || (key === "view" && value === "gallery")) {
      url.searchParams.delete(key);
    } else {
      url.searchParams.set(key, String(value));
    }
  }

  const nextUrl = `${url.pathname}${url.search}${url.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl === currentUrl) return;

  if (method === "replace") updateHistoryRecord(nextUrl);
  else createHistoryRecord(nextUrl);
}

function filterButton(type, label, glyph, count, className) {
  const button = createEl("button", className);
  button.type = "button";
  button.dataset.doubanFilter = "type";
  button.dataset.value = type;
  if (glyph) button.append(icon(glyph));
  button.append(createEl("span", "", label));
  if (count != null) button.append(createEl("strong", "", count));
  return button;
}

function pageNumbers(current, last) {
  if (last <= 6) return Array.from({ length: last }, (_, index) => index + 1);
  const start = Math.max(2, Math.min(current - 1, last - 3));
  return [1, ...(start > 2 ? [null] : []), start, start + 1, start + 2, ...(start + 2 < last - 1 ? [null] : []), last];
}

function renderPager(element, result, busy, onPage) {
  element.hidden = busy || result.totalPages <= 1;
  if (result.totalPages <= 1) return;
  const { page: current, totalPages: last } = result;
  const button = (number, label, disabled, arrow) => {
    const btn = createEl("button", `btn btn-ghost${arrow ? " douban-page-arrow" : ""}`);
    btn.type = "button";
    btn.disabled = busy || disabled;
    btn.setAttribute("aria-label", label);
    if (arrow) btn.append(icon(arrow));
    else btn.textContent = String(number);
    if (!arrow && number === current) btn.setAttribute("aria-current", "page");
    btn.addEventListener("click", () => onPage(number));
    return btn;
  };

  const numbers = pageNumbers(current, last).map((number) =>
    number == null ? createEl("span", "douban-page-gap", "…") : button(number, `第 ${number} 页`, false),
  );
  element.replaceChildren(
    button(current - 1, "上一页", !result.hasPrevious, "icon-[heroicons--chevron-left]"),
    ...numbers,
    button(current + 1, "下一页", !result.hasNext, "icon-[heroicons--chevron-right]"),
    createEl("span", "douban-page-summary", `${current} / ${last}`),
  );
}

function initDoubanPage({ content, extras, signal }) {
  const root = content.querySelector(".douban-page");
  if (!root) return;

  const dockView = extras?.querySelector("[data-douban-dock-view]");
  const pagePathname = window.location.pathname;
  const initialQuery = readQueryState();
  const state = initialQuery.state;
  let itemsRequest = null;
  let genresRequest = null;
  let genresFailed = false;
  let typesFailed = false;
  let pagination = null;

  const els = Object.fromEntries(
    [
      "stats",
      "types",
      "genres",
      "collection",
      "grid",
      "feature",
      "mini",
      "list",
      "more",
      "compact-count",
      "total",
      "loading",
      "empty",
      "empty-title",
      "empty-description",
      "clear-filters",
      "error",
      "error-title",
      "error-description",
      "reset",
      "pagination",
      "reader",
      "note",
    ].map((key) => [
      key.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()),
      root.querySelector(`[data-douban-${key}]`),
    ]),
  );

  const showRouteNote = (message) => {
    els.note.textContent = message;
    els.note.hidden = !message;
  };

  const alternateView = () => state.view === "gallery" ? "list" : "gallery";

  const updateButtons = () => {
    if (dockView) {
      const next = alternateView();
      const label = next === "list" ? "切换到目录" : "切换到展馆";
      dockView.dataset.dockLabel = label;
      dockView.setAttribute("aria-label", label);
      for (const icon of dockView.querySelectorAll("[data-douban-view-icon]")) {
        icon.hidden = icon.dataset.doubanViewIcon !== next;
      }
    }
    const labels = (Object.hasOwn(MEDIA, state.type) && MEDIA[state.type].statuses) || DEFAULT_STATUS_LABELS;
    root.querySelectorAll("[data-douban-filter]").forEach((button) => {
      const filter = button.dataset.doubanFilter;
      const value = button.dataset.value;
      button.setAttribute("aria-pressed", String(state[filter] === value));
      if (filter === "status") button.textContent = labels[STATUSES.indexOf(value)];
    });
    const selected = els.types.querySelector('[aria-pressed="true"]');
    if (selected && els.types.scrollWidth > els.types.clientWidth) {
      const item = selected.getBoundingClientRect();
      const strip = els.types.getBoundingClientRect();
      if (item.right > strip.right) els.types.scrollLeft += item.right - strip.right + 8;
      else if (item.left < strip.left) els.types.scrollLeft -= strip.left - item.left + 8;
    }
  };

  const renderTypes = (remoteTypes) => {
    const counts = new Map((remoteTypes || []).map((type) => [type.key, type]));
    const types = new Set([...Object.keys(MEDIA), ...counts.keys()]);
    // Counts may arrive after keyboard navigation has already started.
    const stats = new Map([...els.stats.children].map((button) => [button.dataset.value, button]));
    for (const type of types) {
      if (typeof type !== "string" || !type) continue;
      const count = remoteTypes ? (counts.get(type)?.doubanCount ?? 0) : "—";
      if (stats.has(type)) {
        stats.get(type).querySelector("strong").textContent = count;
        continue;
      }
      const known = Object.hasOwn(MEDIA, type) ? MEDIA[type] : null;
      const label = known?.label || counts.get(type)?.name || type;
      const glyph = known?.icon || "icon-[heroicons--archive-box]";
      els.types.append(filterButton(type, label, glyph, null, "btn btn-ghost"));
      els.stats.append(filterButton(type, label, glyph, count, "douban-stat"));
    }
    updateButtons();
  };

  const openReader = (record) => showReader(els.reader, record);
  const renderLayout = (result) => {
    const gallery = state.view === "gallery";
    const showMore = gallery && result.items.length > FEATURE_POSITIONS.length;
    els.compactCount.hidden = showMore || result.items.length === 0;
    els.more.hidden = !showMore;
    els.feature.hidden = !gallery;
    els.list.hidden = gallery;

    // 只在首次进入某个视图时创建卡片，切回时保留封面与加载状态。
    if (gallery && !els.feature.childElementCount) {
      const featured = result.items.slice(0, FEATURE_POSITIONS.length);
      const more = result.items.slice(FEATURE_POSITIONS.length);
      els.feature.classList.toggle("douban-feature-partial", featured.length < FEATURE_POSITIONS.length);
      els.feature.append(...featured.map((item, index) => createCard(item, FEATURE_POSITIONS[index], openReader)));
      els.mini.append(...more.map((item) => createCard(item, "mini", openReader)));
    } else if (!gallery && !els.list.childElementCount) {
      els.list.append(...result.items.map((item) => createCard(item, "list", openReader)));
    }
  };

  const focusCollection = () => {
    els.collection.tabIndex = -1;
    els.collection.focus({ preventScroll: true });
  };

  const goToPage = (next) => {
    if (
      itemsRequest ||
      !pagination ||
      next === state.page ||
      next < 1 ||
      next > pagination.totalPages ||
      next > maxPageForSize(state.size)
    )
      return;
    state.page = next;
    showRouteNote("");
    syncQueryState(state);
    focusCollection();
    window.scrollTo({ top: 0, behavior: "instant" });
    void loadItems();
  };

  const updatePaginationButtons = () => {
    if (pagination) renderPager(els.pagination, pagination, Boolean(itemsRequest), goToPage);
  };

  const renderItems = (result) => {
    // 仅复用当前结果集，翻页或更换筛选后两个视图一起失效。
    els.feature.replaceChildren();
    els.mini.replaceChildren();
    els.list.replaceChildren();
    const count = `共 ${result.total} 条记录`;
    els.total.textContent = count;
    els.compactCount.textContent = count;
    renderLayout(result);
    const filtered = Boolean(state.type || state.genre || state.dataType || state.status !== "done");
    els.emptyTitle.textContent = filtered ? "没有符合条件的记录" : "暂无豆瓣记录";
    els.emptyDescription.textContent = filtered ? "试试其他类型、收藏状态或题材。" : "收藏档案还没有内容。";
    setHidden(els.clearFilters, !filtered);
    pagination = result;
    setHidden(els.grid, result.items.length === 0);
    setHidden(els.empty, result.items.length > 0);
  };

  const renderError = (error) => {
    pagination = null;
    const status = Number(error?.status || 0);
    let title = "记录加载失败";
    let description = "暂时无法读取收藏档案，请重试。";
    let canReset = false;

    if (error?.code === "page-out-of-range") {
      title = "列表页码已变化";
      description = "请重新加载，或恢复默认筛选后查看。";
      canReset = true;
    } else if (status === 400 || status === 404) {
      title = "筛选条件不可用";
      description = "请恢复默认筛选后重试。";
      canReset = true;
    }

    els.errorTitle.textContent = title;
    els.errorDescription.textContent = description;
    setHidden(els.reset, !canReset);
    setHidden(els.error, false);
    skyDebug.warn("douban", "列表加载失败", { status, error });
  };

  const loadItems = async () => {
    itemsRequest?.abort();
    const request = new AbortController();
    itemsRequest = request;
    const query = Object.fromEntries(API_KEYS.map((key) => [key, state[key]]));

    els.collection.setAttribute("aria-busy", "true");
    if (els.empty.contains(document.activeElement) || els.error.contains(document.activeElement)) focusCollection();
    setHidden(els.loading, false);
    setHidden(els.error, true);
    setHidden(els.empty, true);
    setHidden(els.grid, true);
    setHidden(els.pagination, true);
    updatePaginationButtons();

    try {
      // Correct an old link once. A late response must not replace a newer filter or URL.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const response = await fetchWithTimeout(buildUrl(API_BASE, query), { signal: request.signal }, 15000);
        if (!response.ok) {
          const error = new Error(`HTTP ${response.status}`);
          error.status = response.status;
          throw error;
        }
        const result = normalizeListResult(await response.json());
        if (signal.aborted || request.signal.aborted || itemsRequest !== request) return;
        const lastPage = Math.max(result.totalPages, 1);
        if (result.items.length === 0 && Number.isSafeInteger(lastPage) && result.page > lastPage) {
          if (attempt > 0) {
            const error = new Error("Douban page changed during correction");
            error.code = "page-out-of-range";
            throw error;
          }
          query.page = lastPage;
          state.page = lastPage;
          syncQueryState(state, "replace");
          showRouteNote("原页码已变化，已定位到有效页。");
          continue;
        }
        renderItems(result);
        state.page = result.page;
        if (result.page !== query.page) syncQueryState(state, "replace");
        break;
      }
    } catch (error) {
      if (signal.aborted || request.signal.aborted || itemsRequest !== request) return;
      renderError(error);
    } finally {
      if (itemsRequest === request) {
        itemsRequest = null;
        if (!signal.aborted) {
          els.collection.setAttribute("aria-busy", "false");
          setHidden(els.loading, true);
          updatePaginationButtons();
        }
      }
    }
  };

  const loadGenres = async () => {
    genresRequest?.abort();
    genresFailed = false;
    const request = new AbortController();
    genresRequest = request;
    const renderGenres = (list) => {
      const names = new Set(list.map((item) => (typeof item === "string" ? item : item?.name)).filter(Boolean));
      if (state.genre) names.add(state.genre);
      els.genres.replaceChildren(new Option("全部题材", ""), ...[...names].map((name) => new Option(name, name)));
      els.genres.value = state.genre;
      els.genres.disabled = names.size === 0;
    };
    renderGenres([]);
    try {
      const response = await fetchWithTimeout(buildUrl(`${API_BASE}/-/genres`, { type: state.type }), { signal: request.signal }, 12000);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const genres = await response.json();
      if (!signal.aborted && genresRequest === request) renderGenres(Array.isArray(genres) ? genres : []);
    } catch {
      // A deep-linked topic stays clearable if the option request fails.
      if (!signal.aborted && genresRequest === request) genresFailed = true;
    } finally {
      if (genresRequest === request) genresRequest = null;
    }
  };

  const loadTypes = async () => {
    typesFailed = false;
    try {
      const response = await fetchWithTimeout(`${API_BASE}/-/types`, { signal }, 12000);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const types = await response.json();
      if (!signal.aborted && Array.isArray(types)) renderTypes(types);
    } catch {
      // Known media remain available with their count pending or unavailable.
      if (!signal.aborted) typesFailed = true;
    }
  };

  const change = (patch, historyMode = "push") => {
    const mediaChanged = Object.hasOwn(patch, "type") && patch.type !== state.type;
    const queryChanged = API_KEYS.some((key) => Object.hasOwn(patch, key) && patch[key] !== state[key]);
    const viewChanged = Object.hasOwn(patch, "view") && patch.view !== state.view;
    Object.assign(state, patch);
    if (historyMode !== "none") syncQueryState(state, historyMode);
    if (!queryChanged && !viewChanged) return false;
    // 历史导航可能替换或隐藏原卡片，先关闭旧详情再把焦点交给稳定的收藏区。
    if (els.reader.open) {
      els.reader.close();
      focusCollection();
    }
    showRouteNote("");
    updateButtons();
    if (mediaChanged) void loadGenres();
    else els.genres.value = state.genre;
    if (queryChanged) void loadItems();
    else if (pagination && !itemsRequest) renderLayout(pagination);
    return queryChanged;
  };

  const restoreQueryState = () => {
    if (window.location.pathname !== pagePathname) return;
    const query = readQueryState();
    change(query.state, query.normalized ? "replace" : "none");
  };

  root.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest("[data-douban-retry]")) {
        if (genresFailed) void loadGenres();
        if (typesFailed) void loadTypes();
        void loadItems();
        return;
      }
      if (event.target.closest("[data-douban-reset], [data-douban-clear-filters]")) {
        const changed = change({ ...defaults(), size: state.size, view: state.view });
        if (!changed && !itemsRequest) void loadItems();
        return;
      }
      const button = event.target.closest("[data-douban-filter]");
      if (!button) return;
      const { doubanFilter: filter, value } = button.dataset;
      if (value === state[filter]) return;
      if (filter === "type") change({ type: value, genre: "", page: 1 });
      else if (filter === "status") change({ status: value, page: 1 });
      else if (filter === "view") change({ view: value });
    },
    { signal },
  );
  dockView?.addEventListener("click", () => change({ view: alternateView() }), { signal });
  els.genres.addEventListener("change", () => change({ genre: els.genres.value, page: 1 }), { signal });
  els.reader.addEventListener(
    "click",
    (event) => {
      if (event.target !== els.reader) return;
      const { left, right, top, bottom } = els.reader.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
        els.reader.close();
      }
    },
    { signal },
  );
  window.addEventListener("popstate", restoreQueryState, { signal });

  if (initialQuery.normalized) {
    syncQueryState(state, "replace");
    showRouteNote("链接中的筛选或页码已调整。");
    skyDebug.event("douban", "query:normalized", { page: state.page, size: state.size, status: state.status });
  }
  renderTypes(null);
  void loadTypes();
  void loadGenres();
  void loadItems();

  return () => {
    els.reader.close();
    itemsRequest?.abort();
    genresRequest?.abort();
    itemsRequest = null;
    genresRequest = null;
  };
}

page.onMount(initDoubanPage);
