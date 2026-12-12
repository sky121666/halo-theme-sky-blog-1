import { fetchWithTimeout } from "./http.js";

const API = "/apis/online-user.zyx2012.cn/v1alpha1/stats";
const refreshInterval = 30_000;
const staleAfter = refreshInterval * 2;
const pageSize = 4;
const requests = new Map();
const routeTitles = new Map([
  ["/", "首页"],
  ["/archives", "归档"],
  ["/categories", "分类"],
  ["/tags", "标签"],
  ["/links", "友链"],
  ["/moments", "瞬间"],
  ["/photos", "相册"],
  ["/docs", "文档"],
  ["/about", "关于"],
  ["/douban", "豆瓣"],
  ["/bangumis", "追番"],
  ["/equipments", "装备"],
  ["/steam", "Steam"],
]);

function refreshAfter(response, failures) {
  const now = Date.now();
  const retryAfter = response?.headers.get("Retry-After")?.trim();
  const retryAt = !retryAfter ? 0 : /^\d+$/.test(retryAfter) ? now + Number(retryAfter) * 1000 : Date.parse(retryAfter);
  const backoff = Math.min(refreshInterval * 2 ** (failures - 1), 5 * 60_000);
  return Math.max(now + backoff, retryAt || 0);
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isCount(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

// Keep the plugin's current response contract: summary object and direct page array.
// Older plugin payloads may omit the peak or active-page count.
function validateSummary(value) {
  if (!isRecord(value) || !isCount(value.total)) return null;
  if (value.peak24h != null && !isCount(value.peak24h)) return null;
  if (value.activePages != null && !isCount(value.activePages)) return null;
  return {
    total: value.total,
    peak24h: value.peak24h ?? null,
    activePages: value.activePages ?? null,
    detailMasked: value.detailMasked === true,
    updatedAt: value.updatedAt,
  };
}

function validateHotPages(value) {
  if (!Array.isArray(value)) return null;
  if (value.some((page) => isRecord(page) && [page.uri, page.viewUrl, page.count].some(
    (field) => field === -1 || field === "-1",
  ))) return [];
  if (
    value.some((page) => !isRecord(page) || typeof page.uri !== "string" || !page.uri.trim() || !isCount(page.count))
  ) {
    return null;
  }
  return value;
}

function safeHref(value) {
  if (typeof value !== "string") return "";
  const href = value.trim();
  try {
    if (href.startsWith("/") && !href.startsWith("//")) {
      const url = new URL(href, location.origin);
      return url.origin === location.origin ? url.href : "";
    }
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function snapshot(entry) {
  return {
    data: entry.data,
    fetchedAt: entry.fetchedAt,
    failed: entry.failed,
    pending: Boolean(entry.pending),
  };
}

function readStats(path, validate) {
  let entry = requests.get(path);
  if (!entry) {
    entry = { data: null, fetchedAt: 0, refreshAt: 0, pending: null, failures: 0, failed: false };
    requests.set(path, entry);
  }
  const startedAt = Date.now();
  if (!entry.pending && startedAt >= entry.refreshAt) {
    entry.pending = (async () => {
      let retryResponse = null;
      try {
        retryResponse = await fetchWithTimeout(path, {}, 8000);
        if (!retryResponse.ok) throw new Error(`Online stats request failed: ${retryResponse.status}`);
        const data = validate(await retryResponse.json());
        if (data === null) throw new TypeError("Unexpected online stats payload");
        entry.data = data;
        entry.fetchedAt = Date.now();
        entry.failed = false;
        entry.failures = 0;
        entry.refreshAt = startedAt + refreshInterval;
      } catch {
        entry.failed = true;
        entry.refreshAt = refreshAfter(retryResponse, ++entry.failures);
      }
    })().finally(() => {
      entry.pending = null;
    });
  }

  const current = snapshot(entry);
  const result = entry.pending ? entry.pending.then(() => snapshot(entry)) : Promise.resolve(current);
  return { current, result };
}

function titleFor(page) {
  if (typeof page.title === "string" && page.title.trim()) return page.title.trim();
  const pathname = page.uri.split(/[?#]/, 1)[0].replace(/\/$/, "") || "/";
  const known = routeTitles.get(pathname);
  if (known) return known;
  if (pathname === location.pathname.replace(/\/$/, "") && document.title) return document.title;
  const slug = pathname.split("/").pop();
  try {
    return decodeURIComponent(slug);
  } catch {
    return slug;
  }
}

export function onlineStats() {
  return {
    loading: true,
    error: false,
    total: 0,
    peak24h: null,
    activePages: null,
    updatedAt: "",
    updatedAtKind: "recent",
    stale: false,
    hotPages: [],
    hotStale: false,
    showHotPages: true,
    detailMasked: false,
    detailsOpen: false,
    rankingExpanded: false,
    rankingDialogReady: false,
    pageSize,
    rankPage: 0,
    _timer: null,
    _refresh: null,
    _observer: null,
    _started: false,
    _destroyed: false,

    get hasDetails() {
      return !this.loading && !this.error && (this.peak24h !== null || this.activePages !== null);
    },

    get hasRanking() {
      return this.showHotPages && this.hotPages.length > 0;
    },

    get chartLimit() {
      const largest = this.hotPages[0]?.count ?? 0;
      if (largest <= 2) return 2;
      const magnitude = 10 ** Math.floor(Math.log10(largest));
      const limit = [1, 2, 5, 10].map((step) => step * magnitude).find((step) => step >= largest);
      return limit % 2 === 0 ? limit : limit * 2;
    },

    get countWidth() {
      return Math.max(2, Math.min(9, String(this.hotPages[0]?.count ?? "").length));
    },

    get rankStart() {
      return this.rankPage * this.pageSize;
    },

    get rankEnd() {
      return Math.min(this.rankStart + this.pageSize, this.hotPages.length);
    },

    stepRanking(step, trigger) {
      this.rankPage += step;
      this.$nextTick(() => {
        if (this._destroyed || !trigger.disabled) return;
        const other = step < 0 ? this.$refs.rankNext : this.$refs.rankPrev;
        if (!other?.disabled) other?.focus({ preventScroll: true });
      });
    },

    openRanking() {
      this.rankingDialogReady = true;
      const dialog = this.$refs.rankingDialog;
      if (dialog && !dialog.open) dialog.showModal();
    },

    closeRanking() {
      if (this.$refs.rankingDialog?.open) this.$refs.rankingDialog.close();
    },

    init() {
      this.showHotPages = this.$el.dataset.showHotPages !== "false";
      this._refresh = () => {
        if (!document.hidden && !this._destroyed) void this.loadData();
      };
      const start = () => {
        if (this._started || this._destroyed) return;
        this._started = true;
        document.addEventListener("visibilitychange", this._refresh);
        this._refresh();
        this._timer = setInterval(this._refresh, refreshInterval);
      };
      if (typeof IntersectionObserver !== "function") {
        start();
        return;
      }
      this._observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          this._observer?.disconnect();
          this._observer = null;
          start();
        },
        { rootMargin: "480px 0px" },
      );
      this._observer.observe(this.$el);
    },

    destroy() {
      this._destroyed = true;
      this.closeRanking();
      this._observer?.disconnect();
      this._observer = null;
      if (this._started) {
        document.removeEventListener("visibilitychange", this._refresh);
        clearInterval(this._timer);
      }
    },

    async loadData() {
      if (this._destroyed) return;
      const tasks = [this.loadSummary()];
      if (this.showHotPages && !this.detailMasked) tasks.push(this.loadHotPages());
      await Promise.all(tasks);
    },

    async loadSummary() {
      const wasMasked = this.detailMasked;
      const request = readStats(`${API}/summary`, validateSummary);
      this.applySummary(request.current);
      this.applySummary(await request.result);
      if (wasMasked && !this.detailMasked && this.showHotPages && !this._destroyed) await this.loadHotPages();
    },

    applySummary(snapshotData) {
      if (this._destroyed) return;
      const summary = snapshotData.data;
      this.loading = !summary && snapshotData.pending && !snapshotData.failed;
      this.error = !summary && !this.loading;
      if (!summary) return;

      this.total = summary.total;
      this.peak24h = summary.peak24h;
      this.activePages = summary.activePages;
      if (summary.detailMasked && !this.detailMasked) {
        requests.delete(API);
        this.hotStale = false;
        this.setRanking([]);
      }
      this.detailMasked = summary.detailMasked;
      this.stale = snapshotData.failed || Date.now() - snapshotData.fetchedAt >= staleAfter;
      const dataTime = this.formatTime(summary.updatedAt);
      this.updatedAt = dataTime || this.formatTime(snapshotData.fetchedAt);
      this.updatedAtKind = dataTime ? "data" : "recent";
    },

    async loadHotPages() {
      const request = readStats(API, validateHotPages);
      this.applyHotPages(request.current);
      this.applyHotPages(await request.result);
    },

    applyHotPages(snapshotData) {
      if (this._destroyed || this.detailMasked) return;
      this.hotStale =
        snapshotData.failed || (snapshotData.fetchedAt > 0 && Date.now() - snapshotData.fetchedAt >= staleAfter);
      if (!snapshotData.data) return;

      const pages = new Map();
      for (const page of snapshotData.data.filter((page) => page.count > 0).sort((a, b) => b.count - a.count)) {
        const href = safeHref(page.viewUrl) || safeHref(page.uri);
        if (href && !pages.has(page.uri)) {
          pages.set(page.uri, { uri: page.uri, count: page.count, href, title: titleFor(page) });
        }
      }
      this.setRanking([...pages.values()]);
    },

    setRanking(pages) {
      this.hotPages = pages;
      const lastPage = Math.floor(Math.max(0, pages.length - 1) / this.pageSize);
      this.rankPage = Math.min(this.rankPage, lastPage);
      if (!lastPage) {
        this.rankingExpanded = false;
        if (!pages.length) this.closeRanking();
      }
    },

    formatTime(value) {
      if (value === undefined || value === null || value === "") return "";
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "";
      return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
    },
  };
}
