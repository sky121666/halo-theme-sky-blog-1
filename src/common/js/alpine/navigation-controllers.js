import { createModalFocus } from "../modal-focus.js";

// 与首页标题的 opacity: 1 - scrollOffset * 0.001 保持一致。
const titleFadeEnd = 1000;
const navbarThreshold = 20;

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
        this._scrollHandler();
      };
      window.addEventListener("resize", this._resizeHandler);

      this._scrollHandler = () => {
        if (this._scrollFrame !== null) return;
        if (this.scrollOffset === titleFadeEnd && window.scrollY >= titleFadeEnd / (this.isTablet ? 0.7 : 1)) return;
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
      const y = window.scrollY;
      this.scrollOffset = Math.min(titleFadeEnd, this.isTablet ? y * 0.7 : y);
      this.scrolled = y > 50;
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
      if (this.open || inside === this.hovering) return;
      timer = setTimeout(
        () => {
          // 指针路过另一个入口时，保留键盘正在操作的子菜单。
          if (this.open || document.activeElement?.closest('[data-sky-nav-primary] [role="menu"]')) return;
          if (inside) this.$refs.menu.scrollTop = 0;
          this.hovering = inside;
          if (inside) this.$dispatch("sky:desktop-menu-open");
        },
        inside ? 140 : 190,
      );
    },
    pin() {
      cancel();
      if (!this.hovering) this.$refs.menu.scrollTop = 0;
      this.open = true;
      this.$dispatch("sky:desktop-menu-open");
    },
    dismiss(event) {
      if (!this.open && !this.hovering) return cancel();
      if (event.defaultPrevented) return;
      this.reset();
      if (this.$root.contains(event.target)) {
        event.preventDefault();
        this.$refs.trigger.focus({ preventScroll: true });
      }
    },
    navigate(event) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const { key, target } = event;
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key)) return;
      if (target === this.$refs.trigger && (key === "Home" || key === "End")) return;
      const items = [...this.$refs.menu.querySelectorAll('a[role="menuitem"][href]')];
      if (!items.length) return;
      event.preventDefault();
      const index = items.indexOf(target);
      const last = items.length - 1;
      const next = {
        Home: 0,
        End: last,
        ArrowDown: (index + 1) % items.length,
        ArrowUp: index <= 0 ? last : index - 1,
      }[key];
      if (!this.open) this.pin();
      this.$nextTick(() => {
        if (this.open && document.activeElement === target) items[next].focus();
      });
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
  let menuSize;
  let menuFrame = null;
  return {
    scrolled: false,
    mobileMenuOpen: false,
    _scrollHandler: null,
    _scrollFrame: null,
    _pageLoadHandler: null,
    _mobileFocus: null,
    _mobileFocusFrame: null,
    _mobileOpenGeneration: 0,

    // CSS 断点可能先于尺寸观察器隐藏焦点所在的入口。
    handleMenuFocusOut(event) {
      if (event.relatedTarget || this.mobileMenuOpen) return;
      const trigger = this.$refs.mobileMenuTrigger;
      const primary = event.target.closest("[data-sky-nav-primary]");
      if (primary && !primary.getClientRects().length) {
        trigger?.focus({ preventScroll: true });
      } else if (event.target === trigger && !trigger.getClientRects().length) {
        this.$el.querySelector("[data-sky-nav-brand] a")?.focus({ preventScroll: true });
      }
    },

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
      if (!this.$refs.mobileMenuTrigger?.getClientRects().length) return;
      const currentLink = this.updateCurrentMobileLink();
      this.mobileMenuOpen = true;
      const generation = ++this._mobileOpenGeneration;
      const drawer = document.getElementById("mobile-menu-drawer");
      if (drawer) drawer.checked = true;
      // checkbox 更新后抽屉仍可能处于 visibility:hidden 的过渡阶段。
      // 在实际可见的帧中启动模态焦点，避免聚焦失败后再把入口设为 inert。
      const focusWhenVisible = () => {
        if (generation !== this._mobileOpenGeneration || !this.mobileMenuOpen) return;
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
      const inner = this.$el.querySelector("[data-sky-nav-inner]");
      const primary = inner?.querySelector("[data-sky-nav-primary]");
      const menu = primary?.firstElementChild;
      const toggle = inner?.querySelector("[data-sky-nav-toggle]");
      const fitMenu = () => {
        const desktop = primary.getClientRects().length > 0;
        // 把抽屉按钮占用的宽度加回去，避免临界宽度下反复切换。
        const extra = desktop && toggle.offsetWidth
          ? toggle.offsetWidth + parseFloat(getComputedStyle(toggle).marginInlineEnd) +
            parseFloat(getComputedStyle(toggle.parentElement).columnGap)
          : 0;
        const folded = desktop && menu.offsetWidth > primary.clientWidth + extra;
        const menuFocused = primary.contains(document.activeElement);
        inner.toggleAttribute("data-sky-nav-folded", folded);
        if (primary.inert !== folded) primary.inert = folded;
        if (desktop && !folded && this.mobileMenuOpen) {
          this.closeMobileMenu();
          inner.querySelector("[data-sky-nav-brand] a")?.focus({ preventScroll: true });
        } else if ((!desktop || folded) && menuFocused) {
          this.$refs.mobileMenuTrigger?.focus({ preventScroll: true });
        }
      };
      if (menu && toggle) {
        // 切换抽屉会改变操作区大小，在下一帧统一处理，避免触发观察器循环。
        menuSize = new ResizeObserver(() => {
          if (menuFrame !== null) return;
          menuFrame = requestAnimationFrame(() => {
            menuFrame = null;
            fitMenu();
          });
        });
        menuSize.observe(inner);
        menuSize.observe(menu);
        menuSize.observe(toggle.parentElement);
        const brand = inner.querySelector("[data-sky-nav-brand]");
        if (brand) menuSize.observe(brand);
        fitMenu();
      }

      this._scrollHandler = () => {
        if (this._scrollFrame !== null || this.scrolled === (window.scrollY > navbarThreshold)) return;
        this._scrollFrame = requestAnimationFrame(() => {
          this._scrollFrame = null;
          const newScrolled = window.scrollY > navbarThreshold;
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
      menuSize?.disconnect();
      if (menuFrame !== null) cancelAnimationFrame(menuFrame);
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
