import { mountTabIndicator } from "../../common/js/tab-indicator.js";
import { buildCatalogUrl, readCatalogQuery } from "./catalog-query.js";
import { mountMobileBar } from "./mobile-purchase.js";

/**
 * 商品详情页：介绍/规格参数页签与移动端购买栏。
 * 无脚本时两个内容段按标题顺序展开；脚本就绪后才显示页签并收起非活动段。
 */
export function mountDetail({ content, signal }) {
  const product = content.matches?.("[data-shop-product]") ? content : content.querySelector("[data-shop-product]");
  if (product) {
    restoreCatalogLink(product);
    mountTabs(product, signal);
    mountMobileBar(product, signal);
  }
  const order = content.matches?.("[data-shop-order]") ? content : content.querySelector("[data-shop-order]");
  if (order) {
    mountOrderCancel(order, signal);
  }
  if (content.querySelector("[data-shop-copy]")) mountCopy(content, signal);
  if (product) {
    syncShareVisibility(product);
  }
}

function restoreCatalogLink(root) {
  const link = root.querySelector(".sky-shop-detail__top a.sky-shop-crumb");
  if (!link || !document.referrer) return;
  let from;
  let target;
  try {
    from = new URL(document.referrer);
    target = new URL(link.href, window.location.href);
  } catch {
    return;
  }
  const sameCatalog = from.pathname.replace(/\/$/, "") === target.pathname.replace(/\/$/, "");
  if (from.origin !== target.origin || !sameCatalog) return;
  const size = from.searchParams.get("size");
  if (size) target.searchParams.set("size", size);
  link.href = buildCatalogUrl(target, readCatalogQuery(from)).href;
}

/** 根据主题后台 share_hosts/share_suites 开关同步详情页分享按钮可见性 */
function syncShareVisibility(root) {
  requestAnimationFrame(() => {
    const hasModal = Boolean(document.querySelector('[x-data="shareModal"]'));
    if (hasModal) return;
    const inlineBtn = root.querySelector("[data-shop-share]");
    if (inlineBtn) inlineBtn.hidden = true;
    for (const dockShare of document.querySelectorAll('[data-sky-dock] [data-dock-label="分享商品"]')) {
      const container = dockShare.parentElement;
      if (container && container.parentElement?.hasAttribute("data-sky-dock")) {
        container.hidden = true;
      } else {
        dockShare.hidden = true;
      }
    }
  });
}


function mountCopy(root, signal) {
  const status = root.querySelector("[data-shop-copy-status]");
  for (const button of root.querySelectorAll("[data-shop-copy]")) {
    let timer = 0;
    const reset = () => {
      clearTimeout(timer);
      delete button.dataset.copyState;
      if (status) status.textContent = "";
    };
    button.addEventListener("click", async () => {
      const value = button.dataset.shopCopyValue;
      if (!value) return;
      reset();
      try {
        await navigator.clipboard.writeText(value);
        if (signal.aborted) return;
        button.dataset.copyState = "done";
        if (status) status.textContent = "已复制";
      } catch {
        if (signal.aborted) return;
        button.dataset.copyState = "error";
        if (status) status.textContent = "复制失败";
      }
      timer = window.setTimeout(reset, 1300);
    }, { signal });
    signal.addEventListener("abort", reset, { once: true });
  }
}

function mountTabs(root, signal) {
  const container = root.querySelector("[data-shop-tabs]");
  const tablist = container?.querySelector("[data-shop-tablist]");
  const tabs = tablist ? [...tablist.querySelectorAll("[data-shop-tab]")] : [];
  const panels = container ? [...container.querySelectorAll("[data-shop-panel]")] : [];
  if (!container || !tablist || tabs.length < 2 || panels.length < 2) return;

  function select(name, focus) {
    for (const tab of tabs) {
      const active = tab.dataset.shopTab === name;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active && focus) tab.focus();
    }
    for (const panel of panels) panel.toggleAttribute("hidden", panel.dataset.shopPanel !== name);
  }

  tablist.removeAttribute("hidden");
  container.setAttribute("data-shop-tabs-ready", "");
  select(tabs[0].dataset.shopTab, false);
  requestAnimationFrame(() => {
    if (!signal.aborted) mountTabIndicator(tablist, signal);
  });

  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener("click", () => select(tab.dataset.shopTab, false), { signal });
    tab.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (step) {
        event.preventDefault();
        const next = tabs[(index + step + tabs.length) % tabs.length];
        select(next.dataset.shopTab, true);
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        const next = event.key === "Home" ? tabs[0] : tabs.at(-1);
        select(next.dataset.shopTab, true);
      }
    }, { signal });
  }
}

/** 订单详情页：使用原生 <dialog> 确认取消订单，替代浏览器原生 window.confirm */
function mountOrderCancel(root, signal) {
  const dialog = root.querySelector("[data-shop-cancel-dialog]");
  const opener = root.querySelector("[data-shop-cancel-open]");
  const form = dialog?.querySelector("[data-shop-cancel-form]");
  const confirm = dialog?.querySelector("[data-shop-cancel-confirm]");
  const dismiss = dialog?.querySelector("[data-shop-cancel-dismiss]");
  const status = dialog?.querySelector("[data-shop-cancel-status]");
  if (!opener || !form || !confirm || !dismiss || !status || typeof dialog.showModal !== "function") return;
  let submitting = false;
  opener.hidden = false;

  opener.addEventListener("click", () => {
    if (!dialog.open) dialog.showModal();
  }, { signal });
  dismiss.addEventListener("click", () => dialog.close(), { signal });
  form.addEventListener("submit", (event) => {
    if (submitting || !dialog.open) {
      event.preventDefault();
      return;
    }
    submitting = true;
    confirm.disabled = dismiss.disabled = true;
    form.setAttribute("aria-busy", "true");
    status.hidden = false;
    status.textContent = "正在取消订单…";
  }, { signal });
  dialog.addEventListener("cancel", (event) => {
    if (submitting) event.preventDefault();
  }, { signal });
  dialog.addEventListener("click", (event) => {
    if (!submitting && event.target === dialog) dialog.close();
  }, { signal });

  signal.addEventListener("abort", () => {
    if (dialog.open) dialog.close();
    opener.hidden = true;
    confirm.disabled = dismiss.disabled = false;
    form.removeAttribute("aria-busy");
    status.hidden = true;
    status.textContent = "";
  }, { once: true });
}
