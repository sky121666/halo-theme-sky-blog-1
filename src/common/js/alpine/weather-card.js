import { skyDebug } from "../debug.js";
import { fetchWithTimeout } from "../http.js";
import { readTtlCache, removeCacheKey, writeTtlCache } from "../ttl-cache.js";

export const WEATHER_CACHE_KEY = "sky_weather_cache_v13";
export const WEATHER_CACHE_DURATION = 30 * 60 * 1000;

const ICON_BASE = "https://basmilius.github.io/weather-icons/production/fill/all/";

const WIND_DIRS = [
  "北风",
  "东北偏北风",
  "东北风",
  "东北偏东风",
  "东风",
  "东南偏东风",
  "东南风",
  "东南偏南风",
  "南风",
  "西南偏南风",
  "西南风",
  "西南偏西风",
  "西风",
  "西北偏西风",
  "西北风",
  "西北偏北风",
];

const INLINE_WEATHER_ICONS = {
  "clear-day": `<svg viewBox="0 0 48 48" class="w-full h-full text-amber-400" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><circle cx="24" cy="24" r="8" fill="currentColor" stroke="none"></circle><path d="M24 6v5M24 37v5M6 24h5M37 24h5M11.3 11.3l3.6 3.6M33.1 33.1l3.6 3.6M36.7 11.3l-3.6 3.6M14.9 33.1l-3.6 3.6"></path></svg>`,
  "clear-night": `<svg viewBox="0 0 48 48" class="w-full h-full text-sky-200" fill="currentColor"><path d="M30.5 6.5c-7.3 1.8-12.7 8.3-12.7 16.1 0 9.2 7.5 16.7 16.7 16.7 2.4 0 4.6-.5 6.6-1.4-2.8 3.4-7 5.6-11.8 5.6-8.5 0-15.5-7-15.5-15.5 0-9.2 8.1-16.4 16.7-21.5Z"></path></svg>`,
  "partly-cloudy-day": `<svg viewBox="0 0 48 48" class="w-full h-full" fill="none"><circle cx="18" cy="18" r="7" class="text-amber-400" fill="currentColor"></circle><path d="M18 6v4M18 26v4M6 18h4M26 18h4M10.5 10.5l2.8 2.8M23 23l2.8 2.8" class="text-amber-400" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path><path d="M18 34h17a6 6 0 0 0 0-12 8.5 8.5 0 0 0-16.1-1.9A7 7 0 0 0 18 34Z" class="text-slate-400" fill="currentColor"></path></svg>`,
  "partly-cloudy-night": `<svg viewBox="0 0 48 48" class="w-full h-full" fill="none"><path d="M17.5 11.5c-4.4 1.1-7.7 5-7.7 9.6 0 5.5 4.5 10 10 10 1.4 0 2.7-.3 4-.9-1.7 2-4.2 3.4-7.1 3.4-5.1 0-9.2-4.1-9.2-9.2 0-5.4 4.8-9.8 10-12.9Z" class="text-sky-200" fill="currentColor"></path><path d="M18 36h17a6 6 0 0 0 0-12 8.5 8.5 0 0 0-16.1-1.9A7 7 0 0 0 18 36Z" class="text-slate-400" fill="currentColor"></path></svg>`,
  cloudy: `<svg viewBox="0 0 48 48" class="w-full h-full text-slate-400" fill="currentColor"><path d="M12 35h24a8 8 0 1 0-1.4-15.9A11 11 0 0 0 13.1 22 6.5 6.5 0 0 0 12 35Z"></path></svg>`,
  fog: `<svg viewBox="0 0 48 48" class="w-full h-full text-slate-400" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M10 18h28"></path><path d="M6 24h36"></path><path d="M10 30h28"></path><path d="M14 36h20"></path></svg>`,
  drizzle: `<svg viewBox="0 0 48 48" class="w-full h-full" fill="none"><path d="M12 26h24a8 8 0 1 0-1.4-15.9A11 11 0 0 0 13.1 13 6.5 6.5 0 0 0 12 26Z" class="text-slate-400" fill="currentColor"></path><path d="M18 31l-2 5M24 33l-2 5M30 31l-2 5" class="text-sky-400" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"></path></svg>`,
  rain: `<svg viewBox="0 0 48 48" class="w-full h-full" fill="none"><path d="M12 24h24a8 8 0 1 0-1.4-15.9A11 11 0 0 0 13.1 11 6.5 6.5 0 0 0 12 24Z" class="text-slate-400" fill="currentColor"></path><path d="M17 29l-3 8M24 29l-3 10M31 29l-3 8" class="text-sky-500" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"></path></svg>`,
  snow: `<svg viewBox="0 0 48 48" class="w-full h-full" fill="none"><path d="M12 24h24a8 8 0 1 0-1.4-15.9A11 11 0 0 0 13.1 11 6.5 6.5 0 0 0 12 24Z" class="text-slate-400" fill="currentColor"></path><path d="M18 30v8M14.5 34h7M15.8 31.8l4.4 4.4M20.2 31.8l-4.4 4.4M30 30v8M26.5 34h7M27.8 31.8l4.4 4.4M32.2 31.8l-4.4 4.4" class="text-sky-100" stroke="currentColor" stroke-width="2" stroke-linecap="round"></path></svg>`,
  thunderstorms: `<svg viewBox="0 0 48 48" class="w-full h-full" fill="none"><path d="M12 24h24a8 8 0 1 0-1.4-15.9A11 11 0 0 0 13.1 11 6.5 6.5 0 0 0 12 24Z" class="text-slate-500" fill="currentColor"></path><path d="m23 27-4 8h5l-2 7 7-10h-5l3-5Z" class="text-amber-400" fill="currentColor"></path></svg>`,
  "not-available": `<svg viewBox="0 0 48 48" class="w-full h-full text-slate-400" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="24" cy="24" r="10"></circle><path d="M24 18v7"></path><path d="M24 33h.01"></path></svg>`,
};

