import { mountAtmosphere } from "./holo-atmosphere.js";
import { resolveThemeUrl } from "../../common/js/navigation-policy.js";

// 只突出带明确单位的测量值。型号、比例和普通描述保持后台原文。
const measurement = /^(最多\s*|最长\s*|最高\s*|最低\s*|最短\s*|约\s*|可达\s*)?(?:(\d+(?:[.,]\d+)?)(\s*)(DPI|[kMG]?Hz|fps|mAh|[mk]?Wh?|[kMGT]B|mm|cm|kg|ms|bit|小时|英寸|寸)(?![A-Za-z0-9])|([48]K|\d{3,4}p)(?![A-Za-z0-9]))(.*)$/iu;

function highlightSpec(notes) {
  if (notes.querySelector(".holo-meter")) return;
  const row = notes.querySelector(".data-grid > [data-featured]") || notes.querySelector(".data-grid > div");
  if (!row) return;
  const feature = document.createElement("dl");
  feature.className = "holo-meter";
  const value = row.querySelector("dd");
  const parts = measurement.exec(value.textContent);
  if (parts) {
    const [, qualifier, number, spacing, unit, resolution, detail] = parts;
    const figure = number ?? resolution;
    if (figure.length <= 6) {
      const makePart = (name, text) => {
        const span = document.createElement("span");
        span.className = name;
        span.textContent = text;
        return span;
      };
      const reading = makePart("meter-reading", "");
      reading.append(makePart("meter-value", figure));
      if (unit) reading.append(makePart("meter-unit", spacing + unit));
      value.replaceChildren();
      if (qualifier) value.append(makePart("meter-qualifier", qualifier));
      value.append(reading);
      if (detail) value.append(makePart("meter-detail", detail));
      if (figure.length > 4) feature.classList.add("holo-meter-wide");
    }
  }
  feature.append(row);
  notes.querySelector(".holo-feature-copy").prepend(feature);
}

function mountDirectory(content, signal) {
  const track = content.querySelector(".equipment-index-track");
  if (!track) return;
  const directory = track.closest("details");
  const toggle = directory?.querySelector("summary");
  const current = track.querySelector('[aria-current="page"]');
  let rail;
  let compactOpen = directory?.open;

  function revealCurrent() {
    if (!directory.open || !current || track.scrollHeight <= track.clientHeight) return;
    const bounds = track.getBoundingClientRect();
    const item = current.getBoundingClientRect();
    if (item.top < bounds.top) track.scrollTop += item.top - bounds.top;
    else if (item.bottom > bounds.bottom) track.scrollTop += item.bottom - bounds.bottom;
  }

  function layoutDirectory() {
    if (!directory) {
      if (!current || track.scrollWidth <= track.clientWidth) return;
      const bounds = track.getBoundingClientRect();
      const item = current.getBoundingClientRect();
      if (item.left < bounds.left) track.scrollLeft += item.left - bounds.left;
      else if (item.right > bounds.right) track.scrollLeft += item.right - bounds.right;
      return;
    }
    const nextRail = getComputedStyle(directory).getPropertyValue("--directory-rail").trim() === "1";
    if (nextRail === rail) return;
    if (rail === false) compactOpen = directory.open;
    const focus = document.activeElement;
    rail = nextRail;
    directory.open = rail || compactOpen || track.contains(focus);
    directory.toggleAttribute("data-rail", rail);
    if (rail && focus === toggle) (current || track.querySelector("a")).focus({ preventScroll: true });
    revealCurrent();
  }

  layoutDirectory();
  if (typeof ResizeObserver === "function") {
    // 尺寸变化后再决定展开状态。同步写 open 会改变被观察的高度，WebKit 会报 ResizeObserver loop。
    let scheduled = 0;
    const schedule = () => {
      if (!scheduled) scheduled = requestAnimationFrame(() => {
        scheduled = 0;
        layoutDirectory();
      });
    };
    const size = new ResizeObserver(schedule);
    size.observe(track.closest(".equipment-main"));
    signal.addEventListener("abort", () => {
      cancelAnimationFrame(scheduled);
      size.disconnect();
    }, { once: true });
  } else {
    window.addEventListener("resize", layoutDirectory, { signal });
  }
  if (!directory) {
    track.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key) || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
      const link = event.target.closest("a");
      if (!link) return;
      const target = { ArrowLeft: link.previousElementSibling, ArrowRight: link.nextElementSibling,
        Home: track.firstElementChild, End: track.lastElementChild }[event.key];
      event.preventDefault();
      target?.focus();
    }, { signal });
    return;
  }
  directory.addEventListener("toggle", revealCurrent, { signal });
  directory.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || rail || !directory.open) return;
    event.preventDefault();
    directory.open = false;
    toggle.focus({ preventScroll: true });
  }, { signal });
}

