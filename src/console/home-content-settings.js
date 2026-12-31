import { getNode } from "@formkit/core";
import { defineComponent, h, onBeforeUnmount, onMounted, ref, Teleport, watch } from "vue";
import { fetchWithTimeout } from "../common/js/http.js";

// These minimum versions match the homepage widget templates.
const homePlugins = {
  moments: ["PluginMoments", [1, 20, 1]],
  photos: ["PluginPhotos", [2, 2, 1]],
  links: ["PluginLinks", [2, 2, 1]],
  docs: ["plugin-docsme", [1, 13, 0]],
};

function pluginMessage(plugin, minimumVersion) {
  if (!plugin) return "插件未安装";
  if (plugin.spec?.enabled === false) return "插件已停用";
  if (plugin.status?.phase !== "STARTED") return "插件未启动";

  const version = plugin.spec?.version?.match(/^v?(\d+)\.(\d+)\.(\d+)(-|\+|$)/);
  if (!version) return "";
  const difference = minimumVersion.map((part, index) => Number(version[index + 1]) - part).find(Boolean);
  if (difference < 0 || (!difference && version[4] === "-")) return "插件版本过低";
  return "";
}

function pluginCheckFailure() {
  return {
    moments: "插件状态检查失败",
    photos: "插件状态检查失败",
    links: "插件状态检查失败",
    docs: "插件状态检查失败",
  };
}

async function fetchJson(url, signal) {
  const response = await fetchWithTimeout(url, { cache: "no-store", signal }, 5000);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function shopMessage(globalInfo) {
  if (!globalInfo) return "";
  if (globalInfo.shopDisabled === false) return "";
  return globalInfo.shopDisabled === true ? "商城已停用" : "未启用商城";
}

export const SkyBlogHomeContentStatus = defineComponent({
  props: { active: Boolean, checkGithub: Boolean, stateId: String },
  setup(props) {
    const anchor = ref(null);
    const controller = new AbortController();
    let requestedPlugins = false;
    let requestedThemeConfig = false;
    let themeConfigInFlight = false;
    let resizeObserver = null;

    function update(patch) {
      if (controller.signal.aborted) return;
      const state = getNode(props.stateId);
      if (state) void state.input({ ...state.value, ...patch }, false);
    }

    function shouldCheckThemeConfig() {
      return props.active && props.checkGithub;
    }

    function refreshThemeConfig() {
      if (themeConfigInFlight || controller.signal.aborted) return;
      requestedThemeConfig = true;
      themeConfigInFlight = true;
      void fetchJson("/apis/api.console.halo.run/v1alpha1/themes/theme-sky-blog-1/json-config", controller.signal)
        .then((config) =>
          update({
            githubConfigured: Boolean(config?.general?.github?.username?.trim()),
          }),
        )
        .catch(() => {})
        .finally(() => {
          themeConfigInFlight = false;
        });
    }

    watch(
      () => [props.active, props.checkGithub],
      ([active, checkGithub]) => {
        if (active && !requestedPlugins) {
          requestedPlugins = true;
          void Promise.all([
            fetchJson("/apis/api.console.halo.run/v1alpha1/plugins?size=0", controller.signal)
              .then((payload) => {
                const items = payload?.items;
                const last = payload?.last;
                if (!Array.isArray(items) || last !== true) return pluginCheckFailure();
                const plugins = new Map(
                  items.filter((plugin) => plugin?.metadata?.name).map((plugin) => [plugin.metadata.name, plugin]),
                );
                const messages = Object.entries(homePlugins).map(([key, [name, minimumVersion]]) => [
                  key,
                  pluginMessage(plugins.get(name), minimumVersion),
                ]);
                return Object.fromEntries(messages);
              })
              .catch(pluginCheckFailure),
            fetchJson("/actuator/globalinfo", controller.signal)
              .then((info) => ({ shop: shopMessage(info) }))
              .catch(() => ({})),
          ]).then(([pluginMessages, shopStatus]) => update({ ...pluginMessages, ...shopStatus, pluginsLoaded: true }));
        }
        if (active && checkGithub && !requestedThemeConfig) {
          refreshThemeConfig();
        }
      },
      { immediate: true, flush: "post" },
    );

    onMounted(() => {
      const form = anchor.value?.closest("form");
      if (!form || typeof ResizeObserver !== "function") return;
      let wasHidden = form.getClientRects().length === 0;
      resizeObserver = new ResizeObserver(() => {
        const isHidden = form.getClientRects().length === 0;
        if (isHidden) {
          wasHidden = true;
          requestedThemeConfig = false;
        } else if (wasHidden) {
          wasHidden = false;
          if (shouldCheckThemeConfig()) refreshThemeConfig();
        }
      });
      resizeObserver.observe(form);
    });

    onBeforeUnmount(() => {
      resizeObserver?.disconnect();
      controller.abort();
    });
    return () => h("span", { ref: anchor, hidden: true });
  },
});

export const SkyBlogHomeTabOptions = defineComponent({
  setup(_, { slots }) {
    // Display the tab controls with the article and moment settings, keeping their original FormKit parent.
    return () => h(Teleport, { to: "#sky-home-tab-options", defer: true }, slots.default?.());
  },
});
