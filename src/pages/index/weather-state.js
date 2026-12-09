// @ts-check
/**
 * 首页天气背景 V5 纯状态、确定性 DNA 种子与离线天文推演模块。
 * - 零城市字典、零外部网络请求：无定位时仅凭本地时钟、日历、Intl 时区与域名种子稳定运行
 * - 兼容现有 `sky_weather_cache_v13` 与 `sky-weather-updated`，并预留未来 `weather_code`/`sunrise`/`sunset`/`cloud_cover` 字段读取
 */

import { readTtlCache } from "../../common/js/ttl-cache.js";

export const WEATHER_CACHE_KEY = "sky_weather_cache_v13";
export const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;

export const WEATHER_SOURCES = Object.freeze(/** @type {const} */ (["widget", "manual"]));

export const WEATHER_TYPES = Object.freeze(
  /** @type {const} */ ([
    "sunny",
    "cloudy",
    "overcast",
    "dusk",
    "foggy",
    "rainy",
    "stormy",
    "snowy",
    "night-clear",
    "night-cloudy",
  ]),
);

export const WEATHER_WORLDS = Object.freeze(/** @type {const} */ (["coast", "alpine", "meadow", "rooftop"]));

export const WEATHER_WORLD_MODES = Object.freeze(
  /** @type {const} */ (["daily", "site", "coast", "alpine", "meadow", "rooftop", "sky"]),
);

export const WEATHER_STYLES = Object.freeze(/** @type {const} */ (["qclay", "storybook"]));

/** @typedef {(typeof WEATHER_SOURCES)[number]} WeatherSource */
/** @typedef {(typeof WEATHER_TYPES)[number]} WeatherType */
/** @typedef {(typeof WEATHER_WORLDS)[number]} RotatableWorld */
/** @typedef {RotatableWorld | "sky"} ResolvedWorld */
/** @typedef {(typeof WEATHER_WORLD_MODES)[number]} WeatherWorldMode */
/** @typedef {(typeof WEATHER_STYLES)[number]} WeatherStyle */
/** @typedef {"spring" | "summer" | "autumn" | "winter"} SeasonName */
/** @typedef {"none" | "rain" | "storm" | "snow"} PrecipKind */
/** @typedef {"happy" | "smile" | "daydream" | "pout" | "grump" | "sleepy"} CloudMood */

const WEATHER_TYPE_SET = new Set(/** @type {readonly string[]} */ (WEATHER_TYPES));
const WORLD_MODE_SET = new Set(/** @type {readonly string[]} */ (WEATHER_WORLD_MODES));

/** @type {Record<string, WeatherType>} */
const WEATHER_ALIASES = Object.freeze({
  rain: "rainy",
  drizzle: "rainy",
  snow: "snowy",
  fog: "foggy",
  mist: "foggy",
  thunder: "stormy",
  thunderstorm: "stormy",
  thunderstorms: "stormy",
  sunset: "dusk",
  twilight: "dusk",
  clear: "sunny",
  "clear-day": "sunny",
  "clear-night": "night-clear",
  "partly-cloudy-day": "cloudy",
  "partly-cloudy-night": "night-cloudy",
  "overcast-day": "overcast",
});

const OVERCAST_DESC_RE = /(?:^|\s)(?:阴|阴天|多云转阴|overcast)(?:$|\s)/i;
const SYNODIC_MONTH_DAYS = 29.53058867;
const REF_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14, 0);

export const DEFAULT_PHYSICS_DATA = Object.freeze({
  temp: 20,
  humidity: 50,
  wind: "0 km/h",
});

/**
 * 32 位 FNV-1a 确定性无符号哈希。
 * @param {string} input
 * @returns {number}
 */
