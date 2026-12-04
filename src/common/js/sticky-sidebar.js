const bottomGap = 12; // CSS pixels below the sticky sidebar.

export function mountStickySidebar(sidebar, signal) {
  if (!sidebar || signal.aborted) return;
  const { defaultView: view, documentElement } = sidebar.ownerDocument;
  if (!view?.ResizeObserver) return;

  function updateFit() {
    if (signal.aborted) return;
    const height = sidebar.getBoundingClientRect().height;
    const inset = view.getComputedStyle(sidebar).top;
    const top = inset.endsWith("px") ? Number.parseFloat(inset) : NaN;
    const viewportHeight = Math.min(documentElement.clientHeight, view.visualViewport?.height ?? Infinity);
    sidebar.toggleAttribute("data-sticky-fit", height > 0 && top >= 0 && top + height + bottomGap <= viewportHeight);
  }

  const size = new view.ResizeObserver(updateFit);
  size.observe(sidebar, { box: "border-box" });
  view.addEventListener("resize", updateFit, { signal });
  view.visualViewport?.addEventListener("resize", updateFit, { signal });
  signal.addEventListener("abort", () => {
    size.disconnect();
    sidebar.removeAttribute("data-sticky-fit");
  }, { once: true });
  updateFit();
}
