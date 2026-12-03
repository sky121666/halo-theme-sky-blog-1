import { mountMusicGlass, readMusicArtwork } from "./music-glass.js";
import { ncmTransportState, requestNcmPlayback, subscribeNcmPlayer } from "./ncm-theme-player.js";

function clock(seconds) {
  const whole = Math.floor(seconds);
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

export function ncmSidebarPlayer() {
  const life = new AbortController();
  let player;
  let scrubTrack;
  let releaseGlass;

  return {
    connected: false,
    musicPage: false,
    trackId: "", title: "", artist: "", cover: "", failedCover: "",
    phase: "idle", note: "", trial: false,
    bindingRequired: false, playbackNotice: "",
    position: 0, duration: 0, draft: null,
    canToggle: false, canStep: false, canSeek: false,

    get shownTime() { return this.draft ?? this.position; },
    get timeText() { return clock(this.shownTime); },
    get durationText() { return this.duration > 0 ? clock(this.duration) : "—"; },
    get playLabel() {
      if (this.playbackNotice) return this.playbackNotice;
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
      this.musicPage = Boolean(document.head.querySelector("script[data-ncm-appearance-source]"));
      subscribeNcmPlayer(life.signal, (state, api) => {
        player = api;
        this.connected = !!state;
        if (!state) return;
        const track = state.track;
        Object.assign(this, ncmTransportState(state));
        if (this.trackId !== track.id || !this.canSeek) this.draft = null;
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
        this.position = state.position;
        this.duration = state.duration;
      });
    },
    toggle() { return requestNcmPlayback(player); },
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
    },
  };
}
