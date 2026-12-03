import { mountMusicGlass, readMusicArtwork } from "./music-glass.js";

function clock(seconds) {
  const whole = Math.floor(seconds);
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

export function ncmSidebarPlayer() {
  const life = new AbortController();
  let player;
  let unsubscribe;
  let scrubTrack;
  let releaseGlass;

  return {
    connected: false,
    musicPage: false,
    trackId: "", title: "", artist: "", cover: "", failedCover: "",
    phase: "idle", note: "", trial: false,
    position: 0, duration: 0, draft: null,
    canToggle: false, canStep: false, canSeek: false,

    get shownTime() { return this.draft ?? this.position; },
    get timeText() { return clock(this.shownTime); },
    get durationText() { return this.duration > 0 ? clock(this.duration) : "—"; },
    get playLabel() {
      if (this.phase === "playing") return "暂停";
      if (this.phase === "loading") return "取消加载";
      if (this.phase === "error") return "重试播放";
      return this.position > 0 ? "继续播放" : "播放";
    },
    artworkLoaded(img) {
      if (img.getAttribute("src") !== this.cover) return;
      const sample = readMusicArtwork(img);
      if (!sample) return;
      this.$root.dataset.artTone = sample.light < .42 ? "dark" : "light";
      this.$root.style.setProperty("--music-density", String(.16 + sample.texture * .18));
    },
    init() {
      releaseGlass = mountMusicGlass(this.$root);
      const connect = () => {
        this.musicPage = Boolean(document.head.querySelector("script[data-ncm-appearance-source]"));
        const api = window.NcmThemePlayer;
        if (life.signal.aborted || player || api?.version !== 1) return;
        player = api;
        unsubscribe = api.subscribe((state) => {
          if (life.signal.aborted) return;
          const track = state.track;
          if (this.trackId !== track.id || !state.canSeek) this.draft = null;
          if (this.cover !== (track.cover || "")) {
            this.failedCover = "";
            if (this.$root) {
              delete this.$root.dataset.artTone;
              this.$root.style.removeProperty("--music-density");
            }
          }
          this.trackId = track.id;
          this.title = track.id ? track.title : "";
          this.artist = track.id ? track.artist : "";
          this.cover = track.cover || "";
          this.phase = state.phase;
          this.note = state.note;
          this.trial = state.trial;
          this.canToggle = state.canToggle;
          this.canStep = state.canStep;
          this.canSeek = state.canSeek;
          this.position = state.position;
          this.duration = state.duration;
        });
        this.connected = true;
      };
      window.addEventListener("ncm:theme-player-ready", connect, { signal: life.signal });
      connect();
    },
    toggle() { if (this.canToggle) player.toggle(); },
    skip(direction) { if (this.canStep) player.step(direction); },
    beginScrub() { scrubTrack = this.trackId; },
    preview(seconds) {
      scrubTrack ??= this.trackId;
      if (scrubTrack === this.trackId) this.draft = seconds;
    },
    seek(seconds) {
      const current = scrubTrack == null || scrubTrack === this.trackId;
      this.cancelScrub();
      if (current && this.canSeek && Number.isFinite(seconds)) player.seek(Math.max(0, Math.min(this.duration, seconds)));
    },
    cancelScrub() {
      scrubTrack = undefined;
      this.draft = null;
    },
    destroy() {
      life.abort();
      releaseGlass?.();
      unsubscribe?.();
    },
  };
}
