import { createModalFocus } from "../modal-focus.js";

/**
 * 首页头部控制器
 * 模板使用：templates/modules/index/header.html
 */
export function createHeaderController() {
  return {
    scrollOffset: 0,
    scrolled: false,
    showMoments: true,
    showPublishModal: false,
    isTablet: false,
    _scrollHandler: null,
    _scrollFrame: null,
    _resizeHandler: null,

    init() {
      this.detectDevice();

      this._resizeHandler = () => {
        this.detectDevice();
      };
      window.addEventListener("resize", this._resizeHandler);

      this._scrollHandler = () => {
        if (this._scrollFrame !== null) return;
        this._scrollFrame = requestAnimationFrame(() => {
          this._scrollFrame = null;
          this.updateScrollOffset();
        });
      };
      window.addEventListener("scroll", this._scrollHandler, { passive: true });
    },

    destroy() {
      if (this._scrollFrame !== null) {
        cancelAnimationFrame(this._scrollFrame);
        this._scrollFrame = null;
      }
      if (this._scrollHandler) {
        window.removeEventListener("scroll", this._scrollHandler);
        this._scrollHandler = null;
      }
      if (this._resizeHandler) {
        window.removeEventListener("resize", this._resizeHandler);
        this._resizeHandler = null;
      }
    },

    detectDevice() {
      this.isTablet = window.innerWidth >= 768 && window.innerWidth < 1024;
    },

    updateScrollOffset() {
      this.scrollOffset = window.scrollY;
      this.scrolled = this.scrollOffset > 50;
      if (this.isTablet) {
        this.scrollOffset *= 0.7;
      }
    },
  };
}

export function createDesktopMenu() {
  let timer;
  const cancel = () => clearTimeout(timer);
  return {
    open: false,
    hovering: false,
    pointer(inside, type) {
      if (type !== "mouse") return;
      cancel();
      if (inside === this.hovering) return;
      timer = setTimeout(
        () => {
          this.hovering = inside;
          if (inside) this.$dispatch("sky:desktop-menu-open");
        },
        inside ? 140 : 190,
      );
    },
    pin() {
      cancel();
      this.open = true;
      this.$dispatch("sky:desktop-menu-open");
    },
    reset() {
      cancel();
      this.open = false;
      this.hovering = false;
    },
    destroy: cancel,
  };
}

/**
 * 导航栏控制器
 * 模板使用：templates/modules/nav.html
 */
