// Each mounted poster owns its timer and visibility observers, including during Swup navigation.
export function bangumiCarousel() {
  let timer;
  let observer;
  let events;
  let visible = false;
  let hovered = false;

  return {
    current: 0,
    total: 0,
    paused: false,

    init() {
      this.total = this.$refs.slides.children.length;
      if (this.total < 2) return;

      events = new AbortController();
      const options = { signal: events.signal };
      const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
      this.paused = motion.matches;
      const root = this.$root;
      motion.addEventListener("change", () => {
        if (motion.matches) this.paused = true;
        this.schedule();
      }, options);
      document.addEventListener("visibilitychange", () => this.schedule(), options);
      root.addEventListener("pointerenter", (event) => {
        hovered = event.pointerType !== "touch";
        this.schedule();
      }, options);
      root.addEventListener("pointerleave", () => {
        hovered = false;
        this.schedule();
      }, options);
      root.addEventListener("focusin", (event) => {
        if (event.target.matches(":focus-visible")) {
          this.paused = true;
          this.schedule();
        }
      }, options);
      // 无法判断是否在视口内时，保留手动翻页和主动播放。
      if (typeof IntersectionObserver !== "function") {
        visible = true;
        this.paused = true;
        return;
      }
      observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        this.schedule();
      });
      observer.observe(root);
    },

    schedule() {
      clearTimeout(timer);
      if (!visible || hovered || this.paused || document.hidden || !this.$root.isConnected) return;
      timer = setTimeout(() => this.go(this.current + 1), 4000);
    },

    go(index) {
      this.current = (index + this.total) % this.total;
      this.schedule();
    },

    toggle() {
      this.paused = !this.paused;
      if (!this.paused) hovered = false;
      this.schedule();
    },

    destroy() {
      visible = false;
      clearTimeout(timer);
      observer?.disconnect();
      events?.abort();
    },
  };
}
