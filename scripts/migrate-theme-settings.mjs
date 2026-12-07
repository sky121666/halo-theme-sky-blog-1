import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { withLegacyAboutActions } from "../src/common/js/about-actions.js";

const sidebarPages = [
  ["index"], ["article"], ["category_settings", "category"], ["tag_settings", "tag"],
  ["archive_settings", "archive"], ["author_settings", "author"], ["links_settings", "links"],
  ["moments_settings", "moments"], ["equipment_settings", "equipment"],
];
const dockPages = [
  ...sidebarPages,
  ["about_settings", "about"],
  ["photos_settings", "photos"],
];
const appearanceKeys = ["default_theme", "light_theme", "dark_theme"];
const coverKeys = ["cover_fallback_enable", "cover_fallback_mode", "cover_fallback_url"];
const postListHosts = ["index", "category", "tag"];
const defaultPlatforms = ["wechat", "weibo", "x", "qq"];
const sceneRuleLists = new Set([
  "components.sidebar_overrides",
  "components.dock_overrides",
  "components.share_overrides",
  "components.post_lists.overrides",
]);

function take(source, key) {
  const value = source[key];
  delete source[key];
  return value;
}

function takeFields(source, keys) {
  return Object.fromEntries(
    keys.filter(key => Object.hasOwn(source, key)).map(key => [key, take(source, key)]),
  );
}

function dockOverride(host, config, preservePageEnable = false) {
  if (config?.enable_custom_dock !== true) return undefined;
  return {
    host,
    display: preservePageEnable ? "on" : "inherit",
    style: ["bottom", "side"].includes(config.dock_style) ? config.dock_style : "inherit",
    override_menu: true,
    dock_menu: config.post_dock_menu || config.dock_menu || "primary",
    back_to_top: config.enable_back_to_top === false ? "off" : "on",
  };
}

function normalizeIdList(owner, field, idField) {
  if (!Array.isArray(owner?.[field])) return;
  const ids = owner[field]
    .map(item => typeof item === "string" ? item : item?.[idField])
    .filter(id => typeof id === "string" && id !== "");
  owner[field] = [...new Set(ids)];
}

function normalizeDisplayModes(rows, fields) {
  for (const row of rows ?? []) {
    for (const field of fields) {
      if (typeof row?.[field] === "boolean") {
        row[field] = row[field] ? "on" : "off";
      }
    }
  }
}

