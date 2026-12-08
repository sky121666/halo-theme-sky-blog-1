import { fetchWithTimeout } from "./http.js";
import { readSharedGlobalInfo } from "../../pages/shop/cover-state.js";

const SHOP_CONFIG = "/apis/uc.api.ecommerce.halo.run/v1alpha1/ecommerceconfigs/shop";
let indicatorStarted = false;

export function startShopCartIndicator(): void {
  if (indicatorStarted) return;
  const getLinks = (): HTMLAnchorElement[] =>
    Array.from(document.querySelectorAll<HTMLAnchorElement>("[data-shop-cart-link]"));

  const firstLink = getLinks()[0];
  if (!firstLink) return;
  indicatorStarted = true;

  const cartUrl = new URL(firstLink.getAttribute("href") ?? "/shop/cart", window.location.href);
  const itemsUrl = new URL(cartUrl.pathname.replace(/\/$/, "") + "/items", cartUrl.origin);
  const productsUrl = new URL(cartUrl.pathname.replace(/\/cart\/?$/, "/products"), cartUrl.origin);
  const configUrl = new URL(SHOP_CONFIG, cartUrl.origin);
  const jsonRequest = {
    credentials: "same-origin",
    redirect: "manual",
    cache: "no-store",
    headers: { Accept: "application/json" },
  } as const;

  // 清理旧版会话缓存。入口和数量都以当前探测为准。
  try {
    window.sessionStorage.removeItem("sky-shop-cart-available");
    window.sessionStorage.removeItem("sky-shop-cart-count");
  } catch {
    // 浏览器可能禁止访问 sessionStorage。
  }

  let available = false;
  let previousCount = 0;
  let count = 0;
  let guestCheckout: Promise<boolean> | undefined;
  let probing: Promise<void> | undefined;
  let refreshing = false;
  let needsRefresh = false;

  function apply(): void {
    const onCart = window.location.pathname.replace(/\/$/, "") === cartUrl.pathname.replace(/\/$/, "");
    const current = available && onCart;

    for (const link of getLinks()) {
      link.hidden = !available;
      link.classList.toggle("is-active", current);
      if (current) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");

      const label = count > 0 ? `购物车，${count} 件商品` : "购物车";
      link.setAttribute("aria-label", label);
      link.setAttribute("title", label);
      for (const badge of link.querySelectorAll<HTMLElement>("[data-shop-cart-count]")) {
        badge.textContent = count > 99 ? "99+" : String(count);
        badge.hidden = !available || count <= 0;
        if (available && count > 0 && count !== previousCount) {
          badge.classList.remove("is-bump");
          void badge.offsetWidth;
          badge.classList.add("is-bump");
        }
      }
    }
    previousCount = count;
  }

  async function probe(): Promise<boolean> {
    try {
      const info = (await readSharedGlobalInfo(new URL("/actuator/globalinfo", cartUrl.origin).href, jsonRequest)) as {
        shopDisabled?: unknown;
        activations?: Record<string, { state?: string } | undefined>;
      } | null;
      if (info) {
        if (info.shopDisabled === true) return false;
        if (info.activations && info.activations["product-halo-commercial"]?.state !== "active") return false;
        if (info.shopDisabled === false) return true;
      }
    } catch {
      // 早期版本或代理环境允许通过商城目录路由确认能力。
    }

    try {
      const response = await fetchWithTimeout(
        productsUrl.href,
        {
          credentials: "same-origin",
          redirect: "manual",
          cache: "no-store",
          headers: { Accept: "text/html" },
        },
        8000,
      );
      return response.status === 200 && (await response.text()).includes("data-shop-catalog");
    } catch {
      return false;
    }
  }

  async function readGuestCheckout(): Promise<boolean> {
    const response = await fetchWithTimeout(configUrl.href, jsonRequest, 8000);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const config = (await response.json()) as { guestCheckoutEnabled?: unknown } | null;
    return config?.guestCheckoutEnabled === true;
  }

  async function resolveGuestCheckout(): Promise<boolean> {
    if (!guestCheckout) {
      const pending = readGuestCheckout().catch(() => {
        if (guestCheckout === pending) guestCheckout = undefined;
        return false;
      });
      guestCheckout = pending;
    }
    return guestCheckout;
  }

  async function loadCount(): Promise<void> {
    const links = getLinks();
    if (!available || !links.length) return;
    if (!links.some((link) => link.dataset.authenticated === "true")) {
      const guestBadgeEnabled = links.some((link) => link.dataset.shopGuestBadge !== "false");
      if (!guestBadgeEnabled || !(await resolveGuestCheckout())) {
        count = 0;
        apply();
        return;
      }
    }

    try {
      const response = await fetchWithTimeout(itemsUrl.href, jsonRequest, 8000);
      if (response.status === 404 || response.status === 410) available = false;
      const items: unknown = response.ok ? await response.json() : null;
      count = Array.isArray(items)
        ? items.reduce<number>((total, item) => {
            const quantity = Number(item?.quantity ?? 1);
            return total + (Number.isFinite(quantity) && quantity > 0 ? Math.floor(quantity) : 0);
          }, 0)
        : 0;
    } catch {
      count = 0;
    }
    apply();
  }

  async function refresh(): Promise<void> {
    needsRefresh = true;
    if (refreshing) return;
    refreshing = true;
    try {
      while (needsRefresh) {
        needsRefresh = false;
        await loadCount();
      }
    } finally {
      refreshing = false;
    }
  }

  function checkAvailability(): void {
    if (probing) return;
    available = false;
    count = 0;
    apply();
    probing = probe()
      .then((exists) => {
        available = exists;
        apply();
        if (exists) void refresh();
      })
      .finally(() => {
        probing = undefined;
      });
  }

  checkAvailability();
  document.addEventListener("swup:page:view", () => {
    apply();
    if (available) void refresh();
    else checkAvailability();
  });
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    guestCheckout = undefined;
    checkAvailability();
  });
  window.addEventListener("sky:shop-cart-changed", () => {
    if (available) void refresh();
  });
}