export function mountFolio({ content, signal }) {
  mountDirectory(content, signal);
  const folio = content.querySelector("[data-folio]");
  if (!folio) return;
  const leaves = Array.from(folio.querySelectorAll(".collection-leaf"));
  const byName = new Map(leaves.map((leaf) => [leaf.dataset.piece, leaf]));
  const status = folio.querySelector("[data-folio-status]");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const resource = resolveThemeUrl(location.href, location.origin);
  let visible = leaves.find((leaf) => !leaf.hidden);
  const atmosphere = mountAtmosphere(folio, signal, reduced);
  atmosphere.select(visible);
  let destination = visible;
  let revision = 0;
  let focusSelector, touch, slide;
  const animations = new Set();

  folio.querySelectorAll(".exhibit-notes").forEach(highlightSpec);

  function syncSide(leaf) {
    const input = leaf.querySelector(".holo-switch");
    const front = leaf.querySelector(".holo-face"), back = leaf.querySelector(".holo-back");
    front.inert = input.checked;
    back.inert = !input.checked;
    if (!input.checked) back.querySelector(".exhibit-notes").scrollTop = 0;
  }
  leaves.forEach(syncSide);
  folio.addEventListener("change", (event) => {
    if (!event.target.matches(".holo-switch")) return;
    syncSide(visible);
    atmosphere.select(visible);
    status.textContent = visible.getAttribute("aria-label") + (event.target.checked ? "，藏品资料" : "，卡片正面");
  }, { signal });

  function display() {
    clearSlide();
    if (visible === destination) return;
    destination.querySelector(".holo-switch").checked = false;
    syncSide(destination);
    visible.hidden = true;
    destination.hidden = false;
    visible = destination;
    atmosphere.select(visible);
    const cover = visible.querySelector(".holo-product img");
    if (cover) cover.loading = "eager";
    if (focusSelector) {
      const focus = visible.querySelector(focusSelector) || visible.querySelector(".holo-switch");
      focus?.focus({ preventScroll: true });
    }
    status.textContent = visible.querySelector(".exhibit-position").getAttribute("aria-label")
      + "，" + visible.getAttribute("aria-label");
  }

  function settle() {
    ++revision;
    for (const animation of animations) animation.cancel();
    animations.clear();
    if (visible !== destination) display();
  }

  function play(node, frames, options) {
    const animation = node.animate(frames, options);
    animations.add(animation);
    return animation.finished.then(() => true, () => false).finally(() => animations.delete(animation));
  }

  async function turn(next, step, animate, offset = 0) {
    const focus = visible.contains(document.activeElement) ? document.activeElement : null;
    focusSelector = focus?.closest(".holo-scene") ? ".holo-switch" : focus ? `a[data-step="${step}"]` : null;
    destination = next;
    const ticket = ++revision;
    if (!animate || reduced.matches || typeof folio.animate !== "function") {
      display();
      return;
    }
    const hinge = step > 0 ? "left center" : "right center";
    const pose = (degrees, pixels) => `perspective(1100px) translateX(${pixels * step}px) rotateY(${degrees * step}deg)`;
    const oldCard = visible.querySelector(".exhibit-mount");
    const finished = await play(oldCard, [
      { transformOrigin: hinge, transform: pose(0, offset * step), opacity: 1 },
      { transformOrigin: hinge, transform: pose(-53, -10), opacity: .08 },
    ], { duration: 145, easing: "cubic-bezier(.45,0,.88,.62)" });
    if (!finished || ticket !== revision || signal.aborted) return;
    display();
    const newCard = visible.querySelector(".exhibit-mount");
    void play(newCard, [
      { transformOrigin: hinge, transform: pose(51, 14), opacity: .12 },
      { transformOrigin: hinge, transform: pose(-2, 0), opacity: 1, offset: .78 },
      { transformOrigin: hinge, transform: pose(0, 0), opacity: 1 },
    ], { duration: 320, easing: "cubic-bezier(.22,.72,.2,1)" });
  }

  function findTurn(step) {
    return visible.querySelector(`a.exhibit-turn[data-step="${step}"]`);
  }

  function advance(step, offset = 0) {
    settle();
    const link = findTurn(step);
    if (!link) return;
    const next = byName.get(link.dataset.targetPiece);
    if (!next) {
      // 跨越插件分页时让链接走主题原有的导航与挂载流程。
      clearSlide();
      link.click();
      return;
    }
    const url = new URL(location.href);
    url.searchParams.set("piece", next.dataset.piece);
    url.hash = "";
    history.pushState({ ...history.state, url: url.pathname + url.search }, "", url);
    void turn(next, step, true, offset);
  }

  folio.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-target-piece]");
    if (!link || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    event.preventDefault();
    advance(Number(link.dataset.step));
  }, { signal });
  folio.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const input = visible.querySelector(".holo-switch");
    if ((event.key === "Enter" && event.target === input)
        || (event.key === "Escape" && input.checked && event.target.closest(".holo-scene"))) {
      event.preventDefault();
      input.click();
      input.focus({ preventScroll: true });
      return;
    }
    if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || event.target.closest(".holo-back")) return;
    event.preventDefault();
    advance(event.key === "ArrowRight" ? 1 : -1);
  }, { signal });

  const touchOptions = { passive: true, signal };
  const pageDrag = 29;
  function clearSlide() {
    if (!slide) return;
    clearTimeout(slide.timer);
    slide.preview.remove();
    slide.bay.removeAttribute("data-exhibit-swipe");
    slide.bay.removeAttribute("data-exhibit-reset");
    slide.bay.style.removeProperty("--exhibit-swipe-x");
    slide.bay.style.removeProperty("--exhibit-peek");
    slide = null;
  }

  function retractSlide() {
    if (!slide) return;
    slide.bay.setAttribute("data-exhibit-reset", "");
    positionSlide(0, 0);
    slide.timer = setTimeout(() => {
      clearSlide();
      // 松手时滑动标记仍阻止待机，回弹完成后再按当前交互状态选择卡片。
      content.dispatchEvent(new Event("sky:equipment-swipe-end"));
    }, 220);
  }

  function positionSlide(offset, amount) {
    slide.offset = offset;
    slide.bay.style.setProperty("--exhibit-swipe-x", offset.toFixed(1) + "px");
    slide.bay.style.setProperty("--exhibit-peek", amount.toFixed(2));
  }

  function showSlide(dx, link) {
    if (!slide) {
      const bay = visible.querySelector(".exhibit-bay");
      const preview = document.createElement("div");
      preview.className = "holo-scene exhibit-preview";
      preview.setAttribute("aria-hidden", "true");
      bay.prepend(preview);
      bay.setAttribute("data-exhibit-swipe", "");
      slide = { bay, preview };
    }
    if (slide.link !== link) {
      const adjacent = byName.get(link.dataset.targetPiece)?.querySelector(".holo-scene");
      slide.preview.hidden = !adjacent;
      if (adjacent) {
        slide.preview.dataset.finish = adjacent.dataset.finish;
        slide.preview.dataset.style = adjacent.dataset.style;
        slide.preview.style.setProperty("--custom-color", adjacent.style.getPropertyValue("--custom-color"));
      }
      slide.link = link;
    }
    const travel = Math.max(0, Math.abs(dx) - pageDrag);
    const limit = Math.min(54, touch.width * .17, touch.sideRoom);
    const offset = Math.sign(dx) * limit * (1 - Math.exp(-travel / 43));
    positionSlide(offset, Math.min(1, travel / 22));
  }

  folio.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch" || !event.isPrimary || visible !== destination) return;
    const front = event.target.closest(".holo-front-toggle");
    if (!front) return;
    clearSlide();
    const card = front.closest(".holo-scene").getBoundingClientRect();
    const sideRoom = Math.max(0, Math.min(card.left, innerWidth - card.right) - 5);
    touch = { id: event.pointerId, x: event.clientX, y: event.clientY, width: card.width, sideRoom };
  }, touchOptions);
  window.addEventListener("pointermove", (event) => {
    if (touch?.id !== event.pointerId || reduced.matches) return;
    const dx = event.clientX - touch.x, dy = event.clientY - touch.y;
    const link = Math.abs(dx) > pageDrag && Math.abs(dx) > Math.abs(dy) * 1.6 ? findTurn(dx < 0 ? 1 : -1) : null;
    if (link) showSlide(dx, link);
    else if (slide) positionSlide(0, 0);
  }, { ...touchOptions, capture: true });
  window.addEventListener("pointerup", (event) => {
    if (touch?.id !== event.pointerId) return;
    const dx = event.clientX - touch.x, dy = event.clientY - touch.y;
    const threshold = Math.min(82, Math.max(58, touch.width * .25));
    touch = null;
    const step = dx < 0 ? 1 : -1;
    const link = findTurn(step);
    if (Math.abs(dx) >= threshold && Math.abs(dx) >= Math.abs(dy) * 1.6 && link) {
      if (slide && slide.link !== link) clearSlide();
      advance(step, slide?.offset || 0);
    } else retractSlide();
  }, touchOptions);
  window.addEventListener("pointercancel", (event) => {
    if (touch?.id !== event.pointerId) return;
    touch = null;
    retractSlide();
  }, touchOptions);
  window.addEventListener("popstate", () => {
    if (resolveThemeUrl(location.href, location.origin) !== resource) return;
    touch = null;
    clearSlide();
    settle();
    const piece = new URL(location.href).searchParams.get("piece");
    const next = byName.get(piece) || (piece === "~last" ? leaves.at(-1) : leaves[0]);
    if (visible !== next) void turn(next, Math.sign(leaves.indexOf(next) - leaves.indexOf(visible)), false);
  }, { signal });
  reduced.addEventListener("change", () => { clearSlide(); settle(); }, { signal });
  return () => {
    ++revision;
    clearSlide();
    for (const animation of animations) animation.cancel();
    animations.clear();
    atmosphere.dispose();
  };
}
