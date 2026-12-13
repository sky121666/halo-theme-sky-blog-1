const activeTab = ':scope > :is([aria-current="page"], [aria-pressed="true"], [aria-selected="true"])';
const mountedGroups = new WeakSet();

export function mountTabIndicator(group, signal) {
  // 公共组件和独立商城入口可能同时发现同一组标签。
  if (!group || signal?.aborted || mountedGroups.has(group)) return;
  mountedGroups.add(group);
  let frame = 0;
  let observed;
  let pendingTab;
  let geometry;
  let stretch;
  const elastic = group.hasAttribute("data-motion-stretch");
  const motion = elastic ? matchMedia("(prefers-reduced-motion: no-preference)") : null;
  const resize = new ResizeObserver(schedule);
  motion?.addEventListener("change", () => {
    if (!motion.matches) stretch?.cancel();
  }, { signal });

  const scrollFade = group.hasAttribute("data-motion-scroll-fade");
  let railWidth = 0;
  let railLeft = 0;
  function updateEdges() {
    railLeft = group.scrollLeft;
    const start = Math.abs(railLeft);
    const hasEnd = start + group.clientWidth < group.scrollWidth - 1;
    group.toggleAttribute("data-more-start", start > 1);
    group.toggleAttribute("data-more-end", hasEnd);
  }
  if (scrollFade) group.addEventListener("scroll", updateEdges, { passive: true, signal });

  function position() {
    const tab = pendingTab?.parentElement === group ? pendingTab : group.querySelector(activeTab);
    if (scrollFade) {
      const width = group.clientWidth;
      // 只纠正缩窄前可见的选中项，不拉回用户主动横滑离开的标签。
      if (width && width < railWidth && tab && tab === observed && geometry &&
          geometry.x >= railLeft - 1 && geometry.x + geometry.width <= railLeft + railWidth + 1) {
        const item = tab.getBoundingClientRect();
        const rail = group.getBoundingClientRect();
        const delta = item.left < rail.left ? item.left - rail.left : Math.max(0, item.right - rail.right);
        if (Math.abs(delta) > 1) group.scrollBy({ left: delta + Math.sign(delta) * 12, behavior: "instant" });
      }
      railWidth = width;
      updateEdges();
    }
    if (observed !== tab) {
      if (observed) resize.unobserve(observed);
      observed = tab;
      if (tab) resize.observe(tab);
    }
    // 批量读取几何属性后再写入样式，避免交替读写触发强制同步重排（forced reflow）。
    const tabWidth = tab?.offsetWidth || 0;
    if (!tab || !tabWidth) {
      stretch?.cancel();
      geometry = undefined;
      group.removeAttribute("data-motion-ready");
      return;
    }
    const next = { x: tab.offsetLeft, y: tab.offsetTop, width: tabWidth, height: tab.offsetHeight };
    const animate = motion?.matches && geometry && geometry.x !== next.x && group.animate;
    let start = geometry;
    if (animate && (stretch?.playState === "running" || stretch?.playState === "paused")) {
      // 反向时沿用伪元素的实际位置与伸展宽度，避免先跳到上一次的终点。
      const transform = getComputedStyle(group, "::after").transform;
      if (transform !== "none") {
        const matrix = new DOMMatrixReadOnly(transform);
        start = { x: matrix.e, y: matrix.f, width: geometry.width * matrix.a };
      }
    }
    if (geometry?.x !== next.x) group.style.setProperty("--tab-x", next.x + "px");
    if (geometry?.y !== next.y) group.style.setProperty("--tab-y", next.y + "px");
    if (geometry?.width !== next.width) group.style.setProperty("--tab-w", next.width + "px");
    if (geometry?.height !== next.height) group.style.setProperty("--tab-h", next.height + "px");
    if (!geometry) group.setAttribute("data-motion-ready", "");
    if (animate) {
      stretch?.cancel();
      const direction = Math.sign(next.x - start.x);
      stretch = group.animate([
        { transform: `translate(${start.x}px, ${start.y}px) scaleX(${start.width / next.width})` },
        { transform: `translate(${next.x - direction * 3}px, ${next.y}px) scaleX(1.08)`, offset: 0.72 },
        { transform: `translate(${next.x}px, ${next.y}px) scaleX(1)` },
      ], { duration: 240, easing: "cubic-bezier(.2,.7,.25,1)", pseudoElement: "::after" });
    }
    geometry = next;
  }
  function schedule() {
    if (frame || signal.aborted) return;
    frame = requestAnimationFrame(() => { frame = 0; position(); });
  }
  const mutations = new MutationObserver(schedule);
  mutations.observe(group, { childList: true, subtree: true, attributes: true,
    attributeFilter: ["aria-current", "aria-pressed", "aria-selected"] });
  resize.observe(group);
  document.fonts?.ready.then(schedule);
  if (group.hasAttribute("data-motion-server-tabs")) {
    // 只响应实际开始的导航。加载期间尺寸变化仍跟随目标，aria-current 留给服务端更新。
    document.addEventListener("swup:visit:start", (event) => {
      const link = event.detail?.visit?.trigger?.el;
      if (link?.parentElement !== group) return;
      pendingTab = link;
      schedule();
    }, { signal });
    const reset = () => {
      if (!pendingTab) return;
      pendingTab = undefined;
      schedule();
    };
    document.addEventListener("swup:visit:abort", reset, { signal });
    document.addEventListener("swup:visit:fail", reset, { signal });
  }
  signal.addEventListener("abort", () => {
    mountedGroups.delete(group);
    cancelAnimationFrame(frame);
    stretch?.cancel();
    mutations.disconnect();
    resize.disconnect();
    group.removeAttribute("data-more-start");
    group.removeAttribute("data-more-end");
    group.removeAttribute("data-motion-ready");
    for (const name of ["--tab-x", "--tab-y", "--tab-w", "--tab-h"]) group.style.removeProperty(name);
  }, { once: true });
  position();
}
