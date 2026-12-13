import { bangumiCarousel } from "./bangumi-carousel.js";
import { fetchWithTimeout } from "./http.js";

const requestTimeout = 6000;

async function fetchCard(url, signal) {
  const response = await fetchWithTimeout(
    url,
    {
      headers: { Accept: "text/html" },
      cache: "no-store",
      redirect: "error",
      signal,
    },
    requestTimeout,
  );
  if (!response.ok) throw new Error(`Bangumi request failed: ${response.status}`);

  const document = new DOMParser().parseFromString(await response.text(), "text/html");
  const result = document.querySelector("body > template[data-bangumi-card-result]");
  if (!result) throw new Error("Bangumi response is missing its card template");
  return result;
}

function bangumiSidebar() {
  let observer;
  let pending;
  let nearby = true;
  let deferredContent;

  return {
    loading: false,
    loaded: false,
    failed: false,

    init() {
      if (typeof IntersectionObserver !== "function") {
        void this.load();
        return;
      }
      observer = new IntersectionObserver((entries) => {
        nearby = entries[entries.length - 1].isIntersecting;
        if (nearby && !this.failed) void this.load();
      }, { rootMargin: "480px 0px" });
      observer.observe(this.$root);
    },

    async load() {
      const root = this.$root;
      if (pending || this.loaded || !root.isConnected) return;

      pending = new AbortController();
      const { signal } = pending;
      const mounted = () => !signal.aborted && root.isConnected;
      // 重试沿用原面板，避免用整张骨架替换当前焦点与滚动位置。
      this.loading = true;

      try {
        const url = new URL(root.dataset.bangumiSource, window.location.href);
        if (url.origin !== window.location.origin || url.searchParams.get("skyBangumi") !== "card") {
          throw new Error("Invalid Bangumi card URL");
        }
        const content = deferredContent ?? (await fetchCard(url, signal)).content;
        deferredContent = undefined;
        if (!mounted()) return;
        // 等待首包时若已滚远，保留当前卡片的片段，回到预取范围后再挂载封面和查询总数。
        if (!nearby && content.firstElementChild && !this.failed) {
          deferredContent = content;
          return;
        }
        observer?.disconnect();
        if (!content.firstElementChild) {
          root.hidden = true;
          return;
        }

        const card = this.$refs.card;
        card.replaceChildren(root.ownerDocument.importNode(content, true));
        const retry = this.$refs.retry;
        const moveFocus = this.failed && retry?.matches(":focus-visible");
        this.failed = false;
        this.loaded = true;
        this.loading = false;
        if (moveFocus) {
          this.$nextTick(() => {
            if (mounted() && (document.activeElement === document.body || document.activeElement === retry)) {
              card.querySelector("a[href]")?.focus({ preventScroll: true });
            }
          });
        }

        const total = card.querySelector("[data-bangumi-all-total]");
        if (total) {
          url.searchParams.set("status", "0");
          url.searchParams.set("size", "1");
          const all = await fetchCard(url, signal);
          if (mounted() && /^[0-9]+$/.test(all.dataset.bangumiTotal)) {
            total.textContent = all.dataset.bangumiTotal;
          }
        }
      } catch {
        observer?.disconnect();
        if (mounted() && !this.loaded) this.failed = true;
      } finally {
        if (mounted()) this.loading = false;
        pending = undefined;
      }
    },

    destroy() {
      observer?.disconnect();
      pending?.abort();
      deferredContent = undefined;
    },
  };
}

export function registerBangumiWidgets(alpine) {
  alpine.data("bangumiSidebar", bangumiSidebar);
  alpine.data("bangumiCarousel", bangumiCarousel);
}
