// @ts-check
/**
 * 共享 WebStorage TTL 缓存工具。
 * 统一封装 try/catch（含 localStorage getter 本身抛 SecurityError 或全局缺失）、
 * 有限数值校验与损坏 JSON 自动清理。
 */

/**
 * 在 try/catch 内安全获取默认 localStorage，避免隐私模式/沙箱 iframe 在参数默认值阶段抛错。
 * @returns {Storage | null}
 */
function resolveDefaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * 解析目标 Storage（显式传入时直接使用，未传时安全取默认 localStorage）。
 * @param {Storage | null | undefined} storage
 * @returns {Storage | null}
 */
function pickStorage(storage) {
  return storage === undefined ? resolveDefaultStorage() : storage;
}

/**
 * 安全移除缓存键。
 * @param {string} storageKey
 * @param {Storage | null} [storage]
 */
export function removeCacheKey(storageKey, storage) {
  const target = pickStorage(storage);
  if (!target) return;
  try {
    target.removeItem(storageKey);
  } catch {
    // 忽略隐私模式或存储不可用异常
  }
}

/**
 * 读取带 TTL 的 JSON 缓存。
 * 支持两种格式（均采用闭区间 `<=` 判定，恰到期时仍有效）：
 * - 默认 expiry 模式：`{ value, expiry }`（`expiry` 为毫秒时间戳）
 * - timestamp 模式（传入 `maxAgeMs`）：`{ [valueKey]: value, timestamp }`（`valueKey: null` 返回整条记录）
 *
 * @template T
 * @param {string} storageKey
 * @param {{
 *   maxAgeMs?: number,
 *   valueKey?: string | null,
 *   storage?: Storage | null,
 *   now?: number,
 * }} [options]
 * @returns {T | null}
 */
export function readTtlCache(storageKey, options = {}) {
  const { maxAgeMs, valueKey = "value", storage, now = Date.now() } = options;
  const target = pickStorage(storage);
  if (!target) return null;

  /** @type {string | null} */
  let raw;
  try {
    raw = target.getItem(storageKey);
  } catch {
    return null;
  }
  if (!raw) return null;

  /** @type {Record<string, unknown> | null} */
  let parsed = null;
  try {
    const candidate = JSON.parse(raw);
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
      parsed = /** @type {Record<string, unknown>} */ (candidate);
    }
  } catch {
    removeCacheKey(storageKey, target);
    return null;
  }

  if (!parsed) {
    removeCacheKey(storageKey, target);
    return null;
  }

  const valid =
    typeof maxAgeMs === "number"
      ? typeof parsed.timestamp === "number" &&
        Number.isFinite(parsed.timestamp) &&
        now - parsed.timestamp <= maxAgeMs
      : typeof parsed.expiry === "number" &&
        Number.isFinite(parsed.expiry) &&
        now <= parsed.expiry;

  if (!valid) {
    removeCacheKey(storageKey, target);
    return null;
  }

  return /** @type {T} */ (valueKey === null ? parsed : (parsed[valueKey] ?? null));
}

/**
 * 写入带 TTL 的 JSON 缓存。
 * @param {string} storageKey
 * @param {unknown} value
 * @param {number} ttlMs
 * @param {{
 *   timestamp?: boolean,
 *   spread?: boolean,
 *   valueKey?: string,
 *   storage?: Storage | null,
 *   now?: number,
 * }} [options]
 * @returns {boolean}
 */
export function writeTtlCache(storageKey, value, ttlMs, options = {}) {
  const {
    timestamp = false,
    spread = false,
    valueKey = "value",
    storage,
    now = Date.now(),
  } = options;
  const target = pickStorage(storage);
  if (!target) return false;

  const payload =
    spread && value && typeof value === "object" && !Array.isArray(value)
      ? timestamp
        ? { .../** @type {Record<string, unknown>} */ (value), timestamp: now }
        : { .../** @type {Record<string, unknown>} */ (value), expiry: now + ttlMs }
      : timestamp
        ? { [valueKey]: value, timestamp: now }
        : { [valueKey]: value, expiry: now + ttlMs };

  try {
    target.setItem(storageKey, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * 创建带统一前缀的 expiry 模式 TTL 缓存实例。
 * @param {string} prefix
 * @param {number} ttlMs
 * @param {Storage | null} [storage]
 */
export function createPrefixedTtlCache(prefix, ttlMs, storage) {
  return {
    /**
     * @template T
     * @param {string} key
     * @returns {T | null}
     */
    get(key) {
      return readTtlCache(`${prefix}_${key}`, storage !== undefined ? { storage } : undefined);
    },
    /**
     * @param {string} key
     * @param {unknown} value
     * @returns {boolean}
     */
    set(key, value) {
      return writeTtlCache(`${prefix}_${key}`, value, ttlMs, storage !== undefined ? { storage } : undefined);
    },
    /**
     * @param {string} key
     */
    remove(key) {
      removeCacheKey(`${prefix}_${key}`, storage);
    },
  };
}
