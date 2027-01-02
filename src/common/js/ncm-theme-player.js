/* @halo-contract plugin=plugin-ncm surface=js-api contract=1.0.13 */
// The plugin owns the audio session. Reconnecting a theme control only observes it.
export function subscribeNcmPlayer(signal, render) {
  let current, unsubscribe;
  const release = () => {
    current = undefined;
    unsubscribe?.();
    unsubscribe = undefined;
  };
  const connect = () => {
    if (signal.aborted) return;
    const api = window.NcmThemePlayer;
    const next = api?.version === 1 ? api : undefined;
    if (current === next) return;
    release();
    if (!next) {
      render(null);
      return;
    }
    current = next;
    const stop = next.subscribe((state) => {
      if (!signal.aborted && current === next) render(state, next);
    });
    // subscribe delivers its first snapshot before returning the cleanup function.
    if (signal.aborted || current !== next) stop();
    else unsubscribe = stop;
  };
  window.addEventListener("ncm:theme-player-ready", connect, { signal });
  window.addEventListener("pageshow", connect, { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (!document.hidden) connect();
    },
    { signal },
  );
  document.addEventListener("swup:page:view", connect, { signal });
  signal.addEventListener("abort", release, { once: true });
  connect();
}

export function ncmTransportState(state) {
  const free = !state.playingElsewhere;
  return {
    canToggle: free && state.canToggle,
    canStep: free && state.canStep,
    canSeek: free && state.canSeek,
    bindingRequired: free && state.bindingRequired,
    playbackNotice: !free ? "正在其他页面播放" : state.needsUserGesture ? "点击播放" : "",
  };
}

export function requestNcmPlayback(api) {
  if (!api) return;
  const { canToggle, playingElsewhere, needsUserGesture, phase } = api.getSnapshot();
  if (!canToggle || playingElsewhere) return;
  if (!needsUserGesture && (phase === "playing" || phase === "loading")) return api.toggle();
  // Keep play in the original click when the browser requires a gesture.
  return api.play();
}
