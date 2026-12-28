import type Swup from "swup";
import type { Visit } from "swup";

const ANNOUNCER_ID = "swup-announcer";
const ANNOUNCER_STYLE =
  "position:absolute;top:0;left:0;clip:rect(0 0 0 0);clip-path:inset(50%);overflow:hidden;white-space:nowrap;word-wrap:normal;width:1px;height:1px;";

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function installSwupProgressBar(swup: Swup, options: { delay?: number; transition?: number } = {}): void {
  const delay = options.delay ?? 300;
  const transition = options.transition ?? 160;
  let bar: HTMLDivElement | null = null;
  let value = 0;
  let visible = false;
  let showTimer: number | undefined;
  let trickleTimer: number | undefined;
  let finishTimer: number | undefined;
  let hideTimer: number | undefined;

  const clearTimers = (): void => {
    window.clearTimeout(showTimer);
    window.clearInterval(trickleTimer);
    window.clearTimeout(finishTimer);
    window.clearTimeout(hideTimer);
    showTimer = trickleTimer = finishTimer = hideTimer = undefined;
  };

  const setProgress = (next: number): void => {
    value = Math.min(1, Math.max(0.1, next));
    bar?.style.setProperty("--progress", String(value));
  };

  const removeBar = (): void => {
    bar?.remove();
    bar = null;
    visible = false;
    value = 0;
  };

  const show = (): void => {
    if (visible) return;
    visible = true;
    bar ??= document.createElement("div");
    bar.className = "swup-progress-bar";
    bar.setAttribute("aria-hidden", "true");
    bar.style.setProperty("--progress", "0");
    bar.style.opacity = "1";
    if (!bar.isConnected) document.body.prepend(bar);
    void bar.offsetWidth;
    if (prefersReducedMotion()) {
      setProgress(0.35);
      return;
    }
    setProgress(0.1 + Math.random() * 0.15);
    trickleTimer = window.setInterval(() => setProgress(Math.min(0.9, value + Math.random() * 0.03)), transition);
  };

  const finish = (): void => {
    clearTimers();
    if (!visible || !bar) return;
    setProgress(1);
    if (prefersReducedMotion()) {
      removeBar();
      return;
    }
    finishTimer = window.setTimeout(() => {
      if (bar) bar.style.opacity = "0";
      hideTimer = window.setTimeout(removeBar, Math.round(transition * 1.5));
    }, transition);
  };

  swup.hooks.on("visit:start", () => {
    clearTimers();
    if (visible) removeBar();
    showTimer = window.setTimeout(show, delay);
  });
  swup.hooks.on("content:replace", () => {
    if (visible && value < 0.85) setProgress(0.85);
  });
  swup.hooks.on("visit:end", finish);
  swup.hooks.on("visit:abort", finish);
  swup.hooks.on("visit:fail", finish);
  swup.hooks.once("disable", () => {
    clearTimers();
    removeBar();
  });
}

function focusElement(target: string | Element | null): void {
  const element = typeof target === "string" ? document.querySelector(target) : target;
  if (!(element instanceof HTMLElement) || element.matches(":disabled")) return;
  if (element.tabIndex === -1) element.setAttribute("tabindex", "-1");
  element.focus({ preventScroll: true });
  if (document.activeElement !== element && !element.hasAttribute("tabindex")) {
    element.setAttribute("tabindex", "-1");
    element.focus({ preventScroll: true });
    if (document.activeElement !== element) element.removeAttribute("tabindex");
  }
}

function getPageAnnouncement(): string {
  const heading = document.querySelector("main h1, h1");
  const title = (heading?.getAttribute("aria-label") || heading?.textContent || document.title || "").trim();
  return title ? `已进入 ${title}` : `已打开 ${window.location.pathname}`;
}

export function installSwupA11y(swup: Swup, options: { focusSelector?: string } = {}): void {
  const focusSelector = options.focusSelector ?? "#swup";
  let announceTimer: number | undefined;
  let clearTimer: number | undefined;
  let tabFrom: EventTarget | null = null;
  let trackingTab = false;

  const getAnnouncer = (): HTMLElement => {
    const existing = document.getElementById(ANNOUNCER_ID);
    if (existing) return existing;
    const region = document.createElement("p");
    region.id = ANNOUNCER_ID;
    region.setAttribute("aria-live", "polite");
    region.setAttribute("aria-atomic", "true");
    region.style.cssText = ANNOUNCER_STYLE;
    document.body.appendChild(region);
    return region;
  };

  const clearAnnounceTimers = (): void => {
    window.clearTimeout(announceTimer);
    window.clearTimeout(clearTimer);
    announceTimer = clearTimer = undefined;
  };

  const announce = (message: string): void => {
    clearAnnounceTimers();
    announceTimer = window.setTimeout(() => {
      const region = getAnnouncer();
      const text = region.textContent === message ? `${message}.` : message;
      region.textContent = "";
      region.textContent = text;
      clearTimer = window.setTimeout(() => {
        region.textContent = "";
      }, 7000);
    }, 100);
  };

  const trackTab = (event: KeyboardEvent): void => {
    if (event.isTrusted && event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey) {
      tabFrom = event.target;
    }
  };

  const stopTrackingTab = (): void => {
    if (!trackingTab) return;
    document.removeEventListener("keydown", trackTab, true);
    trackingTab = false;
  };

  const startTrackingTab = (): void => {
    stopTrackingTab();
    tabFrom = null;
    trackingTab = true;
    document.addEventListener("keydown", trackTab, true);
  };

  const resetVisitState = (): void => {
    document.documentElement.removeAttribute("aria-busy");
    stopTrackingTab();
    tabFrom = null;
  };

  const respectReducedMotion = (visit: Visit): void => {
    if (!prefersReducedMotion()) return;
    visit.animation.animate = false;
    visit.scroll.animate = false;
  };

  swup.hooks.before("visit:start", respectReducedMotion);
  swup.hooks.before("link:self", respectReducedMotion);
  swup.hooks.before("link:anchor", respectReducedMotion);
  swup.hooks.on("visit:start", () => {
    document.documentElement.setAttribute("aria-busy", "true");
  });
  swup.hooks.on("content:replace", (visit) => {
    if (visit.meta.ncmMusic === true) return;
    if (visit.to.hash) {
      focusElement(focusSelector);
      return;
    }
    if (visit.animation.animate) startTrackingTab();
  });
  swup.hooks.on("scroll:anchor", (_visit, { hash }) => {
    if (hash) focusElement(swup.getAnchorElement(hash));
  });
  swup.hooks.on("visit:end", (visit) => {
    document.documentElement.removeAttribute("aria-busy");
    const userTabbed = trackingTab;
    stopTrackingTab();
    if (visit.meta.ncmMusic === true) return;
    if (!visit.to.hash) {
      const active = document.activeElement;
      const keepUserFocus =
        userTabbed &&
        tabFrom !== null &&
        active !== tabFrom &&
        active?.matches(":focus-visible") &&
        active !== document.body;
      if (!keepUserFocus) focusElement(focusSelector);
    }
    tabFrom = null;
    announce(getPageAnnouncement());
  });
  swup.hooks.on("visit:abort", resetVisitState);
  swup.hooks.on("visit:fail", resetVisitState);
  swup.hooks.once("disable", () => {
    resetVisitState();
    clearAnnounceTimers();
    document.getElementById(ANNOUNCER_ID)?.remove();
  });
}
