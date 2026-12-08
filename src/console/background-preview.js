import palettes from "daisyui/theme/object";
import { computed, defineComponent, h, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { createTimeoutSignal } from "../common/js/http.js";
import "../common/css/wallpaper-image.css";

const configUrl = "/apis/api.console.halo.run/v1alpha1/themes/theme-sky-blog-1/json-config";
const routes = { links: "/links", douban: "/douban" };

function pictureUrl(value) {
  const url = typeof value === "string" ? value.trim() : "";
  const valid = /^(?:https?:\/\/[^/\s?#\\"]+[^\s\\"]*|\/(?!\/)[^\s\\"]*)$/i.test(url);
  return valid && !/\.(mp4|webm|ogg|ogv|mov|m4v|avi|mkv)$/i.test(url.split(/[?#]/, 1)[0]) ? url : "";
}

function pictureFocus(value) {
  return /^(?:center|top|bottom|left|right|(?:top|bottom)-(?:left|right))$/.test(value) ? value : "";
}

function visibility(value, inherited) {
  return /^(?:[0-9]|[1-9][0-9]|100)$/.test(String(value)) ? Number(value) : inherited;
}

async function savedPicture(page, signal) {
  if (page === "home") {
    const response = await fetch(configUrl, { signal });
    if (!response.ok) return "";
    const banner = (await response.json())?.pages?.index?.background_settings;
    return banner?.enable_header !== false && banner?.background_type === "image" ? pictureUrl(banner.background_image) : "";
  }
  let path = routes[page];
  if (page === "article") {
    const listing = await fetch("/apis/api.content.halo.run/v1alpha1/posts?size=1", { signal });
    if (!listing.ok) return "";
    path = (await listing.json()).items?.[0]?.status?.permalink;
  }
  if (!path) return "";
  const previewUrl = new URL(path, location.origin);
  if (previewUrl.origin !== location.origin) return "";
  previewUrl.searchParams.set("preview-theme", "theme-sky-blog-1");
  const response = await fetch(previewUrl, { signal });
  if (!response.ok) return "";
  // Parse only the server's selected banner declaration, excluding page images and widgets.
  const doc = new DOMParser().parseFromString(await response.text(), "text/html");
  return pictureUrl(doc.querySelector("main")?.dataset.skyBannerImage);
}

export default defineComponent({
  props: {
    page: String, source: String, url: String, surface: String,
    appearance: String, focus: String, mobileFocus: String, globalFocus: String, globalMobileFocus: String,
    globalMode: String, globalSource: String, globalUrl: String,
    lightTheme: String, darkTheme: String, lightStrength: [Number, String], darkStrength: [Number, String],
    pageLight: [Number, String], pageDark: [Number, String],
  },
  setup(props) {
    const root = ref(null);
    const visible = ref(false);
    const scheme = ref("light");
    const inherited = ref({});
    const failed = ref(new Set());
    let observer;
    onMounted(() => {
      observer = new IntersectionObserver(([entry]) => { visible.value = entry.isIntersecting; });
      observer.observe(root.value);
    });
    onBeforeUnmount(() => observer?.disconnect());

    const selection = computed(() => ({
      page: props.page, source: props.source, url: props.url,
      globalMode: props.globalMode, globalSource: props.globalSource, globalUrl: props.globalUrl,
    }));
    watch(
      [visible, selection],
      ([active, current], previous, onCleanup) => {
        // Retry on a new picture selection, without retrying on every scroll or light/dark switch.
        if (current !== previous?.[1]) {
          for (const [key, url] of Object.entries(inherited.value)) {
            if (!url || failed.value.has(url)) delete inherited.value[key];
          }
          failed.value.clear();
        }
        const { page, source, globalSource, globalMode } = current;
        if (!active || source === "solid") return;
        const keys = new Set();
        if (source === "home" || (page && globalMode === "image" && globalSource === "home")) keys.add("home");
        if (source === "banner" && page) keys.add(page);
        const request = new AbortController();
        onCleanup(() => request.abort());
        for (const key of keys) {
          if (Object.hasOwn(inherited.value, key)) continue;
          const timeout = createTimeoutSignal(request.signal, 7000);
          void savedPicture(key, timeout.signal)
            .then((url) => { if (!request.signal.aborted) inherited.value = { ...inherited.value, [key]: url }; })
            .catch(() => { if (!request.signal.aborted) inherited.value = { ...inherited.value, [key]: "" }; })
            .finally(() => timeout.clear());
        }
      }, { immediate: true },
    );

    return () => {
      const plain = props.page && (props.source === "solid" ||
        (props.source === "inherit" && props.globalMode !== "image"));
      if (plain) {
        const note = props.source === "solid" ? "本页使用主题底色，页头沿用本页设置。" :
          props.globalMode === "grid" ? "当前跟随全站网格。" : "当前跟随全站底色。";
        return h("div", { ref: root, class: "sky-bg-preview" }, h("p", { class: "sky-bg-preview-note", role: "status" }, note));
      }
      const mode = scheme.value;
      const theme = mode === "light" ? props.lightTheme : props.darkTheme;
      const palette = Object.hasOwn(palettes, theme) ? palettes[theme] : palettes[mode];
      const surface = ["base-100", "base-300"].includes(props.surface) ? props.surface : "base-200";
      const useHome = props.source === "home";
      const useBanner = props.source === "banner";
      const candidate = useHome ? inherited.value.home : useBanner ? inherited.value[props.page]
        : props.source === "custom" ? pictureUrl(props.url) : "";
      const fallback = props.page && props.globalMode === "image"
        ? (props.globalSource === "custom" ? pictureUrl(props.globalUrl) : inherited.value.home) : "";
      const local = candidate && !failed.value.has(candidate);
      const followsHome = props.source === "inherit" && props.globalMode === "image" && props.globalSource === "home";
      const pending = ((useHome || useBanner) && candidate === undefined) ||
        (!local && props.page && props.globalMode === "image" && props.globalSource === "home" && fallback === undefined);
      const url = local ? candidate : !pending && fallback && !failed.value.has(fallback) ? fallback : "";
      const pageAppearance = props.appearance === "custom" && (local || (props.source === "inherit" && url));
      const focus = (pageAppearance && pictureFocus(props.focus)) || pictureFocus(props.globalFocus) || "center";
      const mobileFocus = pageAppearance && props.mobileFocus === "desktop" ? focus :
        (pageAppearance && pictureFocus(props.mobileFocus)) || pictureFocus(props.globalMobileFocus) || focus;
      const light = visibility(pageAppearance ? props.pageLight : null, visibility(props.lightStrength, 45));
      const dark = visibility(pageAppearance ? props.pageDark : null, visibility(props.darkStrength, 32));
      const strength = mode === "light" ? light : dark;
      const sample = (device, label) => h("figure", { class: "sky-bg-sample" }, [
        h("div", {
          class: "sky-art-preview", "data-device": device, "data-wallpaper-focus": device === "phone" ? mobileFocus : focus,
          "data-grid": !pending && !url && props.globalMode === "grid" ? "" : null,
          style: { "--sky-preview-surface": palette["--color-" + surface], "--sky-preview-ink": palette["--color-base-content"] },
        }, [
          url && h("img", { key: url, src: url, alt: "", class: "sky-wallpaper-image", loading: "lazy", style: { opacity: strength / 100 },
            onError: () => { failed.value.add(url); } }),
          h("div", { class: "sky-bg-sample-content", "aria-hidden": "true" }, [h("strong", "页面预览"), h("span"), h("span")]),
        ]),
        h("figcaption", label),
      ]);
      let note = "";
      if (pending) note = "正在读取已保存的横幅图片";
      else if (!local && props.page && (useBanner || props.source === "custom")) note = "本页图片不可用，预览全站背景。";
      else if ((useHome || followsHome) && !url) note = "首页没有可用静态图片，当前使用主题底色。";
      else if (props.source === "inherit" && !url) note = "全站图片不可用，当前使用主题底色。";
      else if (props.page === "article" && useBanner) note = "使用最近一篇公开文章的横幅图片预览。";
      return h("div", { ref: root, class: "sky-bg-preview" }, [
        h("div", { class: "sky-preview-schemes", role: "group", "aria-label": "预览配色" },
          [["light", "浅色"], ["dark", "深色"]].map(([value, name]) =>
            h("button", { type: "button", "aria-pressed": mode === value, onClick: () => { scheme.value = value; } },
              url ? `${name} ${value === "light" ? light : dark}%` : name))),
        h("div", { class: "sky-bg-samples", "aria-busy": Boolean(pending) }, [sample("desktop", "桌面"), sample("phone", "手机")]),
        note && h("p", { class: "sky-bg-preview-note", role: "status" }, note),
      ]);
    };
  },
});
