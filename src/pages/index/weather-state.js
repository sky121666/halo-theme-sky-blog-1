// @ts-check
/**
 * 首页天气背景状态、缓存读取与物理 CSS 变量映射。
 */

import { readTtlCache } from "../../common/js/ttl-cache.js";

export const WEATHER_CACHE_KEY = "sky_weather_cache_v13";
export const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;

export const DEFAULT_PHYSICS_DATA = Object.freeze({
  temp: 20,
  humidity: 50,
  wind: "0 km/h",
});

/**
 * 规范化天气背景枚举名（兼容简写别名）。
 * @param {string} rawBg
 * @returns {string}
 */
export function normalizeWeatherBg(rawBg) {
  if (rawBg === "rain") return "rainy";
  if (rawBg === "snow") return "snowy";
  if (rawBg === "fog") return "foggy";
  return rawBg;
}

/**
 * 根据当前本地小时返回默认晴朗背景。
 * @param {Date} [now]
 * @returns {"night-clear" | "sunny"}
 */
export function defaultWeatherType(now = new Date()) {
  const hour = now.getHours();
  return hour >= 18 || hour < 6 ? "night-clear" : "sunny";
}

/**
 * 从 `sky_weather_cache_v13` 读取有效缓存天气记录。
 * @returns {{ weatherBg?: string, location?: string, weather?: Record<string, unknown> } | null}
 */
export function readCachedWeatherRecord() {
  return readTtlCache(WEATHER_CACHE_KEY, {
    maxAgeMs: WEATHER_CACHE_TTL_MS,
    valueKey: null,
  });
}

/**
 * 将真实气象数据解析为全局 CSS 变量并同步至 `state`。
 * @param {HTMLElement | null} container
 * @param {Record<string, unknown> | null | undefined} rawData
 * @param {{ type: string, temp: number, windForce: number, windForceX: number }} state
 */
export function applyPhysicsVariables(container, rawData, state) {
  if (!container || !rawData) return;
  const weatherEffect = /** @type {HTMLElement | null} */ (container.querySelector(".weather-effect"));
  if (!weatherEffect) return;

  // 1. 温度（控制寒冷生命力衰减系数 0.1 ~ 1.0）
  let temp = parseFloat(String(rawData.temp ?? ""));
  if (Number.isNaN(temp)) temp = 20;
  state.temp = temp;

  let lifeScale = 1.0;
  if (temp < 10) {
    lifeScale = Math.max(0.1, 1.0 - (10 - temp) * 0.1);
  }
  weatherEffect.style.setProperty("--life-scale", lifeScale.toFixed(2));

  // 2. 风速与风向 → X 轴漂移方向和力道
  let windSpeed = 0;
  if (typeof rawData.wind === "string") {
    const match = rawData.wind.match(/(\d+(\.\d+)?)/);
    if (match) windSpeed = parseFloat(match[1]);
  } else if (typeof rawData.wind_speed === "number" && Number.isFinite(rawData.wind_speed)) {
    windSpeed = rawData.wind_speed;
  }

  const windDir = parseFloat(String(rawData.wind_direction ?? "")) || 0;
  const windForce = Math.min(4.0, Math.max(0.1, windSpeed / 10));

  // 气象风向角：0~180 偏东风吹向西（X 负），180~360 偏西风吹向东（X 正）；无风默认向左慢飘。
  const vectorDirectionX = windSpeed === 0 ? -1 : windDir > 180 && windDir < 360 ? 1 : -1;
  const windForceX = windForce * vectorDirectionX;

  state.windForce = windForce;
  state.windForceX = windForceX;

  weatherEffect.style.setProperty("--wind-force", windForce.toFixed(2));
  weatherEffect.style.setProperty("--wind-force-x", windForceX.toFixed(2));
}
