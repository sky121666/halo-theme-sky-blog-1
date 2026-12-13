// 全年网格按容器委托事件。浮层定位、滚动收起和切页清理由各页面共用。
export function bindGridTooltip(grid, tooltip, { signal, selector, render }) {
  if (!tooltip) return;
  const native = typeof tooltip.showPopover === "function";
  const parent = tooltip.parentNode;
  let active;
  let lastX, lastY;
  let waitForMove = false;

  function hide(event) {
    if (!active) return;
    // 同一网格内直接换格时保留浮层，让下一次 hover 或 focusin 就地更新。
    const next = event?.relatedTarget;
    if (next?.matches?.(selector) && grid.contains(next)) return;
    if (event?.type === "scroll" || event?.type === "resize") waitForMove = true;
    active = null;
    if (native && tooltip.matches(":popover-open")) tooltip.hidePopover();
    tooltip.hidden = true;
    window.removeEventListener("scroll", hide, true);
    window.removeEventListener("resize", hide);
    document.removeEventListener("keydown", onEscape);
  }

  function onEscape(event) {
    if (event.key === "Escape") hide();
  }

  function show(cell) {
    if (cell === active || !cell.matches(selector)) return;
    render(cell);

    // A fixed descendant of a blurred or transformed card is still clipped by it.
    // The top layer keeps the Alpine ref in its original subtree.
    if (!native && tooltip.parentNode !== document.body) document.body.append(tooltip);
    if (tooltip.hidden) tooltip.hidden = false;
    if (native && !tooltip.matches(":popover-open")) tooltip.showPopover();
    const rect = cell.getBoundingClientRect();
    const width = tooltip.offsetWidth;
    const height = tooltip.offsetHeight;
    const left = rect.left + (rect.width - width) / 2;
    const above = rect.top - height - 8;
    const top = above >= 8 ? above : rect.bottom + 8;
    tooltip.style.left = `${Math.max(8, Math.min(left, document.documentElement.clientWidth - width - 8))}px`;
    tooltip.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`;
    if (!active) {
      window.addEventListener("scroll", hide, { capture: true, passive: true });
      window.addEventListener("resize", hide);
      document.addEventListener("keydown", onEscape);
    }
    active = cell;
  }

  // WebKit sends another mouseover when scrolling a new cell under a stationary pointer.
  function hover(event) {
    if (waitForMove && event.clientX === lastX && event.clientY === lastY) return;
    waitForMove = false;
    lastX = event.clientX;
    lastY = event.clientY;
    if (event.target !== active) show(event.target);
  }
  grid.addEventListener("mouseover", hover, { signal });
  grid.addEventListener("mousemove", hover, { signal });
  grid.addEventListener(
    "mouseout",
    (event) => {
      if (event.target === active) hide(event);
    },
    { signal },
  );
  signal.addEventListener(
    "abort",
    () => {
      hide();
      if (!native && tooltip.parentNode !== parent) parent.append(tooltip);
    },
    { once: true },
  );

  return { show, hide };
}

export function bindHeatmapTooltip(grid, tooltip, { signal, postsFor, formatDate, formatMore, navigate }) {
  if (!tooltip) return;
  function render(cell) {
    const { date, count } = cell.dataset;
    const posts = postsFor(date) || [];
    const title = document.createElement("div");
    title.className = "heatmap-tooltip-date";
    title.textContent = formatDate(...date.split("-").map(Number));
    const total = document.createElement("div");
    total.className = "heatmap-tooltip-count";
    total.textContent = `${count} 篇文章`;
    tooltip.replaceChildren(title, total);
    if (posts.length) {
      const list = document.createElement("div");
      list.className = "heatmap-tooltip-posts";
      const lines = posts.slice(0, 3).map((post) => post.title);
      if (posts.length > 3) lines.push(formatMore(posts.length - 3));
      for (const line of lines) {
        const item = document.createElement("span");
        item.className = "heatmap-tooltip-post";
        item.textContent = line;
        list.append(item);
      }
      tooltip.append(list);
    }
  }

  const { show, hide } = bindGridTooltip(grid, tooltip, { signal, selector: ".article-heatmap-cell", render });
  if (!navigate) return;
  // One Tab stop for the whole year. Arrow keys skip days without a destination.
  const dates = [...grid.querySelectorAll(".article-heatmap-cell.has-posts")];
  let tabStop = dates.find((cell) => cell.tabIndex === 0);
  grid.addEventListener("focusin", (event) => {
    // 指针按下后拖出也会改变焦点。只在实际聚焦时转移 Tab 入口。
    const cell = event.target;
    if (cell !== tabStop && cell.matches(".article-heatmap-cell.has-posts")) {
      tabStop?.setAttribute("tabindex", "-1");
      cell.setAttribute("tabindex", "0");
      tabStop = cell;
    }
    show(cell);
  }, { signal });
  grid.addEventListener("focusout", hide, { signal });
  grid.addEventListener(
    "click",
    (event) => {
      if (event.target.matches(".article-heatmap-cell.has-posts")) navigate(event.target);
    },
    { signal },
  );
  grid.addEventListener(
    "keydown",
    (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const current = dates.indexOf(event.target);
      if (current < 0) return;
      if (event.key === "Enter") {
        event.preventDefault();
        navigate(event.target);
        return;
      }
      const next = {
        ArrowLeft: current - 1,
        ArrowUp: current - 1,
        ArrowRight: current + 1,
        ArrowDown: current + 1,
        Home: 0,
        End: dates.length - 1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      if (next === current || !dates[next]) return;
      dates[next].focus({ preventScroll: true });
    },
    { signal },
  );
}
