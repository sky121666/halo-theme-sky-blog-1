/**
 * Shared abort-aware HTTP timeout helper for theme & plugin adapters.
 * Combines caller AbortSignal (e.g. Swup page signal) with a bounded timeout
 * without leaking timers or swallowing caller aborts.
 */
export function createTimeoutSignal(parentSignal, timeoutMs = 15000) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return { signal: parentSignal, clear() {} };
  }
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    const timerSignal = AbortSignal.timeout(timeoutMs);
    if (!parentSignal) return { signal: timerSignal, clear() {} };
    if (typeof AbortSignal.any === "function") {
      return { signal: AbortSignal.any([parentSignal, timerSignal]), clear() {} };
    }
  }
  const controller = new AbortController();
  const onParentAbort = () => controller.abort(parentSignal.reason);
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort(parentSignal.reason);
      return { signal: controller.signal, clear() {} };
    }
    parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }
  const timer = setTimeout(() => {
    const err = new Error(`Request timed out after ${timeoutMs}ms`);
    err.name = "TimeoutError";
    controller.abort(err);
  }, timeoutMs);
  return {
    signal: controller.signal,
    clear() {
      clearTimeout(timer);
      parentSignal?.removeEventListener("abort", onParentAbort);
    },
  };
}

export async function fetchWithTimeout(input, options = {}, timeoutMs = 15000, fetchImpl = fetch) {
  const { signal: parentSignal, ...rest } = options || {};
  const { signal, clear } = createTimeoutSignal(parentSignal, timeoutMs);
  try {
    return await fetchImpl(input, { ...rest, signal });
  } finally {
    clear();
  }
}

export function isAbortOrTimeoutError(error) {
  return error?.name === "AbortError" || error?.name === "TimeoutError";
}
