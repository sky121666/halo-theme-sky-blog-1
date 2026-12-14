const hoverDelay = 350;
const warmWindow = 400;
const showsDockAt = 50;
const contentClearance = 8;
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function overlaps(a, b, gap = contentClearance) {
  return a?.height > 0 && b?.height > 0 &&
    a.left < b.right && a.right > b.left &&
    a.top < b.bottom + gap && a.bottom > b.top - gap;
}

function dockBounds(host, surface) {
  const rect = surface.getBoundingClientRect();
  if (surface.offsetParent !== host) return rect;
  // The bottom Dock enters from below. Use its resting position throughout.
  const top = host.offsetTop + surface.offsetTop;
  return { left: rect.left, right: rect.right, top, bottom: top + rect.height, height: rect.height };
}

// The footer player persists across Swup visits. Measure the fixed host before
// its own translation, so moving the ball never reverses the collision test.
export function watchFloatingLayout(content, signal, dock) {
  const list = content?.querySelector("#moments-list");
  const region = list || content?.querySelector("[data-sky-dock-clearance]");
  const player = document.querySelector('[data-ncm-floating-owner="theme"]');
  const controls = player?.querySelector(".nc-shell");
  const orb = controls?.querySelector(".nc-orb");
  const surface = dock?.$el.querySelector(".dock-container, [data-dock-fab-trigger]");
  if (!dock && !(region && player)) return;

  const narrow = window.matchMedia("(width < 48rem)");
  const nearby = new Set();
  let frame = 0;
  let observingPlayer = false;
  let pastThreshold = false;
  function update() {
    frame = 0;
    const focus = document.activeElement;
    const keyboardFocus = dock?.$el.contains(focus) && focus.matches(":focus-visible");
    if (dock) {
      const editing = narrow.matches && focus?.closest("[data-dock-editor]");
      pastThreshold = window.scrollY >= showsDockAt;
      dock.isVisible = !editing && (pastThreshold || keyboardFocus);
    }
    const bounds = Array.from(nearby, element => element.getBoundingClientRect());
    // Keep the ball raised through x-show's leave transition, until display:none.
    const bar = surface && (region || player) ? dockBounds(dock.$el, surface) : null;
    const menuOpen = dock?.expanded || surface?.getAttribute("aria-expanded") === "true";
    const canYield = !keyboardFocus && !menuOpen;
    let yieldDock = canYield && bounds.some(rect => overlaps(bar, rect));
    if (player) {
      const ball = player.dataset.shape === "ball";
      const left = player.offsetLeft;
      const playerHeight = player.offsetHeight;
      // x-show 首次显示时，子控件也在初始化尺寸。等宿主有尺寸后再订阅，避免同帧重复布局。
      if (!observingPlayer && playerHeight > 0) {
        observingPlayer = true;
        sizes.observe(player);
        changes.observe(player, { attributes: true, attributeFilter: ["data-shape"] });
      }
      const bottom = player.offsetTop + playerHeight;
      const diameter = ball && orb?.offsetWidth ? orb.offsetWidth + 2 * controls.clientLeft : 0;
      const height = diameter || playerHeight;
      const box = { left, right: left + (diameter || player.offsetWidth), top: bottom - height, bottom, height };
      const lift = ball && overlaps(box, bar) ? Math.ceil(bottom - bar.top + contentClearance) : 0;
      // Protect the full path of the ball as the showcase scrolls past.
      const yieldBall = ball && bounds.some(rect => overlaps({ ...box, top: box.top - lift }, rect)) &&
        !(player.contains(focus) && focus.matches(":focus-visible"));
      if (canYield && !yieldDock && !yieldBall && bar) {
        // Keep the Dock inert until the shrinking player has actually cleared it.
        yieldDock = ball ? overlaps(player.getBoundingClientRect(), bar, 0) : overlaps(box, bar);
      }
      const offset = lift ? `${lift}px` : "";
      if (player.style.getPropertyValue("--nc-dock-lift") !== offset) {
        player.style.setProperty("--nc-dock-lift", offset);
        schedule();
      }
      player.toggleAttribute("data-nc-yielding", yieldBall);
      controls?.toggleAttribute("inert", yieldBall);
    }
    if (dock) {
      dock.yieldsToContent = yieldDock;
      if (!dock.isVisible || yieldDock) {
        dock.expanded = false;
        dock.hideTooltip();
      }
    }
  }

  function schedule() {
    if (!frame && !signal.aborted) frame = requestAnimationFrame(update);
  }
  const sizes = new ResizeObserver(schedule);
  for (const element of [region && content, region, surface]) {
    if (element) sizes.observe(element);
  }
  // 多条瞬间只测量视口附近的操作行，发布后重新绑定局部刷新的列表。
  if (list) {
    const visibility = window.IntersectionObserver && new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting && list.contains(target)) nearby.add(target);
        else nearby.delete(target);
      }
      schedule();
    }, { rootMargin: "120px 0px" });
    const refresh = () => {
      visibility?.disconnect();
      nearby.clear();
      for (const row of list.querySelectorAll("[data-sky-dock-clearance]")) {
        if (visibility) visibility.observe(row);
        else nearby.add(row);
      }
      schedule();
    };
    refresh();
    document.addEventListener("sky:moments-list-refreshed", refresh, { signal });
    signal.addEventListener("abort", () => visibility?.disconnect(), { once: true });
  } else if (region) {
    nearby.add(region);
  }
  const changes = new MutationObserver(schedule);
  if (player) {
    changes.observe(player, { attributes: true, attributeFilter: ["data-shape", "style", "x-cloak"] });
    player.addEventListener("transitionend", (event) => {
      if (event.target === player && event.propertyName === "translate") schedule();
    }, { signal });
  }
  if (dock) changes.observe(dock.$el, { attributes: true, attributeFilter: ["data-dock-expanded"] });
  window.addEventListener("scroll", () => {
    // 没有随正文滚动的避让区时，固定控件只在跨过显示阈值时需要重新测量。
    if (nearby.size || pastThreshold !== (window.scrollY >= showsDockAt)) schedule();
  }, { signal, passive: true });
  window.addEventListener("resize", schedule, { signal });
  document.addEventListener("focusin", schedule, { signal });
  document.addEventListener("focusout", schedule, { signal });
  signal.addEventListener("abort", () => {
    cancelAnimationFrame(frame);
    sizes.disconnect();
    changes.disconnect();
    player?.style.removeProperty("--nc-dock-lift");
    player?.removeAttribute("data-nc-yielding");
    controls?.removeAttribute("inert");
  }, { once: true });
  update();
}

