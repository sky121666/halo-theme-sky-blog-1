import { accessIndicators, unknownAccessIndicator } from "./access-state.js";
import { icon } from "./format.js";

function searchText(value) {
  return value.normalize("NFKC").toLowerCase();
}

export function mountCatalogDirectory(root, links, signal, { onSearch, onStatus, toUrl }) {
  const index = root.querySelector("[data-link-directory-index]");
  if (!index) return null;

  const overview = index.querySelector("[data-link-index-overview]");
  const list = index.querySelector("[data-link-index-list]");
  const rows = list.querySelector("[data-link-index-rows]");
  const pages = list.querySelector("[data-link-index-pages]");
  const globalEmpty = index.querySelector("[data-links-empty]");
  const emptyGroup = list.querySelector("[data-link-index-empty-group]");
  const emptySearch = list.querySelector("[data-link-index-empty-search]");
  const heading = index.querySelector("[data-link-index-heading]");
  const header = index.querySelector("[data-link-index-header]");
  const range = index.querySelector("[data-link-index-range]");
  const mode = index.querySelector("[data-link-index-view]");
  const returnLink = index.querySelector("[data-link-index-return]");
  const statusFilter = index.querySelector("[data-link-index-status-filter]");
  const clearSearch = emptySearch.querySelector("[data-link-index-clear-search]");
  const clearStatus = emptySearch.querySelector("[data-link-index-clear-status]");
  const groupNav = index.querySelector("[data-link-index-group-nav]");
  const controls = root.querySelector("[data-links-masthead-controls]");
  const search = root.querySelector("[data-link-search]");
  const reset = root.querySelector("[data-link-search-reset]");
  const site = index.querySelector("[data-link-index-site]").content.firstElementChild;
  const pageSize = Number(index.dataset.linkIndexPageSize);
  const previewSize = Number(index.dataset.linkIndexPreviewSize);
  const showStatus = root.dataset.linksStatusEnabled !== "false";

  const groups = new Map(Array.from(overview.querySelectorAll("[data-link-group-section]"), (section) => {
    const preview = section.querySelector("[data-link-index-preview]");
    const limit = Number(preview.dataset.linkIndexPreviewLimit);
    return [section.dataset.linkGroupSection, {
      name: section.querySelector("[data-link-index-group-name]").textContent,
      preview,
      limit: Number.isInteger(limit) && limit > 0 && limit <= pageSize ? limit : previewSize,
      entries: [],
    }];
  }));
  const entries = Array.from(links.values(), (link) => {
    const host = link.url ? new URL(link.url).hostname : "";
    const status = accessIndicators.has(link.accessState) ? link.accessState.toLowerCase() : "unknown";
    const entry = { link, host, status, nameKey: searchText(link.name), hostKey: searchText(host) };
    groups.get(link.groupKey)?.entries.push(entry);
    return entry;
  });
  const populatedCount = [...groups.values()].filter((group) => group.entries.length).length;

  function pageForRoute(route) {
    const group = groups.get(route.group);
    const query = searchText(route.q || "");
    const status = showStatus && route.directoryStatus;
    const scope = group ? group.entries : entries;
    const matches = query || status
      ? scope.filter((entry) =>
          (!status || entry.status === status) && (!query || entry.nameKey.includes(query) || entry.hostKey.includes(query)))
      : scope;
    const flat = Boolean(group || (entries.length && (query || status || route.directoryView === "list" || populatedCount === 1)));
    const count = flat ? Math.ceil(matches.length / pageSize) : 0;
    const page = Math.min(Number(route.directoryPage || 1), Math.max(1, count));
    return { group, matches, flat, count, page };
  }

  function createSite({ link }) {
    const row = site.cloneNode(true);
    row.dataset.linkIndexEntry = link.key;
    const visit = row.querySelector("[data-link-index-visit]");
    if (link.url) visit.href = link.url;
    const logo = row.querySelector("[data-link-index-logo]");
    row.querySelector("[data-link-index-initial]").textContent = Array.from(link.name)[0] || "?";
    if (link.logo) {
      logo.hidden = false;
      logo.src = link.logo;
    }
    row.querySelector("[data-link-index-name]").textContent = link.name;
    const description = row.querySelector("[data-link-index-description]");
    description.textContent = link.description;
    description.hidden = !link.description;
    row.querySelector("[data-link-index-site-group]").textContent = link.groupLabel;
    const indicator = accessIndicators.get(link.accessState);
    if (showStatus) {
      const [label, color] = indicator ?? unknownAccessIndicator;
      const statusText = row.querySelector("[data-link-index-state-text]");
      statusText.dataset.linkIndexState = link.accessState;
      statusText.title = label;
      statusText.firstElementChild.textContent = label;
      statusText.firstElementChild.classList.toggle("sr-only", !indicator);
      statusText.querySelector("[data-link-index-state-dash]").hidden = Boolean(indicator);
      if (indicator) {
        const statusDot = row.querySelector("[data-link-index-status]");
        statusDot.classList.add(color);
        statusDot.title = label;
        statusDot.firstElementChild.textContent = label;
        statusDot.hidden = false;
      }
    }
    const info = row.querySelector("[data-link-directory-info]");
    info.dataset.linkIndexInfo = link.key;
    info.dataset.linkDetailKey = link.key;
    info.href = toUrl({ link: link.key });
    info.setAttribute("aria-label", `查看 ${link.name} 的资料`);
    return row;
  }

  function showRows(container, sites, showHost = false) {
    if (container.children.length !== sites.length ||
        sites.some(({ link }, i) => container.children[i].dataset.linkIndexEntry !== link.key)) {
      // 搜索收窄或放宽时保留仍命中的站点和图标。整页换批仍一次替换。
      const current = Array.from(container.children);
      const byKey = new Map(current.map((row) => [row.dataset.linkIndexEntry, row]));
      const next = sites.map((entry) => byKey.get(entry.link.key) ?? createSite(entry));
      if (!next.some((row) => row.parentElement === container)) {
        container.replaceChildren(...next);
      } else {
        const keep = new Set(next);
        for (const row of current) if (!keep.has(row)) row.remove();
        for (const [i, row] of next.entries()) {
          const before = container.children[i];
          if (before !== row) container.insertBefore(row, before ?? null);
        }
      }
    }
    for (const [i, { host }] of sites.entries()) {
      const meta = container.children[i].querySelector("[data-link-index-meta]");
      const hidden = !showHost || !host;
      if (meta.hidden !== hidden) meta.hidden = hidden;
      if (!meta.hidden && meta.textContent !== host) meta.textContent = host;
    }
  }

  let pagerKey;
  function showPages(route, page, count) {
    pages.hidden = count <= 1;
    const key = JSON.stringify([route.group, route.q, route.directoryStatus, route.directoryView, page, count]);
    if (pagerKey === key) return;
    pagerKey = key;
    if (pages.hidden) return;

    function pageLink(label, targetPage, mark, rel) {
      const anchor = document.createElement("a");
      anchor.className = "sky-quiet-action";
      anchor.dataset.linkIndexPage = String(targetPage);
      anchor.dataset.noSwup = "";
      anchor.href = toUrl({ ...route, link: null, directoryPage: targetPage > 1 ? targetPage : null });
      anchor.title = label;
      anchor.setAttribute("aria-label", label);
      anchor.append(icon(mark + " size-4"));
      if (rel) anchor.rel = rel;
      return anchor;
    }

    const position = document.createElement("span");
    position.className = "links-index-page-position";
    position.setAttribute("aria-label", `第 ${page} 页，共 ${count} 页`);
    position.textContent = `${page} / ${count}`;
    const controls = [];
    if (page > 2) controls.push(pageLink("首页", 1, "icon-[heroicons--chevron-double-left]"));
    if (page > 1) controls.push(pageLink("上一页", page - 1, "icon-[heroicons--chevron-left]", "prev"));
    controls.push(position);
    if (page < count) controls.push(pageLink("下一页", page + 1, "icon-[heroicons--chevron-right]", "next"));
    if (page < count - 1) controls.push(pageLink("末页", count, "icon-[heroicons--chevron-double-right]"));
    pages.replaceChildren(...controls);
  }

  if (search) {
    search.closest("[data-link-search-control]").hidden = false;
    const changeQuery = () => onSearch(search.value.trim());
    const resetQuery = () => {
      search.value = "";
      onSearch("");
      search.focus({ preventScroll: true });
    };
    search.addEventListener("input", (event) => {
      if (!event.isComposing) changeQuery();
    }, { signal });
    search.addEventListener("compositionend", changeQuery, { signal });
    reset.addEventListener("click", resetQuery, { signal });
    clearSearch.addEventListener("click", resetQuery, { signal });
    search.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || event.isComposing || !search.value) return;
      event.preventDefault();
      resetQuery();
    }, { signal });
  }
  statusFilter?.addEventListener("change", () => onStatus(statusFilter.value), { signal });
  clearStatus.addEventListener("click", () => {
    onStatus("");
    statusFilter?.focus({ preventScroll: true });
  }, { signal });
  list.querySelector("[data-link-index-search-loading]").hidden = true;

  function focusDirectory(target) {
    if (!target?.getClientRects().length) return;
    target.focus({ preventScroll: true });
    if (!controls) return;
    const inset = Number.parseFloat(getComputedStyle(controls).scrollMarginTop) || 0;
    if (controls.getBoundingClientRect().top < inset || target.getBoundingClientRect().bottom > window.innerHeight) {
      controls.scrollIntoView({ block: "start", behavior: "instant" });
    }
  }

  let overviewOrigin;
  let lastGroup;
  let focusFrame = 0;
  signal.addEventListener("abort", () => cancelAnimationFrame(focusFrame), { once: true });
  return {
    pageFor: (route) => pageForRoute(route).page,
    focusHeading: () => focusDirectory(heading),
    rememberOverview(trigger) {
      if (overview.hidden) return;
      overviewOrigin = { trigger, top: trigger.getBoundingClientRect().top };
    },
    forgetOverview() {
      overviewOrigin = undefined;
    },
    restoreOverview({ focusFallback = false } = {}) {
      if (overview.hidden || root.dataset.linksActiveView !== "links") return;
      if (!overviewOrigin) {
        if (focusFallback) {
          const firstGroupTab = index.querySelector('[data-link-group-filter="all"]');
          focusDirectory(firstGroupTab || mode);
        }
        return;
      }
      const { trigger, top } = overviewOrigin;
      overviewOrigin = undefined;
      cancelAnimationFrame(focusFrame);
      focusFrame = requestAnimationFrame(() => {
        if (signal.aborted || overview.hidden || !trigger.getClientRects().length) return;
        window.scrollBy({ top: trigger.getBoundingClientRect().top - top, behavior: "instant" });
        trigger.focus({ preventScroll: true });
      });
    },
    render(route, { searchOnly = false } = {}) {
      const { group, matches, flat, page, count } = pageForRoute(route);
      const groupGrid = Boolean(group && route.directoryView !== "list");
      const q = route.q || "";
      const status = route.directoryStatus || "";
      if (search) {
        if (search.value.trim() !== q) search.value = q;
        // 连续输入仍无结果时，全局目录的空态和操作没有变化。组内视图链接仍需更新查询词。
        if (searchOnly && !group && q && !matches.length && !emptySearch.hidden && !clearSearch.hidden) return;
        search.placeholder = group ? "搜索组内站点" : "搜索站点";
        reset.hidden = !q;
      }
      const nextGroup = route.group || "";
      if (lastGroup !== nextGroup && groupNav) {
        lastGroup = nextGroup;
        const selected = groupNav.querySelector('[aria-current="page"]');
        if (selected && groupNav.clientWidth) {
          const rail = groupNav.getBoundingClientRect();
          const tab = selected.getBoundingClientRect();
          const inlineEndInset = Number.parseFloat(getComputedStyle(groupNav).scrollPaddingInlineEnd) || 0;
          const offset = (start, end, min, max) => start < min ? start - min : Math.max(0, end - max);
          groupNav.scrollBy({
            left: groupNav.scrollWidth > groupNav.clientWidth
              ? offset(tab.left, tab.right, rail.left, rail.right - inlineEndInset)
              : 0,
            top: groupNav.scrollHeight > groupNav.clientHeight ? offset(tab.top, tab.bottom, rail.top, rail.bottom) : 0,
            behavior: "instant",
          });
        }
      }
      if (statusFilter) statusFilter.value = status;
      header.dataset.linkIndexFiltered = String(Boolean(q || status));
      header.hidden = !flat || (!entries.length && !group);
      returnLink.hidden = !group || populatedCount < 2;
      const title = q && search ? "搜索结果" : group?.name || "站点列表";
      const total = flat ? `${matches.length} 个站点` : "";
      if (heading.textContent !== title) heading.textContent = title;
      if (range.textContent !== total) range.textContent = total;
      if (mode) {
        const listView = flat && !groupGrid;
        const nextMode = listView ? "overview" : "list";
        const label = listView ? (group ? "分组目录" : "分组概览") : "站点列表";
        mode.hidden = !group && Boolean(populatedCount < 2 || q);
        mode.dataset.linkIndexView = nextMode;
        mode.href = toUrl({ ...(group ? route : {}), directoryView: listView ? null : "list", link: null });
        mode.title = label;
        mode.setAttribute("aria-label", label);
        const text = mode.querySelector("[data-link-index-view-label]");
        if (text.textContent !== label) text.textContent = label;
        for (const icon of mode.querySelectorAll("[data-link-index-icon]")) {
          icon.hidden = icon.dataset.linkIndexIcon !== nextMode;
        }
      }

      overview.hidden = flat;
      list.hidden = !flat;
      if (!flat) {
        for (const { preview, limit, entries: groupEntries } of groups.values()) {
          showRows(preview, groupEntries.slice(0, limit));
        }
      }
      const start = (page - 1) * pageSize;
      rows.classList.toggle("links-index-grid", groupGrid);
      rows.classList.toggle("links-index-list", !groupGrid);
      rows.dataset.linkIndexAllGroups = String(!group);
      showRows(rows, flat ? matches.slice(start, start + pageSize) : [], !groupGrid);
      showPages(route, page, count);
      globalEmpty.hidden = Boolean(entries.length || group);
      const groupEmpty = Boolean(group && !group.entries.length);
      emptyGroup.hidden = !groupEmpty;
      emptySearch.hidden = groupEmpty || !entries.length || (!q && !status) || matches.length > 0;
      clearSearch.hidden = !q;
      clearStatus.hidden = !status;
    },
  };
}
