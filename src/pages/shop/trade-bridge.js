const officialTags = "shop-buy-box, shop-page-cart, shop-page-checkout, shop-page-payments";
const panels = ".shop-card, .shop-cart-item, .shop-empty, .shop-order-locked";
const thumbnails = "img.shop-cart-item__image, img.shop-order-item__image";

export function mountTradeBridge({ content, signal }) {
  const components = [...content.querySelectorAll(officialTags)];
  if (components.some((element) => element.matches("shop-buy-box, shop-page-cart"))) {
    observeCartWrites(signal);
  }

  for (const component of components) {
    const sync = () => {
      for (const panel of component.querySelectorAll(panels)) {
        if (panel.classList.contains("sky-glow-card")) continue;
        panel.classList.add("sky-glow-card");
        panel.dataset.glowOwner = "integration";
        panel.dataset.glowInteraction = "hover focus";
      }
      for (const spec of component.querySelectorAll(".buy-box__spec")) {
        const label = spec.querySelector(".buy-box__spec-label");
        if (!label) continue;
        let current = label.querySelector(".sky-shop-buy-current");
        if (!current) {
          current = document.createElement("span");
          current.className = "sky-shop-buy-current";
          current.setAttribute("aria-live", "polite");
          label.append(current);
        }
        const selected = spec.querySelector(".buy-box__spec-option--selected .buy-box__spec-option-text");
        const text = selected?.textContent?.trim();
        const value = text ? "已选 " + text : "";
        if (current.textContent !== value) current.textContent = value;
      }
      for (const image of component.querySelectorAll(thumbnails)) updateThumbnail(image);
    };
    sync();

    const observer = new MutationObserver(sync);
    observer.observe(component, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    component.addEventListener("click", (event) => {
      const button = event.target.closest?.("button.shop-btn");
      if (button && !button.disabled) holdButtonWidth(button, signal);
    }, { capture: true, signal });
  }

  const order = content.matches("[data-shop-order]") ? content : content.querySelector("[data-shop-order]");
  if (order) mountOrderReceive(order, signal);
  for (const type of ["error", "load"]) {
    content.addEventListener(type, (event) => {
      if (event.target.matches?.(thumbnails)) updateThumbnail(event.target);
    }, { capture: true, signal });
  }
  for (const image of content.querySelectorAll(thumbnails)) updateThumbnail(image);
}

function updateThumbnail(image) {
  image.toggleAttribute("data-shop-missing-thumbnail", image.complete && !image.naturalWidth);
}

/* Halo 2.27 没有购物车变更事件。只观察当前商城页面的同源写入结果。 */
function observeCartWrites(signal) {
  const original = window.fetch;
  function observe(input, options) {
    const response = original.call(window, input, options);
    const method = String(options?.method ?? input?.method ?? "GET").toUpperCase();
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) return response;

    let url;
    try {
      url = new URL(input?.url ?? input, location.href);
    } catch {
      return response;
    }
    if (url.origin !== location.origin || !/^\/shop\/cart(?:\/items(?:\/[^/]+)?)?\/?$/.test(url.pathname)) {
      return response;
    }

    void response.then((result) => {
      if (!signal.aborted && result.ok && !result.redirected) {
        window.dispatchEvent(new Event("sky:shop-cart-changed"));
      }
    }, () => {});
    return response;
  }

  window.fetch = observe;
  signal.addEventListener("abort", () => {
    if (window.fetch === observe) window.fetch = original;
  }, { once: true });
}

function holdButtonWidth(button, signal) {
  if (button.style.getPropertyValue("--sky-shop-locked-size") || !button.offsetWidth) return;
  button.style.setProperty("--sky-shop-locked-size", button.offsetWidth + "px");
  button.dataset.shopWidthLocked = "";

  let timer = window.setTimeout(() => {
    if (!button.disabled && button.getAttribute("aria-busy") !== "true") release();
  }, 360);
  const observer = new MutationObserver(() => {
    if (!button.disabled && button.getAttribute("aria-busy") !== "true") release();
  });
  const release = () => {
    button.style.removeProperty("--sky-shop-locked-size");
    delete button.dataset.shopWidthLocked;
    observer.disconnect();
    clearTimeout(timer);
    timer = 0;
    signal.removeEventListener("abort", release);
  };
  observer.observe(button, { attributes: true, attributeFilter: ["disabled", "aria-busy"] });
  signal.addEventListener("abort", release, { once: true });
}

const RECEIVE_TIMEOUT_MS = 15_000;

function readCurrentOrder() {
  const rawPath = location.pathname || "/";
  const safePath = rawPath.startsWith("/") && !rawPath.startsWith("//") ? rawPath : "/";
  const target = safePath + (location.search || "");
  if (typeof location.replace === "function") {
    location.replace(target);
  } else {
    location.reload();
  }
}

