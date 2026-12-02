import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { migrateThemeSettings } from "./migrate-theme-settings.mjs";

test("旧版配置迁移保留排序、封面、浅色配色和显式关闭项", () => {
  const input = {
    nav: { theme_settings: { light_theme: "retro", show_theme_toggle: false } },
    index: {
      index_layout: { enabled: true, modules: [{ id: "docs" }, { id: "tabs_group" }] },
      post_settings: { list_style: "minimal", cover_fallback_enable: false, cover_fallback_url: "/old.jpg" },
    },
  };
  const output = migrateThemeSettings(input);
  assert.deepEqual(output.pages.index.index_layout, { enabled: true, modules: ["docs", "tabs_group"] });
  assert.equal(output.visual.theme_settings.light_theme, "retro");
  assert.equal(output.components.nav.theme_settings.show_theme_toggle, false);
  assert.deepEqual(output.components.post_lists.overrides, [{
    host: "index", cover_mode: "off", cover_image: "/old.jpg",
  }]);
  assert.equal(input.index.post_settings.cover_fallback_url, "/old.jpg");
});

test("混合配置补齐缺少的值，保留当前规则和视觉设置并报告冲突", () => {
  const input = {
    visual: { theme_settings: { light_theme: "retro" }, font_settings: { body_font: "font-siyuan-songti" } },
    components: { post_lists: { defaults: { list_style: "modern" }, suites: [], overrides: [] } },
    pages: { index: { index_layout: { enabled: false } } },
    plugins: { ncm: { color_source: "theme" } },
    index: {
      index_layout: { enabled: true, modules: [{ id: "gallery" }, { id: "tabs_group" }] },
      post_settings: { list_style: "minimal", cover_fallback_enable: true },
    },
  };
  const conflicts = [];
  const result = migrateThemeSettings(input, { onConflict: field => conflicts.push(field) });
  assert.deepEqual(result.visual, input.visual);
  assert.deepEqual(result.plugins, input.plugins);
  assert.deepEqual(result.pages.index.index_layout, { enabled: false, modules: ["gallery", "tabs_group"] });
  assert.deepEqual(result.components.post_lists.overrides, []);
  assert.deepEqual(conflicts, ["pages.index.index_layout.enabled", "components.post_lists.overrides"]);
  assert.ok(!Object.hasOwn(result, "index"));
  assert.deepEqual(migrateThemeSettings(result), result);
});

test("退回旧封面时保留现有列表和导航规则", () => {
  const input = {
    components: { post_lists: {
      defaults: { list_style: "modern" },
      overrides: [
        { host: "index", list_style_mode: "custom", list_style: "magazine", navigation_style: "chips" },
        { host: "tag", list_style_mode: "custom", list_style: "modern" },
      ],
    } },
    pages: { index: { index_layout: { enabled: false, modules: [] } } },
    index: {
      index_layout: { enabled: true, modules: [{ id: "gallery" }] },
      post_settings: { list_style: "minimal", cover_fallback_enable: true, cover_fallback_mode: "always" },
    },
  };
  const result = migrateThemeSettings(input, { preferLegacy: true });
  assert.deepEqual(result.pages.index.index_layout, { enabled: true, modules: ["gallery"] });
  assert.deepEqual(result.components.post_lists.overrides, [
    { ...input.components.post_lists.overrides[0], cover_mode: "always", cover_image: "" },
    input.components.post_lists.overrides[1],
  ]);
  assert.deepEqual(migrateThemeSettings(result), result);
});

test("旧列表和导航样式不生成规则，现有 3.0 规则保持有效", () => {
  const legacy = {
    index: { content_settings: { tab_style: "glass" }, post_settings: { list_style: "minimal" } },
    category_settings: { basic_info: { category_display_style: "style_1", list_style: "magazine" } },
    tag_settings: { basic_info: { tag_display_style: "underline", list_style: "media_text" } },
  };
  const result = migrateThemeSettings(legacy);
  assert.deepEqual(result.pages.index, legacy.index);
  assert.deepEqual(result.pages.category, legacy.category_settings);
  assert.deepEqual(result.pages.tag, legacy.tag_settings);
  assert.equal(result.components.post_lists, undefined);
  const oldPostLists = migrateThemeSettings({ components: { post_lists: { tag: { list_style: "minimal" } } } });
  assert.equal(oldPostLists.components.post_lists.overrides, undefined);
  const mixed = {
    pages: result.pages,
    components: { post_lists: {
      defaults: { navigation_style: "chips" },
      suites: [{ title: "示例", hosts: ["index", "tag"], navigation_style: "glass" }],
      overrides: [{ host: "tag", navigation_style: "underline" }],
    } },
  };
  const migrated = migrateThemeSettings(mixed);
  assert.deepEqual(migrated.pages, mixed.pages);
  assert.deepEqual(migrated.components.post_lists, mixed.components.post_lists);
  assert.deepEqual(migrateThemeSettings(migrated), migrated);
});

