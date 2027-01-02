// @ts-check
/**
 * 首页天气背景 V5 · 单 `<canvas>` 懒加载微世界引擎
 * - 24 小时连续天色插值、真实日月弧线与月相（独立于 UI 明暗主题）
 * - 三层风场横渡的程序化不重样云 + 广角天穹拱弧自动避字
 * - 4 个不对称单侧留白微世界（coast / alpine / meadow / rooftop）+ sky，共用安全谷地样条
 * - 零按钮无痕微交互（戳云 / 点地标 / 点海面 / 点天空 / 轻柔微风），绝不拦截前景与滚屏
 * - 三重休眠：滚出首屏视口暂停、切后台暂停、prefers-reduced-motion 静态首帧
 */

import { skyDebug } from "../../common/js/debug.js";
import {
  WEATHER_CACHE_KEY,
  computeMoonPhase,
  computeSeasonState,
  computeSolarWindow,
  estimateLatitudeFromTimezone,
  isValidWeatherType,
  parseAtmosphereTarget,
  readCachedWeatherRecord,
  resolveEffectiveHour,
  resolveInitialWeatherState,
  resolveWeatherDebugParams,
  resolveWeatherStyle,
  resolveWidgetWeatherType,
  resolveWorldDna,
  seededRand,
} from "./weather-state.js";

/** @typedef {import("./weather-state.js").WeatherType} WeatherType */
/** @typedef {import("./weather-state.js").ResolvedWorld} ResolvedWorld */
/** @typedef {import("./weather-state.js").WeatherStyle} WeatherStyle */
/** @typedef {import("./weather-state.js").SeasonName} SeasonName */
/** @typedef {import("./weather-state.js").CloudMood} CloudMood */
/** @typedef {[number, number, number]} Rgb */

const SHIELD_SELECTOR =
  "a, button, input, textarea, select, label, summary, [role='button'], .navbar, .moment-card, #main-title, #subtitle, [data-no-weather-hit]";

const WTLogger = {
  /** @param {...unknown} args */
  info: (...args) => {
    if (/** @type {{ SYS_WEATHER_DEBUG?: boolean }} */ (window).SYS_WEATHER_DEBUG) {
      skyDebug.log("weather-bg", ...args);
    }
  },
  /** @param {...unknown} args */
  warn: (...args) => skyDebug.warn("weather-bg", ...args),
};

/** @param {number} a @param {number} b @param {number} t */
function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** @param {Rgb} c1 @param {Rgb} c2 @param {number} t @returns {Rgb} */
function lerpRgb(c1, c2, t) {
  const k = Math.max(0, Math.min(1, t));
  return [Math.round(lerp(c1[0], c2[0], k)), Math.round(lerp(c1[1], c2[1], k)), Math.round(lerp(c1[2], c2[2], k))];
}