function resolveSameOriginAction(form) {
  const attr = typeof form.getAttribute === "function" ? form.getAttribute("action") : null;
  const raw = (attr ?? (typeof form.action === "string" ? form.action : "")).trim();
  if (!raw || raw.startsWith("//") || raw.includes("\\")) return null;
  const base =
    (typeof form.baseURI === "string" && form.baseURI) ||
    (typeof location.href === "string" && location.href) ||
    (typeof location.origin === "string" && location.origin) ||
    "";
  if (base) {
    try {
      const parsed = new URL(raw, base);
      const expectedOrigin = location.origin || new URL(base).origin;
      const isHttp = parsed.protocol === "http:" || parsed.protocol === "https:";
      return isHttp && parsed.origin === expectedOrigin ? parsed.href : null;
    } catch {
      return null;
    }
  }
  return raw.startsWith("/") ? raw : null;
}

function mountOrderReceive(root, signal) {
  const dialog = root.querySelector("[data-shop-receive-dialog]");
  const opener = root.querySelector("[data-shop-receive-open]");
  const form = dialog?.querySelector("[data-shop-receive-form]");
  const submit = form?.querySelector("button[type=submit]");
  const dismiss = form?.querySelector("[data-shop-receive-dismiss]");
  const refresh = form?.querySelector("[data-shop-receive-refresh]");
  const status = form?.querySelector("[data-shop-receive-error]");
  if (!dialog || !opener || !form || !submit || !dismiss || !refresh || !status || typeof dialog.showModal !== "function") return;
  let mustRefresh = form.hasAttribute("data-shop-refresh-required");
  let activeAttempt = 0;
  let activeController = null;
  let activeTimer = 0;
  opener.hidden = false;

  function requireRefresh(message) {
    mustRefresh = submit.disabled = true;
    form.setAttribute("data-shop-refresh-required", "");
    refresh.hidden = false;
    status.textContent = message;
  }
  function endBusy() {
    clearTimeout(activeTimer);
    activeTimer = 0;
    dismiss.disabled = false;
    form.removeAttribute("aria-busy");
  }
  function failUnknown(focusRefresh = false) {
    activeAttempt += 1;
    activeController?.abort();
    activeController = null;
    endBusy();
    requireRefresh("暂未确认操作结果，请先刷新订单状态。");
    if (focusRefresh) refresh.focus?.({ preventScroll: true });
  }
  if (mustRefresh) requireRefresh("暂未确认操作结果，请先刷新订单状态。");

  opener.addEventListener("click", () => {
    if (!mustRefresh) status.textContent = "";
    if (!dialog.open) dialog.showModal();
  }, { signal });
  dismiss.addEventListener("click", () => dialog.close(), { signal });
  refresh.addEventListener("click", () => readCurrentOrder(), { signal });
  dialog.addEventListener("cancel", (event) => {
    if (form.hasAttribute("aria-busy")) event.preventDefault();
  }, { signal });
  dialog.addEventListener("click", (event) => {
    if (!form.hasAttribute("aria-busy") && event.target === dialog) dialog.close();
  }, { signal });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled || mustRefresh || form.hasAttribute("aria-busy")) return;
    const token = new FormData(form).get("_csrf");
    if (typeof token !== "string" || !token) {
      requireRefresh("请刷新页面后再确认收货。");
      return;
    }

    const actionUrl = resolveSameOriginAction(form);
    if (!actionUrl) {
      requireRefresh("请刷新页面后再确认收货。");
      return;
    }

    const attempt = ++activeAttempt;
    const requestController = new AbortController();
    activeController = requestController;
    holdButtonWidth(submit, signal);
    submit.disabled = true;
    dismiss.disabled = true;
    form.setAttribute("aria-busy", "true");
    status.textContent = "正在确认收货…";
    activeTimer = window.setTimeout(() => {
      if (attempt === activeAttempt && !signal.aborted) failUnknown(true);
    }, RECEIVE_TIMEOUT_MS);

    try {
      const response = await fetch(actionUrl, {
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        headers: { Accept: "application/json", "X-XSRF-TOKEN": token },
        signal: requestController.signal,
      });
      if (attempt !== activeAttempt || signal.aborted) return;
      activeController = null;
      endBusy();
      if (!response.ok) {
        requireRefresh("暂未确认操作结果，请先刷新订单状态。");
        refresh.focus?.({ preventScroll: true });
        return;
      }
      requireRefresh("正在刷新订单状态…");
      readCurrentOrder();
    } catch {
      if (attempt === activeAttempt && !signal.aborted) failUnknown(true);
    }
  }, { signal });

  signal.addEventListener("abort", () => {
    const wasBusy = form.hasAttribute("aria-busy");
    activeAttempt += 1;
    activeController?.abort();
    activeController = null;
    endBusy();
    if (wasBusy) requireRefresh("暂未确认操作结果，请先刷新订单状态。");
    if (dialog.open) dialog.close();
    opener.hidden = true;
  }, { once: true });
}
