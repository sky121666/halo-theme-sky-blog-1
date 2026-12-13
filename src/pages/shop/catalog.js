import { fetchWithTimeout } from "../../common/js/http.js";
import { mountContentDrawer, restoreTriggerFocus } from "../../common/js/modal-focus.js";
import { mountTabIndicator } from "../../common/js/tab-indicator.js";
import { buildCatalogUrl, readCatalogQuery, validateShopPrice } from "./catalog-query.js";

const viewKey = "sky-shop-view";
const searchDelay = 260;
const drawerId = "shop-filter-drawer";
const backdropId = "shop-filter-backdrop";

/**
 * 商品列表页交互：
 * - 无刷新局部更新（AbortController + fetch + history.pushState）；
 * - 桌面分类栏接入 data-motion-tabs，移动端分类随抽屉草稿应用；
 * - 桌面与移动端共用价格编辑器，确认后才提交；
 * - 排序弹层键盘切换零节点重绘。
 */
export function mountCatalog({ content, signal }) {
  const root = content.matches?.("[data-shop-catalog]") ? content : content.querySelector("[data-shop-catalog]");
  if (!root) return;

  const form = root.querySelector("[data-shop-filter]");
  const search = root.querySelector("[data-shop-search]");
  const clear = root.querySelector("[data-shop-search-clear]");
  const categoryInput = root.querySelector("[data-shop-category-input]");
  const minHidden = root.querySelector('[data-shop-price-hidden="min"]');
  const maxHidden = root.querySelector('[data-shop-price-hidden="max"]');
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  function enterGrid(grid) {
    if (!grid || reduced.matches) return;
    for (const [index, card] of [...grid.children].slice(0, 8).entries()) {
      card.style.setProperty("--sky-shop-card-order", String(index));
    }
    grid.dataset.shopEnter = "";
  }
  enterGrid(root.querySelector("[data-shop-grid]"));

  function showTruncatedTitle(event) {
    const card = event.target.closest?.(".sky-shop-card");
    const title = card?.querySelector(".sky-shop-card__title");
    if (!title) return;
    if (title.scrollHeight > title.clientHeight + 1 || title.scrollWidth > title.clientWidth + 1) {
      card.title = title.textContent.trim();
    } else card.removeAttribute("title");
  }
  root.addEventListener("pointerover", showTruncatedTitle, { signal });
  root.addEventListener("focusin", showTruncatedTitle, { signal });

  const quickCats = root.querySelector("[data-shop-quick-cats]");
  if (quickCats) mountTabIndicator(quickCats, signal);

  let viewMode = "grid";
  try {
    viewMode = localStorage.getItem(viewKey) === "list" ? "list" : "grid";
  } catch {
    // 存储不可用时保持默认网格
  }

  const drawer = root.querySelector(`#${drawerId}`);
  const priceForm = root.querySelector("[data-shop-desktop-price]");
  const priceDisclosure = priceForm?.closest("[data-shop-price-disclosure]");
  const priceTrigger = priceDisclosure?.querySelector("summary");
  const activePrice = priceTrigger?.querySelector("[data-shop-active-price]");
  const feedback = root.querySelector("[data-shop-results-feedback]");
  const feedbackText = feedback?.querySelector("[data-shop-results-error]");
  const retryButton = feedback?.querySelector("[data-shop-results-retry]");
  const formAction = new URL(form?.action || location.href);
  const desktopPrice = mountPriceEditor(priceForm, root, signal);
  const drawerPrice = mountPriceEditor(drawer?.querySelector("[data-shop-drawer-price]"), root, signal);
  const wide = matchMedia("(min-width: 1024px)");
  let committed = readCatalogQuery(new URL(location.href));
  let pending = null;
  let retry = null;
  let drawerCategory = committed.categoryId;
  let searchTimer = 0;
  let composing = false;

  const syncGridViewMode = (grid) => {
    if (grid) grid.dataset.shopViewMode = viewMode;
  };
  const cancelSearch = () => clearTimeout(searchTimer);
  const pendingOrCommitted = () => pending?.query ?? committed;
  const sortApi = mountSort(root, signal, (sort) => applyFilters({ sort }));

  function syncCategoryLinks(scope, category) {
    for (const link of scope.querySelectorAll("[data-shop-cat-link]")) {
      if (scope === root && drawer?.classList.contains("open") && drawer.contains(link)) continue;
      if ((link.dataset.categoryId ?? "") === category) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  }

  function syncCommitted(query, { restoreSearch = false } = {}) {
    if (restoreSearch || committed.minPrice !== query.minPrice || committed.maxPrice !== query.maxPrice) {
      desktopPrice?.reset(query);
    }
    committed = query;
    if (search && restoreSearch) search.value = query.keyword;
    clear?.toggleAttribute("hidden", !search?.value);
    if (categoryInput) categoryInput.value = query.categoryId;
    if (minHidden) minHidden.value = query.minPrice;
    if (maxHidden) maxHidden.value = query.maxPrice;
    if (priceForm) {
      priceForm.elements.namedItem("keyword").value = query.keyword;
      priceForm.elements.namedItem("categoryId").value = query.categoryId;
      priceForm.elements.namedItem("sort").value = query.sort;
    }
    if (activePrice) {
      const filtered = query.minPrice !== "" || query.maxPrice !== "";
      priceDisclosure.toggleAttribute("data-price-filtered", filtered);
      activePrice.hidden = !filtered;
      activePrice.textContent = filtered ? formatPriceRange(query) : "";
    }
    sortApi?.syncValue(query.sort);
    syncCategoryLinks(root, query.categoryId);
    for (const subbar of root.querySelectorAll("[data-shop-subbar]")) {
      const hasChild = [...subbar.querySelectorAll("[data-shop-cat-link]")]
        .some((child) => child.dataset.categoryId === query.categoryId);
      subbar.hidden = subbar.dataset.parentId !== query.categoryId && !hasChild;
      const parent = quickCats?.querySelector(`[data-category-id="${CSS.escape(subbar.dataset.parentId ?? "")}"]`);
      parent?.toggleAttribute("data-current-branch", hasChild);
    }
  }

  function applyFilters(overrides = {}) {
    cancelSearch();
    const query = pendingOrCommitted();
    const base = new URL(formAction);
    const size = new URL(location.href).searchParams.get("size");
    if (size) base.searchParams.set("size", size);
    void visit(buildCatalogUrl(base, {
      ...query,
      keyword: !composing && search ? search.value : query.keyword,
      ...overrides,
      page: 1,
    }));
  }

  const drawerCtl = mountContentDrawer({
    id: drawerId, backdropId, signal,
    beforeOpen() {
      const state = pendingOrCommitted();
      drawerCategory = state.categoryId;
      syncCategoryLinks(drawer, drawerCategory);
      drawerPrice?.reset(state);
    },
  });

  function closePrice(restoreFocus = false) {
    if (!priceDisclosure?.open) return;
    priceDisclosure.open = false;
    if (restoreFocus) restoreTriggerFocus(priceTrigger);
  }

  if (priceDisclosure) {
    priceTrigger?.addEventListener("click", () => {
      if (!priceDisclosure.open) desktopPrice?.reset(pendingOrCommitted());
    }, { signal });
    priceDisclosure.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !priceDisclosure.open) return;
      event.preventDefault();
      closePrice(true);
    }, { signal });
    function closeOutside(event) {
      if (!priceDisclosure.contains(event.target)) closePrice();
    }
    document.addEventListener("click", closeOutside, { signal });
    document.addEventListener("focusin", closeOutside, { signal });
    signal.addEventListener("abort", () => closePrice(), { once: true });
  }

  function applyPrice(editor, fromDrawer) {
    const prices = editor?.validate();
    if (!prices?.ok) return;
    const { minPrice, maxPrice } = prices;
    if (fromDrawer) drawerCtl?.close();
    else {
      desktopPrice?.reset(prices);
      closePrice(true);
    }
    applyFilters({ minPrice, maxPrice, ...(fromDrawer ? { categoryId: drawerCategory } : {}) });
  }

  priceForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    applyPrice(desktopPrice, false);
  }, { signal });
  priceForm?.querySelector("[data-shop-price-reset]")?.addEventListener("click", () => desktopPrice?.reset({ minPrice: "", maxPrice: "" }), { signal });
  drawer?.querySelector("[data-shop-drawer-apply]")?.addEventListener("click", () => applyPrice(drawerPrice, true), { signal });
  drawer?.querySelector("[data-shop-drawer-reset]")?.addEventListener("click", () => {
    drawerCategory = "";
    syncCategoryLinks(drawer, drawerCategory);
    drawerPrice?.reset({ minPrice: "", maxPrice: "" });
  }, { signal });
  drawer?.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing && event.target.matches("[data-shop-price-input]")) {
      event.preventDefault();
      applyPrice(drawerPrice, true);
    }
  }, { signal });
  wide.addEventListener("change", () => {
    const focused = document.activeElement;
    if (wide.matches) {
      drawerCtl?.close({ restoreFocus: false });
      if (drawer?.contains(focused)) search?.focus({ preventScroll: true });
      return;
    }
    const desktopArea = focused?.closest("[data-shop-desktop-filters], [data-shop-price-disclosure], [data-shop-top-categories]");
    closePrice();
    if (desktopArea && root.contains(desktopArea)) search?.focus({ preventScroll: true });
  }, { signal });

  async function visit(url, { pushState = true, scrollTop = false } = {}) {
    const resultsBox = root.querySelector("[data-shop-results]");
    if (!resultsBox || signal.aborted) return;
    // 重选已展示的条件时保留结果节点。历史导航、失败重试及请求切换仍需同步结果。
    if (pushState && !pending && !retry && url.href === location.href) return;
    if (pending?.url.href === url.href && pending.pushState === pushState) return;
    pending?.controller.abort();
    const controller = new AbortController();
    const retryFocused = document.activeElement === retryButton;
    const request = { controller, url, query: readCatalogQuery(url), pushState };
    pending = request;
    retry = null;
    if (feedback) feedback.hidden = true;
    resultsBox.classList.add("is-loading");
    resultsBox.setAttribute("aria-busy", "true");

    try {
      const response = await fetchWithTimeout(url.href, {
        credentials: "same-origin",
        headers: { Accept: "text/html" },
        signal: controller.signal,
      }, 12000);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const html = await response.text();
      if (pending !== request || signal.aborted) return;

      const nextDoc = new DOMParser().parseFromString(html, "text/html");
      const nextCatalog = nextDoc.querySelector("[data-shop-catalog]");
      const nextResults = nextCatalog?.querySelector("[data-shop-results]");
      if (!nextResults) throw new Error("Missing catalog results");

      if (pushState && url.href !== location.href) {
        history.pushState({ ...history.state, shopCatalogUrl: url.href }, "", url.href);
      }
      const nextCanonical = nextDoc.querySelector('link[rel~="canonical"][data-theme-seo-canonical]');
      const currentCanonicals = Array.from(document.head.querySelectorAll('link[rel~="canonical"]'));
      const currentThemeCanonical =
        currentCanonicals.length === 1 && currentCanonicals[0].hasAttribute("data-theme-seo-canonical")
          ? currentCanonicals[0]
          : null;
      if (nextCanonical?.getAttribute("href") && currentThemeCanonical) {
        currentThemeCanonical.setAttribute("href", nextCanonical.getAttribute("href"));
      }
      const incoming = document.importNode(nextResults, true);
      const restoreResultFocus = resultsBox.contains(document.activeElement) || (retryFocused && document.activeElement === document.body);
      syncGridViewMode(incoming.querySelector("[data-shop-grid]"));
      resultsBox.replaceWith(incoming);
      if (restoreResultFocus) {
        incoming.tabIndex = -1;
        incoming.focus({ preventScroll: true });
      }

      const currentCount = root.querySelector("[data-shop-hero-count]");
      const nextCount = nextCatalog.querySelector("[data-shop-hero-count]");
      if (currentCount && nextCount) currentCount.replaceWith(document.importNode(nextCount, true));
      for (const link of root.querySelectorAll("[data-shop-cat-link]")) {
        const next = nextCatalog.querySelector(`[data-shop-cat-link][data-category-id="${CSS.escape(link.dataset.categoryId ?? "")}"]`);
        if (next) link.setAttribute("href", next.getAttribute("href") || link.getAttribute("href"));
      }
      syncCommitted(request.query);

      if (scrollTop) {
        const target = root.querySelector(".sky-shop-head") || root;
        const top = target.getBoundingClientRect().top + window.scrollY - 84;
        if (window.scrollY > top) window.scrollTo({ top: Math.max(0, top), behavior: reduced.matches ? "auto" : "smooth" });
      }
    } catch {
      if (pending !== request || signal.aborted || controller.signal.aborted) return;
      if (feedback) feedback.hidden = false;
      if (feedbackText) feedbackText.textContent = "暂时无法更新商品，下面仍显示上一次的结果。";
      retry = () => void visit(url, { pushState, scrollTop });
      if (retryFocused && document.activeElement === document.body) retryButton.focus({ preventScroll: true });
    } finally {
      if (pending === request) {
        pending = null;
        const box = root.querySelector("[data-shop-results]");
        box?.classList.remove("is-loading");
        box?.removeAttribute("aria-busy");
      }
    }
  }
  retryButton?.addEventListener("click", () => retry?.(), { signal });
  signal.addEventListener("abort", () => {
    cancelSearch();
    pending?.controller.abort();
  }, { once: true });
  desktopPrice?.reset(committed);
  syncCommitted(committed);

  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!composing) applyFilters();
  }, { signal });

  root.addEventListener("click", (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = event.target.closest?.("a[href]");
    if (!anchor) return;
    const category = anchor.hasAttribute("data-shop-cat-link");
    const clearFilter = anchor.hasAttribute("data-shop-clear-filter");
    const pagination = anchor.closest("[data-shop-pagination]");
    if (!category && !clearFilter && !pagination) return;

    const url = new URL(anchor.href, location.href);
    if (url.origin !== location.origin || url.pathname !== formAction.pathname) return;
    event.preventDefault();

    if (category) {
      const id = anchor.dataset.categoryId ?? "";
      if (drawer?.contains(anchor)) {
        drawerCategory = id;
        syncCategoryLinks(drawer, drawerCategory);
      } else {
        applyFilters({ categoryId: id });
      }
    } else if (clearFilter) {
      if (search) search.value = "";
      clear?.toggleAttribute("hidden", true);
      applyFilters({ keyword: "", categoryId: "", minPrice: "", maxPrice: "" });
    } else {
      cancelSearch();
      if (!url.searchParams.has("size")) {
        const size = new URL(location.href).searchParams.get("size");
        if (size) url.searchParams.set("size", size);
      }
      void visit(url, { scrollTop: true });
    }
  }, { signal });

  window.addEventListener("popstate", () => {
    if (location.pathname !== formAction.pathname) return;
    cancelSearch();
    composing = false;
    drawerCtl?.close({ restoreFocus: false });
    closePrice(priceDisclosure?.contains(document.activeElement));
    const url = new URL(location.href);
    const query = readCatalogQuery(url);
    syncCommitted(query, { restoreSearch: true });
    void visit(buildCatalogUrl(url, query), { pushState: false });
  }, { signal });

  if (search) {
    const schedule = () => {
      cancelSearch();
      searchTimer = window.setTimeout(applyFilters, searchDelay);
    };
    search.addEventListener("compositionstart", () => {
      composing = true;
      cancelSearch();
    }, { signal });
    search.addEventListener("compositionend", () => {
      if (!composing) return;
      composing = false;
      schedule();
    }, { signal });
    search.addEventListener("input", (event) => {
      clear?.toggleAttribute("hidden", !search.value);
      if (!composing && !event.isComposing) schedule();
    }, { signal });
    function clearSearch() {
      search.value = "";
      clear?.toggleAttribute("hidden", true);
      search.focus();
      applyFilters({ keyword: "" });
    }
    clear?.addEventListener("click", clearSearch, { signal });
    search.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || composing || event.isComposing || !search.value) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      event.preventDefault();
      clearSearch();
    }, { signal });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "/" || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.activeElement?.matches?.("input, textarea, select, [contenteditable='true']")) return;
      if (drawer?.classList.contains("open")) return;
      event.preventDefault();
      search.focus();
    }, { signal });
  }

  viewMode = mountView(root, signal, reduced, viewMode, (mode) => {
    viewMode = mode;
    syncGridViewMode(root.querySelector("[data-shop-grid]"));
  });
  syncGridViewMode(root.querySelector("[data-shop-grid]"));
}

