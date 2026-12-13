// @ts-check
/**
 * Steam 插件共享 REST API 与缓存适配层。
 * 供 `/steam` 独立页与侧边栏 `steamCard` 小部件复用，共用 `sky_steam_cache` 3 分钟缓存前缀。
 */

import { fetchWithTimeout } from "./http.js";
import { createPrefixedTtlCache } from "./ttl-cache.js";

export const STEAM_CACHE_PREFIX = "sky_steam_cache";
export const STEAM_CACHE_TTL_MS = 3 * 60 * 1000;
export const STEAM_TIMEOUT_MS = 12_000;
export const STEAM_API_BASES = [
  "/apis/api.steam.timxs.com/v1alpha1",
  "/apis/api.steam.halo.run/v1alpha1",
];

const HALO_NS = "/apis/api.steam.halo.run/";
const TIMXS_NS = "/apis/api.steam.timxs.com/";

export const steamCache = createPrefixedTtlCache(STEAM_CACHE_PREFIX, STEAM_CACHE_TTL_MS);

/**
 * 将 Steam 接口路径规范化为缓存子键。
 * @param {string} endpoint
 * @returns {string}
 */
export function steamCacheKey(endpoint) {
  return endpoint.replace(/^\/+/, "").replace(/[^a-z0-9]/gi, "_");
}

/**
 * 对称生成 `halo.run` ↔ `timxs.com` 命名空间回退 URL 列表。
 * @param {string} baseUrl
 * @returns {string[]}
 */
export function expandSteamFallbackUrls(baseUrl) {
  const urls = [baseUrl];
  if (baseUrl.includes(HALO_NS)) {
    urls.push(baseUrl.replace(HALO_NS, TIMXS_NS));
  } else if (baseUrl.includes(TIMXS_NS)) {
    urls.push(baseUrl.replace(TIMXS_NS, HALO_NS));
  }
  return urls;
}

/**
 * 构造 Steam 游戏头图 CDN 地址（对 appId 做 URI 编码）。
 * @param {string | number | null | undefined} gameId
 * @returns {string | null}
 */
export function steamGameHeaderUrl(gameId) {
  if (gameId == null) return null;
  const normalized = String(gameId).trim();
  if (!normalized) return null;
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${encodeURIComponent(normalized)}/header.jpg`;
}

/**
 * 请求 Steam 插件端点，按顺序在两个命名空间间回退。
 * 调用方主动 abort 时立即抛出；HTTP 错、超时或网络错则继续尝试下一个命名空间。
 *
 * @param {string} endpoint
 * @param {AbortSignal} [signal]
 * @param {number} [timeoutMs]
 * @returns {Promise<any>}
 */
export async function fetchSteamEndpoint(endpoint, signal, timeoutMs = STEAM_TIMEOUT_MS) {
  /** @type {unknown} */
  let lastError;

  for (const base of STEAM_API_BASES) {
    if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
    try {
      const response = await fetchWithTimeout(`${base}${endpoint}`, { signal }, timeoutMs);
      if (response.ok) return await response.json();
      lastError = new Error(`API error: ${response.status}`);
    } catch (error) {
      if (signal?.aborted || /** @type {{ name?: string }} */ (error)?.name === "AbortError") {
        throw error;
      }
      lastError = error;
    }
  }

  throw lastError || new Error("Steam API unavailable");
}

/**
 * 带 3 分钟本地 TTL 缓存的 Steam API 请求。
 * @param {string} endpoint
 * @param {{ useCache?: boolean, signal?: AbortSignal, timeoutMs?: number }} [options]
 * @returns {Promise<any>}
 */
export async function fetchSteamCached(endpoint, options = {}) {
  const { useCache = true, signal, timeoutMs = STEAM_TIMEOUT_MS } = options;
  const key = steamCacheKey(endpoint);

  if (useCache) {
    const cached = steamCache.get(key);
    if (cached != null) return cached;
  }

  const data = await fetchSteamEndpoint(endpoint, signal, timeoutMs);
  if (useCache && !signal?.aborted && data != null) steamCache.set(key, data);
  return data;
}

/**
 * 静默失败版 Steam API 请求（用于侧边栏小部件，不中断页面）。
 * @param {string} endpoint
 * @param {AbortSignal} [signal]
 * @param {number} [timeoutMs]
 * @returns {Promise<any | null>}
 */
export async function fetchSteamOptional(endpoint, signal, timeoutMs = STEAM_TIMEOUT_MS) {
  try {
    return await fetchSteamEndpoint(endpoint, signal, timeoutMs);
  } catch {
    return null;
  }
}
