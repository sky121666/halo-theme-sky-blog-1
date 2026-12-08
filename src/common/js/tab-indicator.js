const activeTab = ':scope > :is([aria-current="page"], [aria-pressed="true"], [aria-selected="true"])';

export function mountTabIndicator(group, signal) {
  if (!group || signal?.aborted) return;
  let frame = 0;
  let observed;
  let geometry;
  let stretch;
  const elastic = group.hasAttribute("data-motion-stretch");
  const motion = elastic ? matchMedia("(prefers-reduced-motion: no-preference)") : null;
  const resize = new ResizeObserver(schedule);

  const scrollFade = group.hasAttribute("data-motion-scroll-fade");
  function updateEdges() {
    const start = Math.abs(group.scrollLeft);
    group.toggleAttribute("data-more-start", start > 1);
    group.toggleAttribute("data-more-end", start + group.clientWidth < group.scrollWidth - 1);
  }
  if (scrollFade) group.addEventListener("scroll", updateEdges, { passive: true, signal });

  function position(tab = group.querySelector(activeTab)) {
    if (scrollFade) updateEdges();
    if (observed !== tab) {
      if (observed) resize.unobserve(observed);
      observed = tab;
      if (tab) resize.observe(tab);
    }
    if (!tab?.offsetWidth) {
      group.removeAttribute("data-motion-ready");
      return;
    }
    // The group is the offset parent, including inside a scrolling or sticky rail.
    const next = { x: tab.offsetLeft, y: tab.offsetTop, width: tab.offsetWidth };
    group.style.setProperty("--tab-x", next.x + "px");
    group.style.setProperty("--tab-y", next.y + "px");
    group.style.setProperty("--tab-w", next.width + "px");
    group.style.setProperty("--tab-h", tab.offsetHeight + "px");
    group.setAttribute("data-motion-ready", "");
    if (motion?.matches && geometry && geometry.x !== next.x && group.animate) {
      stretch?.cancel();
      const direction = Math.sign(next.x - geometry.x);
      stretch = group.animate([
        { transform: `translate(${geometry.x}px, ${geometry.y}px) scaleX(${geometry.width / next.width})` },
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
    group.addEventListener("click", (event) => {
      const link = event.target.closest?.("a[href]");
      if (link?.parentElement === group && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) position(link);
    }, { signal });
    document.addEventListener("swup:visit:abort", schedule, { signal });
  }
  signal.addEventListener("abort", () => {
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
