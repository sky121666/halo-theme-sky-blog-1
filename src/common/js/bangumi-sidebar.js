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
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        void this.load();
      }, { rootMargin: "160px 0px" });
      observer.observe(this.$root);
    },

    async load() {
      const root = this.$root;
      if (pending || this.loaded || !root.isConnected) return;

      pending = new AbortController();
      const { signal } = pending;
      const mounted = () => !signal.aborted && root.isConnected;
      this.loading = true;
      this.failed = false;

      try {
        const url = new URL(root.dataset.bangumiSource, window.location.href);
        if (url.origin !== window.location.origin || url.searchParams.get("skyBangumi") !== "card") {
          throw new Error("Invalid Bangumi card URL");
        }
        const result = await fetchCard(url, signal);
        if (!mounted()) return;
        if (!result.content.firstElementChild) {
          root.hidden = true;
          return;
        }

        const card = this.$refs.card;
        card.replaceChildren(root.ownerDocument.importNode(result.content, true));
        this.loaded = true;
        this.loading = false;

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
        if (mounted() && !this.loaded) this.failed = true;
      } finally {
        if (mounted()) this.loading = false;
        pending = undefined;
      }
    },

    destroy() {
      observer?.disconnect();
      pending?.abort();
    },
  };
}

export function registerBangumiWidgets(alpine) {
  alpine.data("bangumiSidebar", bangumiSidebar);
  alpine.data("bangumiCarousel", bangumiCarousel);
}