export function createFloatingDock() {
  const events = new AbortController();
  let menuToggle;
  let tooltipTimer = 0;
  let hovered = null;
  let warmUntil = 0;

  return {
    isVisible: false,
    expanded: false,
    yieldsToContent: false,

    init() {
      const options = { signal: events.signal };
      menuToggle = this.$el.querySelector("[data-dock-toggle]");
      watchFloatingLayout(document.getElementById("swup"), events.signal, this);
      this.updateCurrentLink();
      window.addEventListener("resize", () => {
        this.hideTooltip();
        if (this.expanded && !menuToggle?.getClientRects().length) {
          this.expanded = false;
        }
      }, options);
      window.addEventListener("popstate", () => this.updateCurrentLink(), options);
      document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && (hovered || this.$el.contains(event.target))) this.hideTooltip();
      }, options);
      const shortcuts = menuToggle?.closest(".dock-shortcuts");
      let focusedShortcut;
      // 在新按钮显示键盘提示前收起站点菜单。
      document.addEventListener("focusin", (event) => {
        focusedShortcut = shortcuts?.contains(event.target) ? event.target : null;
        if (this.expanded && !focusedShortcut) this.expanded = false;
      }, { ...options, capture: true });
      shortcuts?.addEventListener("focusout", (event) => {
        // 断点切换会用菜单按钮替换常驻链接，或反向替换。
        if (event.relatedTarget || focusedShortcut !== event.target || event.target.getClientRects().length) return;
        const next = event.target === menuToggle ? shortcuts.querySelector("[data-dock-site-link]") : menuToggle;
        next?.focus({ preventScroll: true });
      }, options);
      document.addEventListener("pointerdown", (event) => {
        if (this.$el.contains(event.target) || document.activeElement?.closest('[aria-modal="true"]')) return;
        focusedShortcut = null;
        this.expanded = false;
        this.hideTooltip();
      }, options);
    },

    destroy() {
      events.abort();
      clearTimeout(tooltipTimer);
    },

    updateCurrentLink() {
      const current = new URL(window.location.href);
      for (const link of this.$el.querySelectorAll("[data-dock-site-link]")) {
        try {
          const url = new URL(link.href, current.origin);
          if (url.origin === current.origin && url.pathname === current.pathname && url.search === current.search) {
            link.setAttribute("aria-current", "page");
            continue;
          }
        } catch {
          // 忽略非法 href
        }
        link.removeAttribute("aria-current");
      }
    },

    scrollToTop() {
      this.expanded = false;
      window.scrollTo({ top: 0, behavior: reduceMotion() ? "instant" : "smooth" });
    },

    toggleMenu() {
      this.hideTooltip();
      this.expanded = !this.expanded;
      if (this.expanded) menuToggle?.focus({ preventScroll: true });
    },

    closeWithEscape(event) {
      if (!this.expanded || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      this.expanded = false;
      menuToggle?.focus({ preventScroll: true });
      this.hideTooltip();
    },

    hoverItem(event) {
      if (this.expanded || event.pointerType !== "mouse") return;
      const item = event.target.closest("[data-dock-label]");
      if (!item || item === hovered) return;
      this.hideTooltip();
      hovered = item;
      if (performance.now() < warmUntil) {
        this.showTooltip(item);
      } else {
        tooltipTimer = setTimeout(() => this.showTooltip(item), hoverDelay);
      }
    },

    leaveItem(event) {
      if (event.pointerType !== "mouse" || !hovered || hovered.contains(event.relatedTarget)) return;
      this.hideTooltip();
    },

    focusItem(event) {
      const item = event.target.closest("[data-dock-label]");
      if (item?.matches(":focus-visible")) this.showTooltip(item);
    },

    showTooltip(item) {
      // 展开菜单已有文字标签，浮层会遮住上一行。
      if (this.expanded) return;
      const tooltip = this.$refs.tooltip;
      if (!tooltip || !item.isConnected || !item.getClientRects().length) return;
      const { dockLabel } = item.dataset;
      tooltip.textContent = dockLabel;
      tooltip.hidden = false;
      const bounds = item.getBoundingClientRect();
      const host = this.$el.getBoundingClientRect();
      const halfWidth = tooltip.offsetWidth / 2;
      const center = Math.min(innerWidth - halfWidth - 8, Math.max(halfWidth + 8, bounds.left + bounds.width / 2));
      tooltip.style.left = `${center - host.left}px`;
      tooltip.style.top = `${bounds.top - host.top - 8}px`;
      warmUntil = performance.now() + warmWindow;
    },

    hideTooltip() {
      clearTimeout(tooltipTimer);
      const tooltip = this.$refs.tooltip;
      if (tooltip && !tooltip.hidden) {
        tooltip.hidden = true;
        warmUntil = performance.now() + warmWindow;
      }
      hovered = null;
    },
  };
}
