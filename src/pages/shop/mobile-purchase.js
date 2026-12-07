const purchaseActions = ".buy-box__actions, .shop-subscription__actions";
const choices = ":is(.buy-box__spec-option:not(.buy-box__spec-option--disabled, .buy-box__spec-option--selected), .shop-subscription__tab:not([aria-pressed='true'], [aria-selected='true']))";

export function shouldShowPurchaseBar(narrow, action, viewport) {
  return Boolean(narrow && action && action.bottom > action.top && (action.top < viewport.top || action.bottom > viewport.bottom));
}

function isUsable(control) {
  return !control.matches(":disabled, [aria-disabled='true']") &&
    !control.closest("[hidden], [inert]") && control.getClientRects().length > 0 &&
    getComputedStyle(control).visibility === "visible";
}

function getDestination(buyBox, kind) {
  const actions = buyBox.querySelector(purchaseActions);
  if (!actions) return null;
  const available = [...actions.querySelectorAll("button, a[href]")].filter(isUsable);
  const action = available.find((control) => control.classList.contains("shop-btn-primary")) || available[0];
  if (action) {
    const label = kind === "SUBSCRIPTION" ? "查看订阅方案" : "查看购买选项";
    return { control: action, label, showPrice: kind !== "EXTERNAL" && kind !== "INQUIRY" };
  }
  const option = [...buyBox.querySelectorAll(choices)].find(isUsable);
  return option ? { control: option, label: kind === "SUBSCRIPTION" ? "选择方案" : "选择规格", showPrice: false } : null;
}

function readPrice(buyBox, kind) {
  const plans = buyBox.querySelectorAll(".shop-subscription__plan-price");
  const price = kind === "SUBSCRIPTION"
    ? buyBox.querySelector(".shop-subscription__plan:is(.is-selected, [aria-checked='true'], :has(:checked)) .shop-subscription__plan-price") ??
      (plans.length === 1 ? plans[0] : null)
    : buyBox.querySelector(".buy-box__price-value");
  if (!price) return "";
  const current = price.cloneNode(true);
  for (const previous of current.querySelectorAll("del, s, .shop-subscription__plan-original, .buy-box__price-original")) previous.remove();
  return current.textContent.replace(/\s+/g, " ").trim();
}

function visibleArea(action) {
  const viewport = window.visualViewport;
  let top = viewport?.offsetTop ?? 0;
  let bottom = top + (viewport?.height ?? innerHeight);
  const navbar = document.querySelector("[data-sky-nav-settings] > .drawer-content > .navbar");
  const nav = navbar?.getBoundingClientRect();
  if (nav && nav.top <= top + 1 && nav.bottom > top) top = nav.bottom;
  for (const overlay of document.querySelectorAll("[data-sky-dock='bottom'], [data-sky-dock='side'] .fab, .ncm-capsule")) {
    const rect = overlay.getBoundingClientRect();
    if (!rect.width || !rect.height || getComputedStyle(overlay).visibility !== "visible") continue;
    if (rect.left < action.right && rect.right > action.left && rect.top < bottom && rect.bottom > bottom - 100) {
      bottom = Math.max(top, rect.top);
    }
  }
  return { top, bottom };
}

export function mountMobileBar(root, signal) {
  const bar = root.querySelector("[data-shop-mobile-bar]");
  const button = bar?.querySelector("[data-shop-select]");
  const price = bar?.querySelector("[data-shop-current-price]");
  const buyBox = root.querySelector("shop-buy-box");
  if (!bar || !button || !price || !buyBox) return;
  const kind = bar.dataset.shopMobileKind;
  const narrow = matchMedia("(width <= 768px)");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let destination = null;

  function update() {
    frame = 0;
    destination = narrow.matches ? getDestination(buyBox, kind) : null;
    if (!destination) {
      bar.hidden = true;
      return;
    }
    const rect = destination.control.getBoundingClientRect();
    bar.hidden = !shouldShowPurchaseBar(true, rect, visibleArea(rect));
    if (bar.hidden) return;
    const confirmedPrice = destination.showPrice ? readPrice(buyBox, kind) : "";
    if (price.textContent !== confirmedPrice) price.textContent = confirmedPrice;
    price.hidden = !confirmedPrice;
    if (button.textContent !== destination.label) button.textContent = destination.label;
  }

  function schedule() {
    if (!frame && !signal.aborted) frame = requestAnimationFrame(update);
  }
  const changes = new MutationObserver(schedule);
  changes.observe(buyBox, { subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ["class", "hidden", "disabled", "aria-disabled", "aria-checked", "aria-selected", "aria-pressed"] });
  const sizes = new ResizeObserver(schedule);
  sizes.observe(buyBox);
  window.addEventListener("scroll", schedule, { passive: true, signal });
  window.addEventListener("resize", schedule, { passive: true, signal });
  window.visualViewport?.addEventListener("scroll", schedule, { passive: true, signal });
  window.visualViewport?.addEventListener("resize", schedule, { passive: true, signal });
  narrow.addEventListener("change", schedule, { signal });

  button.addEventListener("click", () => {
    const target = destination?.control;
    if (!target || !isUsable(target)) { schedule(); return; }
    target.focus({ preventScroll: true });
    target.scrollIntoView({ behavior: reduced.matches ? "auto" : "smooth", block: "center" });
  }, { signal });
  signal.addEventListener("abort", () => {
    cancelAnimationFrame(frame);
    changes.disconnect();
    sizes.disconnect();
    bar.hidden = true;
  }, { once: true });
  update();
}