/** @param {Rgb} c @param {number} [a] */
function rgba(c, a = 1) {
  return a >= 0.999 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, a).toFixed(3)})`;
}

/** @param {number} v @param {number} lo @param {number} hi */
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * 兼容旧版 Safari 的圆角矩形路径。
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x @param {number} y @param {number} w @param {number} h @param {number} r
 */
function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/**
 * 基于真实日出日落锚点的 24 小时关键帧色表。
 * @type {readonly { t: number, top: Rgb, mid: Rgb, bot: Rgb, rim: Rgb }[]}
 * 其中 `t` 为归一化太阳相位：0=午夜, 0.25=日出, 0.5=正午, 0.75=日落, 1=次日午夜。
 */
const SOLAR_KEYS = Object.freeze([
  { t: 0.0, top: [10, 18, 42], mid: [20, 35, 74], bot: [37, 58, 106], rim: [130, 156, 206] },
  { t: 0.19, top: [18, 29, 64], mid: [38, 55, 98], bot: [74, 86, 128], rim: [168, 182, 222] },
  { t: 0.25, top: [56, 84, 138], mid: [136, 126, 168], bot: [242, 188, 158], rim: [255, 214, 184] },
  { t: 0.31, top: [64, 132, 204], mid: [122, 182, 232], bot: [212, 234, 250], rim: [255, 245, 216] },
  { t: 0.5, top: [52, 120, 198], mid: [108, 174, 230], bot: [196, 228, 250], rim: [255, 254, 246] },
  { t: 0.67, top: [60, 126, 200], mid: [118, 178, 230], bot: [208, 232, 248], rim: [255, 244, 214] },
  { t: 0.745, top: [58, 68, 118], mid: [142, 104, 146], bot: [244, 180, 138], rim: [255, 198, 150] },
  { t: 0.79, top: [28, 40, 84], mid: [62, 72, 122], bot: [122, 104, 142], rim: [186, 168, 208] },
  { t: 0.85, top: [13, 22, 50], mid: [25, 42, 84], bot: [45, 68, 118], rim: [138, 164, 212] },
  { t: 1.0, top: [10, 18, 42], mid: [20, 35, 74], bot: [37, 58, 106], rim: [130, 156, 206] },
]);

/** @type {Record<SeasonName, { hill: Rgb, far: Rgb, treeA: Rgb, treeB: Rgb }>} */
const SEASON_FLORA = Object.freeze({
  spring: { hill: [84, 142, 110], far: [122, 172, 144], treeA: [66, 126, 94], treeB: [92, 154, 118] },
  summer: { hill: [66, 126, 98], far: [104, 158, 134], treeA: [50, 108, 82], treeB: [74, 136, 106] },
  autumn: { hill: [126, 122, 88], far: [158, 148, 118], treeA: [142, 102, 74], treeB: [174, 132, 84] },
  winter: { hill: [96, 120, 126], far: [134, 154, 162], treeA: [74, 100, 110], treeB: [98, 124, 134] },
});

/**
 * 将本地小时映射到归一化太阳相位 `[0, 1)`，对齐真实日出(0.25)与日落(0.75)。
 * @param {number} hour
 * @param {{ sunrise: number, sunset: number }} solar
 */
function toSolarPhase(hour, solar) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= solar.sunrise && h <= solar.sunset) {
    return 0.25 + ((h - solar.sunrise) / Math.max(2, solar.sunset - solar.sunrise)) * 0.5;
  }
  const nightSpan = 24 - (solar.sunset - solar.sunrise);
  const sinceSet = h > solar.sunset ? h - solar.sunset : h + (24 - solar.sunset);
  const p = 0.75 + (sinceSet / Math.max(2, nightSpan)) * 0.5;
  return p >= 1 ? p - 1 : p;
}

/**
 * 根据连续太阳相位、阴雨度、雪/雷/雾状态与季节霜冻实时插值全部色彩。
 * @param {{
 *   hour: number,
 *   solar: { sunrise: number, sunset: number },
 *   overcast: number,
 *   fog: number,
 *   frost: number,
 *   isStorm: boolean,
 *   isSnow: boolean,
 *   season: SeasonName,
 * }} p
 */
function samplePalette(p) {
  const phase = toSolarPhase(p.hour, p.solar);
  let k0 = SOLAR_KEYS[0];
  let k1 = SOLAR_KEYS[SOLAR_KEYS.length - 1];
  for (let i = 0; i < SOLAR_KEYS.length - 1; i++) {
    if (phase >= SOLAR_KEYS[i].t && phase <= SOLAR_KEYS[i + 1].t) {
      k0 = SOLAR_KEYS[i];
      k1 = SOLAR_KEYS[i + 1];
      break;
    }
  }
  const t = (phase - k0.t) / Math.max(1e-4, k1.t - k0.t);
  let top = lerpRgb(k0.top, k1.top, t);
  let mid = lerpRgb(k0.mid, k1.mid, t);
  let bot = lerpRgb(k0.bot, k1.bot, t);
  let rim = lerpRgb(k0.rim, k1.rim, t);

  // 白昼光照系数 daylight: 0=深夜, 1=白天
  let daylight = 0;
  if (phase >= 0.21 && phase <= 0.79) {
    daylight = clamp(Math.sin(((phase - 0.21) / 0.58) * Math.PI) * 1.45, 0, 1);
  }
  const twilight = Math.max(
    Math.exp(-Math.pow((phase - 0.25) / 0.045, 2)),
    Math.exp(-Math.pow((phase - 0.745) / 0.048, 2)),
  );

  // 阴天/雨天/雷暴/雾气柔和压低饱和度（保留昼夜基调）
  const moodTop = p.isStorm ? /** @type {Rgb} */ ([42, 49, 80]) : p.isSnow ? /** @type {Rgb} */ ([104, 138, 174]) : /** @type {Rgb} */ ([86, 108, 132]);
  const moodMid = p.isStorm ? /** @type {Rgb} */ ([68, 76, 112]) : p.isSnow ? /** @type {Rgb} */ ([146, 176, 204]) : /** @type {Rgb} */ ([122, 144, 166]);
  const moodBot = p.isStorm ? /** @type {Rgb} */ ([108, 118, 152]) : p.isSnow ? /** @type {Rgb} */ ([210, 224, 238]) : /** @type {Rgb} */ ([176, 194, 210]);
  const nightMoodTop = p.isStorm ? /** @type {Rgb} */ ([18, 22, 42]) : /** @type {Rgb} */ ([22, 32, 54]);
  const nightMoodMid = p.isStorm ? /** @type {Rgb} */ ([30, 36, 62]) : /** @type {Rgb} */ ([36, 49, 76]);
  const nightMoodBot = p.isStorm ? /** @type {Rgb} */ ([46, 54, 86]) : /** @type {Rgb} */ ([54, 70, 100]);

  const ov = clamp(p.overcast, 0, 1);
  top = lerpRgb(top, lerpRgb(nightMoodTop, moodTop, daylight), ov * 0.78);
  mid = lerpRgb(mid, lerpRgb(nightMoodMid, moodMid, daylight), ov * 0.78);
  bot = lerpRgb(bot, lerpRgb(nightMoodBot, moodBot, daylight), ov * 0.74);

  if (p.fog > 0.25) {
    const fogTint = lerpRgb([72, 86, 108], [214, 226, 236], daylight);
    const fk = (p.fog - 0.25) * 0.55;
    mid = lerpRgb(mid, fogTint, fk * 0.7);
    bot = lerpRgb(bot, fogTint, fk);
  }

  // 云朵色板
  let cloudTop = lerpRgb([132, 156, 202], [255, 255, 255], daylight);
  let cloudMid = lerpRgb([96, 120, 168], lerpRgb([242, 247, 254], rim, 0.26), daylight);
  let cloudBot = lerpRgb([58, 76, 116], lerpRgb([188, 212, 236], mid, 0.34), daylight);
  if (twilight > 0.05) {
    cloudTop = lerpRgb(cloudTop, [255, 240, 228], twilight * 0.55 * (1 - ov * 0.5));
    cloudMid = lerpRgb(cloudMid, [250, 208, 192], twilight * 0.52 * (1 - ov * 0.5));
    cloudBot = lerpRgb(cloudBot, [190, 140, 162], twilight * 0.55 * (1 - ov * 0.5));
  }
  if (p.isStorm) {
    cloudTop = lerpRgb(cloudTop, [186, 194, 216], 0.62);
    cloudMid = lerpRgb(cloudMid, [132, 142, 174], 0.68);
    cloudBot = lerpRgb(cloudBot, [78, 88, 122], 0.75);
  } else if (ov > 0.4) {
    const k = (ov - 0.4) * 0.58;
    cloudTop = lerpRgb(cloudTop, lerpRgb([118, 134, 158], [236, 241, 247], daylight), k);
    cloudBot = lerpRgb(cloudBot, lerpRgb([52, 64, 84], [148, 168, 188], daylight), k);
  }

  // 季节与霜雪植被色板（随昼夜与黄昏自然受光）
  const flora = SEASON_FLORA[p.season];
  let hillNear = lerpRgb(flora.hill, [182, 202, 220], p.frost * 0.78);
  let hillFar = lerpRgb(flora.far, [208, 224, 238], p.frost * 0.78);
  let treeA = lerpRgb(flora.treeA, [96, 132, 152], p.frost * 0.52);
  let treeB = lerpRgb(flora.treeB, [120, 154, 172], p.frost * 0.52);

  if (twilight > 0.05) {
    hillNear = lerpRgb(hillNear, [92, 68, 92], twilight * 0.56);
    hillFar = lerpRgb(hillFar, [142, 106, 126], twilight * 0.56);
    treeA = lerpRgb(treeA, [74, 54, 78], twilight * 0.58);
    treeB = lerpRgb(treeB, [104, 76, 98], twilight * 0.52);
  }
  const nightLand = /** @type {Rgb} */ ([22, 34, 62]);
  const nightFar = /** @type {Rgb} */ ([40, 56, 92]);
  hillNear = lerpRgb(nightLand, lerpRgb(hillNear, [72, 92, 110], ov * 0.36), 0.16 + daylight * 0.84);
  hillFar = lerpRgb(nightFar, lerpRgb(hillFar, bot, 0.28 + ov * 0.24), 0.18 + daylight * 0.82);
  const hillMid = lerpRgb(hillNear, hillFar, 0.48);
  treeA = lerpRgb([20, 32, 56], treeA, 0.18 + daylight * 0.82);
  treeB = lerpRgb([30, 46, 76], treeB, 0.18 + daylight * 0.82);

  const sea = lerpRgb([20, 36, 72], lerpRgb(mid, [46, 108, 152], 0.52), 0.14 + daylight * 0.86);
  const roof = lerpRgb([112, 74, 98], lerpRgb([226, 126, 114], [186, 114, 114], ov * 0.45), 0.28 + daylight * 0.72);
  const wall = lerpRgb([142, 152, 178], [255, 248, 238], 0.26 + daylight * 0.74);
  const face = lerpRgb([28, 38, 68], [68, 86, 108], daylight);
  const cheek = lerpRgb([226, 134, 168], [255, 154, 180], daylight);
  const starAlpha = phase < 0.19 || phase > 0.83 ? 1 : phase < 0.25 ? 1 - (phase - 0.19) / 0.06 : phase > 0.76 ? (phase - 0.76) / 0.07 : 0;

  return {
    phase,
    daylight,
    twilight,
    starAlpha: clamp(starAlpha * (1 - ov * 0.82), 0, 1),
    top,
    mid,
    bot,
    rim,
    cloudTop,
    cloudMid,
    cloudBot,
    hillFar,
    hillMid,
    hillNear,
    treeA,
    treeB,
    sea,
    roof,
    wall,
    face,
    cheek,
  };
}

/**
 * 构建带离屏细噪点平铺纹理，消除大面积平滑天空渐变色带。
 * @param {CanvasRenderingContext2D} ctx
 * @returns {CanvasPattern | null}
 */
function createGrainPattern(ctx) {
  try {
    const off = document.createElement("canvas");
    off.width = 64;
    off.height = 64;
    const octx = off.getContext("2d");
    if (!octx) return null;
    const img = octx.createImageData(64, 64);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = Math.floor(seededRand(7919, i >> 2) * 255);
      img.data[i] = n;
      img.data[i + 1] = n;
      img.data[i + 2] = n;
      img.data[i + 3] = 9;
    }
    octx.putImageData(img, 0, 0);
    return ctx.createPattern(off, "repeat");
  } catch {
    return null;
  }
}

/**
 * 在离屏画布生成真实透明裁切的月相圆盘（暗面完全透出后方星空，不污染主画布）。
 * @param {number} illumination `0..1`
 * @param {boolean} waxing
 * @param {boolean} isQ
 */
function createMoonSprite(illumination, waxing, isQ) {
  const size = 96;
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const octx = off.getContext("2d");
  if (!octx) return off;

  const cx = size / 2;
  const cy = size / 2;
  const r = 30;
  const g = octx.createRadialGradient(cx - 8, cy - 9, 4, cx, cy, r * 1.15);
  g.addColorStop(0, "#fffef0");
  g.addColorStop(0.65, "#ffe694");
  g.addColorStop(1, "#ecc053");
  octx.fillStyle = g;
  octx.beginPath();
  octx.arc(cx, cy, r, 0, Math.PI * 2);
  octx.fill();

  // 柔和月面小陨石坑高光（极克制）
  octx.fillStyle = "rgba(232, 186, 82, 0.16)";
  octx.beginPath();
  octx.arc(cx - 9, cy - 8, 6.5, 0, Math.PI * 2);
  octx.arc(cx + 8, cy + 10, 4.5, 0, Math.PI * 2);
  octx.arc(cx - 12, cy + 11, 3.5, 0, Math.PI * 2);
  octx.fill();

  // 新月保底留出一弯纤细柔和的蛾眉月，保证视觉始终优美可辨
  const lit = Math.max(0.24, illumination);
  if (lit < 0.94) {
    const dir = waxing ? -1 : 1;
    const offset = r * (0.48 + (lit - 0.24) * 1.65);
    octx.globalCompositeOperation = "destination-out";
    octx.fillStyle = "#000000";
    octx.beginPath();
    octx.arc(cx + dir * offset, cy - 4, r * 0.92, 0, Math.PI * 2);
    octx.fill();
    octx.globalCompositeOperation = "source-over";
  }

  // 软萌 Q 版小睡眼（仅落在亮面区域）
  if (isQ) {
    const fx = lit >= 0.78 ? cx : cx + (waxing ? 10 : -10);
    const fy = cy + 4;
    octx.fillStyle = "rgba(247, 158, 184, 0.62)";
    octx.beginPath();
    octx.ellipse(fx - (lit >= 0.78 ? 10 : 4), fy + 4.5, 3.8, 2.2, 0, 0, Math.PI * 2);
    if (lit >= 0.78) {
      octx.ellipse(fx + 10, fy + 4.5, 3.8, 2.2, 0, 0, Math.PI * 2);
    }
    octx.fill();
    octx.strokeStyle = "#825f1e";
    octx.lineWidth = 2.1;
    octx.lineCap = "round";
    if (lit >= 0.78) {
      octx.beginPath();
      octx.arc(fx - 7, fy - 1, 2.8, 0.12 * Math.PI, 0.88 * Math.PI);
      octx.stroke();
      octx.beginPath();
      octx.arc(fx + 7, fy - 1, 2.8, 0.12 * Math.PI, 0.88 * Math.PI);
      octx.stroke();
      octx.beginPath();
      octx.arc(fx, fy + 3.2, 2.8, 0.15 * Math.PI, 0.85 * Math.PI);
      octx.stroke();
    } else {
      octx.beginPath();
      octx.arc(fx, fy - 1, 2.9, 0.12 * Math.PI, 0.88 * Math.PI);
      octx.stroke();
      octx.beginPath();
      octx.arc(fx + (waxing ? -1.5 : 1.5), fy + 5, 2.2, 0.15 * Math.PI, 0.85 * Math.PI);
      octx.stroke();
    }
  }
  return off;
}

/**
 * 滚动时轻微压暗天气背景，平滑过渡到正文区。
 * @param {HTMLElement} container
 */
function setupScrollListener(container) {
  const scrollMask = /** @type {HTMLElement | null} */ (container.querySelector(".scroll-mask"));
  if (!scrollMask) return undefined;
  /** @type {number | null} */
  let scrollFrame = null;
  /** @type {boolean | undefined} */
  let dimmed;
  const handleScroll = () => {
    if (scrollFrame !== null || dimmed === (window.scrollY > 50)) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = null;
      dimmed = window.scrollY > 50;
      scrollMask.style.opacity = dimmed ? "0.24" : "0";
    });
  };
  handleScroll();
  window.addEventListener("scroll", handleScroll, { passive: true });
  return () => {
    window.removeEventListener("scroll", handleScroll);
    if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
  };
}

/**
 * 挂载首页 V5 天气微世界引擎，返回卸载清理函数。
 * @param {HTMLElement | null} [providedRoot]
 */
export function mountWeatherBackground(providedRoot = null) {
  const container = providedRoot || document.getElementById("weather-effect-root");
  if (!container) return undefined;

  const effectLayer = /** @type {HTMLElement | null} */ (container.querySelector(".weather-effect-layer"));
  if (!effectLayer) {
    WTLogger.warn(".weather-effect-layer 不存在");
    return undefined;
  }

  const weatherEffect = /** @type {HTMLElement | null} */ (container.querySelector(".weather-effect"));
  const heroHost = /** @type {HTMLElement} */ (container.closest(".index-hero") || container);
  // 先读取容器几何尺寸再插入 canvas，避免写入后立即触发强制同步重排。
  const initialRect = effectLayer.getBoundingClientRect();

  const canvas = document.createElement("canvas");
  canvas.className = "weather-v5-canvas";
  canvas.setAttribute("aria-hidden", "true");
  effectLayer.replaceChildren(canvas);

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.remove();
    return undefined;
  }

  const grainPattern = createGrainPattern(ctx);
  const timeZone = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch {
      return "";
    }
  })();
  const latDeg = estimateLatitudeFromTimezone(timeZone);
  const bootNow = new Date();

  const debugEnabled = Boolean(/** @type {{ SYS_WEATHER_DEBUG?: boolean }} */ (window).SYS_WEATHER_DEBUG);
  const debugParams = resolveWeatherDebugParams(window.location.search, debugEnabled);

  const worldDna = resolveWorldDna({
    worldMode: debugParams.world || container.dataset.weatherWorld,
    host: window.location.host || document.title || "sky-blog",
    now: bootNow,
  });
  const style = resolveWeatherStyle(debugParams.style || container.dataset.weatherStyle);
  const isQ = style === "qclay";

  const cached = container.dataset.weatherSource === "manual" ? null : readCachedWeatherRecord();
  let solar = computeSolarWindow(bootNow, latDeg, cached?.weather);
  const initial = resolveInitialWeatherState({
    source: container.dataset.weatherSource,
    preset: container.dataset.weatherPreset,
    cachedRecord: cached,
    debugPreview: debugParams.type,
    now: bootNow,
    solar,
  });

  let activeSource = initial.source;
  /** @type {WeatherType} */
  let activeType = initial.type;
  /** @type {Record<string, unknown> | null} */
  let activeRawData = initial.rawData;
  let targetAtmo = parseAtmosphereTarget(activeType, activeRawData);
  let seasonState = computeSeasonState(bootNow, latDeg, targetAtmo.temp, activeType);

  const moonPhase = computeMoonPhase(bootNow);
  const moonSprite = createMoonSprite(moonPhase.illumination, moonPhase.waxing, isQ);

  // 连续平滑插值的当前渲染值（异步天气返回时 1.2s 内丝滑过渡，绝不突变）
  const live = {
    overcast: targetAtmo.overcast,
    fog: targetAtmo.fog,
    precipIntensity: targetAtmo.precipIntensity,
    frost: seasonState.frost,
    windSpeedKmh: targetAtmo.windSpeedKmh,
    windDirX: /** @type {number} */ (targetAtmo.windDirX),
  };

  if (weatherEffect) {
    weatherEffect.className = `weather-effect weather-${activeType}`;
  }

  WTLogger.info("初始化 V5 天气微世界", {
    cacheKey: WEATHER_CACHE_KEY,
    source: activeSource,
    type: activeType,
    world: worldDna.world,
    side: worldDna.side,
    style,
    reason: initial.reason,
    latDeg,
    solar,
  });

  // 视口与交互状态
  let w = 1;
  let h = 1;
  let isMobile = false;
  let disposed = false;
  let inViewport = true;
  /** @type {Map<string, { key: string, grad: CanvasGradient }>} */
  const gradCache = new Map();

  /**
   * 按槽位复用 CanvasGradient，消除每帧原生渐变对象分配。
   * @param {string} slot
   * @param {string} key
   * @param {() => CanvasGradient} create
   */
  function getCachedGradient(slot, key, create) {
    const hit = gradCache.get(slot);
    if (hit && hit.key === key) return hit.grad;
    const grad = create();
    gradCache.set(slot, { key, grad });
    return grad;
  }

  function resetRenderCaches() {
    gradCache.clear();
  }
  /** @type {number | null} */
  let rafId = null;
  let lastFrameMs = 0;
  let elapsed = 0;
  let flashAlpha = 0;
  let nextFlashSec = 4.5;
  let nextMeteorSec = 8;

  // 用户手动交互状态（3-A：纯光影动作，不弹文字气泡）
  /** @type {boolean | null} */
  let manualLamp = null;
  let windmillAngle = 0;
  let windmillBoost = 0;
  let catHop = 0;
  let pointerNormX = 0.5;
  let smoothNormX = 0.5;
  let breezeX = 0;
  let breezeY = 0;
  let breezeVX = 0;
  let breezeVY = 0;
  let breezeTimer = 0;
  /** @type {{ x: number, y: number, rx: number, ry: number, scale: number } | null} */
  let landmarkHit = null;
  /** @type {{ x: number, y: number, r: number, isSun: boolean } | null} */
  let celHit = null;
  let celPulse = 0;
  /** @type {number | null} */
  let seaHorizonY = null;

  /** @type {{ id: number, x: number, yBase: number, layer: 0 | 1 | 2, scale: number, span: number, puffs: { x: number, y: number, r: number }[], speedMult: number, squish: number, wink: number, blinkOffset: number, moodBias: boolean, boltPhase: number, alpha: number }[]} */
  let clouds = [];
  let cloudSeq = 1;

  /** @type {{ x: number, y: number, r: number, phase: number, spd: number, op: number }[]} */
  let stars = [];
  /** @type {{ x: number, y: number, vx: number, vy: number, len: number, r: number, phase: number, op: number, ox: number, oy: number, kind: number }[]} */
  let particles = [];
  /** @type {{ kind: "meteor" | "bird" | "ripple" | "halo" | "burst" | "seed" | "smoke", x: number, y: number, vx: number, vy: number, r: number, phase: number, age: number, maxAge: number, color: string }[]} */
  let cameos = [];

  /** @param {number} seedBase @param {number} xPos @param {0 | 1 | 2} layer @param {number} [startAlpha] */
  function createCloud(seedBase, xPos, layer, startAlpha = 1) {
    const puffCount = 4 + Math.floor(seededRand(seedBase, 1) * 3);
    const sizeFactor = isMobile ? 0.66 : clamp(w / 1280, 0.78, 1.15);
    const layerScale = layer === 0 ? 0.58 : layer === 1 ? 0.82 : 1.0;
    const scale = layerScale * sizeFactor;
    const span = (58 + puffCount * 11) * scale;
    const puffs = [];
    for (let i = 0; i < puffCount; i++) {
      const t = puffCount === 1 ? 0.5 : i / (puffCount - 1);
      const px = (t - 0.5) * span;
      const arch = Math.sin((t * 0.84 + 0.08) * Math.PI);
      const r = (15 + arch * 17 + seededRand(seedBase, i + 4) * 6.5) * scale;
      const py = -arch * 11 * scale + (seededRand(seedBase, i + 12) - 0.5) * 3.2 * scale;
      puffs.push({ x: px, y: py, r });
    }
    const topSafe = isMobile ? 96 : clamp(h * 0.145, 102, 148);
    const bandSpread = isMobile ? 34 : clamp(h * 0.09, 44, 82);
    const yBase = topSafe + layer * (bandSpread * 0.34) + seededRand(seedBase, 21) * (bandSpread * 0.45);
    return {
      id: cloudSeq++,
      x: xPos,
      yBase,
      layer,
      scale,
      span,
      puffs,
      speedMult: layer === 0 ? 0.45 : layer === 1 ? 0.78 : 1.12,
      squish: 0,
      wink: 0,
      blinkOffset: seededRand(seedBase, 25) * 6,
      moodBias: seededRand(seedBase, 27) > 0.48,
      boltPhase: seededRand(seedBase, 29) * 3.4,
      alpha: startAlpha,
    };
  }

  function initClouds() {
    clouds = [];
    const desired = isMobile ? Math.min(3, targetAtmo.cloudCount) : targetAtmo.cloudCount;
    const stride = (w + 180) / Math.max(1, desired);
    for (let i = 0; i < desired; i++) {
      /** @type {0 | 1 | 2} */
      const layer = i % 3 === 0 ? 2 : i % 3 === 1 ? 1 : 0;
      const x = -50 + stride * (i + 0.38) + (seededRand(worldDna.seed + 53, i * 7) - 0.5) * stride * 0.28;
      clouds.push(createCloud(worldDna.seed + cloudSeq * 41, x, layer, 1));
    }
    clouds.sort((a, b) => a.layer - b.layer);
  }

  function syncCloudCount() {
    const desired = isMobile ? Math.min(3, targetAtmo.cloudCount) : targetAtmo.cloudCount;
    while (clouds.length < desired) {
      /** @type {0 | 1 | 2} */
      const layer = clouds.length % 3 === 0 ? 2 : clouds.length % 3 === 1 ? 1 : 0;
      const enterX = live.windDirX >= 0 ? -110 : w + 110;
      clouds.push(createCloud(worldDna.seed + cloudSeq * 47, enterX, layer, 0));
      clouds.sort((a, b) => a.layer - b.layer);
    }
    if (clouds.length > desired) {
      clouds.length = desired;
    }
  }

  function initStarsAndParticles() {
    stars = [];
    const starCount = isMobile ? 42 : 84;
    for (let i = 0; i < starCount; i++) {
      stars.push({
        x: seededRand(worldDna.seed + 17, i * 3 + 1) * w,
        y: seededRand(worldDna.seed + 17, i * 3 + 2) * h * 0.58,
        r: 0.75 + seededRand(worldDna.seed + 17, i * 3 + 3) * 1.55,
        phase: seededRand(worldDna.seed + 17, i * 5) * Math.PI * 2,
        spd: 0.8 + seededRand(worldDna.seed + 17, i * 7) * 1.5,
        op: 0.3 + seededRand(worldDna.seed + 17, i * 9) * 0.65,
      });
    }

    particles = [];
    const total = isMobile ? 54 : 108;
    for (let i = 0; i < total; i++) {
      const r1 = seededRand(worldDna.seed + 91, i * 3 + 1);
      const r2 = seededRand(worldDna.seed + 91, i * 3 + 2);
      const r3 = seededRand(worldDna.seed + 91, i * 3 + 3);
      particles.push({
        x: r1 * w,
        y: r2 * h,
        vx: (r3 - 0.5) * 10,
        vy: 0.65 + r3 * 0.85,
        len: 10 + r3 * 12,
        r: 1.6 + r3 * 2.8,
        phase: r1 * Math.PI * 2,
        op: 0.28 + r3 * 0.45,
        ox: 0,
        oy: 0,
        kind: i % 3,
      });
    }
  }

  /**
   * 广角天穹拱弧：云飘向屏幕正中时自然抬高，优雅避开居中标题与副标题。
   * @param {{ x: number, yBase: number, id: number }} c
   */
  function cloudRenderY(c) {
    const normX = clamp(c.x / Math.max(1, w), 0, 1);
    const lift = Math.sin(normX * Math.PI) * (isMobile ? 22 : clamp(h * 0.048, 28, 46));
    return c.yBase - lift + Math.sin(elapsed * 0.9 + c.id * 1.7) * 2.2;
  }

  /**
   * 带中央阅读谷地约束的确定性山脊/海岸样条高度函数。
   * @param {number} x
   * @param {number} baseY
   * @param {number} amp
   * @param {"left" | "right"} side
   * @param {number} seedOffset
   */
  function ridgeY(x, baseY, amp, side, seedOffset) {
    const t = clamp(x / Math.max(1, w), 0, 1);
    const primary =
      side === "right"
        ? Math.pow(clamp((t - 0.42) / 0.58, 0, 1), 1.32)
        : Math.pow(clamp((0.58 - t) / 0.58, 0, 1), 1.32);
    const echo =
      side === "right"
        ? Math.pow(clamp((0.28 - t) / 0.28, 0, 1), 1.65) * 0.28
        : Math.pow(clamp((t - 0.72) / 0.28, 0, 1), 1.65) * 0.28;
    const envelope = primary + echo;
    const ph1 = ((worldDna.seed + seedOffset * 13) % 100) * 0.1;
    const ph2 = ((worldDna.seed + seedOffset * 37) % 100) * 0.1;
    const n = Math.sin(t * 7.4 + ph1) * 0.16 + Math.sin(t * 14.8 + ph2) * 0.06;
    return baseY - (envelope * 0.88 + n * (0.2 + 0.8 * envelope)) * amp;
  }

  /**
   * @param {number} baseY @param {number} amp @param {"left" | "right"} side @param {number} seedOffset @param {string | CanvasGradient} fill @param {number} shiftX
   */
  function fillRidge(baseY, amp, side, seedOffset, fill, shiftX) {
    if (!ctx) return;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(-16, h + 4);
    const step = Math.max(10, Math.round(w / 72));
    for (let x = -16; x <= w + 16; x += step) {
      ctx.lineTo(x + shiftX, ridgeY(x, baseY, amp, side, seedOffset));
    }
    ctx.lineTo(w + 16, h + 4);
    ctx.closePath();
    ctx.fill();
  }

  /** @param {number} x @param {number} y @param {number} r @param {string} fill */
  function drawFourPointStar(x, y, r, fill) {
    if (!ctx) return;
    const inner = r * 0.28;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + inner, y - inner);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x + inner, y + inner);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - inner, y + inner);
    ctx.lineTo(x - r, y);
    ctx.lineTo(x - inner, y - inner);
    ctx.closePath();
    ctx.fill();
  }

  /**
   * 绘制云朵上的软萌 Q 表情（仅在 `qclay` 画风启用）。
   * @param {CloudMood} mood
   * @param {number} s
   * @param {boolean} winking
   * @param {boolean} blinking
   * @param {Rgb} faceRgb
   * @param {Rgb} cheekRgb
   */
  function drawCloudFace(mood, s, winking, blinking, faceRgb, cheekRgb) {
    if (!ctx) return;
    ctx.fillStyle = rgba(cheekRgb, 0.62);
    ctx.beginPath();
    ctx.ellipse(-13.5 * s, 5 * s, 4.8 * s, 2.8 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(13.5 * s, 5 * s, 4.8 * s, 2.8 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = rgba(faceRgb, 0.9);
    ctx.fillStyle = rgba(faceRgb, 0.9);
    ctx.lineWidth = 2 * s;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (winking) {
      ctx.beginPath();
      ctx.moveTo(-11 * s, -1.5 * s);
      ctx.lineTo(-6.2 * s, 1 * s);
      ctx.lineTo(-11 * s, 3.5 * s);
      ctx.moveTo(11 * s, -1.5 * s);
      ctx.lineTo(6.2 * s, 1 * s);
      ctx.lineTo(11 * s, 3.5 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 3.2 * s, 3.6 * s, 0.12 * Math.PI, 0.88 * Math.PI);
      ctx.stroke();
      return;
    }

    if (mood === "sleepy") {
      ctx.beginPath();
      ctx.arc(-8.5 * s, 0.5 * s, 2.9 * s, 0.14 * Math.PI, 0.86 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(8.5 * s, 0.5 * s, 2.9 * s, 0.14 * Math.PI, 0.86 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 5 * s, 1.8 * s, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (mood === "smile") {
      ctx.beginPath();
      ctx.arc(-8.5 * s, 2 * s, 2.9 * s, 1.14 * Math.PI, 1.86 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(8.5 * s, 2 * s, 2.9 * s, 1.14 * Math.PI, 1.86 * Math.PI);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 3 * s, 3.5 * s, 0.14 * Math.PI, 0.86 * Math.PI);
      ctx.stroke();
      return;
    }

    if (mood === "grump") {
      ctx.beginPath();
      ctx.moveTo(-11.5 * s, -3.5 * s);
      ctx.lineTo(-5.8 * s, -1.2 * s);
      ctx.moveTo(11.5 * s, -3.5 * s);
      ctx.lineTo(5.8 * s, -1.2 * s);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-8.2 * s, 1.2 * s, 2.2 * s, 0, Math.PI * 2);
      ctx.arc(8.2 * s, 1.2 * s, 2.2 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-4.4 * s, 5.4 * s);
      ctx.quadraticCurveTo(-2.1 * s, 3.2 * s, 0, 5.4 * s);
      ctx.quadraticCurveTo(2.1 * s, 3.2 * s, 4.4 * s, 5.4 * s);
      ctx.stroke();
      return;
    }

    // happy / daydream / pout（支持自然眨眼）
    if (blinking) {
      ctx.beginPath();
      ctx.moveTo(-11 * s, 0.5 * s);
      ctx.lineTo(-6 * s, 0.5 * s);
      ctx.moveTo(6 * s, 0.5 * s);
      ctx.lineTo(11 * s, 0.5 * s);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(-8.5 * s, 0.2 * s, 2.4 * s, 0, Math.PI * 2);
      ctx.arc(8.5 * s, 0.2 * s, 2.4 * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(-7.7 * s, -0.6 * s, 0.85 * s, 0, Math.PI * 2);
      ctx.arc(9.3 * s, -0.6 * s, 0.85 * s, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.beginPath();
    if (mood === "pout") {
      ctx.arc(0, 6.2 * s, 3.2 * s, 1.16 * Math.PI, 1.84 * Math.PI);
    } else if (mood === "daydream") {
      ctx.moveTo(-3.2 * s, 4.4 * s);
      ctx.quadraticCurveTo(0, 5.6 * s, 3.2 * s, 4.4 * s);
    } else {
      ctx.arc(0, 3 * s, 3.4 * s, 0.14 * Math.PI, 0.86 * Math.PI);
    }
    ctx.stroke();
  }

  /**
   * 绘制单朵程序化立体云（含随太阳方向变化的受光亮边、Q 版闪电/水珠与表情）。
   * @param {(typeof clouds)[number]} c
   * @param {ReturnType<typeof samplePalette>} pal
   * @param {number} celX
   * @param {boolean} isDay
   * @param {number} shiftX
   */
  function drawCloud(c, pal, celX, isDay, shiftX) {
    if (!ctx || c.alpha <= 0.01) return;
    const ry = cloudRenderY(c);
    const s = c.scale;
    const isRain = activeType === "rainy";
    const isStorm = activeType === "stormy";

    ctx.save();
    ctx.globalAlpha = c.alpha * (c.layer === 0 ? 0.78 : c.layer === 1 ? 0.92 : 0.98);
    ctx.translate(c.x + shiftX, ry);

    if (c.squish > 0.004) {
      const amt = Math.sin(c.squish * Math.PI * 3) * c.squish * 0.22;
      ctx.scale(1 + amt, 1 - amt);
    }

    // 雷暴前景云下方挂小闪电
    if (isStorm && c.layer === 2) {
      const cycle = (elapsed + c.boltPhase) % 3.4;
      const bAlpha = cycle > 2.45 && cycle < 2.95 ? 0.96 : 0.34;
      ctx.save();
      ctx.globalAlpha *= bAlpha;
      ctx.fillStyle = "#ffd95e";
      ctx.strokeStyle = "#d98a12";
      ctx.lineWidth = 1.2 * s;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(-1 * s, 14 * s);
      ctx.lineTo(-10 * s, 31 * s);
      ctx.lineTo(-1 * s, 31 * s);
      ctx.lineTo(-6 * s, 47 * s);
      ctx.lineTo(12 * s, 26 * s);
      ctx.lineTo(2 * s, 26 * s);
      ctx.lineTo(9 * s, 14 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 雨天 Q 萌云下方轻挂圆润水珠
    if (isQ && isRain && c.layer >= 1) {
      ctx.fillStyle = "rgba(186, 230, 253, 0.86)";
      for (let d = -1; d <= 1; d++) {
        const dropOff = ((elapsed * 0.9 + c.id + d * 0.33) % 1) * 8 * s;
        const dx = d * 18 * s;
        const dy = 20 * s + dropOff;
        ctx.beginPath();
        ctx.moveTo(dx, dy - 5 * s);
        ctx.quadraticCurveTo(dx - 3.6 * s, dy + 1 * s, dx, dy + 3.2 * s);
        ctx.quadraticCurveTo(dx + 3.6 * s, dy + 1 * s, dx, dy - 5 * s);
        ctx.fill();
      }
    }

    // 柔和云底阴影（按云朵色值缓存渐变，避免每帧重复分配）
    const shadTop = rgba(pal.top, isDay ? 0.14 : 0.3);
    const shadKey = `${shadTop}|${s.toFixed(3)}|${c.span.toFixed(1)}`;
    let shad = /** @type {CanvasGradient | undefined} */ (/** @type {Record<string, unknown>} */ (c)._shadG);
    if (!shad || /** @type {Record<string, unknown>} */ (c)._shadKey !== shadKey) {
      shad = ctx.createRadialGradient(0, 22 * s, 4 * s, 0, 22 * s, c.span * 0.68);
      shad.addColorStop(0, shadTop);
      shad.addColorStop(1, rgba(pal.top, 0));
      /** @type {Record<string, unknown>} */ (c)._shadG = shad;
      /** @type {Record<string, unknown>} */ (c)._shadKey = shadKey;
    }
    ctx.fillStyle = shad;
    ctx.beginPath();
    ctx.ellipse(0, 22 * s, c.span * 0.68, 9 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    // 朝向太阳/月亮的柔和受光边缘
    const sunDir = celX >= c.x ? 1 : -1;
    ctx.fillStyle = rgba(pal.rim, isDay ? 0.72 : 0.32);
    ctx.beginPath();
    for (const p of c.puffs) {
      ctx.moveTo(p.x + sunDir * 2.2 * s + p.r * 1.01, p.y - 2 * s);
      ctx.arc(p.x + sunDir * 2.2 * s, p.y - 2 * s, p.r * 1.01, 0, Math.PI * 2);
    }
    ctx.fill();

    // 云体立体渐变（按色板与缩放缓存）
    const cTop = rgba(pal.cloudTop);
    const cMid = rgba(pal.cloudMid);
    const cBot = rgba(pal.cloudBot);
    const bgKey = `${cTop}|${cMid}|${cBot}|${s.toFixed(3)}`;
    let bg = /** @type {CanvasGradient | undefined} */ (/** @type {Record<string, unknown>} */ (c)._bgG);
    if (!bg || /** @type {Record<string, unknown>} */ (c)._bgKey !== bgKey) {
      bg = ctx.createLinearGradient(0, -30 * s, 0, 18 * s);
      bg.addColorStop(0, cTop);
      bg.addColorStop(0.62, cMid);
      bg.addColorStop(1, cBot);
      /** @type {Record<string, unknown>} */ (c)._bgG = bg;
      /** @type {Record<string, unknown>} */ (c)._bgKey = bgKey;
    }
    ctx.fillStyle = bg;
    ctx.beginPath();
    for (const p of c.puffs) {
      ctx.moveTo(p.x + p.r, p.y);
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    }
    const first = c.puffs[0];
    const last = c.puffs[c.puffs.length - 1];
    const bx = first.x - first.r * 0.45;
    const bw = last.x - first.x + (first.r + last.r) * 0.45;
    ctx.fill();
    roundRectPath(ctx, bx, -3 * s, bw, 19 * s, 9.5 * s);
    ctx.fill();

    if (isQ) {
      // 软萌云泥顶部高光斑
      const midPuff = c.puffs[Math.floor(c.puffs.length / 2)];
      ctx.save();
      ctx.translate(midPuff.x - 4 * s, midPuff.y - midPuff.r * 0.46);
      ctx.rotate(-0.22);
      ctx.fillStyle = `rgba(255, 255, 255, ${isDay ? 0.62 : 0.24})`;
      ctx.beginPath();
      ctx.ellipse(0, 0, midPuff.r * 0.5, midPuff.r * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (c.layer >= 1) {
        const mood = !isDay ? "sleepy" : targetAtmo.mood === "happy" && c.moodBias ? "smile" : targetAtmo.mood;
        const blinkCycle = (elapsed + c.blinkOffset) % 5.4;
        const blinking = blinkCycle > 5.2;
        drawCloudFace(mood, s * 0.96, c.wink > 0, blinking, pal.face, pal.cheek);
      }
    } else {
      // 治愈绘本风：克制的底边柔影折线
      ctx.strokeStyle = rgba(pal.cloudBot, 0.55);
      ctx.lineWidth = 3.2 * s;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(bx + 12 * s, 11.5 * s);
      ctx.quadraticCurveTo(0, 14.5 * s, bx + bw - 12 * s, 11.5 * s);
      ctx.stroke();
    }

    ctx.restore();
  }

  /**
   * 绘制小雪人（仅 `snowy` 时点缀在小屋/风车旁）。
   * @param {number} x @param {number} y @param {number} s
   */
  function drawSnowman(x, y, s) {
    if (!ctx) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    ctx.fillStyle = "rgba(56, 84, 114, 0.22)";
    ctx.beginPath();
    ctx.ellipse(0, 1, 13, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#b9cfe3";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, -9, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -24, 7.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 红围巾
    ctx.fillStyle = "#ee8181";
    roundRectPath(ctx, -7, -18.5, 14, 3.8, 1.9);
    ctx.fill();
    roundRectPath(ctx, 2, -16, 3.4, 6.5, 1.6);
    ctx.fill();
    // 小脸
    ctx.fillStyle = "#41546b";
    ctx.beginPath();
    ctx.arc(-2.6, -25, 1.1, 0, Math.PI * 2);
    ctx.arc(2.6, -25, 1.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ff9d4d";
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(4.2, -23.1);
    ctx.lineTo(0, -22.2);
    ctx.closePath();
    ctx.fill();
    // 针织帽
    ctx.fillStyle = "#76a6d4";
    ctx.beginPath();
    ctx.arc(0, -29, 7, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = "#ee8181";
    roundRectPath(ctx, -7.8, -30.5, 15.6, 3, 1.5);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(0, -36.5, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /**
   * 绘制 4 种精选不对称微世界 + `sky`。
   * @param {ReturnType<typeof samplePalette>} pal
   * @param {number} celX
   * @param {boolean} isDay
   * @param {number} shiftX
   */
  function drawWorld(pal, celX, isDay, shiftX) {
    if (!ctx) return;
    const world = worldDna.world;
    const side = worldDna.side;
    const isSnow = activeType === "snowy" || live.frost > 0.65;
    const autoLit = !isDay || pal.twilight > 0.25 || live.overcast > 0.55 || live.fog > 0.35 || isSnow;
    const lit = manualLamp !== null ? manualLamp : autoLit;
    const ps = isMobile ? 0.78 : clamp(w / 1280, 0.88, 1.16);
    const lx = side === "left" ? w * (isMobile ? 0.19 : 0.135) + shiftX : w * (isMobile ? 0.81 : 0.865) + shiftX;
    const horizonY = isMobile ? h - clamp(h * 0.425, 252, 304) : h - clamp(h * 0.375, 244, 338);

    seaHorizonY = null;
    landmarkHit = null;

    if (world === "sky") {
      // 纯净天空：底部柔雾云海托底，随后继续叠加统一的 dockVeil 保证原生「瞬间」白字清晰
      const mistKey = `${horizonY}|${h}|${rgba(pal.bot, 0)}|${rgba(pal.hillFar, 0.26)}|${rgba(pal.hillNear, 0.52)}`;
      const mistG = getCachedGradient("mist", mistKey, () => {
        const g = ctx.createLinearGradient(0, horizonY - 24, 0, h);
        g.addColorStop(0, rgba(pal.bot, 0));
        g.addColorStop(0.5, rgba(pal.hillFar, 0.26));
        g.addColorStop(1, rgba(pal.hillNear, 0.52));
        return g;
      });
      ctx.fillStyle = mistG;
      ctx.fillRect(0, horizonY - 24, w, h - horizonY + 24);
    } else if (world === "coast") {
      seaHorizonY = horizonY;
      // 对岸远岛剪影
      const oppX = side === "left" ? w * 0.8 : w * 0.2;
      ctx.fillStyle = rgba(pal.hillFar, 0.58);
      ctx.beginPath();
      ctx.moveTo(oppX - 130 * ps, horizonY + 1);
      ctx.quadraticCurveTo(oppX, horizonY - (28 + (worldDna.seed % 16)) * ps, oppX + 135 * ps, horizonY + 1);
      ctx.closePath();
      ctx.fill();

      // 海面渐变
      const seaTop = rgba(lerpRgb(pal.sea, pal.bot, 0.18));
      const seaMid = rgba(pal.sea);
      const seaBot = rgba(lerpRgb(pal.sea, [12, 26, 48], 0.42));
      const seaG = getCachedGradient("sea", `${horizonY}|${h}|${seaTop}|${seaMid}|${seaBot}`, () => {
        const g = ctx.createLinearGradient(0, horizonY, 0, h);
        g.addColorStop(0, seaTop);
        g.addColorStop(0.45, seaMid);
        g.addColorStop(1, seaBot);
        return g;
      });
      ctx.fillStyle = seaG;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      // 实时追踪太阳/月亮 X 位置的海面波光（逐行柔和衰减 + 轻微错位，避免生硬平行杠）
      if (live.overcast < 0.78) {
        const shimX = clamp(celX, 48, w - 48);
        const baseAlpha = (isDay ? 0.44 : 0.34) * (1 - live.overcast * 0.7);
        for (let r = 0; r < 8; r++) {
          const fade = Math.pow(1 - r / 8, 1.35);
          const ry = horizonY + 7 + r * 9.5;
          const rw = (38 - r * 3.1 + Math.sin(elapsed * 2.1 + r * 1.6) * 6.5) * ps;
          const rx = shimX - rw / 2 + Math.sin(elapsed * 1.2 + r * 2.4) * (7 + r * 1.4);
          ctx.fillStyle = rgba(pal.rim, baseAlpha * fade);
          roundRectPath(ctx, rx, ry, Math.max(8, rw), 2.1, 1.05);
          ctx.fill();
        }
      }

      // 远海极小帆船（随真实风向慢渡）
      const sailSpan = w + 100;
      const rawBoat = (elapsed * 6.5 * live.windDirX + (worldDna.seed % 500)) % sailSpan;
      const boatX = (rawBoat + sailSpan) % sailSpan - 50;
      if (Math.abs(boatX - lx) > 120 * ps) {
        ctx.fillStyle = rgba(pal.hillNear, 0.65);
        ctx.beginPath();
        ctx.moveTo(boatX - 8 * ps, horizonY - 0.5);
        ctx.lineTo(boatX + 8 * ps, horizonY - 0.5);
        ctx.lineTo(boatX + 5.5 * ps, horizonY + 2.6 * ps);
        ctx.lineTo(boatX - 5.5 * ps, horizonY + 2.6 * ps);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = rgba(pal.wall, 0.82);
        ctx.beginPath();
        ctx.moveTo(boatX, horizonY - 14 * ps);
        ctx.lineTo(boatX + 7 * live.windDirX * ps, horizonY - 1.5 * ps);
        ctx.lineTo(boatX - 1 * live.windDirX * ps, horizonY - 1.5 * ps);
        ctx.closePath();
        ctx.fill();
      }

      // 单侧礁石海角
      const capeAmp = isMobile ? 54 : 74;
      const capeBase = horizonY + (isMobile ? 28 : 40);
      const capeTop = rgba(pal.hillMid);
      const capeBot = rgba(pal.hillNear);
      const capeG = getCachedGradient("cape", `${capeBase}|${capeAmp}|${h}|${capeTop}|${capeBot}`, () => {
        const g = ctx.createLinearGradient(0, capeBase - capeAmp, 0, h);
        g.addColorStop(0, capeTop);
        g.addColorStop(1, capeBot);
        return g;
      });
      fillRidge(capeBase, capeAmp, side, 11, capeG, shiftX);

      const by = ridgeY(lx - shiftX, capeBase, capeAmp, side, 11) + 4 * ps;
      landmarkHit = { x: lx, y: by - 36 * ps, rx: 52 * ps, ry: 56 * ps, scale: ps };

      ctx.save();
      ctx.translate(lx, by);
      ctx.scale(ps, ps);

      // 灯塔光束（夜/黄昏/雨/雾/雪或手动点亮时温柔呼吸扫光）
      if (lit) {
        const dir = side === "left" ? 1 : -1;
        const pulse = 0.24 + 0.1 * Math.sin(elapsed * 1.9);
        const tilt = Math.sin(elapsed * 0.7) * 14;
        const beamBase = getCachedGradient("beam", `${dir}`, () => {
          const g = ctx.createLinearGradient(0, 0, dir * 320, 0);
          g.addColorStop(0, "rgba(255, 242, 178, 1)");
          g.addColorStop(1, "rgba(255, 242, 178, 0)");
          return g;
        });
        ctx.save();
        ctx.translate(0, -58);
        ctx.globalAlpha = pulse;
        ctx.fillStyle = beamBase;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(dir * 320, -50 + tilt);
        ctx.lineTo(dir * 320, 46 + tilt);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        const lampHalo = getCachedGradient("lampHalo", "static", () => {
          const g = ctx.createRadialGradient(0, -58, 2, 0, -58, 26);
          g.addColorStop(0, "rgba(255, 238, 162, 0.72)");
          g.addColorStop(1, "rgba(255, 238, 162, 0)");
          return g;
        });
        ctx.fillStyle = lampHalo;
        ctx.beginPath();
        ctx.arc(0, -58, 26, 0, Math.PI * 2);
        ctx.fill();
      }

      // 着地阴影
      ctx.fillStyle = "rgba(15, 28, 44, 0.18)";
      ctx.beginPath();
      ctx.ellipse(side === "left" ? -4 : 4, 2, 34, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // 守塔人小屋
      const kx = side === "left" ? -23 : 23;
      ctx.fillStyle = rgba(pal.wall);
      roundRectPath(ctx, kx - 11, -13, 22, 14, 2.5);
      ctx.fill();
      ctx.fillStyle = rgba(pal.roof);
      ctx.beginPath();
      ctx.moveTo(kx - 14, -12);
      ctx.lineTo(kx, -24);
      ctx.lineTo(kx + 14, -12);
      ctx.closePath();
      ctx.fill();
      if (isSnow) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(kx - 13, -13);
        ctx.lineTo(kx, -24);
        ctx.lineTo(kx + 13, -13);
        ctx.quadraticCurveTo(kx, -10, kx - 13, -13);
        ctx.fill();
      }
      ctx.fillStyle = lit ? "#ffe382" : "#a8cbe3";
      roundRectPath(ctx, kx - 3.5, -8, 7, 6, 1.5);
      ctx.fill();

      // 红白灯塔主体
      ctx.fillStyle = rgba(pal.wall);
      ctx.beginPath();
      ctx.moveTo(-12, 2);
      ctx.lineTo(-7.5, -50);
      ctx.lineTo(7.5, -50);
      ctx.lineTo(12, 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = rgba(pal.roof);
      ctx.beginPath();
      ctx.moveTo(-10.1, -17);
      ctx.lineTo(-8.8, -32);
      ctx.lineTo(8.8, -32);
      ctx.lineTo(10.1, -17);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = rgba(pal.hillNear);
      roundRectPath(ctx, -10.5, -53, 21, 3.8, 1.8);
      ctx.fill();
      ctx.fillStyle = lit ? "#ffe992" : "#cfe6f7";
      roundRectPath(ctx, -6.5, -63, 13, 10, 2);
      ctx.fill();
      ctx.fillStyle = rgba(pal.roof);
      ctx.beginPath();
      ctx.moveTo(-10, -63);
      ctx.lineTo(0, -73);
      ctx.lineTo(10, -63);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = rgba(pal.wall);
      ctx.beginPath();
      ctx.arc(0, -74, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (world === "alpine") {
      // 层叠云谷：3 层大气透视远山 + 远峰积雪棱光 + 谷雾 + 松林与暖灯小木屋
      const opp = side === "left" ? "right" : "left";
      fillRidge(horizonY + 14, isMobile ? 76 : 114, opp, 3, rgba(pal.hillFar, 0.84), shiftX * 0.35);
      // 远处尖润雪峰剪影（强化云谷层次感，区别于原野平缓草坡）
      const pkX = opp === "right" ? w * 0.82 : w * 0.18;
      const pkBase = horizonY + 18;
      const pkH = isMobile ? 64 : 102;
      ctx.fillStyle = rgba(lerpRgb(pal.hillFar, pal.mid, 0.14), 0.72);
      ctx.beginPath();
      ctx.moveTo(pkX - pkH * 1.45, pkBase);
      ctx.quadraticCurveTo(pkX - pkH * 0.35, pkBase - pkH * 0.72, pkX, pkBase - pkH);
      ctx.quadraticCurveTo(pkX + pkH * 0.38, pkBase - pkH * 0.68, pkX + pkH * 1.4, pkBase);
      ctx.closePath();
      ctx.fill();
      if (isSnow || seasonState.season === "winter") {
        ctx.fillStyle = `rgba(255, 255, 255, ${(isSnow ? 0.42 : 0.22).toFixed(2)})`;
        ctx.beginPath();
        ctx.moveTo(pkX - pkH * 0.46, pkBase - pkH * 0.64);
        ctx.quadraticCurveTo(pkX - pkH * 0.18, pkBase - pkH * 0.88, pkX, pkBase - pkH);
        ctx.quadraticCurveTo(pkX + pkH * 0.18, pkBase - pkH * 0.86, pkX + pkH * 0.44, pkBase - pkH * 0.64);
        ctx.quadraticCurveTo(pkX + pkH * 0.12, pkBase - pkH * 0.56, pkX, pkBase - pkH * 0.66);
        ctx.quadraticCurveTo(pkX - pkH * 0.14, pkBase - pkH * 0.55, pkX - pkH * 0.46, pkBase - pkH * 0.64);
        ctx.closePath();
        ctx.fill();
      }

      // 柔和谷雾丝带
      const fogMid = rgba(pal.cloudTop, isDay ? 0.24 + live.fog * 0.22 : 0.08 + live.fog * 0.1);
      const fogBot0 = rgba(pal.bot, 0);
      const fogBand = getCachedGradient("fogBand", `${horizonY}|${fogBot0}|${fogMid}`, () => {
        const g = ctx.createLinearGradient(0, horizonY - 12, 0, horizonY + 58);
        g.addColorStop(0, fogBot0);
        g.addColorStop(0.5, fogMid);
        g.addColorStop(1, fogBot0);
        return g;
      });
      ctx.fillStyle = fogBand;
      ctx.fillRect(0, horizonY - 12, w, 70);

      fillRidge(horizonY + 26, isMobile ? 68 : 98, side, 19, rgba(pal.hillMid, 0.94), shiftX * 0.65);

      const nearBase = horizonY + (isMobile ? 42 : 56);
      const nearAmp = isMobile ? 54 : 78;
      const nearTop = rgba(pal.hillNear);
      const nearBot = rgba(lerpRgb(pal.hillNear, [12, 22, 38], 0.35));
      const nearG = getCachedGradient("alpineNear", `${nearBase}|${nearAmp}|${h}|${nearTop}|${nearBot}`, () => {
        const g = ctx.createLinearGradient(0, nearBase - nearAmp, 0, h);
        g.addColorStop(0, nearTop);
        g.addColorStop(1, nearBot);
        return g;
      });
      fillRidge(nearBase, nearAmp, side, 37, nearG, shiftX);

      const by = ridgeY(lx - shiftX, nearBase, nearAmp, side, 37) + 4 * ps;
      landmarkHit = { x: lx, y: by - 26 * ps, rx: 64 * ps, ry: 44 * ps, scale: ps };

      ctx.save();
      ctx.translate(lx, by);
      ctx.scale(ps, ps);
      // 针叶松林群
      for (const p of [
        { x: -42, y: 2, sc: 0.9 },
        { x: -27, y: 0, sc: 1.08 },
        { x: 26, y: 1, sc: 1.05 },
        { x: 42, y: 3, sc: 0.82 },
      ]) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.scale(p.sc, p.sc);
        ctx.fillStyle = "#6c5548";
        ctx.fillRect(-2, -6, 4, 8);
        ctx.fillStyle = rgba(pal.treeA);
        ctx.beginPath();
        ctx.moveTo(0, -34);
        ctx.lineTo(-11, -14);
        ctx.lineTo(11, -14);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(0, -23);
        ctx.lineTo(-14, -3);
        ctx.lineTo(14, -3);
        ctx.closePath();
        ctx.fill();
        if (isSnow) {
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.moveTo(0, -34);
          ctx.lineTo(-5.8, -23.5);
          ctx.quadraticCurveTo(0, -20.5, 5.8, -23.5);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
      // 山谷小木屋
      ctx.fillStyle = rgba(pal.roof);
      roundRectPath(ctx, 8, -32, 6, 13, 1.5);
      ctx.fill();
      if (lit) {
        for (let k = 0; k < 2; k++) {
          const sp = (elapsed * 0.28 + k * 0.5) % 1;
          ctx.fillStyle = `rgba(255,255,255,${((1 - sp) * 0.42).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(11 + sp * 11 * live.windDirX, -35 - sp * 18, 3 + sp * 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.fillStyle = rgba(pal.wall);
      roundRectPath(ctx, -18, -19, 36, 21, 3);
      ctx.fill();
      ctx.fillStyle = rgba(pal.roof);
      ctx.beginPath();
      ctx.moveTo(-24, -17);
      ctx.lineTo(0, -37);
      ctx.lineTo(24, -17);
      ctx.closePath();
      ctx.fill();
      if (isSnow) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(-22.5, -18);
        ctx.lineTo(0, -37);
        ctx.lineTo(22.5, -18);
        ctx.quadraticCurveTo(10, -13, 0, -19);
        ctx.quadraticCurveTo(-10, -13, -22.5, -18);
        ctx.fill();
      }
      ctx.fillStyle = "#9c7258";
      roundRectPath(ctx, -11, -9, 8.5, 11, 4);
      ctx.fill();
      if (lit) {
        const wg = getCachedGradient("alpineWin", "static", () => {
          const g = ctx.createRadialGradient(6, -8, 1, 6, -8, 18);
          g.addColorStop(0, "rgba(255, 224, 122, 0.58)");
          g.addColorStop(1, "rgba(255, 224, 122, 0)");
          return g;
        });
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.arc(6, -8, 18, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = lit ? "#ffe282" : "#a8cbe3";
      roundRectPath(ctx, 1, -13, 10, 9.5, 2);
      ctx.fill();
      if (activeType === "snowy") drawSnowman(-15, 2, 0.58);
      ctx.restore();
    } else if (world === "meadow") {
      // 原野风车：柔和双层草坡 + 随真实风速转动的风车 + 孤树
      const opp = side === "left" ? "right" : "left";
      fillRidge(horizonY + 26, isMobile ? 42 : 58, opp, 7, rgba(pal.hillFar, 0.86), shiftX * 0.4);
      const nearBase = horizonY + (isMobile ? 36 : 48);
      const nearAmp = isMobile ? 48 : 68;
      const mTop = rgba(pal.hillMid);
      const mMid = rgba(pal.hillNear);
      const mBot = rgba(lerpRgb(pal.hillNear, [14, 28, 40], 0.3));
      const nearG = getCachedGradient("meadowNear", `${nearBase}|${nearAmp}|${h}|${mTop}|${mMid}|${mBot}`, () => {
        const g = ctx.createLinearGradient(0, nearBase - nearAmp, 0, h);
        g.addColorStop(0, mTop);
        g.addColorStop(0.55, mMid);
        g.addColorStop(1, mBot);
        return g;
      });
      fillRidge(nearBase, nearAmp, side, 23, nearG, shiftX);

      const by = ridgeY(lx - shiftX, nearBase, nearAmp, side, 23) + 4 * ps;
      landmarkHit = { x: lx, y: by - 34 * ps, rx: 56 * ps, ry: 54 * ps, scale: ps };

      ctx.save();
      ctx.translate(lx, by);
      ctx.scale(ps, ps);

      ctx.fillStyle = "rgba(18, 36, 46, 0.14)";
      ctx.beginPath();
      ctx.ellipse(0, 2, 48, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      // 孤树（随微风轻晃树冠）
      const sway = Math.sin(elapsed * (1.2 + live.windSpeedKmh * 0.04)) * clamp(live.windSpeedKmh * 0.06, 0.4, 2.2);
      const tx = side === "left" ? -36 : 36;
      ctx.fillStyle = "#7f6352";
      roundRectPath(ctx, tx - 2.5, -18, 5, 20, 2.4);
      ctx.fill();
      ctx.fillStyle = rgba(pal.treeA);
      ctx.beginPath();
      ctx.arc(tx + sway, -28, 15.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgba(pal.treeB);
      ctx.beginPath();
      ctx.arc(tx + sway + 8, -22, 10, 0, Math.PI * 2);
      ctx.fill();
      if (isSnow) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(tx + sway, -31, 13.5, Math.PI * 1.08, Math.PI * 1.92);
        ctx.fill();
      }

      // 角落极简小花（低温时柔和淡隐）
      if (live.frost < 0.45 && (seasonState.season === "spring" || seasonState.season === "summer")) {
        const fa = (1 - live.frost / 0.45) * 0.9;
        for (const fl of [
          { x: -20, y: -2, c: "#fff5f7" },
          { x: 22, y: -1, c: "#fef3c7" },
          { x: 30, y: 1, c: "#ffe4e9" },
        ]) {
          ctx.fillStyle = fl.c;
          ctx.globalAlpha = fa;
          ctx.beginPath();
          ctx.arc(fl.x, fl.y, 2.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#ffe074";
          ctx.beginPath();
          ctx.arc(fl.x, fl.y, 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      // 风车塔身
      ctx.fillStyle = rgba(pal.wall);
      ctx.beginPath();
      ctx.moveTo(-14, 2);
      ctx.lineTo(-9, -38);
      ctx.lineTo(9, -38);
      ctx.lineTo(14, 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = rgba(pal.roof);
      ctx.beginPath();
      ctx.moveTo(-14, -37);
      ctx.lineTo(0, -51);
      ctx.lineTo(14, -37);
      ctx.closePath();
      ctx.fill();
      if (isSnow) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(-12.5, -38);
        ctx.lineTo(0, -51);
        ctx.lineTo(12.5, -38);
        ctx.quadraticCurveTo(0, -33, -12.5, -38);
        ctx.fill();
      }
      if (lit) {
        const wg = getCachedGradient("meadowWin", "static", () => {
          const g = ctx.createRadialGradient(0, -14, 1, 0, -14, 15);
          g.addColorStop(0, "rgba(255, 224, 122, 0.56)");
          g.addColorStop(1, "rgba(255, 224, 122, 0)");
          return g;
        });
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.arc(0, -14, 15, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = lit ? "#ffe282" : "#b5d6ee";
      roundRectPath(ctx, -4.2, -20, 8.4, 11, 4.2);
      ctx.fill();

      // 随真实风速 + 点击助推旋转的叶片
      ctx.save();
      ctx.translate(0, -37);
      ctx.rotate(windmillAngle);
      ctx.fillStyle = "#fffaf2";
      ctx.strokeStyle = rgba(pal.hillMid, 0.55);
      ctx.lineWidth = 1;
      for (let b = 0; b < 4; b++) {
        ctx.rotate(Math.PI / 2);
        roundRectPath(ctx, -3, -32, 6, 32, 3);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = rgba(pal.roof);
      ctx.beginPath();
      ctx.arc(0, 0, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (activeType === "snowy") drawSnowman(side === "left" ? 26 : -26, 2, 0.58);
      ctx.restore();
    } else {
      // rooftop（屋檐晚风）：远处淡雅天际线 + 单侧日系错落屋顶 + 阁楼暖窗 + 檐上小猫 + 电线杆
      const deckY = horizonY + 16;
      const townDark = lerpRgb(pal.hillNear, [20, 30, 52], 0.45);
      const townFar = lerpRgb(pal.hillFar, pal.bot, 0.36);

      // 远处微弱天际线剪影
      ctx.fillStyle = rgba(townFar, 0.42);
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let bx = 0; bx <= w; bx += 42) {
        const bh = 6 + Math.floor(seededRand(worldDna.seed + 61, bx) * 16);
        const midSuppress = Math.abs(bx / w - 0.5) < 0.24 ? 0.35 : 1;
        const y = deckY - bh * midSuppress;
        ctx.lineTo(bx, y);
        ctx.lineTo(bx + 36, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      // 底部稳重屋面基座
      const baseTop = rgba(townDark);
      const baseBot = rgba(lerpRgb(townDark, [10, 16, 30], 0.48));
      const baseG = getCachedGradient("rooftopBase", `${deckY}|${h}|${baseTop}|${baseBot}`, () => {
        const g = ctx.createLinearGradient(0, deckY, 0, h);
        g.addColorStop(0, baseTop);
        g.addColorStop(1, baseBot);
        return g;
      });
      ctx.fillStyle = baseG;
      ctx.fillRect(0, deckY, w, h - deckY);

      const dir = side === "left" ? 1 : -1;
      const rx = side === "left" ? w * (isMobile ? 0.2 : 0.14) + shiftX : w * (isMobile ? 0.8 : 0.86) + shiftX;
      landmarkHit = { x: rx, y: deckY - 28 * ps, rx: 86 * ps, ry: 50 * ps, scale: ps };

      ctx.save();
      ctx.translate(rx, deckY);
      ctx.scale(ps, ps);

      // 纤细电线杆与悬链线
      const poleX = dir * 92;
      ctx.strokeStyle = rgba(townDark, 0.92);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(poleX, 4);
      ctx.lineTo(poleX, -76);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(poleX - 13, -67);
      ctx.lineTo(poleX + 13, -67);
      ctx.moveTo(poleX - 10, -58);
      ctx.lineTo(poleX + 10, -58);
      ctx.stroke();
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(townDark, 0.42);
      ctx.beginPath();
      ctx.moveTo(poleX, -67);
      ctx.quadraticCurveTo(poleX - dir * 48, -50, -dir * 16, -42);
      ctx.moveTo(poleX, -58);
      ctx.quadraticCurveTo(poleX - dir * 56, -41, -dir * 26, -34);
      ctx.stroke();

      // 后排高屋顶
      ctx.fillStyle = rgba(townDark);
      ctx.fillRect(-10, -34, 68, 36);
      ctx.fillStyle = rgba(pal.roof);
      ctx.beginPath();
      ctx.moveTo(-18, -32);
      ctx.lineTo(24, -60);
      ctx.lineTo(66, -32);
      ctx.closePath();
      ctx.fill();
      if (isSnow) {
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(-16, -33);
        ctx.lineTo(24, -60);
        ctx.lineTo(64, -33);
        ctx.quadraticCurveTo(24, -27, -16, -33);
        ctx.fill();
      }
      // 烟囱与炊烟
      ctx.fillStyle = rgba(townDark);
      ctx.fillRect(36, -58, 7, 15);
      if (lit) {
        for (let k = 0; k < 2; k++) {
          const sp = (elapsed * 0.28 + k * 0.5) % 1;
          ctx.fillStyle = `rgba(255,255,255,${((1 - sp) * 0.36).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(40 + sp * 12 * live.windDirX, -61 - sp * 18, 3 + sp * 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 前排低屋顶 + 阁楼老虎窗
      ctx.fillStyle = rgba(townDark);
      ctx.fillRect(-66, -24, 64, 26);
      ctx.fillStyle = rgba(lerpRgb(pal.hillMid, townDark, 0.32));
      ctx.beginPath();
      ctx.moveTo(-74, -22);
      ctx.lineTo(-34, -48);
      ctx.lineTo(6, -22);
      ctx.closePath();
      ctx.fill();

      // 阁楼暖窗（5 扇窗共用同一原点径向渐变，避免每帧 5 次渐变分配）
      const rooftopWinGlow = lit
        ? getCachedGradient("rooftopWin", "static", () => {
            const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 16);
            g.addColorStop(0, "rgba(255, 222, 122, 0.45)");
            g.addColorStop(1, "rgba(255, 222, 122, 0)");
            return g;
          })
        : null;
      /** @param {number} wx @param {number} wy @param {number} ww @param {number} wh */
      const drawWin = (wx, wy, ww, wh) => {
        if (!ctx) return;
        if (rooftopWinGlow) {
          ctx.save();
          ctx.translate(wx + ww / 2, wy + wh / 2);
          ctx.fillStyle = rooftopWinGlow;
          ctx.beginPath();
          ctx.arc(0, 0, 16, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = lit ? "#ffe07d" : "rgba(215, 232, 248, 0.34)";
        roundRectPath(ctx, wx, wy, ww, wh, 1.5);
        ctx.fill();
      };
      ctx.fillStyle = rgba(townDark);
      roundRectPath(ctx, -45, -36, 22, 15, 2);
      ctx.fill();
      drawWin(-41, -33, 6, 8);
      drawWin(-33, -33, 6, 8);
      drawWin(6, -24, 9, 10);
      drawWin(21, -24, 9, 10);
      drawWin(38, -24, 9, 10);

      // 檐上小猫剪影（点击屋顶会开心跳一下！）
      const hopY = catHop > 0.01 ? -Math.sin(catHop * Math.PI) * 9 : 0;
      const tailWag = Math.sin(elapsed * (catHop > 0.01 ? 10 : 2.2)) * 2.5;
      ctx.save();
      ctx.translate(-34, -50 + hopY);
      ctx.fillStyle = rgba(townDark);
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.6, 4.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, -5.6, 2.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-2.6, -7.2);
      ctx.lineTo(-1.1, -11);
      ctx.lineTo(0, -7.8);
      ctx.moveTo(2.6, -7.2);
      ctx.lineTo(1.1, -11);
      ctx.lineTo(0, -7.8);
      ctx.fill();
      ctx.strokeStyle = rgba(townDark);
      ctx.lineWidth = 1.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(3, 2);
      ctx.quadraticCurveTo(8, 0, 7 + tailWag * 0.4, -4.5 + tailWag * 0.3);
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    }

    // 底部极柔和阅读托底渐变（画在背景 canvas 内部，完全不改主题原生 .moment-card 样式！）
    const cardBandTop = isMobile ? h - 296 : h - 308;
    const isBrightBottom = isSnow || world === "sky" || live.fog > 0.35;
    const a22 = (isBrightBottom ? 0.38 : isDay ? 0.24 : 0.18).toFixed(3);
    const a88 = (isBrightBottom ? 0.44 : isDay ? 0.28 : 0.24).toFixed(3);
    const dockVeil = getCachedGradient("dockVeil", `${cardBandTop}|${h}|${a22}|${a88}`, () => {
      const g = ctx.createLinearGradient(0, cardBandTop, 0, h);
      g.addColorStop(0, "rgba(12, 26, 44, 0)");
      g.addColorStop(0.22, `rgba(12, 26, 44, ${a22})`);
      g.addColorStop(0.88, `rgba(12, 26, 44, ${a88})`);
      g.addColorStop(1, "rgba(10, 20, 36, 0.34)");
      return g;
    });
    ctx.fillStyle = dockVeil;
    ctx.fillRect(0, cardBandTop, w, h - cardBandTop);
  }

  /**
   * 渲染单帧完整世界。
   * @param {number} dt 秒（静态帧为 0）
   */
  function renderFrame(dt) {
    if (!ctx || w <= 0 || h <= 0) return;
    const stepping = dt > 0;
    if (stepping) {
      elapsed += dt;
      // 1.2s 丝滑状态插值（异步天气数据到达时绝不突兀闪跳）
      const ease = 1 - Math.exp(-dt * 2.4);
      live.overcast += (targetAtmo.overcast - live.overcast) * ease;
      live.fog += (targetAtmo.fog - live.fog) * ease;
      live.precipIntensity += (targetAtmo.precipIntensity - live.precipIntensity) * ease;
      live.frost += (seasonState.frost - live.frost) * ease;
      live.windSpeedKmh += (targetAtmo.windSpeedKmh - live.windSpeedKmh) * ease;
      live.windDirX += (targetAtmo.windDirX - live.windDirX) * ease;
      if (Math.abs(live.windDirX) < 0.05) live.windDirX = targetAtmo.windDirX;

      smoothNormX += (pointerNormX - smoothNormX) * Math.min(1, dt * 3.5);
      if (breezeTimer > 0) breezeTimer = Math.max(0, breezeTimer - dt);

      const baseSpin = (0.42 + live.windSpeedKmh * 0.045) * (live.windDirX >= 0 ? 1 : -1);
      windmillAngle = (windmillAngle + (baseSpin + windmillBoost) * dt) % (Math.PI * 2);
      windmillBoost *= Math.exp(-dt * 1.45);
      if (catHop > 0) catHop = Math.max(0, catHop - dt * 2.2);
      if (celPulse > 0) celPulse = Math.max(0, celPulse - dt * 2.4);
    }

    const now = new Date();
    const hour = resolveEffectiveHour({
      source: activeSource,
      type: activeType,
      now,
      solar,
      debugHour: debugParams.hour,
      hasDebugPreview: Boolean(debugParams.type),
    });

    const isStorm = activeType === "stormy";
    const isSnow = activeType === "snowy";
    const pal = samplePalette({
      hour,
      solar,
      overcast: live.overcast,
      fog: live.fog,
      frost: live.frost,
      isStorm,
      isSnow,
      season: seasonState.season,
    });
    const isDay = pal.phase >= 0.23 && pal.phase <= 0.77;
    // 极克制微阻尼视差（最大 ≤ 3px，完全不眩晕）
    const microShift = (smoothNormX - 0.5) * -6;

    // 1. 连续天空渐变（按尺寸与色板复用 CanvasGradient，直接走主画布 GPU 填充，零离屏纹理上传抖动）
    const skyTop = rgba(pal.top);
    const skyMid = rgba(pal.mid);
    const skyBot = rgba(pal.bot);
    const skyG = getCachedGradient("sky", `${h}|${skyTop}|${skyMid}|${skyBot}`, () => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, skyTop);
      g.addColorStop(0.52, skyMid);
      g.addColorStop(1, skyBot);
      return g;
    });
    ctx.fillStyle = skyG;
    ctx.fillRect(0, 0, w, h);

    // 2. 星空（随真实晨昏淡入淡出）
    if (pal.starAlpha > 0.01) {
      for (const s of stars) {
        const tw = (0.58 + 0.42 * Math.sin(s.phase + elapsed * s.spd)) * s.op * pal.starAlpha;
        ctx.fillStyle = `rgba(255, 249, 224, ${tw.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (stepping && activeType === "night-clear" && elapsed >= nextMeteorSec) {
        nextMeteorSec = elapsed + 10 + Math.random() * 14;
        cameos.push({
          kind: "meteor",
          x: w * (0.28 + Math.random() * 0.48),
          y: h * (0.1 + Math.random() * 0.16),
          vx: -290,
          vy: 120,
          r: 2,
          phase: 0,
          age: 0,
          maxAge: 0.65,
          color: "255,250,224",
        });
      }
    }

    // 3. 太阳 / 真实月相弧线（避免晨昏狭缝内日月同时出现半透明重影；降雪时隐藏太阳保持雪景纯净）
    let celX = w * 0.5;
    celHit = null;
    const arcHorizon = h * (isMobile ? 0.5 : 0.56);
    const arcLift = h * (isMobile ? 0.35 : 0.415);

    if (!isSnow && pal.phase >= 0.225 && pal.phase <= 0.76 && live.overcast < 0.72) {
      const p = clamp((pal.phase - 0.225) / 0.535, 0, 1);
      const sx = w * (0.1 + p * 0.8) + microShift * 0.35;
      const sy = arcHorizon - Math.sin(p * Math.PI) * arcLift;
      celX = sx;

      const vis = clamp(Math.sin(p * Math.PI) * 3.6, 0, 1) * (1 - live.overcast * 1.15);
      if (vis > 0.02) {
        const baseSunR = isMobile ? 22 : clamp(w * 0.024, 24, 34);
        const sunR = baseSunR * (1 + (celPulse > 0 ? Math.sin(celPulse * Math.PI) * 0.12 : 0));
        celHit = { x: sx, y: sy, r: baseSunR * 1.45, isSun: true };
        const nearHor = 1 - Math.sin(p * Math.PI);
        const core = lerpRgb([255, 250, 212], [255, 224, 178], nearHor * 0.65);
        const edge = lerpRgb([247, 168, 59], [238, 118, 102], nearHor * 0.8);

        ctx.save();
        ctx.globalAlpha = vis;

        // 晴天极淡柔焦小彩虹（位于太阳对侧高空）
        if (activeType === "sunny" && isDay && nearHor < 0.65) {
          const rcx = sx > w * 0.5 ? w * 0.2 : w * 0.8;
          const rcy = h * 0.46;
          const baseR = isMobile ? 130 : clamp(w * 0.17, 170, 250);
          ctx.save();
          ctx.globalAlpha = vis * 0.16;
          ctx.lineCap = "round";
          ctx.lineWidth = isMobile ? 5 : 7;
          for (const [dr, col] of [
            [0, "#fca5a5"],
            [-7, "#fde68a"],
            [-14, "#a7f3d0"],
          ]) {
            ctx.strokeStyle = /** @type {string} */ (col);
            ctx.beginPath();
            ctx.arc(rcx, rcy, baseR + /** @type {number} */ (dr), Math.PI * 1.12, Math.PI * 1.66);
            ctx.stroke();
          }
          ctx.restore();
        }

        // 平滑太阳光晕（原点居中缓存，零每帧渐变分配）
        const haloR = sunR * 3.8;
        const sunHaloKey = `${sunR.toFixed(1)}|${rgba(core, 0.55)}|${rgba(edge, 0.16)}`;
        const hG = getCachedGradient("sunHalo", sunHaloKey, () => {
          const g = ctx.createRadialGradient(0, 0, sunR * 0.25, 0, 0, haloR);
          g.addColorStop(0, rgba(core, 0.55));
          g.addColorStop(0.45, rgba(edge, 0.16));
          g.addColorStop(1, rgba(edge, 0));
          return g;
        });
        ctx.save();
        ctx.translate(sx, sy);
        ctx.fillStyle = hG;
        ctx.beginPath();
        ctx.arc(0, 0, haloR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Q 版圆角光芒
        if (isQ && nearHor < 0.72) {
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(elapsed * 0.18);
          ctx.fillStyle = rgba(lerpRgb([255, 214, 102], [255, 186, 128], nearHor));
          for (let a = 0; a < 8; a++) {
            ctx.rotate(Math.PI / 4);
            roundRectPath(ctx, -sunR * 0.14, -sunR * 1.62, sunR * 0.28, sunR * 0.42, sunR * 0.14);
            ctx.fill();
          }
          ctx.restore();
        }

        const discMid = rgba(lerpRgb([255, 210, 90], [255, 174, 114], nearHor * 0.75));
        const discKey = `${sunR.toFixed(1)}|${rgba(core)}|${discMid}|${rgba(edge)}`;
        const dG = getCachedGradient("sunDisc", discKey, () => {
          const g = ctx.createRadialGradient(-sunR * 0.28, -sunR * 0.3, sunR * 0.12, 0, 0, sunR);
          g.addColorStop(0, rgba(core));
          g.addColorStop(0.62, discMid);
          g.addColorStop(1, rgba(edge));
          return g;
        });
        ctx.save();
        ctx.translate(sx, sy);
        ctx.fillStyle = dG;
        ctx.beginPath();
        ctx.arc(0, 0, sunR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // 顶部柔和光泽
        ctx.save();
        ctx.translate(sx - sunR * 0.28, sy - sunR * 0.42);
        ctx.rotate(-0.42);
        ctx.fillStyle = "rgba(255, 253, 236, 0.68)";
        ctx.beginPath();
        ctx.ellipse(0, 0, sunR * 0.32, sunR * 0.16, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Q 版太阳微笑表情
        if (isQ) {
          const fs = sunR / 30;
          ctx.fillStyle = "rgba(255, 138, 138, 0.58)";
          ctx.beginPath();
          ctx.ellipse(sx - 12 * fs, sy + 5 * fs, 4.4 * fs, 2.6 * fs, 0, 0, Math.PI * 2);
          ctx.ellipse(sx + 12 * fs, sy + 5 * fs, 4.4 * fs, 2.6 * fs, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#7c4c16";
          ctx.lineWidth = 2.1 * fs;
          ctx.lineCap = "round";
          const sleepySun = nearHor > 0.62 || activeType === "dusk";
          ctx.beginPath();
          ctx.arc(sx - 8 * fs, sy + (sleepySun ? 0 : 1.8) * fs, 2.8 * fs, (sleepySun ? 0.15 : 1.15) * Math.PI, (sleepySun ? 0.85 : 1.85) * Math.PI);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(sx + 8 * fs, sy + (sleepySun ? 0 : 1.8) * fs, 2.8 * fs, (sleepySun ? 0.15 : 1.15) * Math.PI, (sleepySun ? 0.85 : 1.85) * Math.PI);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(sx, sy + 3 * fs, 3.4 * fs, 0.15 * Math.PI, 0.85 * Math.PI);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 真实月相弧线（夜晚出现，与太阳相位错开不重影）
    if (!isSnow && (pal.phase >= 0.775 || pal.phase <= 0.21) && live.overcast < 0.76) {
      const np = pal.phase >= 0.775 ? (pal.phase - 0.775) / 0.435 : (pal.phase + 0.225) / 0.435;
      const mx = w * (0.12 + np * 0.76) + microShift * 0.35;
      const my = arcHorizon - Math.sin(clamp(np, 0, 1) * Math.PI) * (arcLift * 0.94);
      if (!isDay) celX = mx;

      const mVis = clamp(Math.sin(clamp(np, 0, 1) * Math.PI) * 3.6, 0, 1) * (1 - live.overcast * 1.1);
      if (mVis > 0.02) {
        const baseMSize = isMobile ? 64 : clamp(w * 0.068, 74, 96);
        const mSize = baseMSize * (1 + (celPulse > 0 ? Math.sin(celPulse * Math.PI) * 0.1 : 0));
        celHit = { x: mx, y: my, r: baseMSize * 0.55, isSun: false };
        ctx.save();
        ctx.globalAlpha = mVis;
        const mHalo = getCachedGradient("moonHalo", mSize.toFixed(1), () => {
          const g = ctx.createRadialGradient(0, 0, 4, 0, 0, mSize * 1.18);
          g.addColorStop(0, "rgba(255, 240, 180, 0.34)");
          g.addColorStop(1, "rgba(255, 240, 180, 0)");
          return g;
        });
        ctx.save();
        ctx.translate(mx, my);
        ctx.fillStyle = mHalo;
        ctx.beginPath();
        ctx.arc(0, 0, mSize * 1.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.drawImage(moonSprite, mx - mSize / 2, my - mSize / 2, mSize, mSize);

        // 两颗轻盈呼吸的四角伴星
        const tw1 = 0.55 + 0.45 * Math.sin(elapsed * 2.1);
        const tw2 = 0.55 + 0.45 * Math.sin(elapsed * 2.1 + 2.2);
        drawFourPointStar(mx + mSize * 0.42, my - mSize * 0.28, (4 + tw1 * 2.6) * (isMobile ? 0.8 : 1), `rgba(255,243,190,${(0.45 + tw1 * 0.5).toFixed(2)})`);
        drawFourPointStar(mx - mSize * 0.46, my - mSize * 0.22, (3 + tw2 * 2) * (isMobile ? 0.8 : 1), `rgba(226,236,255,${(0.4 + tw2 * 0.45).toFixed(2)})`);
        ctx.restore();
      }
    }

    // 4. 三层风场连续横渡的程序化云
    syncCloudCount();
    const baseCloudPxPerSec = (8 + live.windSpeedKmh * 1.15) * (live.windDirX >= 0 ? 1 : -1);
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      if (stepping) {
        c.x += baseCloudPxPerSec * c.speedMult * dt;
        if (c.alpha < 1) c.alpha = Math.min(1, c.alpha + dt * 0.9);
        if (c.squish > 0) c.squish *= Math.exp(-dt * 5.2);
        if (c.wink > 0) c.wink = Math.max(0, c.wink - dt);

        const pad = c.span * 0.85 + 70;
        if (baseCloudPxPerSec > 0 && c.x - pad > w) {
          clouds[i] = createCloud(worldDna.seed + cloudSeq * 53, -pad + 10, c.layer, 1);
        } else if (baseCloudPxPerSec < 0 && c.x + pad < 0) {
          clouds[i] = createCloud(worldDna.seed + cloudSeq * 53, w + pad - 10, c.layer, 1);
        }
      }
      drawCloud(clouds[i], pal, celX, isDay, microShift * (0.4 + c.layer * 0.3));
    }

    // 5. 微世界地形与单侧主地标
    drawWorld(pal, celX, isDay, microShift);

    // 6. 高湿/雾天柔雾面纱
    if (live.fog > 0.04) {
      const fCol = isDay ? [242, 248, 254] : [132, 152, 178];
      const fogAlpha = (live.fog * (isDay ? 0.36 : 0.16)).toFixed(3);
      const fG = getCachedGradient("fogVeil", `${h}|${isDay}|${fogAlpha}`, () => {
        const g = ctx.createLinearGradient(0, h * 0.18, 0, h * 0.72);
        g.addColorStop(0, rgba(/** @type {Rgb} */ (fCol), 0));
        g.addColorStop(0.65, rgba(/** @type {Rgb} */ (fCol), Number(fogAlpha)));
        g.addColorStop(1, rgba(/** @type {Rgb} */ (fCol), 0));
        return g;
      });
      ctx.fillStyle = fG;
      ctx.fillRect(0, h * 0.18, w, h * 0.54);
    }

    // 7. 居中标题区极淡无形护眼阴影（按尺寸与透明度复用径向渐变，避免每帧分配）
    const titleCy = isMobile ? h * 0.4 : h * 0.5;
    const veilAlpha = (isDay ? (isSnow || live.fog > 0.35 ? 0.24 : 0.15) : 0.08).toFixed(3);
    const veilG = getCachedGradient("titleVeil", `${w}|${titleCy}|${veilAlpha}`, () => {
      const g = ctx.createRadialGradient(w * 0.5, titleCy, 20, w * 0.5, titleCy, Math.max(w * 0.36, 220));
      g.addColorStop(0, `rgba(18, 42, 70, ${veilAlpha})`);
      g.addColorStop(1, "rgba(18, 42, 70, 0)");
      return g;
    });
    ctx.fillStyle = veilG;
    ctx.fillRect(0, 0, w, h);

    // 8. 雷暴极克制远景闪光
    if (isStorm && stepping) {
      if (elapsed >= nextFlashSec) {
        flashAlpha = 0.15;
        nextFlashSec = elapsed + 4.8 + Math.random() * 6.2;
      }
      if (flashAlpha > 0.002) {
        ctx.fillStyle = `rgba(255, 248, 214, ${flashAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
        flashAlpha *= Math.exp(-dt * 9.5);
      }
    }

    // 9. 天气粒子（雨 / 雷雨 / 雪 / 微光 / 暖夏夜萤火）+ 鼠标微风轻轻推开
    const pKind = targetAtmo.precipKind;
    const windTilt = live.windDirX * clamp(live.windSpeedKmh * 3.8, 12, 130);
    const activeCount =
      pKind === "none"
        ? isMobile
          ? 12
          : 22
        : Math.min(particles.length, Math.max(18, Math.round(particles.length * clamp(live.precipIntensity * 0.78, 0.25, 1))));

    for (let i = 0; i < activeCount; i++) {
      const p = particles[i];
      if (stepping) {
        if (breezeTimer > 0) {
          const dx = p.x + p.ox - breezeX;
          const dy = p.y + p.oy - breezeY;
          const d2 = dx * dx + dy * dy;
          if (d2 < 5400 && d2 > 1) {
            const d = Math.sqrt(d2);
            const f = (1 - d2 / 5400) * Math.min(1, dt * 16);
            p.ox += breezeVX * f * 0.45 + (dx / d) * 14 * f;
            p.oy += breezeVY * f * 0.45 + (dy / d) * 10 * f;
          }
        }
        p.ox *= Math.exp(-dt * 3.2);
        p.oy *= Math.exp(-dt * 3.2);
      }

      const rx = p.x + p.ox;
      const ry = p.y + p.oy;

      if (pKind === "rain" || pKind === "storm") {
        const speedY = (pKind === "storm" ? 510 : 345) * p.vy;
        const speedX = windTilt * 1.85 + (pKind === "storm" ? 96 : 52) * (live.windDirX >= 0 ? 1 : -1);
        const streakLen = p.len * (pKind === "storm" ? 1.48 : 1.25);
        ctx.strokeStyle = `rgba(220, 241, 255, ${(p.op * (pKind === "storm" ? 0.78 : 0.68)).toFixed(3)})`;
        ctx.lineWidth = pKind === "storm" ? 1.8 : 1.7;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + (speedX / speedY) * streakLen, ry + streakLen);
        ctx.stroke();
        if (stepping) {
          p.x += speedX * dt;
          p.y += speedY * dt;
          if (p.y > h + 24 || p.x < -50 || p.x > w + 50) {
            p.y = -p.len - Math.random() * 32;
            p.x = Math.random() * (w + 120) - 60;
          }
        }
      } else if (pKind === "snow") {
        ctx.fillStyle = `rgba(255, 255, 255, ${(p.op * 1.15).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(rx, ry, p.r, 0, Math.PI * 2);
        ctx.fill();
        if (stepping) {
          p.phase += dt * 1.4;
          p.x += (Math.sin(p.phase) * 24 + windTilt * 0.35) * dt;
          p.y += (36 + p.vy * 42) * dt;
          if (p.y > h + 12) {
            p.y = -10;
            p.x = Math.random() * w;
          }
          if (p.x < -14) p.x = w + 14;
          if (p.x > w + 14) p.x = -14;
        }
      } else if (!isDay && (targetAtmo.temp === null || targetAtmo.temp >= 17) && seasonState.season === "summer") {
        // 温暖夏夜山坡微弱萤火虫
        const fy = h * 0.56 + (p.y / h) * (h * 0.24) + Math.sin(elapsed * 1.4 + p.phase) * 10;
        const a = (0.15 + 0.72 * Math.max(0, Math.sin(elapsed * 2.1 + p.phase))) * p.op;
        ctx.fillStyle = `rgba(255, 240, 146, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(rx, fy, 1.9, 0, Math.PI * 2);
        ctx.fill();
        if (stepping) {
          p.x += (live.windDirX * 8 + Math.cos(elapsed + p.phase) * 6) * dt;
          if (p.x > w + 12) p.x = -12;
          if (p.x < -12) p.x = w + 12;
        }
      } else if (isDay && live.fog < 0.45) {
        // 晴/多云微光粒子（春秋偶带极克制的淡粉/暖金色）
        const a = p.op * 0.48 * (0.55 + 0.45 * Math.sin(elapsed * 1.8 + p.phase));
        const col =
          seasonState.season === "spring" && p.kind === 0
            ? `rgba(255, 224, 232, ${(a * 1.3).toFixed(3)})`
            : seasonState.season === "autumn" && p.kind === 0
              ? `rgba(255, 218, 166, ${(a * 1.25).toFixed(3)})`
              : `rgba(255, 252, 242, ${a.toFixed(3)})`;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(rx, ry * 0.72, p.r * 0.65, 0, Math.PI * 2);
        ctx.fill();
        if (stepping) {
          p.x += live.windDirX * (9 + p.vy * 8) * dt;
          p.y -= (3 + p.vy * 4) * dt;
          if (p.x > w + 12) p.x = -12;
          if (p.x < -12) p.x = w + 12;
          if (p.y < -12) p.y = h;
        }
      }
    }

    // 10. 点击触发的微叙事彩蛋（流星 / 飞鸟 / 水波纹 / 戳云水珠 / 蒲公英 / 炊烟）
    if (cameos.length > 0) {
      const next = [];
      for (const cm of cameos) {
        if (stepping) cm.age += dt;
        if (cm.age < 0) {
          next.push(cm);
          continue;
        }
        const t = cm.age / cm.maxAge;
        if (t >= 1) continue;
        next.push(cm);

        if (cm.kind === "meteor") {
          const a = Math.sin(t * Math.PI) * 0.88;
          const tailX = cm.x - cm.vx * 0.2;
          const tailY = cm.y - cm.vy * 0.2;
          const g = ctx.createLinearGradient(cm.x, cm.y, tailX, tailY);
          g.addColorStop(0, `rgba(${cm.color},${a.toFixed(3)})`);
          g.addColorStop(1, `rgba(${cm.color},0)`);
          ctx.strokeStyle = g;
          ctx.lineWidth = cm.r;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(cm.x, cm.y);
          ctx.lineTo(tailX, tailY);
          ctx.stroke();
          if (stepping) {
            cm.x += cm.vx * dt;
            cm.y += cm.vy * dt;
          }
        } else if (cm.kind === "bird") {
          const a = (1 - Math.pow(t, 1.8)) * 0.76;
          const flap = Math.sin(elapsed * 11 + cm.phase) * 3.4;
          ctx.strokeStyle = `rgba(${cm.color},${a.toFixed(3)})`;
          ctx.lineWidth = 1.6;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(cm.x - 6, cm.y - flap);
          ctx.quadraticCurveTo(cm.x - 2.2, cm.y - 3.2, cm.x, cm.y);
          ctx.quadraticCurveTo(cm.x + 2.2, cm.y - 3.2, cm.x + 6, cm.y - flap);
          ctx.stroke();
          if (stepping) {
            cm.x += cm.vx * dt;
            cm.y += cm.vy * dt;
          }
        } else if (cm.kind === "ripple") {
          const a = (1 - t) * 0.62;
          ctx.strokeStyle = `rgba(${cm.color},${a.toFixed(3)})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(cm.x, cm.y, 7 + t * 48, 2.2 + t * 11, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (cm.kind === "halo") {
          const a = (1 - t) * 0.42;
          ctx.strokeStyle = `rgba(${cm.color},${a.toFixed(3)})`;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(cm.x, cm.y, 6 + t * 44, 0, Math.PI * 2);
          ctx.stroke();
        } else if (cm.kind === "burst") {
          const a = (1 - t) * 0.9;
          ctx.fillStyle = `rgba(${cm.color},${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(cm.x, cm.y, cm.r * (1 - t * 0.25), 0, Math.PI * 2);
          ctx.fill();
          if (stepping) {
            cm.x += cm.vx * dt;
            cm.y += cm.vy * dt;
            cm.vy += 170 * dt;
          }
        } else if (cm.kind === "seed") {
          const a = (1 - t) * 0.88;
          ctx.fillStyle = `rgba(${cm.color},${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(cm.x, cm.y, cm.r, 0, Math.PI * 2);
          ctx.fill();
          if (stepping) {
            cm.x += (cm.vx + live.windDirX * (18 + live.windSpeedKmh * 1.4)) * dt;
            cm.y += (cm.vy + Math.sin(elapsed * 4.5 + cm.phase) * 18) * dt;
          }
        } else if (cm.kind === "smoke") {
          const a = (1 - t) * 0.5;
          ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(cm.x, cm.y, cm.r + t * 9, 0, Math.PI * 2);
          ctx.fill();
          if (stepping) {
            cm.x += (cm.vx + live.windDirX * 14) * dt;
            cm.y += cm.vy * dt;
          }
        }
      }
      cameos = next;
    }

    // 11. 极细胶片纸纹防色带
    if (grainPattern) {
      ctx.fillStyle = grainPattern;
      ctx.fillRect(0, 0, w, h);
    }
  }

  /** @param {number} px @param {number} py @param {number} dir @param {boolean} nightMode */
  function spawnBirds(px, py, dir, nightMode) {
    const col = nightMode ? "226,236,255" : "42,64,88";
    for (let i = 0; i < 3; i++) {
      cameos.push({
        kind: "bird",
        x: px - i * 15 * dir,
        y: py + Math.abs(i - 1) * 7,
        vx: dir * (78 + i * 8),
        vy: -18 - (i % 2) * 7,
        r: 1.6,
        phase: i * 1.4,
        age: 0,
        maxAge: 3.4,
        color: col,
      });
    }
  }

  /** @param {number} px @param {number} py */
  function handleTap(px, py) {
    if (reducedMotionQuery?.matches) return;
    // 1. 优先命中前景云朵（倒序匹配最上层）
    for (let i = clouds.length - 1; i >= 0; i--) {
      const c = clouds[i];
      const cy = cloudRenderY(c);
      if (Math.abs(px - c.x) <= c.span * 0.68 && Math.abs(py - cy) <= 32 * c.scale) {
        c.squish = 1;
        c.wink = 0.72;
        const burstCol =
          activeType === "stormy"
            ? "255,228,118"
            : activeType === "rainy"
              ? "186,230,253"
              : activeType === "snowy"
                ? "255,255,255"
                : "255,248,214";
        for (let k = 0; k < 7; k++) {
          const ang = 0.25 + (k / 6) * (Math.PI - 0.5);
          cameos.push({
            kind: "burst",
            x: px + (Math.random() - 0.5) * 44 * c.scale,
            y: cy + 12 * c.scale,
            vx: Math.cos(ang) * (50 + Math.random() * 45),
            vy: 30 + Math.random() * 65,
            r: activeType === "snowy" ? 3.2 : 2.5,
            phase: 0,
            age: 0,
            maxAge: 0.9,
            color: burstCol,
          });
        }
        return;
      }
    }

    // 1.5 命中太阳或月亮：轻弹呼吸 + 柔和光环 / 许愿星
    if (celHit) {
      const cdx = px - celHit.x;
      const cdy = py - celHit.y;
      if (cdx * cdx + cdy * cdy <= celHit.r * celHit.r) {
        celPulse = 1;
        cameos.push({
          kind: "halo",
          x: celHit.x,
          y: celHit.y,
          vx: 0,
          vy: 0,
          r: 1,
          phase: 0,
          age: 0,
          maxAge: 0.9,
          color: celHit.isSun ? "255,236,158" : "232,240,255",
        });
        if (!celHit.isSun) {
          cameos.push({
            kind: "meteor",
            x: celHit.x + (celHit.x < w * 0.5 ? 28 : -28),
            y: celHit.y + 10,
            vx: celHit.x < w * 0.5 ? 280 : -280,
            vy: 112,
            r: 2.2,
            phase: 0,
            age: 0,
            maxAge: 0.65,
            color: "255,250,224",
          });
        }
        return;
      }
    }

    // 2. 命中单侧主地标（纯光影/物理反馈，不弹文字气泡）
    const now = new Date();
    const hour = resolveEffectiveHour({
      source: activeSource,
      type: activeType,
      now,
      solar,
      debugHour: debugParams.hour,
      hasDebugPreview: Boolean(debugParams.type),
    });
    const phase = toSolarPhase(hour, solar);
    const nightLike = phase < 0.24 || phase > 0.72;

    if (
      landmarkHit &&
      Math.abs(px - landmarkHit.x) <= landmarkHit.rx &&
      Math.abs(py - landmarkHit.y) <= landmarkHit.ry
    ) {
      const dir = worldDna.side === "left" ? 1 : -1;
      const autoLit = nightLike || live.overcast > 0.55 || live.fog > 0.35 || activeType === "snowy";
      const currentlyLit = manualLamp !== null ? manualLamp : autoLit;

      if (worldDna.world === "meadow") {
        windmillBoost = 5.4 * (live.windDirX >= 0 ? 1 : -1);
        for (let k = 0; k < 10; k++) {
          cameos.push({
            kind: "seed",
            x: landmarkHit.x + (Math.random() - 0.5) * 18,
            y: landmarkHit.y - 6 + (Math.random() - 0.5) * 14,
            vx: dir * (28 + Math.random() * 48),
            vy: -14 - Math.random() * 34,
            r: 2.2,
            phase: Math.random() * Math.PI * 2,
            age: 0,
            maxAge: 2.8,
            color: "255,253,244",
          });
        }
      } else if (worldDna.world === "coast") {
        manualLamp = !currentlyLit;
        if (manualLamp) spawnBirds(landmarkHit.x + dir * 26, landmarkHit.y - 16, dir, nightLike);
      } else if (worldDna.world === "rooftop") {
        manualLamp = !currentlyLit;
        catHop = 1;
        for (let k = 0; k < 4; k++) {
          cameos.push({
            kind: "smoke",
            x: landmarkHit.x + 40 * landmarkHit.scale,
            y: landmarkHit.y - (33 + k * 6) * landmarkHit.scale,
            vx: k * 5,
            vy: -26 - k * 4,
            r: 3.6 + k * 1.1,
            phase: 0,
            age: 0,
            maxAge: 1.7,
            color: "255,255,255",
          });
        }
      } else if (worldDna.world === "alpine") {
        manualLamp = !currentlyLit;
        spawnBirds(landmarkHit.x, landmarkHit.y - 14 * landmarkHit.scale, dir, nightLike);
        for (let k = 0; k < 3; k++) {
          cameos.push({
            kind: "smoke",
            x: landmarkHit.x + 11 * landmarkHit.scale,
            y: landmarkHit.y - (10 + k * 5) * landmarkHit.scale,
            vx: k * 4,
            vy: -24 - k * 3,
            r: 3.2 + k,
            phase: 0,
            age: 0,
            maxAge: 1.5,
            color: "255,255,255",
          });
        }
      }
      return;
    }

    // 3. 海岸世界轻点海面：两圈柔和波光涟漪
    if (seaHorizonY !== null && py >= seaHorizonY) {
      cameos.push({
        kind: "ripple",
        x: px,
        y: py,
        vx: 0,
        vy: 0,
        r: 1,
        phase: 0,
        age: 0,
        maxAge: 1.15,
        color: "255,248,220",
      });
      cameos.push({
        kind: "ripple",
        x: px,
        y: py,
        vx: 0,
        vy: 0,
        r: 1,
        phase: 0,
        age: -0.18,
        maxAge: 1.25,
        color: "255,248,220",
      });
      return;
    }

    // 4. 空白天空点击：夜晚/黄昏划过许愿流星，白天放飞远方飞鸟
    if (nightLike) {
      cameos.push({
        kind: "meteor",
        x: px,
        y: py,
        vx: px < w * 0.35 ? 290 : -290,
        vy: 122,
        r: 2.2,
        phase: 0,
        age: 0,
        maxAge: 0.65,
        color: "255,250,224",
      });
    } else {
      cameos.push({
        kind: "halo",
        x: px,
        y: py,
        vx: 0,
        vy: 0,
        r: 1,
        phase: 0,
        age: 0,
        maxAge: 0.78,
        color: "255,252,235",
      });
      spawnBirds(px, py, px > w * 0.5 ? -1 : 1, false);
    }
  }

  // 非拦截式点击与滑动区分（手机滚屏 > 6px 绝不误触，前景文字/卡片 100% 屏蔽）
  /** @type {{ id: number, x: number, y: number, t: number } | null} */
  let downInfo = null;

  /** @param {PointerEvent} e */
  const onPointerDown = (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (target?.closest(SHIELD_SELECTOR)) {
      downInfo = null;
      return;
    }
    downInfo = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
  };

  /** @param {PointerEvent} e */
  const onPointerUp = (e) => {
    if (!downInfo || e.pointerId !== downInfo.id) return;
    const dx = e.clientX - downInfo.x;
    const dy = e.clientY - downInfo.y;
    const dur = performance.now() - downInfo.t;
    downInfo = null;
    if (dx * dx + dy * dy > 36 || dur > 450) return;
    const target = /** @type {Element | null} */ (e.target instanceof Element ? e.target : null);
    if (target?.closest(SHIELD_SELECTOR)) return;
    const rect = canvas.getBoundingClientRect();
    handleTap(e.clientX - rect.left, e.clientY - rect.top);
  };

  const onPointerCancel = () => {
    downInfo = null;
  };

  /** @param {PointerEvent} e */
  const onPointerMove = (e) => {
    if (e.pointerType !== "mouse" || reducedMotionQuery?.matches) return;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    breezeVX = clamp((px - breezeX) * 2.2, -90, 90);
    breezeVY = clamp((py - breezeY) * 2.2, -60, 60);
    breezeX = px;
    breezeY = py;
    breezeTimer = 0.25;
    pointerNormX = clamp(px / Math.max(1, rect.width), 0, 1);
  };

  const onPointerLeave = () => {
    pointerNormX = 0.5;
  };

  /** @param {{ width: number, height: number }} [measured] */
  function resize(measured) {
    if (disposed || !ctx || !effectLayer) return;
    const rect = measured || effectLayer.getBoundingClientRect();
    const nextW = Math.max(1, Math.round(rect.width));
    const nextH = Math.max(1, Math.round(rect.height));
    const needReinit = clouds.length === 0 || Math.abs(nextW - w) > 24 || Math.abs(nextH - h) > 64;
    w = nextW;
    h = nextH;
    isMobile = w < 768;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    resetRenderCaches();
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (needReinit) {
      initClouds();
      initStarsAndParticles();
    }
    renderFrame(0);
  }

  const reducedMotionQuery =
    typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastFrameMs = 0;
  }

  function startLoop() {
    if (disposed || !inViewport || document.hidden || reducedMotionQuery?.matches || rafId !== null) return;
    /** @param {number} ts */
    const tickFrame = (ts) => {
      if (disposed || !inViewport || document.hidden || reducedMotionQuery?.matches) {
        rafId = null;
        lastFrameMs = 0;
        return;
      }
      const dt = lastFrameMs === 0 ? 0.016 : clamp((ts - lastFrameMs) / 1000, 0.004, 0.05);
      lastFrameMs = ts;
      renderFrame(dt);
      rafId = requestAnimationFrame(tickFrame);
    };
    rafId = requestAnimationFrame(tickFrame);
  }

  const onVisibility = () => {
    if (document.hidden) stopLoop();
    else startLoop();
  };

  const onMotionChange = () => {
    if (reducedMotionQuery?.matches) {
      stopLoop();
      cameos = [];
      renderFrame(0);
    } else {
      startLoop();
    }
  };

  /** @type {ResizeObserver | null} */
  let resizeObserver = null;
  const onWindowResize = () => resize();
  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      resize(box ? { width: box.width, height: box.height } : undefined);
    });
    resizeObserver.observe(effectLayer);
  } else {
    window.addEventListener("resize", onWindowResize, { passive: true });
  }

  // 三重休眠之一：滚出首屏视口即暂停 rAF，看文章时 CPU 归 0
  /** @type {IntersectionObserver | null} */
  let intersectionObserver = null;
  if (typeof IntersectionObserver === "function") {
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        if (visible === inViewport) return;
        inViewport = visible;
        if (visible) startLoop();
        else stopLoop();
      },
      { threshold: 0.01 },
    );
    intersectionObserver.observe(heroHost);
  }

  /** @param {Event} event */
  const weatherHandler = (event) => {
    if (activeSource === "manual" || debugParams.type) return;
    const detail = /** @type {CustomEvent<{ weatherBg?: unknown, rawData?: Record<string, unknown> }>} */ (event)
      .detail;
    if (!detail || !isValidWeatherType(detail.weatherBg)) return;

    const now = new Date();
    activeRawData = detail.rawData || activeRawData;
    solar = computeSolarWindow(now, latDeg, activeRawData);
    activeType = resolveWidgetWeatherType(detail.weatherBg, activeRawData, now, solar);
    targetAtmo = parseAtmosphereTarget(activeType, activeRawData);
    seasonState = computeSeasonState(now, latDeg, targetAtmo.temp, activeType);

    if (weatherEffect) {
      weatherEffect.className = `weather-effect weather-${activeType}`;
    }
    WTLogger.info("平滑同步天气小工具数据", { type: activeType, cloudCount: targetAtmo.cloudCount });
    if (reducedMotionQuery?.matches) {
      live.overcast = targetAtmo.overcast;
      live.fog = targetAtmo.fog;
      live.precipIntensity = targetAtmo.precipIntensity;
      live.frost = seasonState.frost;
      live.windSpeedKmh = targetAtmo.windSpeedKmh;
      live.windDirX = targetAtmo.windDirX;
      renderFrame(0);
    }
  };

  heroHost.addEventListener("pointerdown", onPointerDown, { passive: true });
  heroHost.addEventListener("pointerup", onPointerUp, { passive: true });
  heroHost.addEventListener("pointercancel", onPointerCancel, { passive: true });
  heroHost.addEventListener("pointermove", onPointerMove, { passive: true });
  heroHost.addEventListener("pointerleave", onPointerLeave, { passive: true });
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("sky-weather-updated", weatherHandler);
  if (reducedMotionQuery) {
    if (typeof reducedMotionQuery.addEventListener === "function") {
      reducedMotionQuery.addEventListener("change", onMotionChange);
    } else if (typeof reducedMotionQuery.addListener === "function") {
      reducedMotionQuery.addListener(onMotionChange);
    }
  }

  const cleanupScroll = setupScrollListener(container);
  function cleanup() {
    WTLogger.info("执行 V5 weather-effects cleanup");
    disposed = true;
    stopLoop();
    resizeObserver?.disconnect();
    intersectionObserver?.disconnect();
    window.removeEventListener("resize", onWindowResize);
    heroHost.removeEventListener("pointerdown", onPointerDown);
    heroHost.removeEventListener("pointerup", onPointerUp);
    heroHost.removeEventListener("pointercancel", onPointerCancel);
    heroHost.removeEventListener("pointermove", onPointerMove);
    heroHost.removeEventListener("pointerleave", onPointerLeave);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("sky-weather-updated", weatherHandler);
    if (reducedMotionQuery) {
      if (typeof reducedMotionQuery.removeEventListener === "function") {
        reducedMotionQuery.removeEventListener("change", onMotionChange);
      } else if (typeof reducedMotionQuery.removeListener === "function") {
        reducedMotionQuery.removeListener(onMotionChange);
      }
    }
    cleanupScroll?.();
    resetRenderCaches();
    canvas.remove();
  }

  try {
    resize(initialRect.width > 0 && initialRect.height > 0 ? initialRect : undefined);
    startLoop();
    return cleanup;
  } catch (error) {
    // 首帧绘制失败时，调用方还没有拿到卸载函数。
    cleanup();
    throw error;
  }
}
