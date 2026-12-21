/* @halo-contract plugin=steam surface=rest-api contract=1.0.0 */
/**
 * Steam 游戏库页面脚本
 * 
 * 功能：
 * - 异步加载 Steam 数据 (REST API)
 * - 3分钟本地缓存
 * - 图片懒加载错误处理
 * - 热力图渲染
 * - 成就进度条计算
 */

import './steam.css';
import { bindGridTooltip } from '../../common/js/article-heatmap-tooltip.js';
import { localDateKey } from '../../common/js/article-heatmap-data.js';
import { skyDebug } from '../../common/js/debug.js';
import { fetchWithTimeout } from '../../common/js/http.js';
import { createPage } from "../../common/js/page.js";
import { expandSteamFallbackUrls, fetchSteamCached, fetchSteamOptional, steamCache } from '../../common/js/steam-api.js';

const page = createPage();
export const { mount, registerAlpine } = page;

/**
 * API 请求封装（复用共享 sky_steam_cache 与双命名空间回退）
 */
function fetchAPI(endpoint, useCache = true, signal) {
  return fetchSteamCached(endpoint, { useCache, signal });
}

// Alpine 的 x-show 在下一帧才切换。仅在焦点所在的控件失效时，将它交给等价的可用控件。
function restoreGameFocus(trigger, isCurrent) {
  const section = trigger.closest('section');
  const focused = document.activeElement;
  const card = focused?.closest('a.steam-game-card');
  if (!section?.contains(focused)) return;
  if (!card && !focused.matches('.steam-pagination-btn, [data-steam-section-error="games"] button')) return;
  const index = card ? [...section.querySelectorAll('a.steam-game-card')].indexOf(card) : -1;
  Alpine.nextTick(() => requestAnimationFrame(() => {
    if (!isCurrent() || !section.isConnected) return;
    if (document.activeElement !== focused && document.activeElement !== document.body) return;
    if (index >= 0) {
      if (card.isConnected) return;
      const cards = section.querySelectorAll('a.steam-game-card');
      if (cards.length) return cards[Math.min(index, cards.length - 1)].focus();
    }
    // 等待响应时用户可能已经 Tab 到另一个控件，只在它被隐藏或禁用时接管。
    if (focused !== trigger && focused.offsetHeight && !focused.disabled) return;
    const retry = section.querySelector('[data-steam-section-error="games"] button');
    if (retry.offsetHeight) return retry.focus();
    if (!trigger.disabled && trigger.offsetHeight) {
      if (focused !== trigger) trigger.focus();
      return;
    }
    const button = section.querySelector('.steam-pagination-btn:not(:disabled)');
    if (button?.offsetHeight) return button.focus();
    const heading = section.querySelector('h2');
    heading.tabIndex = -1;
    heading.focus();
  }));
}

/**
 * Alpine.js Steam 页面组件
 */