export function createNavbarController() {
  return {
    scrolled: false,
    mobileMenuOpen: false,
    _scrollHandler: null,
    _scrollFrame: null,
    _pageLoadHandler: null,
    _mobileFocus: null,
    _mobileQuery: null,
    _mobileBreakpointHandler: null,
    _mobileFocusFrame: null,
    _mobileOpenGeneration: 0,

    updateCurrentMobileLink() {
      const menu = this.$refs.mobileMenuItems;
      if (!menu) return null;

      const current = new URL(window.location.href);
      const path = current.pathname.replace(/\/$/, "");
      let active = null;
      let bestScore = -1;
      for (const link of menu.querySelectorAll("a[href]")) {
        link.removeAttribute("aria-current");
        const href = link.getAttribute("href").trim();
        if (!href || href === "#") continue;
        let target;
        try {
          target = new URL(link.href);
        } catch {
          continue;
        }
        if (
          target.origin !== current.origin ||
          target.pathname.replace(/\/$/, "") !== path ||
          (target.hash && target.hash !== current.hash)
        ) {
          continue;
        }

        // 菜单配置的参数决定入口，额外的筛选或来源参数不影响选中状态。
        const matchingEntries = [...current.searchParams].filter(([key]) => target.searchParams.has(key));
        const matchingParams = new URLSearchParams(matchingEntries);
        matchingParams.sort();
        target.searchParams.sort();
        if (matchingParams.toString() !== target.searchParams.toString()) continue;
        const score = matchingEntries.length * 2 + Number(Boolean(target.hash));
        if (score <= bestScore) continue;
        active = link;
        bestScore = score;
      }

      if (active) {
        active.setAttribute("aria-current", "page");
        active.dispatchEvent(new Event("sky:mobile-nav-current", { bubbles: true }));
      }
      return active;
    },

    revealCurrentMobileLink(link) {
      const scroll = link?.closest("#mobile-nav-scroll");
      if (!scroll) return;
      const item = link.getBoundingClientRect();
      const viewport = scroll.getBoundingClientRect();
      const bottomPadding = Number.parseFloat(getComputedStyle(scroll).scrollPaddingBottom) || 0;
      if (item.top < viewport.top || item.bottom > viewport.bottom - bottomPadding) {
        scroll.scrollTop += item.top - viewport.top + (item.height - viewport.height) / 2;
      }
    },

    toggleMobileMenu() {
      if (this.mobileMenuOpen) {
        this.closeMobileMenu(true);
        return;
      }
      if (this._mobileQuery?.matches) return;
      const currentLink = this.updateCurrentMobileLink();
      this.mobileMenuOpen = true;
      const generation = ++this._mobileOpenGeneration;
      const drawer = document.getElementById("mobile-menu-drawer");
      if (drawer) drawer.checked = true;
      // checkbox 更新后抽屉仍可能处于 visibility:hidden 的过渡阶段。
      // 在实际可见的帧中启动模态焦点，避免聚焦失败后再把入口设为 inert。
      const focusWhenVisible = () => {
        if (generation !== this._mobileOpenGeneration || !this.mobileMenuOpen || this._mobileQuery?.matches) return;
        this._mobileFocusFrame = null;
        const panel = this.$refs.mobileMenuPanel;
        if (!panel?.isConnected) return;
        if (getComputedStyle(panel).visibility === "visible" && panel.getClientRects().length > 0) {
          this._mobileFocus?.open();
          this.revealCurrentMobileLink(currentLink);
          return;
        }
        this._mobileFocusFrame = requestAnimationFrame(focusWhenVisible);
      };
      this.$nextTick(() => {
        if (generation === this._mobileOpenGeneration && this.mobileMenuOpen) {
          this._mobileFocusFrame = requestAnimationFrame(focusWhenVisible);
        }
      });
    },

    closeMobileMenu(restoreFocus = false) {
      ++this._mobileOpenGeneration;
      if (this._mobileFocusFrame !== null) cancelAnimationFrame(this._mobileFocusFrame);
      this._mobileFocusFrame = null;
      this.mobileMenuOpen = false;
      const drawer = document.getElementById("mobile-menu-drawer");
      if (drawer) drawer.checked = false;
      this._mobileFocus?.close({ restoreFocus });
      if (restoreFocus) this.$refs.mobileMenuTrigger?.focus({ preventScroll: true });
    },

    init() {
      const panel = this.$refs.mobileMenuPanel;
      if (panel) {
        this._mobileFocus = createModalFocus({
          panel,
          backdrop: this.$refs.mobileMenuBackdrop,
          onClose: (options) => this.closeMobileMenu(options?.restoreFocus !== false),
        });
      }
      this._mobileQuery = window.matchMedia("(min-width: 64rem)");
      this._mobileBreakpointHandler = () => {
        if (this._mobileQuery.matches) this.closeMobileMenu();
      };
      this._mobileQuery.addEventListener("change", this._mobileBreakpointHandler);

      this._scrollHandler = () => {
        if (this._scrollFrame !== null) return;
        this._scrollFrame = requestAnimationFrame(() => {
          this._scrollFrame = null;
          const newScrolled = window.scrollY > 20;
          if (this.scrolled !== newScrolled) {
            this.scrolled = newScrolled;
            const navbar = this.$el.querySelector(".navbar");
            if (navbar) {
              navbar.classList.toggle("scrolled", this.scrolled);
            }
          }
        });
      };
      window.addEventListener("scroll", this._scrollHandler, { passive: true });

      // 导航栏位于 Swup 容器外，页面切换后必须主动收起持久化的移动抽屉。
      this._pageLoadHandler = () => this.closeMobileMenu();
      document.addEventListener("swup:page:view", this._pageLoadHandler);
    },

    destroy() {
      this.closeMobileMenu();
      this._mobileFocus = null;
      this._mobileQuery?.removeEventListener("change", this._mobileBreakpointHandler);
      this._mobileQuery = null;
      this._mobileBreakpointHandler = null;
      if (this._scrollFrame !== null) {
        cancelAnimationFrame(this._scrollFrame);
        this._scrollFrame = null;
      }
      if (this._scrollHandler) {
        window.removeEventListener("scroll", this._scrollHandler);
        this._scrollHandler = null;
      }
      if (this._pageLoadHandler) {
        document.removeEventListener("swup:page:view", this._pageLoadHandler);
        this._pageLoadHandler = null;
      }
    },
  };
}
