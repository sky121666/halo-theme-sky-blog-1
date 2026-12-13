// @ts-check
import { skyDebug } from "./debug.js";

/** @typedef {import("../navigation").PageContext} PageContext */
/** @typedef {import("alpinejs").Alpine} Alpine */
/** @typedef {(context: PageContext) => void | (() => void)} PageFeature */
/** @typedef {(alpine: Alpine) => void} RegisterComponent */

/**
 * Compose features inside a page module. Swup imports the module explicitly and
 * owns when it mounts. Component registrations and cleanup stay local.
 */
export function createPage() {
  /** @type {PageFeature[]} */
  const features = [];
  /** @type {RegisterComponent[]} */
  const components = [];

  return {
    /** @param {PageFeature} feature */
    onMount: (feature) => features.push(feature),
    /** @param {RegisterComponent} register */
    useAlpine: (register) => components.push(register),
    /** @param {Alpine} alpine */
    registerAlpine(alpine) {
      for (const register of components) register(alpine);
    },
    /** @param {PageContext} context */
    mount(context) {
      /** @type {Array<() => void>} */
      const cleanups = [];
      const cleanup = () => {
        for (const dispose of cleanups.splice(0).reverse()) {
          try {
            dispose();
          } catch (error) {
            skyDebug.error("page", "页面清理失败", error);
          }
        }
      };
      try {
        for (const feature of features) {
          const dispose = feature(context);
          if (typeof dispose === "function") cleanups.push(dispose);
        }
      } catch (error) {
        cleanup();
        throw error;
      }
      return cleanup;
    },
  };
}

/**
 * 首页和瞬间列表返回时，用户输入或离页即停止校正。调用方决定恢复时机和焦点。
 * @param {AbortSignal} pageSignal
 * @param {HTMLElement} link
 * @param {number | undefined} top
 */
export function beginLinkRestore(pageSignal, link, top) {
  const controller = new AbortController();
  const { signal } = controller;
  const cancel = () => controller.abort();
  if (pageSignal.aborted) cancel();
  else pageSignal.addEventListener("abort", cancel, { once: true, signal });
  for (const type of ["pointerdown", "wheel", "keydown"]) {
    window.addEventListener(type, cancel, { signal, passive: true, capture: true });
  }
  function align() {
    if (signal.aborted || top === undefined || !Number.isFinite(top) || !link.isConnected || !link.getClientRects().length) return;
    const target = Math.max(0, Math.min(top, window.innerHeight - link.offsetHeight));
    const delta = link.getBoundingClientRect().top - target;
    if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "instant" });
  }
  return { signal, cancel, align };
}