(function() {
  function _registerAlpineComponents() {
  // 防止重复注册
  if (Alpine._steamPageRegistered) return;
  Alpine._steamPageRegistered = true;

  Alpine.data('steamPage', () => ({
    // 数据
    profile: null,
    stats: null,
    badges: null,
    recentGames: [],
    games: { items: [], page: 1, totalPages: 1 },
    gamesRequestedPage: 1,
    error: null,
    errors: {
      profile: null,
      stats: null,
      badges: null,
      recent: null,
      games: null,
    },
    _initialized: false,
    _abortController: null,
    _gamesController: null,
    _coverObserver: null,

    // 加载状态
    loading: {
      profile: true,
      stats: true,
      badges: true,
      recent: true,
      games: true
    },

    // 配置
    config: {},

    async init() {
      // 防止重复初始化
      if (this._initialized) return;
      this._initialized = true;
      const config = this.$el.querySelector("[data-steam-config]")?.dataset;
      this.config = {
        recentGamesLimit: Number(config?.recentGamesLimit) || 10,
        gamesPageSize: Number(config?.gamesPageSize) || 20,
        enableGameLink: config?.enableGameLink !== "false",
      };
      this._abortController = new AbortController();
      const { signal } = this._abortController;

      // 热力图只需等待本次挂载的 DOM 就绪。
      this.$nextTick(() => {
        if (!signal.aborted) initHeatmap(signal);
      });

      await Promise.all([
        this.loadProfile(),
        this.loadStats(),
        this.loadBadges(),
        this.loadRecent(),
        this.loadGames(1)
      ]);
    },

    destroy() {
      this._coverObserver?.disconnect();
      this._gamesController?.abort();
      this._gamesController = null;
      this._abortController?.abort();
      this._abortController = null;
    },

    // 原生懒加载可能长期推迟屏外请求，仅让视口中的待加载封面播放骨架动画。
    observeCovers() {
      if (!window.IntersectionObserver) return;
      const signal = this._abortController.signal;
      this.$nextTick(() => {
        if (signal.aborted) return;
        this._coverObserver ??= new IntersectionObserver((entries, observer) => {
          for (const { target, isIntersecting } of entries) {
            if (target.complete) observer.unobserve(target);
            target.toggleAttribute('data-in-view', isIntersecting && !target.complete);
          }
        });
        this._coverObserver.disconnect();
        this.$root.querySelectorAll('.steam-game-img[src]:not(.loaded)').forEach(img => this._coverObserver.observe(img));
      });
    },

    async loadProfile() {
      const signal = this._abortController?.signal;
      const seq = ((this._reqSeq ??= {}).profile = (this._reqSeq.profile || 0) + 1);
      this.loading.profile = true;
      this.error = null;
      this.errors.profile = null;
      try {
        const background = document.querySelector('#swup-page-extras [data-steam-background]');
        const cached = background && steamCache.get('profile');
        const data = cached ?? await fetchAPI('/profile', true, signal);
        if (signal?.aborted || this._reqSeq.profile !== seq) return;
        this.profile = data;
        if (background) {
          const updateGame = (profile) => {
            if (signal?.aborted || this._reqSeq.profile !== seq || !background.isConnected) return;
            const game = profile?.summary?.gameId || profile?.summary?.gameid;
            background.dispatchEvent(new CustomEvent('sky-steam-game', { detail: profile?.playing && game || null }));
          };
          // 首次加载共用资料请求。命中资料缓存时仍按原约定单独读取正在玩的游戏。
          if (cached) fetchSteamOptional('/profile', signal).then(updateGame);
          else updateGame(data);
        }
      } catch (e) {
        if (signal?.aborted || this._reqSeq.profile !== seq) return;
        skyDebug.error('steam', 'profile 加载失败', e);
        this.error = 'Steam 资料加载失败';
        this.errors.profile = this.error;
      } finally {
        if (!signal?.aborted && this._reqSeq.profile === seq) this.loading.profile = false;
      }
    },

    async loadStats() {
      const signal = this._abortController?.signal;
      const seq = ((this._reqSeq ??= {}).stats = (this._reqSeq.stats || 0) + 1);
      this.loading.stats = true;
      this.errors.stats = null;
      try {
        const data = await fetchAPI('/stats', true, signal);
        if (signal?.aborted || this._reqSeq.stats !== seq) return;
        this.stats = data;
      } catch (e) {
        if (signal?.aborted || this._reqSeq.stats !== seq) return;
        skyDebug.error('steam', 'stats 加载失败', e);
        this.errors.stats = '统计数据加载失败';
      } finally {
        if (!signal?.aborted && this._reqSeq.stats === seq) this.loading.stats = false;
      }
    },

    async loadBadges() {
      const signal = this._abortController?.signal;
      const seq = ((this._reqSeq ??= {}).badges = (this._reqSeq.badges || 0) + 1);
      this.loading.badges = true;
      this.errors.badges = null;
      try {
        const data = await fetchAPI('/badges', true, signal);
        if (signal?.aborted || this._reqSeq.badges !== seq) return;
        this.badges = data;
      } catch (e) {
        if (signal?.aborted || this._reqSeq.badges !== seq) return;
        skyDebug.error('steam', 'badges 加载失败', e);
        this.errors.badges = '徽章数据加载失败';
      } finally {
        if (!signal?.aborted && this._reqSeq.badges === seq) this.loading.badges = false;
      }
    },

    async loadRecent() {
      const signal = this._abortController?.signal;
      const seq = ((this._reqSeq ??= {}).recent = (this._reqSeq.recent || 0) + 1);
      this.loading.recent = true;
      this.errors.recent = null;
      try {
        const limit = this.config.recentGamesLimit || 10;
        const data = await fetchAPI(`/recent?limit=${limit}`, true, signal);
        if (signal?.aborted || this._reqSeq.recent !== seq) return;
        this.recentGames = Array.isArray(data) ? data : [];
        this.observeCovers();
      } catch (e) {
        if (signal?.aborted || this._reqSeq.recent !== seq) return;
        skyDebug.error('steam', 'recent 加载失败', e);
        this.errors.recent = '最近游玩加载失败';
      } finally {
        if (!signal?.aborted && this._reqSeq.recent === seq) this.loading.recent = false;
      }
    },

    async loadGames(page = 1, trigger) {
      if (!this._abortController || this._abortController.signal.aborted) return;
      this.gamesRequestedPage = page;
      this._gamesController?.abort();
      const controller = new AbortController();
      this._gamesController = controller;
      const { signal } = controller;
      const isCurrent = () => !signal.aborted && this._gamesController === controller;
      this.loading.games = true;
      try {
        const size = this.config.gamesPageSize || 20;
        const data = await fetchAPI(`/games?page=${page}&size=${size}`, false, signal);
        if (!isCurrent()) return;
        this.errors.games = null;
        this.games = data || { items: [], page: 1, totalPages: 1 };
        this.observeCovers();
      } catch (e) {
        if (!isCurrent()) return;
        skyDebug.error('steam', 'games 加载失败', e);
        this.errors.games = '游戏库加载失败';
      } finally {
        if (isCurrent()) {
          this.loading.games = false;
          if (trigger) restoreGameFocus(trigger, isCurrent);
        }
      }
    },

    // 计算成就百分比
    getAchievementPercent(text) {
      if (!text) return 0;
      const match = text.match(/(\d+)\s*\/\s*(\d+)/);
      if (match) {
        const [, achieved, total] = match;
        return total > 0 ? (achieved / total) * 100 : 0;
      }
      return 0;
    }
  }));
}
  page.useAlpine(_registerAlpineComponents);
})();

