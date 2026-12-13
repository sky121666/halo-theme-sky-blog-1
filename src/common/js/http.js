// @ts-check

/**
 * Shared abort-aware HTTP timeout and signal-composition helpers for theme & plugin adapters.
 * Keeps caller AbortSignal (e.g. Swup page signal) active through response body consumption,
 * avoids allocating wasted native timeout timers on partial-support runtimes, and normalizes
 * Chrome 116-123 timeout AbortErrors to TimeoutError when the caller did not abort.
 */
/** @typedef {AbortSignal | null | undefined} OptionalSignal */
/** @typedef {{name?: unknown} | null | undefined} NamedError */

/** @type {readonly ("text" | "json" | "arrayBuffer" | "blob" | "bytes")[]} */
const BODY_METHODS = ["text", "json", "arrayBuffer", "blob", "bytes"];

/**
 * @param {number} timeoutMs
 * @param {unknown} [cause]
 */
function createTimeoutError(timeoutMs, cause) {
  const error =
    cause !== undefined
      ? new Error(`Request timed out after ${timeoutMs}ms`, { cause })
      : new Error(`Request timed out after ${timeoutMs}ms`);
  error.name = "TimeoutError";
  return error;
}

/**
 * @param {...OptionalSignal} signals
 * @returns {{signal: AbortSignal | undefined, clear: () => void}}
 */
export function combineSignals(...signals) {
  const active = /** @type {AbortSignal[]} */ (signals.filter(Boolean));
  if (active.length === 0) return { signal: undefined, clear() {} };
  if (active.length === 1) return { signal: active[0], clear() {} };
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function") {
    return { signal: AbortSignal.any(active), clear() {} };
  }
  const controller = new AbortController();
  /** @type {Array<[AbortSignal, () => void]>} */
  const listeners = [];
  const clear = () => {
    for (const [source, handler] of listeners) {
      source.removeEventListener("abort", handler);
    }
    listeners.length = 0;
  };
  for (const source of active) {
    if (source.aborted) {
      clear();
      controller.abort(source.reason);
      return { signal: controller.signal, clear() {} };
    }
    const handler = () => {
      clear();
      controller.abort(source.reason);
    };
    listeners.push([source, handler]);
    source.addEventListener("abort", handler, { once: true });
  }
  return { signal: controller.signal, clear };
}

/**
 * @param {OptionalSignal} [parentSignal]
 * @param {number} [timeoutMs]
 * @returns {{signal: OptionalSignal, clear: () => void, managed: boolean}}
 */
export function createTimeoutSignal(parentSignal, timeoutMs = 15000) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return { signal: parentSignal, clear() {}, managed: false };
  }
  const hasNativeTimeout =
    typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function";
  const hasNativeAny =
    typeof AbortSignal !== "undefined" && typeof AbortSignal.any === "function";
  if (hasNativeTimeout && (!parentSignal || hasNativeAny)) {
    const timerSignal = AbortSignal.timeout(timeoutMs);
    const signal = parentSignal ? AbortSignal.any([parentSignal, timerSignal]) : timerSignal;
    return { signal, clear() {}, managed: false };
  }
  const controller = new AbortController();
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;
  let cleared = false;
  const clear = () => {
    if (cleared) return;
    cleared = true;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    parentSignal?.removeEventListener("abort", onParentAbort);
  };
  const onParentAbort = () => {
    clear();
    // Registered only when parentSignal is present.
    controller.abort(/** @type {AbortSignal} */ (parentSignal).reason);
  };
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort(parentSignal.reason);
      return { signal: controller.signal, clear() {}, managed: false };
    }
    parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }
  timer = setTimeout(() => {
    clear();
    controller.abort(createTimeoutError(timeoutMs));
  }, timeoutMs);
  return { signal: controller.signal, clear, managed: true };
}

/**
 * @param {NamedError} error
 * @param {OptionalSignal} signal
 * @param {OptionalSignal} parentSignal
 * @param {number} timeoutMs
 * @returns {unknown}
 */
function normalizeAbortError(error, signal, parentSignal, timeoutMs) {
  if (parentSignal?.aborted) return error;
  if (signal?.aborted && (error?.name === "AbortError" || error?.name === "TimeoutError")) {
    return error.name === "TimeoutError" ? error : createTimeoutError(timeoutMs, error);
  }
  return error;
}

/**
 * @param {Response} response
 * @param {() => void} clear
 * @param {OptionalSignal} signal
 * @param {OptionalSignal} parentSignal
 * @param {number} timeoutMs
 * @returns {Response}
 */
function attachResponseCleanup(response, clear, signal, parentSignal, timeoutMs) {
  if (!response || typeof response !== "object") {
    clear();
    return response;
  }
  const hasBody =
    response.status !== 204 &&
    response.status !== 304 &&
    response.bodyUsed !== true &&
    response.body !== null;
  const methods = hasBody
    ? BODY_METHODS.filter((name) => {
        if (typeof response[name] !== "function") return false;
        const own = Object.getOwnPropertyDescriptor(response, name);
        return own ? own.configurable === true : Object.isExtensible(response);
      })
    : [];
  if (methods.length === 0) {
    clear();
    return response;
  }
  for (const name of methods) {
    /** @type {() => Promise<unknown>} */
    const original = response[name];
    Object.defineProperty(response, name, {
      configurable: true,
      writable: true,
      /** @param {[]} args */
      async value(...args) {
        try {
          return await original.apply(this, args);
        } catch (error) {
          throw normalizeAbortError(/** @type {NamedError} */ (error), signal, parentSignal, timeoutMs);
        } finally {
          clear();
        }
      },
    });
  }
  return response;
}

/**
 * @param {RequestInfo | URL} input
 * @param {RequestInit} [options]
 * @param {number} [timeoutMs]
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Response>}
 */
export async function fetchWithTimeout(input, options = {}, timeoutMs = 15000, fetchImpl = fetch) {
  const { signal: parentSignal, ...rest } = options || {};
  const { signal, clear, managed } = createTimeoutSignal(parentSignal, timeoutMs);
  try {
    const response = await fetchImpl(input, { ...rest, signal });
    if (managed || (Number.isFinite(timeoutMs) && timeoutMs > 0)) {
      return attachResponseCleanup(response, clear, signal, parentSignal, timeoutMs);
    }
    return response;
  } catch (error) {
    clear();
    throw normalizeAbortError(/** @type {NamedError} */ (error), signal, parentSignal, timeoutMs);
  }
}

/**
 * @param {unknown} error
 * @returns {boolean}
 */
export function isAbortOrTimeoutError(error) {
  return (
    /** @type {NamedError} */ (error)?.name === "AbortError" ||
    /** @type {NamedError} */ (error)?.name === "TimeoutError"
  );
}
