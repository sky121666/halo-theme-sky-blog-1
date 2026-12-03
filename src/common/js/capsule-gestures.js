// Keep drag ownership local. A touch on the title may still activate its link.
export function bindCapsuleGestures(release, seek, widget, signal) {
  const options = { signal };
  const host = release.closest(".ncm-capsule");
  let pull, suppressClick = false, scrubPointer, scrubTrack;
  function resetPull() {
    pull = undefined;
    delete host.dataset.pulling;
    host.style.removeProperty("--nc-pull");
  }
  release.addEventListener("pointerdown", event => {
    suppressClick = false;
    if (!event.isPrimary || event.pointerType === "mouse" || event.target.closest("button")) return;
    pull = { id: event.pointerId, y: event.clientY, x: event.clientX, distance: 0 };
  }, options);
  release.addEventListener("pointermove", event => {
    if (pull?.id !== event.pointerId) return;
    const distance = Math.max(0, event.clientY - pull.y);
    if (!suppressClick) {
      if (Math.abs(event.clientX - pull.x) > distance + 8) { resetPull(); return; }
      if (distance < 7) return;
      suppressClick = true;
      release.setPointerCapture(event.pointerId);
      host.dataset.pulling = "";
    }
    pull.distance = distance;
    host.style.setProperty("--nc-pull", distance + "px");
  }, options);
  release.addEventListener("pointerup", event => {
    if (pull?.id !== event.pointerId) return;
    const shrink = pull.distance >= Math.min(75, host.clientHeight * .15);
    if (shrink) widget.show("capsule");
    resetPull();
  }, options);
  release.addEventListener("pointercancel", resetPull, options);
  release.addEventListener("lostpointercapture", event => {
    if (pull?.id === event.pointerId && !release.hasPointerCapture(event.pointerId)) resetPull();
  }, options);
  release.addEventListener("click", event => {
    if (suppressClick && event.detail) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressClick = false;
    }
  }, { signal, capture: true });

  // Keep the native range for keyboard and assistive input. Pointer gestures
  // land on its wrapper so a compatibility change cannot commit a second seek.
  const scrubber = seek.parentElement;
  function preview(event) {
    const rect = seek.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    widget.scrub(Math.round(ratio * widget.duration));
  }
  scrubber.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || !widget.canSeek) return;
    event.preventDefault();
    seek.focus({ preventScroll: true });
    scrubber.setPointerCapture(event.pointerId);
    scrubPointer = event.pointerId;
    scrubTrack = widget.id;
    preview(event);
  }, options);
  scrubber.addEventListener("pointermove", event => {
    if (scrubPointer === event.pointerId && scrubTrack === widget.id) preview(event);
  }, options);
  scrubber.addEventListener("pointerup", event => {
    if (scrubPointer !== event.pointerId) return;
    scrubPointer = undefined;
    if (scrubTrack === widget.id && widget.canSeek) {
      preview(event);
      widget.commitSeek(widget.draft);
    } else widget.cancelScrub();
  }, options);
  function cancelPointer(event) {
    if (scrubPointer !== event.pointerId) return;
    scrubPointer = undefined;
    widget.cancelScrub();
  }
  scrubber.addEventListener("pointercancel", cancelPointer, options);
  scrubber.addEventListener("lostpointercapture", cancelPointer, options);
}
