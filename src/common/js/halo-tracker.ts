import { skyDebug } from "./debug.js";

const HALO_TRACKER_GUARD = Symbol.for("sky.haloTrackerHistoryGuard");
const HALO_TRACKER_SRC_PATTERN = /(?:^|\/)halo-tracker\.js(?:[?#]|$)/i;
const HALO_TRACKER_PATH_PATTERN = /(?:^|\/)halo-tracker\.js$/i;

export interface HaloTrackerTarget {
  endpoint: string;
  group: string;
  plural: string | null;
  name: string | null;
  autoTrack: boolean;
  doNotTrack: boolean;
  domains: string[];
}

type HistoryWithGuard = History & {
  [HALO_TRACKER_GUARD]?: boolean;
};

type WindowWithTracker = Window & {
  haloTracker?: unknown;
  doNotTrack?: string;
  external?: {
    msTrackingProtectionEnabled?: () => boolean;
  };
};

function isHaloTrackerScript(script: HTMLOrSVGScriptElement | null): boolean {
  if (!script || typeof script.getAttribute !== "function") return false;
  return HALO_TRACKER_SRC_PATTERN.test(script.getAttribute("src") || "");
}

function hasHaloTrackerInDocument(doc: Document): boolean {
  for (const script of doc.querySelectorAll<HTMLScriptElement>("script[src]")) {
    if (isHaloTrackerScript(script)) return true;
  }
  return false;
}

/**
 * 阻止 Halo 默认注入的 /halo-tracker.js 劫持 history.pushState / replaceState。
 * 这样首屏打开文章时原脚本仍会正常上报 1 次，但 Swup 无刷新切页调用 pushState/replaceState 时
 * 不会再触发旧闭包把阅读量错记给首屏文章。
 */
export function installHaloTrackerHistoryGuard(): void {
  const historyObj = window.history as HistoryWithGuard;
  if (!historyObj || historyObj[HALO_TRACKER_GUARD]) return;

  const win = window as WindowWithTracker;
  const trackerPresent = Boolean(win.haloTracker) || hasHaloTrackerInDocument(document);
  const proto = Object.getPrototypeOf(historyObj) as History | null;

  for (const method of ["pushState", "replaceState"] as const) {
    try {
      const ownDescriptor = Object.getOwnPropertyDescriptor(historyObj, method);
      if (ownDescriptor && ownDescriptor.configurable === false) continue;

      let current = historyObj[method];
      if (trackerPresent && ownDescriptor && "value" in ownDescriptor && proto && typeof proto[method] === "function") {
        // 若 /halo-tracker.js 在本模块之前已执行并劫持了实例方法，则恢复为原生原型方法。
        current = proto[method];
      }

      Object.defineProperty(historyObj, method, {
        configurable: true,
        enumerable: false,
        get() {
          return current;
        },
        set(value: History["pushState"]) {
          if (isHaloTrackerScript(document.currentScript)) return;
          current = value;
        },
      });
    } catch (error) {
      skyDebug.warn("tracker", `安装 history.${method} 守卫失败`, error);
    }
  }

  try {
    Object.defineProperty(historyObj, HALO_TRACKER_GUARD, {
      value: true,
      configurable: true,
      enumerable: false,
      writable: false,
    });
  } catch {
    historyObj[HALO_TRACKER_GUARD] = true;
  }
}

export function extractHaloTracker(doc: Document, pageUrl: URL, initial: boolean): HaloTrackerTarget | undefined {
  let target: HaloTrackerTarget | undefined;
  const scripts = Array.from(doc.querySelectorAll<HTMLScriptElement>("script[src]"));

  for (const script of scripts) {
    const rawSrc = script.getAttribute("src");
    if (!rawSrc) continue;
    let scriptUrl: URL;
    try {
      scriptUrl = new URL(rawSrc, pageUrl);
    } catch {
      continue;
    }
    if (!HALO_TRACKER_PATH_PATTERN.test(scriptUrl.pathname)) continue;

    if (!target) {
      const hostUrl = script.getAttribute("data-host-url");
      const base = hostUrl ? hostUrl.replace(/\/$/, "") : scriptUrl.href.split("/").slice(0, -1).join("/");
      const domainsRaw = script.getAttribute("data-domains") || "";
      target = {
        endpoint: `${base}/apis/api.halo.run/v1alpha1/trackers/counter`,
        group: script.getAttribute("data-group") || "",
        plural: script.getAttribute("data-plural"),
        name: script.getAttribute("data-name"),
        autoTrack: script.getAttribute("data-auto-track") !== "false",
        doNotTrack: Boolean(script.getAttribute("data-do-not-track")),
        domains: domainsRaw ? domainsRaw.split(",").map((item) => item.trim()) : [],
      };
    }

    // 软切页不把无用的克隆 /halo-tracker.js 放进 <head>，避免堆积或误判。
    if (!initial) script.remove();
  }

  return target;
}

function isDoNotTrackEnabled(): boolean {
  const win = window as WindowWithTracker;
  const nav = navigator as Navigator & { msDoNotTrack?: string };
  const value =
    win.doNotTrack ||
    nav.doNotTrack ||
    nav.msDoNotTrack ||
    (win.external &&
      "msTrackingProtectionEnabled" in win.external &&
      typeof win.external.msTrackingProtectionEnabled === "function" &&
      win.external.msTrackingProtectionEnabled());
  return value == "1" || value === "yes";
}

function isTrackerDisabled(target: HaloTrackerTarget): boolean {
  if (!target.autoTrack) return true;
  try {
    if (window.localStorage?.getItem("haloTracker.disabled")) return true;
  } catch {
    // 隐私模式或存储受限时按未禁用处理。
  }
  if (target.doNotTrack && isDoNotTrackEnabled()) return true;
  if (target.domains.length > 0 && !target.domains.includes(window.location.hostname)) return true;
  return false;
}

export function reportHaloTracker(target: HaloTrackerTarget | undefined, targetUrl: URL, referrer: string): void {
  if (!target || isTrackerDisabled(target)) return;

  const payload = {
    group: target.group,
    plural: target.plural,
    name: target.name,
    hostname: window.location.hostname,
    screen: `${window.screen.width}x${window.screen.height}`,
    language: window.navigator.language,
    url: `${targetUrl.pathname}${targetUrl.search}`,
    referrer,
  };

  void fetch(target.endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch((error: unknown) => {
    skyDebug.warn("tracker", "Halo 访问统计上报失败", error);
  });
}