export function weatherNumber(value) {
  if (value == null || typeof value === "boolean" || (typeof value === "string" && !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * 风向角度（任意实数）→ 16 方位中文文字。
 */
export function degToDir(deg) {
  const num = Number(deg);
  if (deg == null || !Number.isFinite(num)) return "";
  return WIND_DIRS[((Math.round(num / 22.5) % 16) + 16) % 16];
}

let legacyCachesCleared = false;

function clearLegacyWeatherCaches() {
  if (legacyCachesCleared) return;
  legacyCachesCleared = true;
  for (let i = 1; i <= 12; i++) {
    removeCacheKey(i === 1 ? "sky_weather_cache" : `sky_weather_cache_v${i}`);
  }
}

/**
 * 欢迎天气卡片（多源支持）
 * 模板使用：templates/modules/widgets/welcome-card.html
 */
export function welcomeWeatherCard() {
  const lifecycle = new AbortController();
  let idleId = null;
  let startTimer = null;
  let cacheTimer = null;
  let observer;
  let scheduled = false;

  return {
    loading: true,
    weather: null,
    location: "",
    errorMsg: "",
    greeting: "",
    currentDate: "",
    weatherIcon: "",
    weatherIconSvg: "",
    weatherBg: "",
    config: {},
    _lastDispatchedBg: null,

    init() {
      // 天气源已固化为自有后端的无感 Open-Meteo，不再需要复杂的来源和 Key 管理
      this.config = {
        enabled: this.$el.dataset.weatherProvider !== "none",
      };
      if (!this.config.enabled) return;

      this.updateGreeting();
      this.updateDate();
      const card = this.$el;
      const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
      const icons = [...card.querySelectorAll("svg")].filter((svg) => svg.querySelector('[repeatCount="indefinite"]'));
      let visible = true;
      const syncMotion = () => {
        const paused = !visible || document.hidden || motion.matches;
        card.toggleAttribute("data-sky-loops-paused", paused);
        for (const svg of icons) {
          if (paused) {
            svg.pauseAnimations?.();
            // 定位图钉前 0.6 秒才绘制完成，静态模式保留完整图形。
            if (motion.matches) svg.setCurrentTime?.(1);
          } else {
            svg.unpauseAnimations?.();
          }
        }
      };
      const { signal } = lifecycle;
      motion.addEventListener("change", syncMotion, { signal });
      document.addEventListener("visibilitychange", syncMotion, { signal });
      if (motion.matches || document.hidden) syncMotion();

      // 首页自动天气背景也消费卡片数据，即使窄屏折叠了侧栏。
      const background = document.getElementById("weather-effect-root");
      if (background && background.dataset.weatherSource !== "manual") this.scheduleWeather();
      if (typeof IntersectionObserver !== "function") {
        this.scheduleWeather();
        return;
      }
      observer = new IntersectionObserver((entries) => {
        if (signal.aborted) return;
        const entry = entries[entries.length - 1];
        visible = entry.isIntersecting;
        syncMotion();
        // 保留桌面侧栏原来的空闲预载，避免滚入时才撑开卡片。
        if (entry.boundingClientRect.width > 0) this.scheduleWeather();
      });
      observer.observe(card);
    },

    scheduleWeather() {
      if (scheduled || lifecycle.signal.aborted) return;
      scheduled = true;
      if ("requestIdleCallback" in window) {
        idleId = requestIdleCallback(
          () => {
            idleId = null;
            this.loadWeather();
          },
          { timeout: 2000 },
        );
      } else {
        startTimer = setTimeout(() => {
          startTimer = null;
          this.loadWeather();
        }, 100);
      }
    },

    destroy() {
      lifecycle.abort();
      observer?.disconnect();
      if (idleId !== null) cancelIdleCallback(idleId);
      clearTimeout(startTimer);
      clearTimeout(cacheTimer);
      idleId = startTimer = cacheTimer = null;
    },

    updateGreeting() {
      const hour = new Date().getHours();
      if (hour >= 5 && hour < 9) this.greeting = "早上好 ☀️";
      else if (hour >= 9 && hour < 12) this.greeting = "上午好 🌤️";
      else if (hour >= 12 && hour < 14) this.greeting = "中午好 🌞";
      else if (hour >= 14 && hour < 18) this.greeting = "下午好 ⛅";
      else if (hour >= 18 && hour < 22) this.greeting = "晚上好 🌙";
      else this.greeting = "夜深了 🌟";
    },

    updateDate() {
      const now = new Date();
      const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
      this.currentDate = `${now.getMonth() + 1}月${now.getDate()}日 ${weekdays[now.getDay()]}`;
    },

    formatWeatherMetric(value) {
      const number = weatherNumber(value);
      return number === null ? "--" : String(Math.round(number));
    },

    showWeatherUnavailable() {
      this.errorMsg = "天气暂不可用";
      if (this.weather) this.weather.description = this.errorMsg;
    },

    getDefaultWeather() {
      return {
        location: "--",
        weather: { temp: "--", description: "加载中...", humidity: "--", wind: "--", feels_like: "--" },
        weatherIcon: `${ICON_BASE}clear-day.svg`,
        weatherBg: "sunny",
      };
    },

    async loadWeather() {
      if (lifecycle.signal.aborted) return;
      clearLegacyWeatherCaches();
      const cached = this.getCache();
      if (cached) {
        if (window.SYS_WEATHER_DEBUG) skyDebug.log("weather", "命中缓存");
        this.applyWeatherData(cached);
        this.loading = false;
        // 缓存命中也需要通知 index.js 的背景引擎同步天气状态
        if (cached.weatherBg) {
          cacheTimer = setTimeout(() => {
            cacheTimer = null;
            if (lifecycle.signal.aborted) return;
            window.dispatchEvent(
              new CustomEvent("sky-weather-updated", {
                detail: {
                  weatherBg: cached.weatherBg,
                  location: cached.location,
                  rawData: cached.weather,
                },
              }),
            );
          }, 200);
        }
        return;
      }
      if (window.SYS_WEATHER_DEBUG) skyDebug.log("weather", "无缓存，显示默认数据并后台获取真实天气");
      this.applyWeatherData(this.getDefaultWeather());
      this.loading = false;

      try {
        const loc = await this.getLocationByPconline();
        if (lifecycle.signal.aborted) return;
        if (window.SYS_WEATHER_DEBUG) skyDebug.log("weather", "定位结果", { source: loc.source });
        if (!loc.city || loc.city === "未知") {
          skyDebug.warn("weather", "定位失败");
          this.showWeatherUnavailable();
          return;
        }
        await this.getWeatherByWttrProxy(loc);
      } catch (error) {
        if (lifecycle.signal.aborted) return;
        skyDebug.warn("weather", "天气获取失败", error);
        this.showWeatherUnavailable();
      }
    },

    async getLocationByPconline() {
      const fallbackRegion = this.$el.dataset.fallbackRegion || "北京";

      try {
        const res = await fetchWithTimeout("https://pconline.xoku.cn/", { signal: lifecycle.signal }, 6000);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const rawCity = data.city || data.addr || "";
        const city = rawCity.replace("市", "").trim() || "未知";
        const bad = city.includes("美国") || city.includes("CloudFlare") || city.includes("节点") || city === "未知";

        if (city && !bad) {
          return { city, adcode: "", source: "pconline" };
        }

        if (window.SYS_WEATHER_DEBUG) skyDebug.warn("weather", "IP 定位返回异常城市，已降级启用默认地区");
        return { city: fallbackRegion, adcode: "", source: "fallback_region" };
      } catch (error) {
        if (lifecycle.signal.aborted) throw error;
        if (window.SYS_WEATHER_DEBUG) skyDebug.warn("weather", "pconline 请求失败或被拦截，已降级启用默认地区", error);
        return { city: fallbackRegion, adcode: "", source: "fallback_region" };
      }
    },

    async getWeatherByWttrProxy(loc) {
      if (window.SYS_WEATHER_DEBUG) skyDebug.log("weather", "Open-Meteo CF 反代请求");
      try {
        const url = `https://pconline.xoku.cn/weather?city=${encodeURIComponent(loc.city)}`;
        const res = await fetchWithTimeout(url, { signal: lifecycle.signal }, 8000);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (lifecycle.signal.aborted) return;

        if (data.error) throw new Error(data.error);
        if (weatherNumber(data.temp) === null) throw new Error("返回数据格式异常");

        const iconInfo = this.getWeatherMapFromWmoCode(data.weather_code);
        const wd = {
          location: data.location || loc.city,
          weather: {
            temp: data.temp,
            feels_like: data.feels_like,
            humidity: data.humidity,
            wind_direction: data.wind_direction,
            description: data.description,
            wind:
              weatherNumber(data.wind_speed) === null
                ? "--"
                : `${degToDir(data.wind_direction)} ${data.wind_speed}km/h`.trim(),
          },
          weatherIcon: iconInfo.icon,
          weatherBg: iconInfo.bg,
        };
        if (window.SYS_WEATHER_DEBUG) {
          skyDebug.log("weather", "天气请求成功", {
            description: wd.weather.description,
            temperature: wd.weather.temp,
          });
        }
        await this.loadSvgIcon(wd.weatherIcon);
        if (lifecycle.signal.aborted) return;
        wd.weatherIconSvg = this.weatherIconSvg;
        this.applyWeatherData(wd);
        this.setCache(wd);
      } catch (error) {
        if (lifecycle.signal.aborted) return;
        skyDebug.warn("weather", "天气查询失败", error);
        throw error;
      }
    },

    degToDir,

    _isNight() {
      const h = new Date().getHours();
      return h >= 18 || h < 6;
    },

    getWeatherMapFromWmoCode(code) {
      const n = this._isNight();
      let icon;
      let bg = n ? "night-cloudy" : "cloudy";

      if (code === 0) {
        icon = n ? "clear-night" : "clear-day";
        bg = n ? "night-clear" : "sunny";
      } else if (code === 1 || code === 2) {
        icon = n ? "partly-cloudy-night" : "partly-cloudy-day";
        bg = n ? "night-cloudy" : "cloudy";
      } else if (code === 3) {
        icon = "cloudy";
        bg = n ? "night-cloudy" : "cloudy";
      } else if (code === 45 || code === 48) {
        icon = "fog";
        bg = "foggy";
      } else if (code >= 51 && code <= 57) {
        icon = "drizzle";
        bg = "rainy";
      } else if (code >= 61 && code <= 67) {
        icon = "rain";
        bg = "rainy";
      } else if (code >= 71 && code <= 77) {
        icon = "snow";
        bg = "snowy";
      } else if (code >= 80 && code <= 82) {
        icon = "rain";
        bg = code === 82 ? "stormy" : "rainy";
      } else if (code >= 85 && code <= 86) {
        icon = "snow";
        bg = "snowy";
      } else if (code >= 95 && code <= 99) {
        icon = "thunderstorms";
        bg = "stormy";
      } else {
        icon = n ? "partly-cloudy-night" : "partly-cloudy-day";
      }
      return { icon: `${ICON_BASE}${icon}.svg`, bg };
    },

    getCache() {
      const d = readTtlCache(WEATHER_CACHE_KEY, { maxAgeMs: WEATHER_CACHE_DURATION, valueKey: null });
      if (!d) return null;
      if (weatherNumber(d?.weather?.temp) === null) {
        removeCacheKey(WEATHER_CACHE_KEY);
        return null;
      }
      return d;
    },

    setCache(data) {
      if (lifecycle.signal.aborted) return;
      writeTtlCache(WEATHER_CACHE_KEY, data, WEATHER_CACHE_DURATION, { timestamp: true, spread: true });
      if (data.weatherBg) {
        this._lastDispatchedBg = data.weatherBg;
        window.dispatchEvent(
          new CustomEvent("sky-weather-updated", {
            detail: {
              weatherBg: data.weatherBg,
              location: data.location,
              rawData: data.weather,
            },
          }),
        );
      }
    },

    applyWeatherData(d) {
      if (lifecycle.signal.aborted) return;
      this.location = d.location;
      this.weather = d.weather;
      this.weatherIcon = d.weatherIcon;
      // 始终从内置白名单 SVG 重建，不直接信任 localStorage 缓存中的 HTML 字符串。
      this.weatherIconSvg = typeof d.weatherIcon === "string" ? this.getInlineWeatherIcon(d.weatherIcon) : "";
      this.weatherBg = d.weatherBg || "sunny";
    },

    getInlineWeatherIcon(url) {
      const iconName = (url?.split("/").pop() || "").replace(".svg", "");
      return Object.hasOwn(INLINE_WEATHER_ICONS, iconName)
        ? INLINE_WEATHER_ICONS[iconName]
        : INLINE_WEATHER_ICONS["not-available"];
    },

    async loadSvgIcon(url) {
      this.weatherIconSvg = this.getInlineWeatherIcon(url);
    },
  };
}