function mountSort(root, signal, submit) {
  const wrap = root.querySelector("[data-shop-sort-wrap]");
  const trigger = wrap?.querySelector("[data-shop-sort-trigger]");
  const menu = wrap?.querySelector("[data-shop-sort-menu]");
  const pill = wrap?.querySelector("[data-shop-sort-pill]");
  const value = root.querySelector("[data-shop-sort-value]");
  const label = wrap?.querySelector("[data-shop-sort-label]");
  const options = menu ? [...menu.querySelectorAll("[data-sort-value]")] : [];
  if (!wrap || !trigger || !menu || !pill || !value || !options.length) return null;

  const rowHeight = 36;
  let open = false;
  let focusIndex = 0;

  const setActiveVisual = (index) => {
    focusIndex = Math.max(0, Math.min(index, options.length - 1));
    pill.style.transform = `translateY(${focusIndex * rowHeight}px)`;
    for (const [idx, option] of options.entries()) {
      option.classList.toggle("is-focused", idx === focusIndex);
    }
  };

  const selectedIndex = () => Math.max(0, options.findIndex((option) => option.dataset.sortValue === value.value));

  function syncSelectedState(nextVal) {
    value.value = nextVal;
    const matched = options.find((option) => (option.dataset.sortValue || "") === nextVal) || options[0];
    if (label && matched) label.textContent = matched.textContent.trim();
    for (const candidate of options) {
      const selected = candidate === matched;
      candidate.setAttribute("aria-selected", String(selected));
      candidate.querySelector(".sky-shop-sort__check")?.remove();
      if (selected) {
        const check = document.createElement("span");
        check.className = "icon-[heroicons--check] sky-shop-sort__check";
        check.setAttribute("aria-hidden", "true");
        candidate.append(check);
      }
    }
  }

  function setOpen(next) {
    open = next;
    menu.toggleAttribute("hidden", !open);
    menu.toggleAttribute("inert", !open);
    trigger.setAttribute("aria-expanded", String(open));
    if (!open) return;
    const rect = trigger.getBoundingClientRect();
    menu.classList.toggle("is-flipped", window.innerHeight - rect.bottom < 220);
    const idx = selectedIndex();
    setActiveVisual(idx);
    options[idx]?.focus();
  }

  function choose(index) {
    const option = options[index];
    if (!option) return;
    setOpen(false);
    restoreTriggerFocus(trigger);
    submit(option.dataset.sortValue || "");
  }

  trigger.addEventListener("click", () => setOpen(!open), { signal });
  trigger.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  }, { signal });

  for (const [index, option] of options.entries()) {
    option.addEventListener("click", () => choose(index), { signal });
    option.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "mouse") setActiveVisual(index);
    }, { signal });
  }

  menu.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const nextIdx = (focusIndex + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
      setActiveVisual(nextIdx);
      options[nextIdx]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const nextIdx = event.key === "Home" ? 0 : options.length - 1;
      setActiveVisual(nextIdx);
      options[nextIdx]?.focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      trigger.focus();
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }, { signal });

  function closeOutside(event) {
    if (open && !wrap.contains(event.target)) setOpen(false);
  }
  document.addEventListener("click", closeOutside, { signal });
  document.addEventListener("focusin", closeOutside, { signal });
  signal.addEventListener("abort", () => menu.setAttribute("hidden", ""), { once: true });

  return { syncValue: syncSelectedState };
}

