const imageSelector = "img[data-shop-cover-image]";

export function resolveCoverState(image) {
  if (!image) return "missing";
  if (!image.complete) return "loading";
  return image.naturalWidth > 0 ? "ready" : "failure";
}

/** Keep one media slot even when a published cover cannot be decoded. */
export function mountShopCovers({ content, signal }) {
  if (signal.aborted) return;

  function sync(image) {
    const frame = image.closest("[data-shop-cover]");
    if (!frame) return;
    const state = resolveCoverState(image);
    if (frame.dataset.coverState !== state) frame.dataset.coverState = state;
  }

  function inspect(node) {
    if (node.nodeType !== 1) return;
    if (node.matches(imageSelector)) sync(node);
    for (const image of node.querySelectorAll(imageSelector)) sync(image);
  }

  for (const type of ["load", "error"]) {
    content.addEventListener(type, (event) => {
      if (event.target.matches?.(imageSelector)) sync(event.target);
    }, { capture: true, signal });
  }
  // Includes freshly replaced catalog results and an optional server-rendered showcase.
  const records = new MutationObserver((changes) => {
    for (const change of changes) for (const node of change.addedNodes) inspect(node);
  });
  records.observe(content, { childList: true, subtree: true });
  signal.addEventListener("abort", () => records.disconnect(), { once: true });
  inspect(content);
}