// load/error 不冒泡。捕获阶段统一处理首屏和分页插入的图片，无需逐个扫描新增节点。
page.onMount(({ content, signal }) => {
  const root = content.querySelector('.steam-page');
  if (!root) return;
  const selector = '.steam-game-img, .steam-badge-img, .steam-avatar-img';
  const fallback = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 215"><rect fill="#1b2838" width="460" height="215"/><text x="50%" y="50%" fill="#66c0f4" font-size="24" text-anchor="middle" dy=".3em">🎮</text></svg>'
  );
  function settle(img) {
    const src = img.getAttribute('src');
    if (!src || !img.complete) return;
    img.removeAttribute('data-in-view');
    img.classList.add('loaded');
    if (!img.naturalWidth && src !== fallback) img.src = fallback;
  }
  function onImage(event) {
    if (event.target instanceof HTMLImageElement && event.target.matches(selector)) settle(event.target);
  }
  root.addEventListener('load', onImage, { capture: true, signal });
  root.addEventListener('error', onImage, { capture: true, signal });
  root.querySelectorAll(selector).forEach(settle);
});

/**
 * 热力图初始化
 */
async function initHeatmap(signal) {
  const gridEl = document.getElementById('steam-heatmap-grid');
  const loadingEl = document.getElementById('steam-heatmap-loading');
  const emptyEl = document.getElementById('steam-heatmap-empty');
  const errorEl = document.getElementById('steam-heatmap-error');
  const tooltipEl = document.getElementById('steam-heatmap-tooltip');

  if (!gridEl) return;

  try {
    const heatmapDays = Math.max(1, parseInt(gridEl.dataset.days, 10) || 365);
    const apiUrl = gridEl.dataset.apiUrl;

    if (!apiUrl) {
      if (loadingEl) loadingEl.style.display = 'none';
      if (emptyEl) emptyEl.style.display = 'flex';
      return;
    }

    // 请求与绘制共用同一组本地日期，避免跨午夜时日期错位。
    const today = new Date();
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - heatmapDays + 1);
    const data = await fetchHeatmapData(apiUrl, start, today, heatmapDays, signal);
    if (signal?.aborted) return;

    if (loadingEl) loadingEl.style.display = 'none';

    if (!data || !data.items || data.items.length === 0) {
      if (emptyEl) emptyEl.style.display = 'flex';
      return;
    }

    const dateMap = new Map();
    data.items.forEach(item => {
      if (!item?.spec?.date) return;
      const date = item.spec.date;
      const minutes = Number(item.spec.playtimeMinutes) || 0;
      dateMap.set(date, (dateMap.get(date) || 0) + minutes);
    });

    renderCustomHeatmap(gridEl, dateMap, start, today, tooltipEl, signal);

  } catch (error) {
    if (signal?.aborted) return;
    skyDebug.error('steam', '热力图加载失败', error);
    if (loadingEl) loadingEl.style.display = 'none';
    if (errorEl) errorEl.style.display = 'flex';
  }
}

