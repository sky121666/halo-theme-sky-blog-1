const settle = "cubic-bezier(.22,1,.36,1)";
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

function rectCenter(rect) {
  return [rect.left + rect.width / 2, rect.top + rect.height / 2];
}

export function mountLinksDialogMotion(root, signal) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const activeAnimations = new Set();
  let dialogOrigin;
  let enteredFrom;
  let dialogAnimation;
  let closingDialog = null;

  function animate(node, frames, options) {
    if (!node?.animate || reduce.matches || signal.aborted) return null;
    const animation = node.animate(frames, { easing: settle, ...options });
    activeAnimations.add(animation);
    animation.finished.then(
      () => activeAnimations.delete(animation),
      () => activeAnimations.delete(animation),
    );
    return animation;
  }

  root.addEventListener(
    "click",
    (event) => {
      const source = event.target.closest(
        "[data-link-detail-key], [data-feed-open]",
      );
      if (!source) return;
      const [x, y] = rectCenter(source.getBoundingClientRect());
      enteredFrom = {
        x: event.detail ? event.clientX : x,
        y: event.detail ? event.clientY : y,
        time: performance.now(),
      };
    },
    { capture: true, signal },
  );
  signal.addEventListener(
    "abort",
    () => {
      activeAnimations.forEach((animation) => animation.cancel());
    },
    { once: true },
  );

  function interruptPanel(panel) {
    // 反向时从当前画面续播，取消后计算样式会立即回到静态值。
    let frame;
    if (panel && dialogAnimation?.effect?.target === panel && activeAnimations.has(dialogAnimation)) {
      const { opacity, transform } = getComputedStyle(panel);
      frame = { opacity, transform };
    }
    dialogAnimation?.cancel();
    return frame;
  }

  function revealDialog(dialog) {
    // A close animation may still own the panel: finish it before revealing, so a
    // quick reopen is not cancelled by the pending close.
    if (closingDialog && closingDialog !== dialog) {
      const previous = closingDialog;
      closingDialog = null;
      dialogAnimation?.cancel();
      previous.close();
    }
    if (closingDialog === dialog) closingDialog = null;
    const panel = dialog.querySelector(".modal-box");
    const start = interruptPanel(panel);
    if (!panel) return;
    dialogOrigin =
      enteredFrom && performance.now() - enteredFrom.time < 600
        ? enteredFrom
        : null;
    enteredFrom = null;
    const [x, y] = rectCenter(panel.getBoundingClientRect());
    const dx = dialogOrigin ? clamp((dialogOrigin.x - x) * 0.09, -34, 34) : 0;
    const dy = dialogOrigin ? clamp((dialogOrigin.y - y) * 0.09, -26, 26) : 10;
    dialogAnimation = animate(
      panel,
      [
        start ?? {
          opacity: 0.28,
          transform: `translate3d(${dx}px,${dy}px,0) scale(.975)`,
        },
        { opacity: 1, transform: "none" },
      ],
      { duration: 200 },
    );
  }

  function closeDialog(dialog) {
    if (!dialog.open || closingDialog === dialog) return;
    const panel = dialog.querySelector(".modal-box");
    if (!panel || reduce.matches) return dialog.close();
    const [x, y] = rectCenter(panel.getBoundingClientRect());
    const dx = dialogOrigin ? clamp((dialogOrigin.x - x) * 0.065, -24, 24) : 0;
    const dy = dialogOrigin ? clamp((dialogOrigin.y - y) * 0.065, -20, 20) : 6;
    closingDialog = dialog;
    const start = interruptPanel(panel);
    dialogAnimation = animate(
      panel,
      [
        start ?? { opacity: 1, transform: "none" },
        { opacity: 0, transform: `translate3d(${dx}px,${dy}px,0) scale(.985)` },
      ],
      { duration: 155, easing: "cubic-bezier(.42,0,1,1)", fill: "forwards" },
    );
    if (!dialogAnimation) {
      closingDialog = null;
      return dialog.close();
    }
    const animation = dialogAnimation;
    animation.finished.then(
      () => {
        if (dialogAnimation !== animation || signal.aborted) return;
        dialog.close();
        animation.cancel();
        if (closingDialog === dialog) closingDialog = null;
      },
      () => {
        if (dialogAnimation === animation) closingDialog = null;
      },
    );
  }

  return { revealDialog, closeDialog, isClosing: (dialog) => closingDialog === dialog };
}

export function mountLinksViewIndicator(root, signal) {
  const indicator = root.querySelector("[data-links-view-indicator]");
  if (!indicator) return;
  const tabs = indicator.parentElement;
  let frame = 0;
  function position() {
    frame = 0;
    const tab = tabs.querySelector('[aria-current="page"]');
    if (!tab?.offsetWidth) {
      indicator.hidden = true;
      return;
    }
    indicator.style.width = `${tab.offsetWidth}px`;
    indicator.style.transform = `translateX(${tab.offsetLeft}px)`;
    indicator.hidden = false;
    indicator.classList.add("ready");
    root.dataset.v9IndicatorReady = "";
  }
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(position);
  }
  const resize = new ResizeObserver(schedule);
  resize.observe(tabs);
  const selection = new MutationObserver(schedule);
  selection.observe(tabs, {
    subtree: true,
    attributes: true,
    attributeFilter: ["aria-current"],
  });
  position();
  signal.addEventListener(
    "abort",
    () => {
      resize.disconnect();
      selection.disconnect();
      cancelAnimationFrame(frame);
    },
    { once: true },
  );
}