export function hash32(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * 确定性伪随机 `[0, 1)`，用于地形样条、云团与星空分布。
 * @param {number} seed
 * @param {number} index
 * @returns {number}
 */
export function seededRand(seed, index) {
  const x = Math.sin((seed % 9973) * 12.9898 + index * 78.233) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * 生成本地日历键 `YYYY-MM-DD`。
 * @param {Date} [now]
 * @returns {string}
 */
export function localDateKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * @param {unknown} rawSource
 * @returns {WeatherSource}
 */
export function resolveWeatherSource(rawSource) {
  return rawSource === "manual" ? "manual" : "widget";
}

/**
 * @param {unknown} rawMode
 * @returns {WeatherWorldMode}
 */
export function resolveWeatherWorldMode(rawMode) {
  if (typeof rawMode === "string") {
    const key = rawMode.trim().toLowerCase();
    if (WORLD_MODE_SET.has(key)) return /** @type {WeatherWorldMode} */ (key);
  }
  return "daily";
}

/**
 * @param {unknown} rawStyle
 * @returns {WeatherStyle}
 */
export function resolveWeatherStyle(rawStyle) {
  return rawStyle === "storybook" ? "storybook" : "qclay";
}

/**
 * 规范化天气背景枚举名（兼容简写别名）；无效值返回 `fallback`。
 * @param {unknown} rawBg
 * @param {WeatherType} [fallback]
 * @returns {WeatherType}
 */
export function normalizeWeatherBg(rawBg, fallback = "cloudy") {
  if (typeof rawBg !== "string") return fallback;
  const key = rawBg.trim().toLowerCase();
  if (!key) return fallback;
  if (Object.hasOwn(WEATHER_ALIASES, key)) return WEATHER_ALIASES[key];
  if (WEATHER_TYPE_SET.has(key)) return /** @type {WeatherType} */ (key);
  return fallback;
}

/**
 * @param {unknown} rawBg
 * @returns {boolean}
 */
export function isValidWeatherType(rawBg) {
  if (typeof rawBg !== "string") return false;
  const key = rawBg.trim().toLowerCase();
  return Boolean(key) && (Object.hasOwn(WEATHER_ALIASES, key) || WEATHER_TYPE_SET.has(key));
}

/**
 * 依据站点域名与本地日期在第 0 毫秒同步确定微世界舞台与不对称锚点方向。
 * 故意不依赖地理位置，避免异步定位返回后发生地形突变闪跳。
 * @param {{ worldMode?: unknown, host?: string, now?: Date }} [options]
 * @returns {{ mode: WeatherWorldMode, world: ResolvedWorld, seed: number, side: "left" | "right" }}
 */
export function resolveWorldDna({ worldMode = "daily", host = "sky-blog", now = new Date() } = {}) {
  const mode = resolveWeatherWorldMode(worldMode);
  const cleanHost = (host || "sky-blog").trim().toLowerCase() || "sky-blog";
  const siteSeed = hash32(cleanHost);
  const dailySeed = hash32(`${cleanHost}|${localDateKey(now)}`);

  /** @type {ResolvedWorld} */
  let world;
  let seed = siteSeed;
  if (mode === "daily") {
    seed = dailySeed;
    world = WEATHER_WORLDS[dailySeed % WEATHER_WORLDS.length];
  } else if (mode === "site") {
    world = WEATHER_WORLDS[siteSeed % WEATHER_WORLDS.length];
  } else {
    world = mode;
  }

  return {
    mode,
    world,
    seed,
    side: ((seed >>> 3) & 1) === 0 ? "left" : "right",
  };
}

/**
 * 基于浏览器 `Intl` 时区估算粗略纬度与南北半球（无需城市表、零权限、零请求）。
 * @param {string} [timeZone]
 * @returns {number}
 */
export function estimateLatitudeFromTimezone(timeZone) {
  if (typeof timeZone !== "string" || !timeZone) return 32;
  const tz = timeZone.trim();
  if (/^Australia\/(?:Darwin|Brisbane)/.test(tz)) return -22;
  if (/^(?:Australia\/|Pacific\/Auckland|America\/Argentina\/|America\/Santiago)/.test(tz)) return -35;
  if (/^(?:America\/Sao_Paulo|Africa\/Johannesburg)/.test(tz)) return -25;
  if (/^Asia\/(?:Singapore|Kuala_Lumpur|Jakarta)/.test(tz)) return 2;
  if (/^Asia\/(?:Bangkok|Ho_Chi_Minh|Manila)/.test(tz)) return 14;
  if (/^Asia\/(?:Hong_Kong|Macau|Taipei)/.test(tz)) return 23;
  if (/^Asia\/(?:Harbin|Urumqi|Vladivostok|Yakutsk)/.test(tz)) return 45;
  if (/^America\/(?:Anchorage|Juneau)/.test(tz)) return 60;
  if (/^Europe\/(?:Stockholm|Oslo|Helsinki|Moscow|Reykjavik)/.test(tz)) return 58;
  if (/^Europe\//.test(tz)) return 48;
  if (/^America\/(?:Toronto|Montreal|Vancouver|Edmonton|Winnipeg)/.test(tz)) return 46;
  if (/^America\//.test(tz)) return 38;
  if (/^Asia\/(?:Tokyo|Seoul)/.test(tz)) return 36;
  return 32;
}

/**
 * 解析可选日出/日落字段（支持小时数或 ISO 时间串）。
 * @param {unknown} value
 * @returns {number | null}
 */
function parseSolarHour(value) {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 24) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const hm = value.trim().match(/(?:T|^)(\d{1,2}):(\d{2})/);
    if (hm) {
      const h = Number(hm[1]) + Number(hm[2]) / 60;
      if (Number.isFinite(h) && h >= 0 && h <= 24) return h;
    }
  }
  return null;
}

/**
 * 使用太阳赤纬公式计算当日近似日出与日落小时数（优先使用后端透传字段）。
 * @param {Date} [now]
 * @param {number} [latDeg]
 * @param {Record<string, unknown> | null | undefined} [rawData]
 * @returns {{ sunrise: number, sunset: number }}
 */
export function computeSolarWindow(now = new Date(), latDeg = 32, rawData = null) {
  const customRise = parseSolarHour(rawData?.sunrise);
  const customSet = parseSolarHour(rawData?.sunset);
  if (customRise !== null && customSet !== null && customSet - customRise >= 4) {
    return { sunrise: customRise, sunset: customSet };
  }

  const startOfYear = new Date(now.getFullYear(), 0, 0);
  const dayOfYear = Math.max(1, Math.min(366, Math.floor((now.getTime() - startOfYear.getTime()) / 86400000)));
  const rad = Math.PI / 180;
  const lat = Math.max(-64, Math.min(64, Number.isFinite(latDeg) ? latDeg : 32)) * rad;
  // 太阳赤纬角（NOAA 近似）
  const decl = -23.44 * rad * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
  const zenithCos = Math.cos(90.833 * rad);
  const cosH = (zenithCos - Math.sin(lat) * Math.sin(decl)) / Math.max(1e-5, Math.cos(lat) * Math.cos(decl));
  const clamped = Math.max(-0.92, Math.min(0.92, cosH));
  const halfDayHours = (Math.acos(clamped) / rad) / 15;
  const sunrise = Math.max(4.2, Math.min(8.8, 12.15 - halfDayHours));
  const sunset = Math.max(15.2, Math.min(20.8, 12.15 + halfDayHours));
  return { sunrise, sunset };
}

/**
 * 按朔望月周期计算当日近似月相（0 新月 → 0.5 满月 → 1 新月）。
 * @param {Date} [now]
 * @returns {{ cycle: number, illumination: number, waxing: boolean }}
 */
export function computeMoonPhase(now = new Date()) {
  const days = (now.getTime() - REF_NEW_MOON_MS) / 86400000;
  const cycle = ((days % SYNODIC_MONTH_DAYS) + SYNODIC_MONTH_DAYS) % SYNODIC_MONTH_DAYS / SYNODIC_MONTH_DAYS;
  const illumination = 0.5 * (1 - Math.cos(cycle * 2 * Math.PI));
  return { cycle, illumination, waxing: cycle < 0.5 };
}

/**
 * 结合南北半球月份与实时温度计算季节、霜冻系数与植被冷暖。
 * @param {Date} [now]
 * @param {number} [latDeg]
 * @param {number | null} [temp]
 * @param {WeatherType} [weatherType]
 * @returns {{ season: SeasonName, frost: number }}
 */
export function computeSeasonState(now = new Date(), latDeg = 32, temp = null, weatherType = "cloudy") {
  const m = now.getMonth() + 1; // 1..12
  const shifted = latDeg < 0 ? ((m + 5) % 12) + 1 : m;
  /** @type {SeasonName} */
  let season = "spring";
  if (shifted >= 6 && shifted <= 8) season = "summer";
  else if (shifted >= 9 && shifted <= 11) season = "autumn";
  else if (shifted === 12 || shifted <= 2) season = "winter";

  let frost = 0;
  if (weatherType === "snowy") {
    frost = 1;
  } else if (typeof temp === "number" && Number.isFinite(temp)) {
    if (temp < 6) frost = Math.min(0.85, (6 - temp) / 10);
    // 温暖南方冬季保持绿意
    if (season === "winter" && temp >= 16) season = "spring";
    // 寒冷地区深秋提前入冬感
    if (season === "autumn" && temp <= 1) season = "winter";
  } else if (season === "winter" && Math.abs(latDeg) >= 34) {
    frost = 0.28;
  }

  return { season, frost };
}

/**
 * 根据本地小时与日出日落返回无缓存时的默认天文天气。
 * @param {Date} [now]
 * @param {{ sunrise: number, sunset: number }} [solar]
 * @returns {"night-clear" | "dusk" | "sunny"}
 */
export function defaultWeatherType(now = new Date(), solar = { sunrise: 6, sunset: 18 }) {
  const hour = now.getHours() + now.getMinutes() / 60;
  if (hour >= solar.sunset + 0.5 || hour < solar.sunrise - 0.35) return "night-clear";
  if (hour >= solar.sunset - 0.75 && hour < solar.sunset + 0.5) return "dusk";
  return "sunny";
}

/**
 * 将天气小工具的 `weatherBg` 与描述细化为首页场景类型（保持 `welcome-card.html` 枚举不变）。
 * @param {unknown} rawBg
 * @param {Record<string, unknown> | null | undefined} [rawData]
 * @param {Date} [now]
 * @param {{ sunrise: number, sunset: number }} [solar]
 * @returns {WeatherType}
 */
export function resolveWidgetWeatherType(rawBg, rawData = null, now = new Date(), solar = { sunrise: 6, sunset: 18 }) {
  const normalized = isValidWeatherType(rawBg) ? normalizeWeatherBg(rawBg) : defaultWeatherType(now, solar);
  if (normalized === "cloudy") {
    const code =
      rawData?.weather_code != null && String(rawData.weather_code).trim() !== ""
        ? Number(rawData.weather_code)
        : Number.NaN;
    const desc = typeof rawData?.description === "string" ? rawData.description.trim() : "";
    if (code === 3 || (desc && OVERCAST_DESC_RE.test(desc))) return "overcast";
  }
  const hour = now.getHours() + now.getMinutes() / 60;
  if (normalized === "sunny" && hour >= solar.sunset - 0.75 && hour < solar.sunset + 0.45) {
    return "dusk";
  }
  return normalized;
}

/**
 * 仅在开启 `SYS_WEATHER_DEBUG` 时解析 URL 预览参数。
 * @param {string} search
 * @param {boolean} debugEnabled
 * @returns {{ type: WeatherType | null, world: WeatherWorldMode | null, style: WeatherStyle | null, hour: number | null }}
 */
export function resolveWeatherDebugParams(search, debugEnabled) {
  const empty = { type: null, world: null, style: null, hour: null };
  if (!debugEnabled || typeof search !== "string" || !search) return empty;
  try {
    const params = new URLSearchParams(search);
    const rawType = params.get("weather_preview");
    const rawWorld = params.get("weather_world");
    const rawStyle = params.get("weather_style");
    const rawHour = params.get("weather_hour");
    const parsedHour = rawHour !== null && rawHour.trim() !== "" ? Number(rawHour) : Number.NaN;
    return {
      type: isValidWeatherType(rawType) ? normalizeWeatherBg(rawType) : null,
      world: rawWorld && WORLD_MODE_SET.has(rawWorld.trim().toLowerCase()) ? resolveWeatherWorldMode(rawWorld) : null,
      style: rawStyle === "qclay" || rawStyle === "storybook" ? rawStyle : null,
      hour: Number.isFinite(parsedHour) && parsedHour >= 0 && parsedHour <= 24 ? parsedHour % 24 : null,
    };
  } catch {
    return empty;
  }
}

/**
 * 兼容旧单值调试预览函数签名。
 * @param {string} search
 * @param {boolean} debugEnabled
 * @returns {WeatherType | null}
 */
export function resolveWeatherPreviewParam(search, debugEnabled) {
  return resolveWeatherDebugParams(search, debugEnabled).type;
}

/**
 * 统一解析首页天气背景的初始状态（调试预览 > 手动指定 > 小工具缓存 > 0 请求天文默认）。
 * @param {{
 *   source?: unknown,
 *   preset?: unknown,
 *   cachedRecord?: { weatherBg?: unknown, weather?: Record<string, unknown> } | null,
 *   debugPreview?: WeatherType | null,
 *   now?: Date,
 *   solar?: { sunrise: number, sunset: number },
 * }} options
 * @returns {{ source: WeatherSource, type: WeatherType, rawData: Record<string, unknown> | null, reason: string }}
 */
export function resolveInitialWeatherState({
  source,
  preset,
  cachedRecord = null,
  debugPreview = null,
  now = new Date(),
  solar = { sunrise: 6, sunset: 18 },
}) {
  const resolvedSource = resolveWeatherSource(source);
  if (debugPreview && isValidWeatherType(debugPreview)) {
    return {
      source: resolvedSource,
      type: normalizeWeatherBg(debugPreview),
      rawData: cachedRecord?.weather || null,
      reason: "debug-preview",
    };
  }
  if (resolvedSource === "manual") {
    return {
      source: "manual",
      type: normalizeWeatherBg(preset, "cloudy"),
      rawData: null,
      reason: "manual-preset",
    };
  }
  if (cachedRecord && isValidWeatherType(cachedRecord.weatherBg)) {
    return {
      source: "widget",
      type: resolveWidgetWeatherType(cachedRecord.weatherBg, cachedRecord.weather, now, solar),
      rawData: cachedRecord.weather || null,
      reason: "widget-cache",
    };
  }
  return {
    source: "widget",
    type: defaultWeatherType(now, solar),
    rawData: null,
    reason: "astronomy-default",
  };
}

/**
 * 计算渲染用的有效小时数：
 * - `widget` 模式与白天 `manual` 模式实时跟随访客时钟，让太阳/月亮自然走弧线；
 * - 手动指定 `dusk` 或跨昼夜预览（如深夜选晴天、中午选晴夜）时锁定到对应代表时刻。
 * @param {{
 *   source: WeatherSource,
 *   type: WeatherType,
 *   now: Date,
 *   solar: { sunrise: number, sunset: number },
 *   debugHour?: number | null,
 *   hasDebugPreview?: boolean,
 * }} options
 * @returns {number}
 */
export function resolveEffectiveHour({ source, type, now, solar, debugHour = null, hasDebugPreview = false }) {
  if (typeof debugHour === "number" && Number.isFinite(debugHour)) {
    return ((debugHour % 24) + 24) % 24;
  }
  const realHour = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
  const isManualLike = source === "manual" || hasDebugPreview;
  if (!isManualLike) return realHour;

  if (type === "dusk") return Math.max(15.2, solar.sunset - 0.16);
  if (type === "night-clear" || type === "night-cloudy") {
    const isRealNight = realHour >= solar.sunset + 1.0 || realHour <= solar.sunrise - 0.8;
    return isRealNight ? realHour : 22.2;
  }
  const isRealDay = realHour >= solar.sunrise + 0.7 && realHour <= solar.sunset - 0.7;
  return isRealDay ? realHour : Math.min(solar.sunset - 1.5, Math.max(solar.sunrise + 2.2, 14.3));
}

/**
 * 从原始气象字段（无需改动 `weather-card.js`）解析连续大气渲染目标。
 * @param {WeatherType} type
 * @param {Record<string, unknown> | null | undefined} rawData
 * @returns {{
 *   overcast: number,
 *   fog: number,
 *   cloudCount: number,
 *   precipKind: PrecipKind,
 *   precipIntensity: number,
 *   windSpeedKmh: number,
 *   windDirX: -1 | 1,
 *   temp: number | null,
 *   humidity: number,
 *   mood: CloudMood,
 * }}
 */
export function parseAtmosphereTarget(type, rawData) {
  const numTemp = rawData?.temp != null && String(rawData.temp).trim() !== "" ? Number(rawData.temp) : Number.NaN;
  const temp = Number.isFinite(numTemp) ? numTemp : null;

  const numHum =
    rawData?.humidity != null && String(rawData.humidity).trim() !== "" ? Number(rawData.humidity) : Number.NaN;
  const humidity = Number.isFinite(numHum) ? Math.max(0, Math.min(100, numHum)) : 52;

  let windSpeedKmh = 6;
  if (typeof rawData?.wind_speed === "number" && Number.isFinite(rawData.wind_speed)) {
    windSpeedKmh = rawData.wind_speed;
  } else if (typeof rawData?.wind === "string") {
    const match = rawData.wind.match(/(\d+(?:\.\d+)?)/);
    if (match) windSpeedKmh = Number(match[1]);
  }
  windSpeedKmh = Math.max(0, Math.min(65, windSpeedKmh));

  const windDirDeg =
    rawData?.wind_direction != null && String(rawData.wind_direction).trim() !== ""
      ? Number(rawData.wind_direction)
      : Number.NaN;
  /** @type {-1 | 1} */
  let windDirX = 1;
  if (Number.isFinite(windDirDeg) && windSpeedKmh > 0.5) {
    windDirX = windDirDeg > 180 && windDirDeg < 360 ? 1 : -1;
  } else if (typeof rawData?.wind === "string" && windSpeedKmh > 0.5) {
    if (rawData.wind.includes("西")) windDirX = 1;
    else if (rawData.wind.includes("东")) windDirX = -1;
  }

  const desc = typeof rawData?.description === "string" ? rawData.description : "";
  const wmo =
    rawData?.weather_code != null && String(rawData.weather_code).trim() !== ""
      ? Number(rawData.weather_code)
      : Number.NaN;
  let severity = 0.72;
  if (Number.isFinite(wmo)) {
    if (wmo >= 51 && wmo <= 55) severity = 0.45;
    else if (wmo === 61 || wmo === 71 || wmo === 80 || wmo === 85) severity = 0.58;
    else if (wmo === 63 || wmo === 73 || wmo === 81) severity = 0.85;
    else if (wmo === 65 || wmo === 75 || wmo === 82 || wmo === 86) severity = 1.2;
    else if (wmo >= 95) severity = 1.3;
  } else if (desc) {
    if (/毛毛|细雨|零星|阵雪/.test(desc)) severity = 0.45;
    else if (/小雨|小雪/.test(desc)) severity = 0.58;
    else if (/中雨|中雪/.test(desc)) severity = 0.85;
    else if (/大雨|大雪/.test(desc)) severity = 1.1;
    else if (/暴雨|暴雪|强/.test(desc)) severity = 1.32;
  }

  let overcast = 0.12;
  let baseFog = 0;
  let cloudCount = 3;
  /** @type {PrecipKind} */
  let precipKind = "none";
  let precipIntensity = 0;
  /** @type {CloudMood} */
  let mood = "happy";

  switch (type) {
    case "sunny":
      overcast = 0;
      cloudCount = 2;
      mood = "smile";
      break;
    case "cloudy":
      overcast = 0.2;
      cloudCount = 4;
      mood = "happy";
      break;
    case "overcast":
      overcast = 0.66;
      baseFog = 0.18;
      cloudCount = 5;
      mood = "daydream";
      break;
    case "dusk":
      overcast = 0.08;
      cloudCount = 3;
      mood = "smile";
      break;
    case "foggy":
      overcast = 0.58;
      baseFog = 0.65;
      cloudCount = 4;
      mood = "sleepy";
      break;
    case "rainy":
      overcast = 0.72;
      baseFog = 0.24;
      cloudCount = 5;
      precipKind = "rain";
      precipIntensity = severity;
      mood = "pout";
      break;
    case "stormy":
      overcast = 0.9;
      baseFog = 0.28;
      cloudCount = 6;
      precipKind = "storm";
      precipIntensity = Math.max(0.95, severity);
      mood = "grump";
      break;
    case "snowy":
      overcast = 0.44;
      baseFog = 0.16;
      cloudCount = 4;
      precipKind = "snow";
      precipIntensity = severity;
      mood = "smile";
      break;
    case "night-clear":
      overcast = 0;
      cloudCount = 2;
      mood = "sleepy";
      break;
    case "night-cloudy":
      overcast = 0.28;
      cloudCount = 4;
      mood = "sleepy";
      break;
  }

  const rawCover =
    rawData?.cloud_cover != null && String(rawData.cloud_cover).trim() !== ""
      ? Number(rawData.cloud_cover)
      : Number.NaN;
  if (Number.isFinite(rawCover)) {
    cloudCount = Math.max(1, Math.min(6, Math.round(1 + (Math.max(0, Math.min(100, rawCover)) / 100) * 5)));
  }

  const humFog = humidity > 72 ? ((humidity - 72) / 28) * 0.28 : 0;
  const fog = Math.min(0.82, baseFog + humFog);

  return {
    overcast,
    fog,
    cloudCount,
    precipKind,
    precipIntensity,
    windSpeedKmh,
    windDirX,
    temp,
    humidity,
    mood,
  };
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
