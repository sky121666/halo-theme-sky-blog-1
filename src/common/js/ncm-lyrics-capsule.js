import { bindCapsuleGestures } from "./capsule-gestures.js";
import { capsuleLyricsView, readCapsuleLyrics } from "./capsule-lyrics.js";
import { fetchWithTimeout } from "./http.js";
import { ncmTransportState, requestNcmPlayback, subscribeNcmPlayer } from "./ncm-theme-player.js";

const modes = { off: "顺序播放", all: "列表循环", one: "单曲循环" };
function clock(time) {
  const value = Math.max(0, Math.floor(time || 0));
  return String(Math.floor(value / 60)).padStart(2, "0") + ":" + String(value % 60).padStart(2, "0");
}

export function ncmLyricsCapsule() {
  const life = new AbortController();
  let player, view, observer, lyricsRequest, loadedId, seekId;
  let queueRevision;
  let frame = 0, lastSample = 0, sampleTime = 0, seekTimer;
  let likeRequest = 0, queueVisited = false, opener = "cover";
  let rotation, discState;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  function turnDisc(el, shape, playing) {
    if (!el) return;
    const state = motion.matches || shape === "expanded" ? "flat" : playing ? "turn" : "hold";
    if (discState === state) return;
    discState = state;
    const transform = getComputedStyle(el).transform;
    const matrix = new DOMMatrixReadOnly(transform === "none" ? undefined : transform);
    const angle = Math.atan2(matrix.b, matrix.a) * 180 / Math.PI;
    rotation?.cancel();
    el.style.transform = state === "flat" ? "" : `rotate(${angle}deg)`;
    if (motion.matches || state === "hold") return;
    rotation = el.animate([{ transform: `rotate(${angle}deg)` },
      { transform: `rotate(${state === "turn" ? angle + 360 : 0}deg)` }],
    state === "turn" ? { duration: 18000, iterations: Infinity } : { duration: 300, easing: "ease-out" });
  }
  const reduced = () => motion.matches;

  return {
    available: false, shape: "ball", tab: "lyrics", browsing: false, volumeOpen: false, volumePeek: false,
    id: "", title: "", artist: "", cover: "", failedCover: "", trial: false,
    phase: "idle", position: 0, duration: 0, draft: null, pendingSeek: null, canSeek: false, canToggle: false, canStep: false,
    playbackNotice: "", bindingRequired: false,
    index: -1, queue: [], queueCursor: 0, queueRequested: false, canPlayAt: false, modeSupported: false,
    mode: null, volumeSupported: false, volumePercent: 0, liked: null, likeSupported: false, canLike: false, likeBusy: false,
    lyricNote: "", instrumental: false, feedback: "",
    get volumeVisible() { return this.volumeOpen || this.volumePeek; },
    get playing() { return this.phase === "playing"; },
    get playLabel() { return this.playbackNotice || (this.playing ? "暂停" : this.phase === "loading" ? "取消加载" : this.phase === "error" ? "重试播放" : "播放"); },
    get modeLabel() { return modes[this.mode] || "播放模式"; },
    get displayedTime() { return this.draft ?? this.pendingSeek ?? this.position; },
    get elapsed() { return clock(this.displayedTime); },
    get total() { return clock(this.duration); },
    init() {
      document.addEventListener("visibilitychange", () => this.paint(), { signal: life.signal });
      this.$nextTick(() => {
        if (life.signal.aborted) return;
        view = capsuleLyricsView({ lines: this.$refs.lines, ticker: this.$refs.tickerLines, scroller: this.$refs.scroller });
        bindCapsuleGestures(this.$refs.release, this.$refs.seek, this, life.signal);
        motion.addEventListener("change", () => {
          discState = undefined;
          turnDisc(this.$refs.disc, this.shape, this.playing);
          this.paint();
        }, { signal: life.signal });
        observer = new ResizeObserver(() => {
          if (this.shape === "expanded" && !this.browsing && this.tab === "lyrics") view.center();
          if (this.shape === "capsule") view.measureStrip();
        });
        observer.observe(this.$refs.scroller);
        observer.observe(this.$refs.ticker);
        subscribeNcmPlayer(life.signal, (state, api) => {
          if (player !== api) {
            queueRevision = undefined; queueVisited = false;
            this.queue = []; this.queueCursor = 0;
          }
          player = api;
          if (state) this.sync(state);
          else { this.available = false; this.paint(); }
        });
      });
    },
    sync(state) {
      this.available = state.showFloating;
      if (state.track.id !== this.id) {
        this.draft = this.pendingSeek = null; seekId = undefined;
        clearTimeout(seekTimer);
        this.id = state.track.id;
        this.failedCover = "";
        this.feedback = "";
        this.browsing = this.likeBusy = false;
        likeRequest++;
        lyricsRequest?.abort();
        loadedId = undefined;
        this.instrumental = false;
        view.load([]);
      }
      this.title = state.track.title; this.artist = state.track.artist; this.cover = state.track.cover;
      const recovered = this.phase === "error" && state.phase !== "error";
      this.phase = state.phase; this.trial = state.trial;
      Object.assign(this, ncmTransportState(state));
      this.index = state.index; this.duration = state.duration;
      if (!this.canSeek) this.draft = null;
      if (this.pendingSeek != null && (!this.canSeek || state.phase === "error" || Math.abs(state.position - this.pendingSeek) < 1)) {
        this.pendingSeek = null;
        clearTimeout(seekTimer);
      }
      if (this.position !== state.position || !lastSample || state.phase !== "playing") {
        this.position = sampleTime = state.position;
        lastSample = performance.now();
      }
      const free = !state.playingElsewhere;
      this.volumeSupported = free && state.canSetVolume;
      this.volumePercent = Math.round((state.volume ?? 0) * 100);
      this.mode = state.loopMode;
      this.modeSupported = free && state.canSetLoopMode;
      this.liked = state.liked;
      this.canLike = free && state.canLike;
      this.likeSupported = this.liked !== null || this.canLike;
      this.canPlayAt = free && state.canPlayAt;
      if (this.available) this.readQueue(state.queueRevision);
      turnDisc(this.$refs.disc, this.shape, this.playing);
      if (recovered) this.feedback = "";
      if (state.phase === "error") this.feedback = state.note || "播放失败";
      if (this.available && this.shape !== "ball") void this.ensureLyrics();
      this.paint();
    },
    paint() {
      cancelAnimationFrame(frame);
      if (document.hidden || !this.available || life.signal.aborted) return;
      const at = this.displayedTime;
      this.$root.style.setProperty("--nc-progress", (this.duration ? Math.min(100, at / this.duration * 100) : 0) + "%");
      if (this.shape === "ball" || this.tab === "queue" && this.shape === "expanded") return;
      const fallback = [this.title, this.artist].filter(Boolean).join(" · ") || "站点歌单";
      const update = () => {
        const preview = this.draft ?? this.pendingSeek;
        const delta = this.playing && preview == null ? Math.min(1, (performance.now() - lastSample) / 1000) : 0;
        view.update(((preview ?? sampleTime) + delta) * 1000, this.shape, !this.browsing || preview != null, fallback, preview != null);
        if (this.playing && !reduced() && !document.hidden && !life.signal.aborted) frame = requestAnimationFrame(update);
      };
      update();
    },
    async ensureLyrics() {
      if (!this.id) { this.lyricNote = "选择歌曲后显示歌词"; return; }
      if (loadedId === this.id) return;
      loadedId = this.id;
      const request = lyricsRequest = new AbortController();
      this.lyricNote = "读取歌词中…";
      try {
        const response = await fetchWithTimeout('/music/lyric/' + encodeURIComponent(this.id) + '?view=timed', { signal: request.signal }, 10000);
        if (!response.ok) throw new Error("歌词暂时无法加载");
        const result = await response.json();
        if (request.signal.aborted) return;
        this.instrumental = result.instrumental === true;
        const lines = this.instrumental ? [] : readCapsuleLyrics(result);
        view.load(lines);
        this.lyricNote = result.instrumental ? "纯音乐" : lines.length ? "" : "暂无歌词";
        this.paint();
      } catch {
        if (!request.signal.aborted) this.lyricNote = "歌词暂时无法加载";
      }
    },
    openPanel(origin) {
      if (!player || this.shape === "expanded") return;
      opener = origin;
      if (origin === "lyrics") { this.tab = "lyrics"; this.browsing = false; }
      const api = player;
      void api.prepare().catch(() => {
        if (!life.signal.aborted && player === api && this.shape === "expanded") this.feedback = "播放控件暂时未能加载";
      });
      this.show("expanded");
    },
    show(shape) {
      const wasExpanded = this.shape === "expanded";
      this.shape = shape; this.volumeOpen = this.volumePeek = false;
      view.stopFollow();
      turnDisc(this.$refs.disc, shape, this.playing);
      if (shape !== "ball") {
        if (this.lyricNote === "歌词暂时无法加载") loadedId = undefined;
        void this.ensureLyrics();
      }
      this.$nextTick(() => {
        if (life.signal.aborted || this.shape !== shape) return;
        const selectedTab = this.tab === "queue" ? this.$refs.queueTab : this.$refs.lyricsTab;
        const compactFocus = wasExpanded && opener === "lyrics" ? this.$refs.ticker : this.$refs.pill;
        (shape === "expanded" ? selectedTab : shape === "capsule" ? compactFocus : this.$refs.orb)?.focus({ preventScroll:true });
        this.paint();
        if (shape === "expanded" && this.tab === "lyrics" && !this.browsing) view.center();
        if (shape === "expanded" && this.tab === "queue" && !queueVisited) this.centerQueue();
      });
    },
    escapeLayer(event) {
      if (this.volumeVisible) {
        this.volumeOpen = this.volumePeek = false;
        this.$refs.volumeButton.focus({ preventScroll:true });
      } else if (this.shape !== "ball") {
        this.show(this.shape === "expanded" ? "capsule" : "ball");
      } else return;
      event.stopPropagation();
      event.preventDefault();
    },
    selectTab(tab) {
      this.tab = tab; this.volumeOpen = this.volumePeek = false;
      (tab === "queue" ? this.$refs.queueTab : this.$refs.lyricsTab)?.focus({ preventScroll: true });
      view.stopFollow();
      if (tab === "queue") this.queueRequested = true;
      this.$nextTick(() => {
        if (life.signal.aborted) return;
        this.paint();
        if (tab !== this.tab || this.shape !== "expanded") return;
        if (tab === "lyrics" && !this.browsing) view.center();
        if (tab === "queue" && !queueVisited) this.centerQueue();
      });
    },
    centerQueue() {
      const list = this.$refs.queueList;
      const selected = list.querySelector('[aria-current="true"]');
      if (selected) {
        list.scrollTop += selected.getBoundingClientRect().top - list.getBoundingClientRect().top - (list.clientHeight - selected.offsetHeight) / 2;
        this.queueCursor = this.index;
        queueVisited = true;
      }
    },
    readQueue(revision) {
      if (queueRevision === revision) return;
      const cursorId = this.queue[this.queueCursor]?.id;
      queueRevision = revision;
      this.queue = player.getQueue();
      const preserved = cursorId ? this.queue.findIndex(song => song.id === cursorId) : -1;
      this.queueCursor = preserved >= 0 ? preserved : Math.max(0, this.index);
      if (this.shape === "expanded" && this.tab === "queue" && !queueVisited && this.queue.length) this.$nextTick(() => {
        if (life.signal.aborted) return;
        if (this.shape === "expanded" && this.tab === "queue" && !queueVisited) this.centerQueue();
      });
    },
    moveRow(event) {
      const row = event.target.closest("button[data-row]");
      if (!row || event.altKey || event.metaKey || event.ctrlKey) return;
      const buttons = event.currentTarget.querySelectorAll("button[data-row]");
      const index = Number(row.dataset.row);
      const positions = { ArrowUp:index - 1, ArrowDown:index + 1, Home:0, End:buttons.length - 1 };
      if (!Object.hasOwn(positions, event.key)) return;
      event.preventDefault();
      const target = buttons[Math.max(0, Math.min(buttons.length - 1, positions[event.key]))];
      target.focus({ preventScroll:true });
      const list = this.tab === "queue" ? this.$refs.queueList : this.$refs.scroller;
      const bounds = list.getBoundingClientRect(), item = target.getBoundingClientRect();
      list.scrollTop += Math.min(0, item.top - bounds.top) + Math.max(0, item.bottom - bounds.bottom);
    },
    toggle() { this.feedback = ""; return requestNcmPlayback(player); },
    step(direction) { if (this.canStep) player.step(direction); },
    scrub(value) { seekId ??= this.id; if (seekId === this.id) { this.draft = value; this.paint(); } },
    commitSeek(value) {
      if ((seekId == null || seekId === this.id) && this.canSeek) {
        this.pendingSeek = value;
        clearTimeout(seekTimer);
        seekTimer = setTimeout(() => { this.pendingSeek = null; this.paint(); }, 1200);
        player.seek(value);
      }
      this.cancelScrub();
    },
    cancelScrub() { this.draft = null; seekId = undefined; this.paint(); },
    pickTrack(index) {
      if (this.canPlayAt && player.playAt(index) === false) this.feedback = "这首歌暂时无法播放";
    },
    adjustVolume(percent) { if (this.volumeSupported) player.setVolume(percent / 100); },
    cycleMode() {
      if (!this.modeSupported) return;
      const keys = Object.keys(modes);
      const current = keys.indexOf(this.mode);
      // Private FM accepts only sequential playback and single-song repeat.
      for (let step = 1; step < keys.length; step++) {
        if (player.setLoopMode(keys[(current + step) % keys.length])) return;
      }
    },
    async favorite() {
      if (!this.canLike || this.likeBusy) return;
      const seq = ++likeRequest;
      this.likeBusy = true; this.feedback = "";
      const adding = !this.liked;
      try {
        await player.setLiked(adding);
        if (adding && !life.signal.aborted && seq === likeRequest && !reduced()) {
          this.$refs.heart.querySelector(".nc-heart-mark").animate(
            [{ transform:"scale(1)" }, { transform:"scale(1.28)", offset:.4 }, { transform:"scale(1)" }],
            { duration:340, easing:"cubic-bezier(.22,1,.36,1)" });
        }
      }
      catch { if (!life.signal.aborted && seq === likeRequest) this.feedback = "收藏未能更新，请重试"; }
      finally { if (!life.signal.aborted && seq === likeRequest) this.likeBusy = false; }
    },
    browse() { if (!this.lyricNote) { this.browsing = true; view.stopFollow(); } },
    lyricFocus(event) {
      if (event.target.matches("button[data-row]")) view.focusRow(event.target);
      if (event.target.matches("button:focus-visible")) this.browse();
    },
    follow() { this.browsing = false; view.center(true); },
    pickLine(event) {
      const el = event.target.closest("[data-row]");
      const row = el && view.rowAt(Number(el.dataset.row));
      if (row && this.canSeek) { this.browsing = false; player.seek(row.time / 1000); }
    },
    destroy() {
      life.abort(); view?.stopFollow(); clearTimeout(seekTimer); rotation?.cancel(); lyricsRequest?.abort(); observer?.disconnect(); cancelAnimationFrame(frame);
    },
  };
}
