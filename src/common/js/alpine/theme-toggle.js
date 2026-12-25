/**
 * 主题切换控制器
 * 模板使用：templates/modules/nav.html
 * 统一管理整个应用的主题状态
 * 在 <html> 元素上添加 data-color-scheme 属性，便于 CSS 统一判断亮暗模式
 */
export function createThemeToggle() {
  return {
    isDark: false,
    isAuto: false,
    lightTheme: "",
    darkTheme: "",
    mediaQuery: null,
    _onSystemChange: null,
    _transitionFrameOuter: null,
    _transitionFrameInner: null,

    init() {
      this.lightTheme = this.$el.dataset.lightTheme || "light";
      this.darkTheme = this.$el.dataset.darkTheme || "dark";
      const defaultTheme = this.$el.dataset.defaultTheme || "auto";

      const savedTheme = window.SkyThemePreference?.read();
      const effectiveMode = savedTheme || defaultTheme;

      this._onSystemChange = this.onSystemChange.bind(this);

      if (effectiveMode === "auto") {
        this.isAuto = true;
        this.mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
        this.isDark = this.mediaQuery.matches;
        this.addSystemThemeListener();
      } else {
        this.isDark = effectiveMode === "dark_theme";
      }
    },

    addSystemThemeListener() {
      if (!this.mediaQuery || !this._onSystemChange) return;
      if (typeof this.mediaQuery.addEventListener === "function") {
        this.mediaQuery.addEventListener("change", this._onSystemChange);
      } else if (typeof this.mediaQuery.addListener === "function") {
        this.mediaQuery.addListener(this._onSystemChange);
      }
    },

    removeSystemThemeListener() {
      if (!this.mediaQuery || !this._onSystemChange) return;
      if (typeof this.mediaQuery.removeEventListener === "function") {
        this.mediaQuery.removeEventListener("change", this._onSystemChange);
      } else if (typeof this.mediaQuery.removeListener === "function") {
        this.mediaQuery.removeListener(this._onSystemChange);
      }
    },

    cancelTransitionFrames() {
      if (this._transitionFrameOuter !== null) {
        cancelAnimationFrame(this._transitionFrameOuter);
        this._transitionFrameOuter = null;
      }
      if (this._transitionFrameInner !== null) {
        cancelAnimationFrame(this._transitionFrameInner);
        this._transitionFrameInner = null;
      }
    },

    destroy() {
      this.cancelTransitionFrames();
      document.documentElement.classList.remove("theme-transitioning");
      this.removeSystemThemeListener();
      this.mediaQuery = null;
      this._onSystemChange = null;
    },

    onSystemChange(e) {
      if (!this.isAuto || this.isDark === e.matches) return;
      this.isDark = e.matches;
      this.applyTheme(true);
    },

    toggleTheme() {
      if (this.isAuto) {
        // auto → light
        this.isAuto = false;
        this.isDark = false;
        window.SkyThemePreference?.write("light_theme");
      } else if (!this.isDark) {
        // light → dark
        this.isDark = true;
        window.SkyThemePreference?.write("dark_theme");
      } else {
        // dark → auto
        this.isAuto = true;
        window.SkyThemePreference?.write("auto");
        this.mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
        this.isDark = this.mediaQuery.matches;
        this.addSystemThemeListener();
        this.applyTheme();
        return;
      }

      if (!this.isAuto && this.mediaQuery) {
        this.removeSystemThemeListener();
        this.mediaQuery = null;
      }

      this.applyTheme();
    },

    applyTheme(systemChanged = false) {
      const themeName = this.isDark ? this.darkTheme : this.lightTheme;
      const themeMode = this.isDark ? "dark" : "light";
      const html = document.documentElement;
      // 系统变化可能已由首屏脚本写入配色，仍需临时关闭过渡以防闪烁。
      const changeName = html.dataset.theme !== themeName;
      const changeMode = html.dataset.colorScheme !== themeMode;
      const changeDarkClass =
        html.classList.contains("color-scheme-dark") !== this.isDark || html.classList.contains("dark") !== this.isDark;
      if (!systemChanged && !changeName && !changeMode && !changeDarkClass) return;

      this.cancelTransitionFrames();
      html.classList.add("theme-transitioning");

      if (changeName) html.setAttribute("data-theme", themeName);
      if (changeMode) html.setAttribute("data-color-scheme", themeMode);
      html.classList.toggle("color-scheme-dark", this.isDark);
      html.classList.toggle("dark", this.isDark);

      this._transitionFrameOuter = requestAnimationFrame(() => {
        this._transitionFrameOuter = null;
        this._transitionFrameInner = requestAnimationFrame(() => {
          this._transitionFrameInner = null;
          html.classList.remove("theme-transitioning");
        });
      });
    },
  };
}