test("首页底部过渡迁移保留旧波浪开关、显式模式、颜色和高度", () => {
  for (const [old, expected] of [
    [{ show_wave_transition: true }, "wave"], [{ show_wave_transition: false }, "none"],
    [{ show_wave_transition: "false", mode: "invalid" }, "none"],
    [{ show_wave_transition: true, mode: "none" }, "none"],
    [{ show_wave_transition: false, mode: "blur" }, "blur"], [{}, undefined],
  ]) {
    const preferences = { wave_color: "#8493ad", blur_above: 0, blur_below: 160 };
    const result = migrateThemeSettings({ pages: { index: { wave_transition_settings: { ...old, ...preferences } } } });
    assert.deepEqual(result.pages.index.wave_transition_settings, expected ? { ...preferences, mode: expected } : preferences);
    assert.deepEqual(migrateThemeSettings(result), result);
  }
});

test("装备页旧布局归入收藏卡并保留材质、配色和分组偏好", () => {
  for (const [legacy, expected] of [["pills", "directory"], ["chips", "tabs"], ["underline", "tabs"], ["glass", "index"], ["unknown", "directory"]]) {
    const style = { mode: "simple", hero_background: "/hero.jpg", tab_style: legacy, card_finish: "etched", color_source: "custom", custom_color: "#ca876a" };
    const settings = { plugins: { equipment: { style_settings: style } } };
    const migrated = migrateThemeSettings(settings);
    assert.deepEqual(migrated.plugins.equipment.style_settings, { group_navigation: expected, card_finish: "etched", color_source: "custom", custom_color: "#ca876a" });
    assert.deepEqual(migrateThemeSettings(migrated), migrated);
  }
});

test("友链配置迁移将停用布局改为开放远景，并保留其他展示设置", () => {
  for (const [mode, expected] of [
    ["modern", "land"], ["celestial", "land"], ["folio", "land"], ["terrain", "land"],
    ...["land", "silk", "avatars", "editorial", "stars", "future-layout"].map((value) => [value, value]),
  ]) {
    const links = { display_settings: { layout_mode: mode, cover_source: "home", show_link_status: false } };
    for (const input of [{ plugins: { links } }, { links_settings: links }]) {
      const result = migrateThemeSettings(input);
      assert.deepEqual(result.plugins.links.display_settings, { ...links.display_settings, layout_mode: expected });
      assert.deepEqual(migrateThemeSettings(result), result);
    }
  }
});

test("Swup 只替换设置变化的共享区，运行对应的挂载和页脚刷新", () => {
  const navigation = readFileSync(new URL("../src/common/navigation.ts", import.meta.url), "utf8");
  const start = navigation.indexOf("function syncThemeShell(");
  const end = navigation.indexOf("export async function startNavigation", start);
  assert.ok(start >= 0 && end > start);
  const code = ts.transpileModule(navigation.slice(start, end), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const actions = [];
  const footer = "[data-sky-footer-settings]";
  const nav = "[data-sky-nav-settings]";
  const appearance = { dataset: { bodyFont: "font-siyuan-songti" } };
  const makeNode = (label, key) => ({
    label, getAttribute: () => key, replaceWith: replacement => actions.push(["replace", label, replacement.label]),
  });
  const currentNodes = new Map([[nav, makeNode("nav", "same")], [footer, makeNode("footer", "old")]]);
  const nextNodes = new Map([[nav, makeNode("nav", "same")], [footer, makeNode("updated-footer", "new")],
    ["[data-sky-appearance]", appearance]]);
  const document = {
    querySelector: selector => currentNodes.get(selector),
    importNode: node => node,
    dispatchEvent: event => actions.push(["event", event.type]),
  };
  const incoming = { querySelector: selector => nextNodes.get(selector) };
  const alpine = {
    mutateDom: effect => effect(),
    destroyTree: node => actions.push(["destroy", node.label]),
    initTree: node => actions.push(["init", node.label]),
  };
  const window = { SkyThemePreference: { sync: dataset => actions.push(["appearance", dataset.bodyFont]) } };
  vm.runInNewContext(`${code}\nsyncThemeShell(alpine, incoming);`, { alpine, incoming, document, window, Event });
  assert.deepEqual(actions, [
    ["appearance", "font-siyuan-songti"], ["destroy", "footer"], ["replace", "footer", "updated-footer"],
    ["init", "updated-footer"], ["event", "sky:footer-updated"],
  ]);
});
