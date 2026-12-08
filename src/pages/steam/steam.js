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
import { skyDebug } from '../../common/js/debug.js';
import { fetchWithTimeout } from '../../common/js/http.js';
import { createPage } from "../../common/js/page.js";

const page = createPage();
export const { mount, registerAlpine } = page;

// 缓存配置（与侧边栏 steamCard 共用 sky_steam_cache 前缀，避免重复拉取 /profile、/stats、/badges）
const CACHE_KEY = 'sky_steam_cache';
const CACHE_TTL = 3 * 60 * 1000; // 3分钟
const API_BASES = [
  '/apis/api.steam.timxs.com/v1alpha1',
  '/apis/api.steam.halo.run/v1alpha1'
];

/**
 * 缓存管理
 */
const cache = {
  get(key) {
    const storageKey = `${CACHE_KEY}_${key}`;
    try {
      const data = localStorage.getItem(storageKey);
      if (!data) return null;
      const parsed = JSON.parse(data);
      if (!parsed || typeof parsed !== 'object' || !Number.isFinite(parsed.expiry) || Date.now() > parsed.expiry) {
        localStorage.removeItem(storageKey);
        return null;
      }
      return parsed.value;
    } catch {
      try {
        localStorage.removeItem(storageKey);
      } catch {
        // 忽略隐私模式等存储异常
      }
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`${CACHE_KEY}_${key}`, JSON.stringify({
        value,
        expiry: Date.now() + CACHE_TTL
      }));
    } catch {
      // 忽略缓存写入失败
    }
  }
};

/**
 * API 请求封装
 */
async function fetchAPI(endpoint, useCache = true, signal) {
  const cacheKey = endpoint.replace(/^\/+/, '').replace(/[^a-z0-9]/gi, '_');

  if (useCache) {
    const cached = cache.get(cacheKey);
    if (cached) return cached;
  }

  const data = await fetchSteamEndpoint(endpoint, signal);
  if (useCache) cache.set(cacheKey, data);
  return data;
}

async function fetchSteamEndpoint(endpoint, signal) {
  let lastError;

  for (const base of API_BASES) {
    if (signal?.aborted) throw signal.reason;
    try {
      const response = await fetchWithTimeout(`${base}${endpoint}`, { signal }, 12000);
      if (response.ok) return await response.json();
      lastError = new Error(`API error: ${response.status}`);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error('Steam API unavailable');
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
      this._gamesController?.abort();
      this._gamesController = null;
      this._abortController?.abort();
      this._abortController = null;
    },

    async loadProfile() {
      const signal = this._abortController?.signal;
      const seq = ((this._reqSeq ??= {}).profile = (this._reqSeq.profile || 0) + 1);
      this.loading.profile = true;
      this.error = null;
      this.errors.profile = null;
      try {
        const data = await fetchAPI('/profile', true, signal);
        if (signal?.aborted || this._reqSeq.profile !== seq) return;
        this.profile = data;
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
      } catch (e) {
        if (signal?.aborted || this._reqSeq.recent !== seq) return;
        skyDebug.error('steam', 'recent 加载失败', e);
        this.errors.recent = '最近游玩加载失败';
      } finally {
        if (!signal?.aborted && this._reqSeq.recent === seq) this.loading.recent = false;
      }
    },

    async loadGames(page = 1) {
      if (!this._abortController || this._abortController.signal.aborted) return;
      this.gamesRequestedPage = page;
      this._gamesController?.abort();
      const controller = new AbortController();
      this._gamesController = controller;
      const { signal } = controller;
      const isCurrent = () => !signal.aborted && this._gamesController === controller;
      this.loading.games = true;
      this.errors.games = null;
      try {
        const size = this.config.gamesPageSize || 20;
        const data = await fetchAPI(`/games?page=${page}&size=${size}`, false, signal);
        if (!isCurrent()) return;
        this.games = data || { items: [], page: 1, totalPages: 1 };
      } catch (e) {
        if (!isCurrent()) return;
        skyDebug.error('steam', 'games 加载失败', e);
        this.errors.games = '游戏库加载失败';
      } finally {
        if (isCurrent()) this.loading.games = false;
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

// 页面加载完成后初始化。页面模块会被缓存，必须通过 页面生命周期重新 mount。
page.onMount(() => {
  const root = document.querySelector('.steam-page');
  if (!root) return;

  const cleanupImageObserver = observeImageLoad(root);
  return () => {
    cleanupImageObserver();
  };
});


/**
 * 图片懒加载优化
 */
function observeImageLoad(root) {
  const controller = new AbortController();
  const { signal } = controller;
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      mutation.addedNodes.forEach((node) => {
        if (node.nodeType === 1) {
          const images = node.querySelectorAll?.('.steam-game-img, .steam-badge-img, .steam-avatar-img') || [];
          images.forEach((image) => setupImageHandlers(image, signal));
          if (node.matches?.('.steam-game-img, .steam-badge-img, .steam-avatar-img')) {
            setupImageHandlers(node, signal);
          }
        }
      });
    });
  });

  observer.observe(root, { childList: true, subtree: true });
  root.querySelectorAll('.steam-game-img, .steam-badge-img, .steam-avatar-img')
    .forEach((image) => setupImageHandlers(image, signal));

  return () => {
    observer.disconnect();
    controller.abort();
  };
}

