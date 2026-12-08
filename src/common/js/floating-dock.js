const hoverDelay = 350;
const warmWindow = 400;
const showsDockAt = 50;
const reduceMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function createFloatingDock() {
  const events = new AbortController();
  const narrow = window.matchMedia("(width < 48rem)");
  let animationFrame = 0;
  let tooltipTimer = 0;
  let hovered = null;
  let warmUntil = 0;

  return {
    isVisible: false,
    expanded: false,

    init() {
      const options = { signal: events.signal };
      const update = () => {
        if (animationFrame) return;
        animationFrame = requestAnimationFrame(() => {
          animationFrame = 0;
          this.updateVisibility();
        });
      };
      this.updateVisibility();
      this.updateCurrentLink();
      window.addEventListener("scroll", update, { ...options, passive: true });
      window.addEventListener("resize", () => {
        this.hideTooltip();
        this.expanded = false;
        update();
      }, options);
      window.addEventListener("popstate", () => this.updateCurrentLink(), options);
      document.addEventListener("focusin", update, options);
      document.addEventListener("focusout", update, options);
      document.addEventListener("pointerdown", (event) => {
        if (this.$el.contains(event.target) || document.activeElement?.closest('[aria-modal="true"]')) return;
        this.expanded = false;
        this.hideTooltip();
      }, options);
    },

    destroy() {
      events.abort();
      cancelAnimationFrame(animationFrame);
      clearTimeout(tooltipTimer);
    },

    updateVisibility() {
      const editing = narrow.matches && document.activeElement?.closest("[data-dock-editor]");
      this.isVisible = window.scrollY >= showsDockAt && !editing;
      if (!this.isVisible) {
        this.expanded = false;
        this.hideTooltip();
      }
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
    },

    closeWithEscape(event) {
      if (!this.expanded || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      this.expanded = false;
      this.hideTooltip();
      this.$el.querySelector("[data-dock-toggle]")?.focus({ preventScroll: true });
    },

    hoverItem(event) {
      if (event.pointerType !== "mouse") return;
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