function isRecord(value) {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function mergeSettings(current, legacy, policy, path) {
  if (isDeepStrictEqual(current, legacy)) return current;
  if (isRecord(current) && isRecord(legacy)) {
    const merged = new Map(Object.entries(current));
    for (const [key, value] of Object.entries(legacy)) {
      if (value === undefined) continue;
      const field = path ? `${path}.${key}` : key;
      merged.set(key, merged.has(key) ? mergeSettings(merged.get(key), value, policy, field) : value);
    }
    return Object.fromEntries(merged);
  }
  policy.onConflict?.(path);
  if (!policy.preferLegacy) return current;
  if (sceneRuleLists.has(path) && Array.isArray(current) && Array.isArray(legacy)) {
    const rows = new Map(current.map(row => [row.host, row]));
    for (const row of legacy) rows.set(row.host, { ...rows.get(row.host), ...row });
    return [...rows.values()];
  }
  return legacy;
}

function migratePostListCovers(postLists, policy) {
  if (!isRecord(postLists)) return;
  const overrides = postListHosts.flatMap(host => {
    const legacy = take(postLists, host);
    if (!isRecord(legacy)) return [];
    if (!Object.hasOwn(legacy, "cover_fallback") && !coverKeys.some(key => Object.hasOwn(legacy, key))) return [];
    const cover = legacy.cover_fallback;
    const enabled = cover ? cover.enable : legacy.cover_fallback_enable;
    const mode = cover ? cover.mode : legacy.cover_fallback_mode;
    const image = cover ? cover.default_image : legacy.cover_fallback_url;
    return [{
      host,
      cover_mode: enabled === true ? (mode === "always" ? "always" : "missing_only") : "off",
      cover_image: image ?? "",
    }];
  });
  if (!overrides.length) return;
  postLists.defaults ??= { list_style: "modern", cover_mode: "off", cover_image: "" };
  postLists.suites ??= [];
  postLists.overrides = postLists.overrides == null
    ? overrides
    : mergeSettings(postLists.overrides, overrides, policy, "components.post_lists.overrides");
}

function normalizeCurrentSettings(config, policy) {
  const { components, pages } = config;
  const actions = pages.about?.hero_actions;
  const groupedActions = withLegacyAboutActions(actions);
  if (groupedActions !== actions) pages.about.hero_actions = groupedActions;
  normalizeIdList(components.sidebar_settings, "widgets", "widget");
  for (const row of [...(components.sidebar_suites ?? []), ...(components.sidebar_overrides ?? [])]) {
    normalizeIdList(row, "widgets", "widget");
  }
  normalizeIdList(pages.index?.index_layout, "modules", "id");
  const transition = pages.index?.wave_transition_settings;
  if (isRecord(transition) && Object.hasOwn(transition, "show_wave_transition")) {
    const legacy = String(take(transition, "show_wave_transition"));
    if (!["none", "wave", "blur"].includes(transition.mode)) {
      transition.mode = legacy === "true" ? "wave" : legacy === "false" ? "none" : "blur";
    }
  }
  normalizeDisplayModes(components.sidebar_overrides, ["display"]);
  normalizeDisplayModes(components.dock_suites, ["back_to_top"]);
  normalizeDisplayModes(components.dock_overrides, ["display", "back_to_top"]);
  migratePostListCovers(components.post_lists, policy);
  const equipment = config.plugins?.equipment?.style_settings;
  if (isRecord(equipment)) {
    if (!["directory", "tabs", "index"].includes(equipment.group_navigation)) {
      const tabs = ["underline", "chips"].includes(equipment.tab_style);
      equipment.group_navigation = tabs ? "tabs" : equipment.tab_style === "glass" ? "index" : "directory";
    }
    delete equipment.tab_style;
    delete equipment.mode;
    delete equipment.hero_background;
  }
  const directory = config.plugins?.links?.display_settings;
  if (["modern", "celestial", "folio", "classic", "terrain", "fold"].includes(directory?.layout_mode)) {
    directory.layout_mode = "land";
  }
  const legacyShopHome = isRecord(config.plugins?.shop) ? take(config.plugins.shop, "home_showcase") : undefined;
  if (isRecord(legacyShopHome)) {
    const mapped = {};
    if (Object.hasOwn(legacyShopHome, "enable")) mapped.enable_shop = legacyShopHome.enable;
    if (Object.hasOwn(legacyShopHome, "title")) mapped.shop_title = legacyShopHome.title;
    if (Object.hasOwn(legacyShopHome, "count")) mapped.shop_count = legacyShopHome.count;
    if (Object.keys(mapped).length) {
      pages.index ??= {};
      pages.index.shop_settings = pages.index.shop_settings == null
        ? mapped
        : mergeSettings(pages.index.shop_settings, mapped, policy, "pages.index.shop_settings");
    }
  }
  return config;
}

export function migrateThemeSettings(current, policy = {}) {
  const config = structuredClone(current);
  delete config.music;
  if (config.components) delete config.components.music;

  const general = config.general ?? {};
  const nav = take(config, "nav");
  const about = config.about_settings ?? {};
  const github = about.github ?? {};

  const migratedGeneral = {
    profile: take(about, "profile"),
    github: takeFields(github, ["username", "stats_host", "locale", "stats_theme"]),
  };
  const visual = {
    global_background: take(general, "global_background"),
    font_settings: take(general, "font_settings"),
    theme_settings: takeFields(nav?.theme_settings ?? {}, appearanceKeys),
  };

  const components = {
    nav,
    footer: take(config, "footer"),
    sidebar_settings: take(general, "sidebar_settings") ?? {},
    sidebar_overrides: [],
    floating_dock: take(general, "floating_dock"),
    dock_overrides: [],
    share_settings: {},
    share_overrides: [],
    post_lists: {},
  };

  const archive = config.archive_settings?.sidebar_settings;
  if (archive?.archive_sidebar_config) {
    components.sidebar_settings.archive_sidebar_config = take(archive, "archive_sidebar_config");
  }
  if (config.bangumi_settings?.card_settings) {
    components.sidebar_settings.bangumi_card_config = take(config.bangumi_settings, "card_settings");
  }

  for (const [key, host = key] of sidebarPages) {
    if (!config[key]) continue;
    const sidebar = take(config[key], "sidebar_settings");
    if (!sidebar) continue;
    if (sidebar.show_sidebar === false) {
      components.sidebar_overrides.push({ host, display: "off" });
    }
    if (sidebar.enable_custom_sidebar !== true) continue;
    const row = components.sidebar_overrides.find(item => item.host === host);
    const settings = {
      position: sidebar.sidebar_position || "right",
      override_widgets: Array.isArray(sidebar.sidebar_widgets),
      widgets: sidebar.sidebar_widgets ?? [],
    };
    if (row) Object.assign(row, settings);
    else components.sidebar_overrides.push({ host, display: "inherit", ...settings });
  }

  for (const [key, host = key] of dockPages) {
    if (!config[key]) continue;
    let old;
    if (key === "article") {
      const article = config[key].dock_settings ?? {};
      old = takeFields(article, ["enable_custom_dock", "dock_style", "post_dock_menu", "enable_back_to_top"]);
    } else {
      old = take(config[key], "floating_dock");
    }
    const override = dockOverride(host, old, key !== "article");
    if (override) components.dock_overrides.push(override);
  }
  for (const [name, host] of [["docs_settings", "docsList"], ["doc_catalog_settings", "docsCatalog"], ["doc_settings", "docsBody"]]) {
    const document = config.docsme?.[name];
    if (!document) continue;
    const old = takeFields(document, ["enable_custom_dock", "dock_style", "dock_menu", "enable_back_to_top"]);
    const override = dockOverride(host, old);
    if (override) components.dock_overrides.push(override);
  }

  const platforms = [
    [config.article?.post_interaction, "article"],
    [config.moments_settings, "momentsDetail"],
    [config.docsme?.doc_settings, "docsBody"],
  ].map(([owner, host]) => [host, owner ? take(owner, "share_settings")?.share_item_ids : undefined]);
  const globalPlatforms = platforms[0][1] ?? config.components?.share_settings?.share_item_ids ?? defaultPlatforms;
  if (platforms[0][1] != null) components.share_settings.share_item_ids = globalPlatforms;
  for (const [host, ids] of platforms) {
    if (ids != null && JSON.stringify(ids) !== JSON.stringify(globalPlatforms)) {
      components.share_overrides.push({ host, share_item_ids: ids });
    }
  }

  const homeCover = takeFields(config.index?.post_settings ?? {}, coverKeys);
  if (Object.keys(homeCover).length) components.post_lists.index = homeCover;
  for (const [key, host] of [["category_settings", "category"], ["tag_settings", "tag"]]) {
    if (!config[key]) continue;
    const legacyCover = take(config[key], "cover_fallback");
    if (legacyCover !== undefined) components.post_lists[host] = { cover_fallback: legacyCover };
  }

  const pages = {};
  for (const [key, host] of [
    ["index", "index"], ["article", "article"], ["category_settings", "category"], ["tag_settings", "tag"],
    ["archive_settings", "archive"], ["author_settings", "author"], ["about_settings", "about"], ["auth", "auth"],
  ]) {
    const page = take(config, key);
    if (page) pages[host] = page;
  }
  const plugins = {};
  for (const [key, host] of [
    ["links_settings", "links"], ["photos_settings", "photos"], ["moments_settings", "moments"],
    ["docsme", "docsme"], ["bangumi_settings", "bangumi"], ["equipment_settings", "equipment"],
  ]) {
    const plugin = take(config, key);
    if (plugin) plugins[host] = plugin;
  }
  // Only migrate values that existed. Empty legacy rule buckets carry no preference.
  for (const key of ["sidebar_overrides", "dock_overrides", "share_overrides"]) {
    if (!components[key].length) delete components[key];
  }
  if (!Object.keys(components.sidebar_settings).length) delete components.sidebar_settings;
  if (!Object.keys(components.share_settings).length) delete components.share_settings;
  if (!Object.keys(components.post_lists).length) delete components.post_lists;
  if (!Object.keys(migratedGeneral.github).length) delete migratedGeneral.github;
  if (!Object.keys(visual.theme_settings).length) delete visual.theme_settings;

  return normalizeCurrentSettings({
    ...config,
    general: mergeSettings(general, migratedGeneral, policy, "general"),
    visual: mergeSettings(config.visual ?? {}, visual, policy, "visual"),
    components: mergeSettings(config.components ?? {}, components, policy, "components"),
    pages: mergeSettings(config.pages ?? {}, pages, policy, "pages"),
    plugins: mergeSettings(config.plugins ?? {}, plugins, policy, "plugins"),
  }, policy);
}

if (import.meta.main) {
  const [input, flag, ...rest] = process.argv.slice(2);
  if (!input || rest.length || (flag !== undefined && flag !== "--prefer-legacy")) {
    throw new Error("用法 node scripts/migrate-theme-settings.mjs <配置文件> [--prefer-legacy]");
  }
  const source = JSON.parse(await readFile(input, "utf8"));
  const groups = source.kind === "ConfigMap"
    ? Object.fromEntries(Object.entries(source.data ?? {}).map(([key, value]) => [key, JSON.parse(value)]))
    : source;
  const conflicts = new Set();
  const migrated = migrateThemeSettings(groups, {
    preferLegacy: flag === "--prefer-legacy",
    onConflict: path => conflicts.add(path),
  });
  if (conflicts.size) {
    console.error(flag === "--prefer-legacy" ? "以下冲突字段采用旧配置" : "以下冲突字段采用当前配置");
    for (const field of conflicts) console.error(`- ${field}`);
  }
  const output = source.kind === "ConfigMap"
    ? { ...source, data: Object.fromEntries(Object.entries(migrated).map(([key, value]) => [key, JSON.stringify(value)])) }
    : migrated;
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
}