function setupImageHandlers(img, signal) {
  if (img.dataset.handled) return;
  img.dataset.handled = 'true';

  if (img.complete && img.naturalHeight !== 0) {
    img.classList.add('loaded');
  } else {
    img.addEventListener('load', function () {
      this.classList.add('loaded');
    }, { once: true, signal });
    const onError = function () {
      if (!this.src || this.src === window.location.href || this.src.endsWith('/steam')) {
        return;
      }
      this.removeEventListener('error', onError);
      this.classList.add('loaded');
      this.src = 'data:image/svg+xml,%3Csvg viewBox="0 0 460 215"%3E%3Crect fill="%231b2838" width="460" height="215"/%3E%3Ctext x="50%25" y="50%25" fill="%2366c0f4" font-size="24" text-anchor="middle" dy=".3em"%3E🎮%3C/text%3E%3C/svg%3E';
    };
    img.addEventListener('error', onError, { signal });
  }
}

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
    const heatmapDays = parseInt(gridEl.dataset.days || '365', 10);
    const apiUrl = gridEl.dataset.apiUrl;

    if (!apiUrl) {
      if (loadingEl) loadingEl.style.display = 'none';
      if (emptyEl) emptyEl.style.display = 'flex';
      return;
    }

    const data = await fetchHeatmapData(apiUrl, heatmapDays, signal);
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

    renderCustomHeatmap(gridEl, dateMap, heatmapDays, tooltipEl);

  } catch (error) {
    if (signal?.aborted) return;
    skyDebug.error('steam', '热力图加载失败', error);
    if (loadingEl) loadingEl.style.display = 'none';
    if (errorEl) errorEl.style.display = 'flex';
  }
}

async function fetchHeatmapData(baseUrl, days, signal) {
  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const formatDate = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const urls = [baseUrl];
  if (baseUrl.includes('/apis/api.steam.halo.run/')) {
    urls.push(baseUrl.replace('/apis/api.steam.halo.run/', '/apis/api.steam.timxs.com/'));
  }

  let lastError;
  for (const apiUrl of urls) {
    const url = new URL(apiUrl, window.location.origin);
    url.searchParams.set('startDate', formatDate(startDate));
    url.searchParams.set('endDate', formatDate(endDate));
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

function renderCustomHeatmap(container, dateMap, days, tooltip) {
  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  container.innerHTML = '';

  let current = new Date(startDate);
  const dayOfWeek = current.getDay();
  current.setDate(current.getDate() - dayOfWeek);

  const formatLocalDate = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  while (current <= endDate) {
    const dateStr = formatLocalDate(current);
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

    cell.addEventListener('mouseenter', (e) => {
      if (!tooltip) return;
      // This is a calendar date, not a UTC instant to convert to the viewer's timezone.
      const [, month, day] = dateStr.split('-');
      const formattedDate = `${Number(month)}月${Number(day)}日`;

      tooltip.innerHTML = `
        <div style="font-weight:600;margin-bottom:4px;">${formattedDate}</div>
        <div style="opacity:0.9;">${hours} 小时</div>
      `;

      const containerRect = container.closest('.steam-layout')?.getBoundingClientRect() || { left: 0, top: 0 };
      tooltip.style.display = 'block';
      tooltip.style.left = (e.clientX - containerRect.left + 10) + 'px';
      tooltip.style.top = (e.clientY - containerRect.top - 50) + 'px';
    });

    cell.addEventListener('mouseleave', () => {
      if (tooltip) tooltip.style.display = 'none';
    });

    container.appendChild(cell);
    current.setDate(current.getDate() + 1);
  }
}
