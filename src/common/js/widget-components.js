import { bindHeatmapTooltip } from './article-heatmap-tooltip.js';
import { fetchAnnualPublicPosts, localDateKey, annualWindow } from './article-heatmap-data.js';
import { fetchWithTimeout } from './http.js';
import { fetchSteamCached, steamCache, steamGameHeaderUrl } from './steam-api.js';
import { mountShopCovers, observeNearViewport, readSharedGlobalInfo } from '../../pages/shop/cover-state.js';

export function registerGithubHeatmap(Alpine) {
  Alpine.data('githubHeatmap', () => ({
        loading: true,
        error: false,
        username: '',
        _initialized: false,
        _destroyed: false,
        _stopObserve: null,
        _themeObserver: null,
        _themeFrame: null,
        _preloader: null,

        init() {
          this.username = this.$el.dataset.githubUsername || '';
          if (this._initialized) return;
          this._initialized = true;
          this._destroyed = false;

          if (!this.username) {
            this.loading = false;
            this.error = true;
            return;
          }

          // 接近视口时再加载外链热力图，不占用首屏带宽
          this.$nextTick(() => {
            if (this._destroyed) return;
            this._stopObserve = observeNearViewport(
              this.$el,
              () => {
                this._stopObserve = null;
                if (!this._destroyed) this.loadImage();
              },
              { rootMargin: '240px 0px' },
            );
          });

          this._themeObserver = new MutationObserver(() => {
            if (this._themeFrame !== null) cancelAnimationFrame(this._themeFrame);
            this._themeFrame = requestAnimationFrame(() => {
              this._themeFrame = null;
              if (!this._destroyed) this.updateImageSrc();
            });
          });
          this._themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        },

        getPrimaryHex() {
          const probe = this.$refs.colorProbe;
          if (!probe) return '6366f1';
          const color = getComputedStyle(probe).backgroundColor;
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 1;
          const ctx = canvas.getContext('2d');
          if (!ctx) return '6366f1';
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
          const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
          return [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
        },

        getImageUrl() {
          return `https://ghchart.rshah.org/${this.getPrimaryHex()}/${encodeURIComponent(this.username)}`;
        },

        loadImage() {
          if (this._destroyed) return;
          this.loading = true;
          this.error = false;

          const imgEl = this.$refs.img;
          if (!imgEl) {
            this.loading = false;
            this.error = true;
            return;
          }

          const url = this.getImageUrl();
          const preloader = new Image();
          this._preloader = preloader;

          preloader.onload = () => {
            if (this._destroyed || this._preloader !== preloader) return;
            this._preloader = null;
            imgEl.src = url;
            this.loading = false;
            this.error = false;
          };

          preloader.onerror = () => {
            if (this._destroyed || this._preloader !== preloader) return;
            this._preloader = null;
            this.loading = false;
            this.error = true;
          };

          preloader.src = url;
        },

        updateImageSrc() {
          if (this._destroyed) return;
          if (this._preloader) {
            this.loadImage();
            return;
          }
          const img = this.$refs.img;
          if (img && !this.error && !this.loading) {
            img.src = this.getImageUrl();
          }
        },

        retry() {
          this.loadImage();
        },

        destroy() {
          this._destroyed = true;
          this._themeObserver?.disconnect();
          this._themeObserver = null;
          if (this._themeFrame !== null) cancelAnimationFrame(this._themeFrame);
          this._themeFrame = null;
          this._stopObserve?.();
          this._stopObserve = null;
          if (this._preloader) {
            this._preloader.onload = null;
            this._preloader.onerror = null;
            this._preloader = null;
          }
        }
      }));
}

// 加载占位与最终 SVG 共用同一组几何参数。
function gridGeometry(containerWidth) {
  const weeks = 53;
  const days = 7;
  const labelWidth = 28;
  const monthLabelHeight = 16;
  const cellSize = Math.max(8, Math.min(12, Math.floor((containerWidth - labelWidth - 10) / weeks) - 3));
  const cellGap = cellSize * 0.25;
  const width = labelWidth + weeks * (cellSize + cellGap);
  const height = monthLabelHeight + days * (cellSize + cellGap);
  return { weeks, days, labelWidth, monthLabelHeight, cellSize, cellGap, width, height };
}

export function registerArticleHeatmap(Alpine) {
  Alpine.data('articleHeatmap', () => ({
            totalCount: 0,
            isEmpty: false,
            isLoading: true,
            error: false,
            data: new Map(),
            postsByDate: new Map(),
            months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
            weekdays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
            _initialized: false,
            _destroyed: false,
            _resizeObserver: null,
            _gridController: null,
            _resizeTimer: null,
            _renderFrame: null,
            _cellSize: null,
            _visibilityObserver: null,
            _requestController: null,

            init() {
              // 防止重复初始化
              if (this._initialized) return;
              this._initialized = true;
              this._destroyed = false;
              this.$nextTick(() => {
                if (!this._destroyed) this.setupResizeObserver();
              });

              if (typeof IntersectionObserver === 'undefined') {
                this.loadData();
                return;
              }
              this._visibilityObserver = new IntersectionObserver((entries) => {
                if (!entries.some((entry) => entry.isIntersecting)) return;
                this._visibilityObserver?.disconnect();
                this._visibilityObserver = null;
                this.loadData();
              }, { rootMargin: '200px' });
              this._visibilityObserver.observe(this.$el);
            },

            async loadData(retry) {
              const restoreFocus = retry === document.activeElement;
              this._requestController?.abort();
              const controller = new AbortController();
              this._requestController = controller;
              this.isLoading = true;
              this.error = false;
              try {
                const posts = await fetchAnnualPublicPosts({ signal: controller.signal });
                if (this._destroyed || controller.signal.aborted) return;
                this.parseData(posts);
                this.isEmpty = this.totalCount === 0;
                if (!this.isEmpty) {
                  this.$nextTick(() => {
                    if (this._destroyed) return;
                    this.render(false, restoreFocus);
                  });
                }
              } catch {
                if (!this._destroyed && !controller.signal.aborted) this.error = true;
              } finally {
                if (!this._destroyed && !controller.signal.aborted) {
                  this.isLoading = false;
                  if (restoreFocus && (this.error || this.isEmpty)) {
                    // Alpine 在下一帧显示 x-show 节点，等它可聚焦后再恢复。
                    this.$nextTick(() => requestAnimationFrame(() => {
                      if (this._destroyed || this.isLoading || document.activeElement !== document.body) return;
                      const target = this.error ? retry : this.$root.querySelector('.heatmap-empty');
                      target?.focus({ preventScroll: true });
                    }));
                  }
                }
                if (this._requestController === controller) this._requestController = null;
              }
            },

            parseData(posts) {
              this.totalCount = 0;
              this.data = new Map();
              this.postsByDate = new Map();
              posts.forEach(post => {
                const date = post.dateKey;
                if (!date) return;
                this.data.set(date, (this.data.get(date) || 0) + 1);
                if (!this.postsByDate.has(date)) {
                  this.postsByDate.set(date, []);
                }
                this.postsByDate.get(date).push({ title: post.title, slug: post.slug });
                this.totalCount++;
              });
            },

            render(resizeOnly = false, restoreFocus = false) {
              if (this._destroyed || (resizeOnly && this._renderFrame !== null)) return;
              if (this._renderFrame !== null) cancelAnimationFrame(this._renderFrame);
              this._renderFrame = requestAnimationFrame(() => {
                this._renderFrame = null;
                if (this._destroyed) return;
                const container = this.$refs.container;
                if (!container) return;

                const { weeks, days, labelWidth, monthLabelHeight, cellSize, cellGap, width, height } = gridGeometry(container.clientWidth);
                // SVG 本身随容器缩放，仅跨过尺寸分档才需要重建网格。
                if (resizeOnly && this._cellSize === cellSize) return;
                const focused = container.contains(document.activeElement) ? document.activeElement.dataset.date : null;
                const selected = container.querySelector('[tabindex="0"]')?.dataset.date || this.postsByDate.keys().next().value;
                const animate = this._cellSize === null && window.matchMedia('(prefers-reduced-motion: no-preference)').matches;
                this._gridController?.abort();
                this._gridController = new AbortController();

                const { start, end } = annualWindow();
                const startDate = new Date(start);
                startDate.setDate(startDate.getDate() - startDate.getDay());

                // 生成月份标签
                const monthLabels = [];
                let lastMonth = -1;
                for (let w = 0; w < weeks; w++) {
                  const d = new Date(startDate);
                  d.setDate(d.getDate() + w * 7);
                  const month = d.getMonth();
                  if (month !== lastMonth) {
                    const x = labelWidth + w * (cellSize + cellGap);
                    monthLabels.push(`<text x="${x}" y="10" class="heatmap-month-label">${this.months[month]}</text>`);
                    lastMonth = month;
                  }
                }

                // 生成星期标签
                const weekLabels = [1, 3, 5].map(d => {
                  const y = monthLabelHeight + d * (cellSize + cellGap) + cellSize * 0.75;
                  return `<text x="0" y="${y}" class="heatmap-label">${this.weekdays[d]}</text>`;
                });

                // 生成格子
                const cells = [];
                for (let i = 0; i < weeks * days; i++) {
                  const date = new Date(startDate);
                  date.setDate(date.getDate() + i);

                  if (date < start || date >= end) continue;

                  const dateStr = localDateKey(date);
                  const count = this.data.get(dateStr) || 0;
                  const level = Math.min(count, 4);

                  const week = Math.floor(i / days);
                  const day = i % days;
                  const x = labelWidth + week * (cellSize + cellGap);
                  const y = monthLabelHeight + day * (cellSize + cellGap);
                  const animation = animate ? `style="animation-delay: ${Math.min(i * 3, 800)}ms"` : '';
                  const link = count ? `role="link" tabindex="${dateStr === selected ? 0 : -1}" aria-label="${dateStr}，${count} 篇文章"` : '';

                  cells.push(`<rect
                        x="${x}" y="${y}"
                        width="${cellSize}" height="${cellSize}"
                        rx="2" ry="2"
                        fill="var(--heatmap-level-${level})"
                        class="article-heatmap-cell ${animate ? 'heatmap-cell-animated' : ''} ${count ? 'has-posts' : ''}"
                        ${animation} ${link}
                        data-date="${dateStr}"
                        data-count="${count}"
                      ></rect>`);
                }

                container.innerHTML = `<svg class="article-heatmap-svg" tabindex="-1" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet">
                      <g>${monthLabels.join('')}</g>
                      <g>${weekLabels.join('')}</g>
                      <g>${cells.join('')}</g>
                    </svg>`;

                this._cellSize = cellSize;
                bindHeatmapTooltip(container.firstElementChild, this.$refs.tooltip, {
                  signal: this._gridController.signal,
                  postsFor: (date) => this.postsByDate.get(date),
                  formatDate: (year, month, day) => `${year}年${month}月${day}日`,
                  formatMore: (count) => `还有 ${count} 篇...`,
                  navigate: (cell) => this.handleClick(cell),
                });
                if (focused) container.querySelector(`[data-date="${focused}"]`)?.focus({ preventScroll: true });
                else if (restoreFocus && document.activeElement === document.body) {
                  container.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
                }
              });
            },

            handleClick(cell) {
              const dateStr = cell.getAttribute('data-date');
              const count = parseInt(cell.getAttribute('data-count') || '0');
              if (count > 0 && dateStr) {
                try {
                  const target = new URL(this.$el.dataset.archivesBase || '/archives', window.location.origin);
                  if (target.origin !== window.location.origin) return;
                  target.searchParams.set('date', dateStr);
                  window.location.href = target.href;
                } catch {
                  // 忽略非法归档路径配置
                }
              }
            },

            setupResizeObserver() {
              const container = this.$refs.container;
              const reserve = () => {
                const { width, height } = gridGeometry(container.clientWidth);
                const ratio = `${width} / ${height}`;
                if (container.style.getPropertyValue('--heatmap-ratio') !== ratio) {
                  container.style.setProperty('--heatmap-ratio', ratio);
                }
              };
              reserve();
              if (typeof ResizeObserver === 'undefined') return;
              this._resizeObserver = new ResizeObserver(() => {
                if (this._cellSize === null) {
                  if (this._renderFrame === null) {
                    this._renderFrame = requestAnimationFrame(() => {
                      this._renderFrame = null;
                      if (!this._destroyed) reserve();
                    });
                  }
                  return;
                }
                if (this._resizeTimer !== null) window.clearTimeout(this._resizeTimer);
                this._resizeTimer = window.setTimeout(() => {
                  this._resizeTimer = null;
                  if (!this._destroyed) this.render(true);
                }, 100);
              });
              this._resizeObserver.observe(container);
            },

            destroy() {
              this._destroyed = true;
              this._visibilityObserver?.disconnect();
              this._visibilityObserver = null;
              this._requestController?.abort();
              this._requestController = null;
              this._resizeObserver?.disconnect();
              this._resizeObserver = null;
              this._gridController?.abort();
              this._gridController = null;
              if (this._resizeTimer !== null) window.clearTimeout(this._resizeTimer);
              this._resizeTimer = null;
              if (this._renderFrame !== null) cancelAnimationFrame(this._renderFrame);
              this._renderFrame = null;
            }
          }));
}

export function registerSteamCard(Alpine) {
  Alpine.data("steamCard", () => ({
            loading: true,
            profile: null,
            stats: null,
            badges: null,
            gameHeaderUrl: null,
            _initialized: false,
            _destroyed: false,
            _abortController: null,
            _stopObserve: null,

            init() {
              // 防止重复初始化
              if (this._initialized) return;
              this._initialized = true;
              this._destroyed = false;

              const cachedProfile = steamCache.get("profile");
              const cachedStats = steamCache.get("stats");
              const cachedBadges = steamCache.get("badges");
              if (cachedProfile && cachedStats && cachedBadges) {
                this.profile = cachedProfile;
                this.stats = cachedStats;
                this.badges = cachedBadges;
                const gameId = this.profile?.summary?.gameId || this.profile?.summary?.gameid;
                if (this.profile?.playing && gameId) {
                  this.gameHeaderUrl = steamGameHeaderUrl(gameId);
                }
                this.loading = false;
                return;
              }

              // 未命中缓存时等卡片接近视口再请求 3 个接口（移动端隐藏侧栏不发请求）
              this._stopObserve = observeNearViewport(
                this.$el,
                () => {
                  this._stopObserve = null;
                  if (!this._destroyed) void this.loadData();
                },
                { rootMargin: "240px 0px" },
              );
            },

            async loadData() {
              const controller = new AbortController();
              this._abortController = controller;

              try {
                // 各项独立写入缓存。慢请求被切页取消时，已完成的结果仍可复用。
                const load = endpoint => fetchSteamCached(endpoint, { signal: controller.signal }).catch(() => null);
                const [profile, stats, badges] = await Promise.all([load("/profile"), load("/stats"), load("/badges")]);

                if (controller.signal.aborted || this._destroyed) return;
                this.profile = profile;
                this.stats = stats;
                this.badges = badges;

                const gameId = this.profile?.summary?.gameId || this.profile?.summary?.gameid;
                if (this.profile?.playing && gameId) {
                  this.gameHeaderUrl = steamGameHeaderUrl(gameId);
                }
              } catch {
                // Silent fail
              } finally {
                if (this._abortController === controller) this._abortController = null;
                if (!controller.signal.aborted && !this._destroyed) this.loading = false;
              }
            },

            destroy() {
              this._destroyed = true;
              this._stopObserve?.();
              this._stopObserve = null;
              this._abortController?.abort();
              this._abortController = null;
            },
          }));
}

export function registerShopCard(Alpine) {
  Alpine.data("shopCard", () => ({
    _abortController: null,
    _coverController: null,
    _stopObserve: null,
    _loaded: false,
    _destroyed: false,

    init() {
      this._stopObserve = observeNearViewport(
        this.$root,
        () => {
          this._stopObserve = null;
          if (!this._destroyed) void this.load();
        },
        { rootMargin: "260px 0px" },
      );
    },

    async load() {
      const root = this.$root;
      if (this._loaded || this._abortController || this._destroyed || !root?.isConnected) return;
      const controller = new AbortController();
      this._abortController = controller;
      try {
        const source = new URL(root.dataset.shopSource || "", window.location.href);
        if (source.origin !== window.location.origin || source.searchParams.get("skyShopShowcase") !== "card") return;
        const info = await readSharedGlobalInfo("/actuator/globalinfo");
        if (controller.signal.aborted || info?.shopDisabled !== false) return;
        const response = await fetchWithTimeout(
          source,
          {
            headers: { Accept: "text/html" },
            credentials: "same-origin",
            cache: "no-store",
            redirect: "error",
            signal: controller.signal,
          },
          6000,
        );
        if (!response.ok) return;
        const html = await response.text();
        if (controller.signal.aborted || this._destroyed || !root.isConnected || this._loaded) return;
        const template = new DOMParser()
          .parseFromString(html, "text/html")
          .querySelector("template[data-shop-sidebar-source]");
        if (!template?.content.childElementCount) return;
        const host = this.$refs.card;
        if (!host) return;
        this._coverController?.abort();
        this._coverController = new AbortController();
        host.replaceChildren(root.ownerDocument.importNode(template.content, true));
        mountShopCovers({ content: host, signal: this._coverController.signal });
        this._loaded = true;
        root.hidden = false;
        root.classList.add("sky-widget-reveal");
      } catch {
        // 商城可选：不可用或离页取消时保持静默隐藏。
      } finally {
        if (this._abortController === controller) this._abortController = null;
      }
    },

    destroy() {
      this._destroyed = true;
      this._stopObserve?.();
      this._stopObserve = null;
      this._abortController?.abort();
      this._abortController = null;
      this._coverController?.abort();
      this._coverController = null;
    },
  }));
}
