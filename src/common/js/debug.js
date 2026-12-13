// @ts-check

/**
 * @typedef {"log" | "warn" | "error" | "event"} DebugLevel
 * @typedef {(scope: string, ...args: unknown[]) => void} DebugWriter
 * @typedef {Window & { SkyDebug?: Partial<Record<DebugLevel, DebugWriter>> & { enabled?: () => boolean } }} DebugWindow
 */

/**
 * @param {DebugLevel} level
 * @param {string} scope
 * @param {...unknown} args
 * @returns {void}
 */
function emit(level, scope, ...args) {
  const logger = /** @type {DebugWindow} */ (window).SkyDebug;
  if (!logger?.enabled?.()) return;
  logger[level]?.(scope, ...args);
}

export const skyDebug = Object.freeze({
  enabled() {
    return /** @type {DebugWindow} */ (window).SkyDebug?.enabled?.() === true;
  },
  /**
   * @param {string} scope
   * @param {...unknown} args
   * @returns {void}
   */
  log(scope, ...args) {
    emit("log", scope, ...args);
  },
  /**
   * @param {string} scope
   * @param {...unknown} args
   * @returns {void}
   */
  warn(scope, ...args) {
    emit("warn", scope, ...args);
  },
  /**
   * @param {string} scope
   * @param {...unknown} args
   * @returns {void}
   */
  error(scope, ...args) {
    emit("error", scope, ...args);
  },
  /**
   * @param {string} scope
   * @param {string} name
   * @param {Record<string, unknown>} [detail]
   * @returns {void}
   */
  event(scope, name, detail = {}) {
    emit("event", scope, name, detail);
  },
});