function formatPriceRange({ minPrice, maxPrice }) {
  if (Number(minPrice) === 0 && maxPrice !== "" && Number(maxPrice) === 0) return "仅看免费";
  if (minPrice === "" && maxPrice === "") return "不限";
  if (maxPrice === "") return `¥${minPrice} 起`;
  if (minPrice === "") return `¥${maxPrice} 以内`;
  return `¥${minPrice} – ¥${maxPrice}`;
}

/** Each panel edits a draft in its own controls; opening it restores the applied values. */
function mountPriceEditor(panel, root, signal) {
  if (!panel) return null;
  const minInput = panel.querySelector('[data-shop-price-input="min"]');
  const maxInput = panel.querySelector('[data-shop-price-input="max"]');
  const minSlider = panel.querySelector('[data-shop-range="min"]');
  const maxSlider = panel.querySelector('[data-shop-range="max"]');
  if (!minInput || !maxInput || !minSlider || !maxSlider) return null;
  const readout = panel.querySelector("[data-shop-price-readout]");
  const track = panel.querySelector("[data-shop-range-fill]");
  const error = panel.querySelector("[data-shop-price-error]");
  const presets = [...panel.querySelectorAll("[data-shop-price-preset]")];
  const read = () => validateShopPrice({ minPrice: minInput.value, maxPrice: maxInput.value });
  let ceiling = 500;

  function setError(result) {
    const invalid = result?.ok === false ? result.field : null;
    for (const [field, input] of [["minPrice", minInput], ["maxPrice", maxInput]]) {
      input.toggleAttribute("aria-invalid", invalid === field);
      if (invalid === field) input.setAttribute("aria-invalid", "true");
    }
    if (!error) return;
    error.hidden = !invalid;
    if (invalid) error.textContent = result.reason === "range"
      ? "最高价格不能低于最低价格。"
      : "请输入非负金额，最多两位小数。";
  }

  function render() {
    const draft = read();
    const low = Math.min(ceiling, Math.max(0, Number(minInput.value) || 0));
    const high = maxInput.value === "" ? ceiling : Math.max(low, Math.min(ceiling, Number(maxInput.value) || 0));
    minSlider.value = String(low);
    maxSlider.value = String(high);
    if (track) {
      track.style.left = `${low / ceiling * 100}%`;
      track.style.right = `${100 - high / ceiling * 100}%`;
    }
    if (readout) readout.textContent = draft.ok ? formatPriceRange(draft) : "请检查价格";
    const key = draft.ok && (draft.minPrice !== "" || draft.maxPrice !== "") ? `${draft.minPrice},${draft.maxPrice}` : "all";
    for (const button of presets) {
      button.setAttribute("aria-pressed", String(draft.ok && button.dataset.shopPricePreset === key));
    }
  }

  function reset({ minPrice, maxPrice }) {
    let observed = 0;
    for (const item of root.querySelectorAll("[data-min-price], [data-max-price]")) {
      for (const value of [item.dataset.minPrice, item.dataset.maxPrice]) {
        if (Number.isFinite(Number(value))) observed = Math.max(observed, Number(value));
      }
    }
    // Only the slider uses an estimate from this page; the numeric inputs are not capped by it.
    const estimated = Math.max(500, Math.ceil(observed * 1.15 / 100) * 100);
    ceiling = Math.min(100000, Math.max(estimated, Math.ceil(Number(minPrice) || 0), Math.ceil(Number(maxPrice) || 0)));
    minSlider.max = maxSlider.max = String(ceiling);
    minInput.value = minPrice;
    maxInput.value = maxPrice;
    setError(null);
    render();
  }

  for (const [slider, partner, input, isMin] of [
    [minSlider, maxSlider, minInput, true],
    [maxSlider, minSlider, maxInput, false],
  ]) {
    const prioritize = () => {
      slider.classList.add("is-active-thumb");
      partner.classList.remove("is-active-thumb");
    };
    slider.addEventListener("pointerdown", prioritize, { signal });
    slider.addEventListener("focus", prioritize, { signal });
    slider.addEventListener("input", () => {
      const value = Number(slider.value);
      const other = Number(partner.value);
      const clamped = Math.round(isMin ? Math.min(value, other) : Math.max(value, other));
      input.value = (isMin && clamped === 0) || (!isMin && clamped === ceiling) ? "" : String(clamped);
      setError(null);
      render();
    }, { signal });
  }
  for (const input of [minInput, maxInput]) {
    input.addEventListener("input", () => { setError(null); render(); }, { signal });
  }
  for (const button of presets) {
    button.addEventListener("click", () => {
      const value = button.dataset.shopPricePreset;
      const [min = "", max = ""] = value === "all" ? [] : value.split(",");
      minInput.value = min;
      maxInput.value = max;
      setError(null);
      render();
    }, { signal });
  }

  return {
    reset,
    validate() {
      const result = read();
      setError(result);
      if (!result.ok) (result.field === "minPrice" ? minInput : maxInput).focus();
      return result;
    },
  };
}