async function fetchHeatmapData(baseUrl, startDate, endDate, days, signal) {
  const urls = expandSteamFallbackUrls(baseUrl);

  let lastError;
  for (const apiUrl of urls) {
    const url = new URL(apiUrl, window.location.origin);
    url.searchParams.set('startDate', localDateKey(startDate));
    url.searchParams.set('endDate', localDateKey(endDate));
    url.searchParams.set('size', days);

    try {
      const items = [];
      const seenRecords = new Set();
      let firstPage;
      // DailyPlaytimeRecord is one record per game/day, so days is not a
      // sufficient record limit. Follow ListResult pagination within this range.
      for (let page = 1; page <= 1000; page += 1) {
        if (signal?.aborted) throw signal.reason || new DOMException('Cancelled', 'AbortError');
        url.searchParams.set('page', String(page));
        const response = await fetchWithTimeout(url.toString(), { signal }, 12000);
        if (!response.ok) throw new Error(`Failed to fetch heatmap data: ${response.status}`);
        const data = await response.json();
        if (!Array.isArray(data.items) || (data.page != null && Number(data.page) !== page)) {
          throw new Error('Invalid heatmap pagination response');
        }
        firstPage ||= data;
        const previousCount = items.length;
        for (const item of data.items) {
          if (!item || typeof item !== 'object') continue;
          const key = item.metadata?.name
            || (item.spec ? `${item.spec.steamId ?? ''}:${item.spec.appId ?? ''}:${item.spec.date ?? ''}` : '');
          if (!key) continue;
          if (!seenRecords.has(key)) {
            seenRecords.add(key);
            items.push(item);
          }
        }
        const totalPages = Number(data.totalPages);
        const hasNext = data.hasNext === true || (Number.isInteger(totalPages) && page < totalPages);
        if (!hasNext) {
          const expectedTotal = Number(firstPage.total);
          if (Number.isSafeInteger(expectedTotal) && expectedTotal >= 0
            && (items.length !== expectedTotal || Number(data.total) !== expectedTotal)) {
            throw new Error('Incomplete heatmap pagination response');
          }
          return { ...firstPage, items };
        }
        if (items.length === previousCount) throw new Error('Heatmap pagination made no progress');
      }
      throw new Error('Heatmap pagination exceeded the page limit');
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw error;
      lastError = error;
    }
  }

  throw lastError || new Error('Failed to fetch heatmap data');
}

function renderCustomHeatmap(container, dateMap, startDate, endDate, tooltip, signal) {
  const cells = document.createDocumentFragment();
  const current = new Date(startDate);
  while (current <= endDate) {
    const dateStr = localDateKey(current);
    const minutes = dateMap.get(dateStr) || 0;
    const hours = (minutes / 60).toFixed(1);

    let level = 0;
    if (minutes > 0) level = 1;
    if (minutes > 120) level = 2;
    if (minutes > 240) level = 3;

    let bgColor;
    if (level === 0) bgColor = 'color-mix(in oklch, var(--color-base-content) 10%, transparent)';
    else if (level === 1) bgColor = 'color-mix(in oklch, var(--color-primary) 30%, transparent)';
    else if (level === 2) bgColor = 'color-mix(in oklch, var(--color-primary) 60%, transparent)';
    else bgColor = 'var(--color-primary)';

    const cell = document.createElement('div');
    cell.className = 'steam-heatmap-cell';
    cell.style.backgroundColor = bgColor;
    cell.dataset.date = dateStr;
    cell.dataset.hours = hours;
    cell.dataset.minutes = minutes;

    // 只对齐首日的星期，不为范围外的日期捏造零时长。
    if (!cells.firstChild) cell.style.gridRowStart = String(current.getDay() + 1);
    cells.append(cell);
    current.setDate(current.getDate() + 1);
  }
  container.replaceChildren(cells);

  bindGridTooltip(container, tooltip, {
    signal,
    selector: '.steam-heatmap-cell',
    render(cell) {
      const [, month, day] = cell.dataset.date.split('-');
      tooltip.firstElementChild.textContent = `${Number(month)}月${Number(day)}日`;
      tooltip.lastElementChild.textContent = `${cell.dataset.hours} 小时`;
    },
  });
}
