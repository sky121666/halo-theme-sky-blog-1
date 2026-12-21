/**
 * 关于页面 - Squareform 风格（简化版）
 * 原生 JS 实现核心动画
 */

import './about.css';
import { bindHeatmapTooltip } from '../../common/js/article-heatmap-tooltip.js';
import { skyDebug } from '../../common/js/debug.js';
import { createPage } from "../../common/js/page.js";

const page = createPage();
export const { mount, registerAlpine } = page;
import { annualWindow, fetchAnnualPublicPosts, localDateKey } from '../../common/js/article-heatmap-data.js';

// 导入公共文章内容脚本（CSS 已在 about.css 中导入）

(function(window, document) {
  'use strict';
  
  const SF = {};
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const animationFrames = new Set();

  SF.requestAnimationFrame = function(callback) {
    const frame = window.requestAnimationFrame(function(timestamp) {
      animationFrames.delete(frame);
      callback(timestamp);
    });
    animationFrames.add(frame);
    return frame;
  };

  SF.cancelAnimationFrames = function() {
    animationFrames.forEach(function(frame) {
      window.cancelAnimationFrame(frame);
    });
    animationFrames.clear();
  };
  
  // ============================= 滚动 Reveal =============================
  
  SF.initScrollReveal = function() {
    const revealElements = document.querySelectorAll('[data-reveal]');
    if (!revealElements.length) return;
    if (typeof IntersectionObserver !== 'function') {
      revealElements.forEach(el => el.classList.add('revealed'));
      return;
    }
    
    const revealObserver = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('revealed');
          revealObserver.unobserve(entry.target);
        }
      });
    }, {
      threshold: 0.1,
      rootMargin: '0px 0px -50px 0px'
    });

    revealElements.forEach(function(el) {
      revealObserver.observe(el);
    });

    return function() {
      revealObserver.disconnect();
    };
  };

  // ============================= 数字滚动 =============================
  
  SF.initStatCounter = function() {
    const statElements = document.querySelectorAll('[data-stat-value]');
    if (!statElements.length) return;
    const format = value => value >= 10000 ? value.toLocaleString('zh-CN') : String(value);
    if (typeof IntersectionObserver !== 'function') {
      for (const element of statElements) {
        const number = element.querySelector('.sf-stat-number');
        if (number) number.textContent = format(parseInt(element.dataset.target) || 0);
      }
      return;
    }
    
    const counters = new Map();
    const duration = 1800;
    let frame = null;

    // 可见数字共用一帧。离屏时保留起点，回来后按原时间线追上进度。
    function render(now) {
      let running = false;
      for (const [element, counter] of counters) {
        if (!counter.visible) continue;
        const elapsed = Math.max(0, now - counter.start);
        const progress = reducedMotion.matches ? 1 : Math.min(elapsed / duration, 1);
        const value = Math.floor(SF.easeOutQuart(progress) * counter.target);
        if (value !== counter.previous) {
          counter.number.textContent = format(value);
          counter.previous = value;
        }
        if (value === counter.target) {
          counterObserver.unobserve(element);
          counters.delete(element);
        } else {
          running = true;
        }
      }
      if (running && frame === null) {
        frame = SF.requestAnimationFrame(function(timestamp) {
          frame = null;
          render(timestamp);
        });
      }
    }

    const counterObserver = new IntersectionObserver(function(entries) {
      const now = performance.now();
      for (const { target: element, isIntersecting } of entries) {
        let counter = counters.get(element);
        if (!counter && isIntersecting) {
          const number = element.querySelector('.sf-stat-number');
          if (!number) continue;
          element.classList.add('counted');
          counter = { number, target: parseInt(element.dataset.target) || 0, start: now, previous: 0 };
          counters.set(element, counter);
        }
        if (counter) counter.visible = isIntersecting;
      }
      render(now);
    }, { threshold: 0.3, rootMargin: '0px 0px -20px 0px' });

    statElements.forEach(function(el) {
      counterObserver.observe(el);
    });

    return function() {
      counterObserver.disconnect();
      counters.clear();
    };
  };

  // easeOutQuart 缓动函数 - 更丝滑的动画曲线
  SF.easeOutQuart = function(t) {
    return 1 - Math.pow(1 - t, 4);
  };

  // ============================= 文章热力图 =============================
  
  SF.initArticleHeatmap = function() {
    const container = document.getElementById('article-heatmap-container');
    if (!container) return;

    const canvas = container.querySelector('.heatmap-canvas');
    const controller = new AbortController();
    const countEl = document.getElementById('article-count');
    const statusEl = document.getElementById('article-heatmap-status');
    const errorEl = document.getElementById('article-heatmap-error');
    const retry = errorEl?.querySelector('button');
    let requestController = null;
    let visibilityObserver = null;
    let destroyed = false;

    function renderPosts(posts) {
      if (countEl) countEl.textContent = posts.length;

    const postsByDate = {};
    posts.forEach(function(post) {
      const key = post.dateKey;
      if (!key) return;
      if (!postsByDate[key]) postsByDate[key] = [];
      postsByDate[key].push(post);
    });

    const cs = 11, cg = 3, wks = 53, dys = 7, lw = 25, mh = 15;
    const svgW = lw + wks * (cs + cg) + cg;
    const svgH = mh + dys * (cs + cg) + cg;
    const { start, end } = annualWindow();
    const gridStart = new Date(start);
    gridStart.setDate(gridStart.getDate() - gridStart.getDay());

    const mons = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const mLabels = [];
    let lastMon = -1;
    
    for (let wk = 0; wk < wks; wk++) {
      const dt = new Date(gridStart);
      dt.setDate(dt.getDate() + wk * 7);
      const mon = dt.getMonth();
      if (mon !== lastMon) {
        mLabels.push('<text x="' + (lw + wk * (cs + cg)) + '" y="10" class="heatmap-month-label">' + mons[mon] + '</text>');
        lastMon = mon;
      }
    }

    const wds = ['','Mon','','Wed','','Fri',''];
    const wLabels = [1,3,5].map(function(dy) {
      return '<text x="0" y="' + (mh + dy * (cs + cg) + cs * 0.75) + '" class="heatmap-label">' + wds[dy] + '</text>';
    });

    const cells = [];
    const maxCnt = Math.max.apply(null, Object.values(postsByDate).map(function(arr) { return arr.length; }).concat([1]));

    for (let idx = 0; idx < wks * dys; idx++) {
      const wk = Math.floor(idx / dys);
      const dy = idx % dys;
      const dt = new Date(gridStart);
      dt.setDate(dt.getDate() + wk * 7 + dy);
      if (dt < start || dt >= end) continue;

      const key = localDateKey(dt);
      const cnt = postsByDate[key] ? postsByDate[key].length : 0;
      const lvl = cnt === 0 ? 0 : Math.ceil((cnt / maxCnt) * 3);

      let clr;
      // 空白格子使用 base-content 20% 混合，确保暗色主题下可见
      if (lvl === 0) clr = 'color-mix(in oklch, var(--color-base-content) 15%, var(--color-base-100))';
      else if (lvl === 1) clr = 'color-mix(in oklch, var(--color-primary) 40%, var(--color-base-100))';
      else if (lvl === 2) clr = 'color-mix(in oklch, var(--color-primary) 70%, var(--color-base-100))';
      else clr = 'var(--color-primary)';

      cells.push('<rect x="' + (lw + wk * (cs + cg)) + '" y="' + (mh + dy * (cs + cg)) + '" width="' + cs + '" height="' + cs + '" rx="2" fill="' + clr + '" class="article-heatmap-cell heatmap-cell-animated" style="animation-delay:' + idx + 'ms" data-date="' + key + '" data-count="' + cnt + '"></rect>');
    }

    canvas.innerHTML = '<svg class="article-heatmap-svg" viewBox="0 0 ' + svgW + ' ' + svgH + '"><g>' + mLabels.join('') + '</g><g>' + wLabels.join('') + '</g><g>' + cells.join('') + '</g></svg>';

    bindHeatmapTooltip(canvas, document.getElementById('article-tooltip'), {
      signal: controller.signal,
      postsFor: (date) => postsByDate[date],
      formatDate: (year, month, day) => `${year}/${month}/${day}`,
      formatMore: (count) => `+${count} 更多...`,
    });
    }

    async function loadPosts() {
      const restoreFocus = retry === document.activeElement;
      requestController?.abort();
      const request = new AbortController();
      requestController = request;
      if (statusEl) {
        statusEl.textContent = '正在加载年度文章…';
        statusEl.hidden = false;
      }
      if (errorEl) errorEl.hidden = true;
      try {
        const posts = await fetchAnnualPublicPosts({ signal: request.signal });
        if (destroyed || request.signal.aborted) return;
        renderPosts(posts);
        if (statusEl) {
          statusEl.textContent = posts.length === 0 ? '暂无文章发布记录' : '';
          statusEl.hidden = posts.length > 0;
        }
      } catch {
        if (destroyed || request.signal.aborted) return;
        if (statusEl) statusEl.hidden = true;
        if (errorEl) errorEl.hidden = false;
      } finally {
        if (requestController === request) {
          requestController = null;
          if (restoreFocus && !destroyed && document.activeElement === document.body) {
            const target = errorEl.hidden ? container.closest('.sf-project-card')?.querySelector('.sf-card-title') : retry;
            target?.focus({ preventScroll: true });
          }
        }
      }
    }

    retry?.addEventListener('click', loadPosts, { signal: controller.signal });
    if (typeof IntersectionObserver !== 'function') {
      loadPosts();
    } else {
      visibilityObserver = new IntersectionObserver(function(entries) {
        if (!entries.some(function(entry) { return entry.isIntersecting; })) return;
        visibilityObserver?.disconnect();
        visibilityObserver = null;
        loadPosts();
      }, { rootMargin: '200px' });
      visibilityObserver.observe(container);
    }

    return function() {
      destroyed = true;
      visibilityObserver?.disconnect();
      requestController?.abort();
      controller.abort();
    };
  };

  // ============================= GitHub =============================
  
  // 辅助函数：从任意 CSS 颜色值提取 hex（支持 rgb, oklch 等）
  function colorToHex(colorStr, defaultHex) {
    if (!colorStr) return defaultHex;
    
    // 尝试匹配 rgb/rgba 格式
    const rgbMatch = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (rgbMatch) {
      return [rgbMatch[1], rgbMatch[2], rgbMatch[3]].map(function(v) { 
        return parseInt(v).toString(16).padStart(2, '0'); 
      }).join('');
    }
    
    // 使用 Canvas 转换任意 CSS 颜色（包括 oklch）
    try {
      var canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      var ctx = canvas.getContext('2d');
      if (!ctx) return defaultHex;
      ctx.fillStyle = colorStr;
      ctx.fillRect(0, 0, 1, 1);
      var data = ctx.getImageData(0, 0, 1, 1).data;
      return [data[0], data[1], data[2]].map(function(v) {
        return v.toString(16).padStart(2, '0');
      }).join('');
    } catch (e) {
      skyDebug.warn('about', 'GitHub colorToHex 转换失败', e);
      return defaultHex;
    }
  }

  function normalizeStatsHost(rawHost) {
    const raw = String(rawHost || '');
    for (let i = 0; i < raw.length; i += 1) {
      const code = raw.charCodeAt(i);
      if (code < 0x20 || code === 0x7f) return null;
    }
    const trimmed = raw.replace(/^ +| +$/g, '');
    if (!trimmed || trimmed.includes('\\')) return null;
    const isRootRelative = /^\/(?!\/)/.test(trimmed);
    const isAbsoluteHttp = /^https?:\/\//i.test(trimmed);
    if (!isRootRelative && !isAbsoluteHttp) return null;
    try {
      const parsed = isRootRelative ? new URL(trimmed, window.location.origin) : new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
      if (!parsed.hostname || parsed.username || parsed.password) return null;
      if (isRootRelative && parsed.origin !== window.location.origin) return null;
      if (parsed.search || parsed.hash) return null;
      if (parsed.pathname.startsWith('//')) return null;
      const cleanPath = parsed.pathname.replace(/\/+$/, '');
      return parsed.origin + cleanPath;
    } catch {
      return null;
    }
  }

  function cleanConfigString(raw) {
    const value = raw ? String(raw).trim() : '';
    return value && value !== 'null' && value !== 'undefined' ? value : '';
  }

  function readThemeHexColors() {
    const probe = document.getElementById('about-color-probe');
    let primaryHex = '1f2937';
    let textHex = '6b7280';
    if (probe) {
      const computed = getComputedStyle(probe);
      primaryHex = colorToHex(computed.backgroundColor, primaryHex);
      textHex = colorToHex(computed.color, textHex);
    }
    return { primaryHex, textHex };
  }

  function buildGitHubCardUrls(cfg, primaryHex, textHex) {
    const username = encodeURIComponent(String(cfg.username).trim());
    const localeValue = cleanConfigString(cfg.locale);
    const themeValue = cleanConfigString(cfg.theme);
    const hasCustomTheme = Boolean(themeValue);
    const localeParam = localeValue ? '&locale=' + encodeURIComponent(localeValue) : '';
    const host = normalizeStatsHost(cfg.statsHost);
    const heatmapUrl = 'https://ghchart.rshah.org/' + primaryHex + '/' + username;

    if (host === null) {
      return { heatmapUrl, statsUrl: '', langsUrl: '', hasCustomTheme };
    }

    const themeSuffix = hasCustomTheme
      ? '&theme=' + encodeURIComponent(themeValue)
      : '&theme=transparent&title_color=' + primaryHex + '&text_color=' + textHex + '&bg_color=00000000';
    const statsThemeSuffix = hasCustomTheme
      ? themeSuffix
      : '&theme=transparent&title_color=' + primaryHex + '&icon_color=' + primaryHex + '&text_color=' + textHex + '&bg_color=00000000';

    return {
      heatmapUrl,
      statsUrl: host + '/api?username=' + username + '&show_icons=true&hide_border=true' + localeParam + statsThemeSuffix,
      langsUrl: host + '/api/top-langs/?username=' + username + '&layout=compact&hide_border=true' + localeParam + themeSuffix,
      hasCustomTheme,
    };
  }
  
  function setGitHubImage(img, url) {
    if (!img || !url) return;
    // 同地址的图片保持原状，加载失败时允许下次切换重试。
    if (img.getAttribute('src') !== url || (img.complete && !img.naturalWidth)) {
      img.src = url;
    }
  }

  SF.initGitHub = function() {
    const cfg = document.querySelector("[data-about-github]")?.dataset;
    if (!cfg || !cfg.username) return;

    const container = document.getElementById('github-heatmap-container');
    const heatmap = container?.querySelector('.github-heatmap-img');
    const stats = document.getElementById('github-stats-img');
    const langs = document.getElementById('github-langs-img');
    if (heatmap) {
      const loading = container.querySelector('.sf-loading');
      heatmap.onload = function() {
        heatmap.style.display = 'block';
        if (loading) loading.style.display = 'none';
      };
      heatmap.onerror = function() {
        if (!loading) return;
        heatmap.style.display = 'none';
        loading.innerHTML = '<span style="opacity:0.6;">加载失败</span>';
        loading.style.display = '';
      };
    }

    function updateImages(initial = false) {
      const { primaryHex, textHex } = readThemeHexColors();
      const { heatmapUrl, statsUrl, langsUrl, hasCustomTheme } = buildGitHubCardUrls(cfg, primaryHex, textHex);
      setGitHubImage(heatmap, heatmapUrl);
      if (initial || !hasCustomTheme) {
        setGitHubImage(stats, statsUrl);
        setGitHubImage(langs, langsUrl);
      }
    }
    updateImages(true);

    // 一次主题切换会同时更新主题名和配色模式。
    let frame = null;
    const observer = new MutationObserver(function() {
      if (frame !== null) return;
      frame = SF.requestAnimationFrame(function() {
        frame = null;
        updateImages();
      });
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-color-scheme']
    });

    return function() {
      observer.disconnect();
    };
  };

  // ============================= 位置地图 =============================
  
  SF.initLocation = function() {
    const mapEl = document.getElementById('location-map');
    if (!mapEl) return;

    const latitude = (mapEl.getAttribute('data-lat') || '').trim();
    const longitude = (mapEl.getAttribute('data-lng') || '').trim();
    const lat = Number(latitude);
    const lng = Number(longitude);
    const name = mapEl.getAttribute('data-name') || '位置';
    const key = (mapEl.getAttribute('data-map-key') || '').trim();

    if (!latitude || !longitude || !Number.isFinite(lat) || !Number.isFinite(lng) ||
        Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      mapEl.setAttribute('data-map-state', 'failed');
      const message = document.createElement('div');
      message.className = 'sf-location-fallback';
      message.textContent = '地图暂不可用';
      mapEl.replaceChildren(message);
      return;
    }

    const destination = new URL('https://uri.amap.com/marker');
    destination.searchParams.set('position', lng + ',' + lat);
    destination.searchParams.set('name', name);
    destination.searchParams.set('coordinate', 'gaode');
    destination.searchParams.set('callnative', '1');

    const link = document.createElement('a');
    link.className = 'sf-location-map-link';
    link.href = destination.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', '在高德地图中查看' + name);
    mapEl.setAttribute('data-map-state', key ? 'loading' : 'unconfigured');

    const fallback = document.createElement('span');
    fallback.className = 'sf-location-fallback';
    const pin = document.createElement('span');
    pin.className = 'icon-[heroicons--map-pin] sf-location-fallback-icon';
    pin.setAttribute('aria-hidden', 'true');
    const status = document.createElement('span');
    status.className = 'sf-location-fallback-status';
    status.textContent = '地图加载中';
    fallback.append(pin);
    if (key) fallback.append(status);

    const action = document.createElement('span');
    action.className = 'sf-location-map-action';
    action.textContent = '在高德地图中查看';
    link.append(fallback, action);
    mapEl.replaceChildren(link);

    // 静态图需要站长自己的 Key；未配置时仅展示本地位置卡片。
    if (!key) return;

    const image = document.createElement('img');
    image.className = 'sf-location-map-preview';
    image.alt = name + '的位置地图';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.hidden = true;
    const controller = new AbortController();
    const showFailure = function() {
      mapEl.setAttribute('data-map-state', 'failed');
      image.hidden = true;
      fallback.hidden = false;
      status.textContent = '地图暂不可用';
    };
    image.addEventListener('load', function() {
      if (!image.naturalWidth) {
        showFailure();
        return;
      }
      image.hidden = false;
      fallback.hidden = true;
      mapEl.setAttribute('data-map-state', 'ready');
    }, { once: true, signal: controller.signal });
    image.addEventListener('error', showFailure, { once: true, signal: controller.signal });
    link.append(image);

    const width = Math.round(Math.min(800, Math.max(50, mapEl.offsetWidth || 800)));
    const preview = new URL('https://apis.map.qq.com/ws/staticmap/v2/');
    preview.searchParams.set('center', lat + ',' + lng);
    preview.searchParams.set('zoom', '13');
    preview.searchParams.set('size', width + '*320');
    preview.searchParams.set('markers', 'color:red|label:A|' + lat + ',' + lng);
    preview.searchParams.set('key', key);
    image.src = preview.href;

    return function() {
      controller.abort();
      image.removeAttribute('src');
    };
  };

  // ============================= 工具进度条 =============================
  
  SF.initToolkitProgress = function() {
    const progressBars = document.querySelectorAll('.sf-tool-progress');
    if (!progressBars.length || typeof IntersectionObserver !== 'function') return;
    const timers = new Set();
    
    const progressObserver = new IntersectionObserver(function(entries) {
      entries.forEach(function(entry) {
        if (entry.isIntersecting && !entry.target.classList.contains('animated')) {
          entry.target.classList.add('animated');
          const width = entry.target.style.width;
          entry.target.style.width = '0';
          const timer = window.setTimeout(function() {
            timers.delete(timer);
            entry.target.style.width = width;
          }, 100);
          timers.add(timer);
        }
      });
    }, { threshold: 0.5 });

    progressBars.forEach(function(bar) {
      progressObserver.observe(bar);
    });

    return function() {
      progressObserver.disconnect();
      timers.forEach(function(timer) {
        window.clearTimeout(timer);
      });
      timers.clear();
    };
  };

  // ============================= 平滑滚动 =============================
  
  SF.initSmoothScroll = function() {
    const anchors = document.querySelectorAll('a[href^="#"]');
    if (!anchors.length) return;
    const controller = new AbortController();

    anchors.forEach(function(anchor) {
      anchor.addEventListener('click', function(e) {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (this.hasAttribute('download') || (this.target && this.target.toLowerCase() !== '_self')) return;
        const targetId = this.getAttribute('href');
        if (!targetId || targetId === '#') return;
        let rawId = targetId.slice(1);
        try {
          rawId = decodeURIComponent(rawId);
        } catch {
          // 保留原始片段名以兼容未编码锚点。
        }
        const targetEl = rawId ? document.getElementById(rawId) : null;
        if (targetEl) {
          e.preventDefault();
          if (e.detail === 0) {
            const destination = targetEl.querySelector('.sf-section-title') || targetEl;
            if (destination.tabIndex < 0 && !destination.hasAttribute('tabindex')) destination.tabIndex = -1;
            destination.focus({ preventScroll: true });
          }
          targetEl.scrollIntoView({
            behavior: reducedMotion.matches ? 'instant' : 'smooth',
            block: 'start'
          });
        }
      }, { signal: controller.signal });
    });

    return function() {
      controller.abort();
    };
  };

  // ============================= 初始化 =============================
  
  page.onMount(function() {
    if (!document.querySelector('.about-squareform')) return;

    const cleanupTasks = [];
    [
      SF.initScrollReveal(),
      SF.initStatCounter(),
      SF.initArticleHeatmap(),
      SF.initGitHub(),
      SF.initToolkitProgress(),
      SF.initSmoothScroll(),
    ]
      .forEach(function(task) {
        if (typeof task === 'function') cleanupTasks.push(task);
      });
    const locationTimer = window.setTimeout(function() {
      const cleanup = SF.initLocation();
      if (typeof cleanup === 'function') cleanupTasks.push(cleanup);
    }, 500);

    return function() {
      window.clearTimeout(locationTimer);
      cleanupTasks.forEach(function(task) {
        task();
      });
      SF.cancelAnimationFrames();
    };
  });

})(window, document);