function mountView(root, signal, reduced, initialMode, onModeChange) {
  const seg = root.querySelector("[data-shop-seg]");
  const buttons = seg ? [...seg.querySelectorAll("[data-shop-view]")] : [];
  if (!seg || !buttons.length) return initialMode;

  mountTabIndicator(seg, signal);

  const moves = new Set();
  let frame = 0;
  function stopMoves() {
    cancelAnimationFrame(frame);
    frame = 0;
    for (const move of moves) move.cancel();
    moves.clear();
  }
  reduced.addEventListener("change", stopMoves, { signal });
  signal.addEventListener("abort", stopMoves, { once: true });

  function apply(mode, animate) {
    const grid = root.querySelector("[data-shop-grid]");
    // 同帧切换共享最初的位置。反向时先取当前画面，再取消旧位移以测量新布局。
    const cards = animate && !frame && grid && !reduced.matches ? [...grid.querySelectorAll(".sky-shop-card")] : [];
    const before = cards.map((card) => ({
      rect: card.getBoundingClientRect(),
      opacity: moves.size ? getComputedStyle(card).opacity : 0.92,
    }));
    if (moves.size) stopMoves();

    root.dataset.shopViewMode = mode;
    onModeChange(mode);
    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.shopView === mode));
    }

    if (!before.length) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (reduced.matches || !grid.isConnected) return;
      const after = cards.map((card) => card.getBoundingClientRect());
      for (const [index, card] of cards.entries()) {
        const { rect: previous, opacity } = before[index];
        const next = after[index];
        if (!next.width) continue;
        const dx = previous.left - next.left;
        const dy = previous.top - next.top;
        if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) continue;
        const move = card.animate(
          [{ transform: `translate(${dx}px, ${dy}px)`, opacity }, { transform: "translate(0, 0)", opacity: 1 }],
          { duration: 300, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
        );
        moves.add(move);
        move.onfinish = move.oncancel = () => moves.delete(move);
      }
    });
  }

  apply(initialMode, false);

  for (const button of buttons) {
    button.addEventListener("click", () => {
      const mode = button.dataset.shopView === "list" ? "list" : "grid";
      if (root.dataset.shopViewMode === mode) return;
      apply(mode, true);
      try {
        localStorage.setItem(viewKey, mode);
      } catch {
        // 仅影响默认记忆视图
      }
    }, { signal });
  }

  return initialMode;
}
