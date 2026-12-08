import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { migrateThemeSettings } from "./migrate-theme-settings.mjs";
import { countNonScalarYamlAliases } from "./lib/yaml-aliases.mjs";
import { withLegacyAboutActions } from "../src/common/js/about-actions.js";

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

test("关于页从旧分组或 pages.about 迁移平铺按钮，保留原字段且可重复执行", () => {
  const actions = {
    show_primary: false, primary_text: "旧作品", primary_link: "",
    show_secondary: true, secondary_text: "", secondary_link: "/contact",
    extra: { color: "blue" },
  };
  const about = { hero_actions: actions, cta: { show_cta: false } };
  const expected = { ...about, hero_actions: {
    ...actions,
    primary_group: { show_primary: false, primary_text: "旧作品", primary_link: "" },
    secondary_group: { show_secondary: true, secondary_text: "", secondary_link: "/contact" },
  } };
  for (const input of [{ about_settings: about }, { pages: { about } }]) {
    const original = structuredClone(input);
    const result = migrateThemeSettings(input);
    assert.deepEqual(result.pages.about, expected);
    assert.deepEqual(migrateThemeSettings(result), result);
    assert.deepEqual(input, original);
  }
});

test("关于页新旧配置并存时逐字段补齐，尊重已保存的开关、空字符串和额外字段", () => {
  const actions = {
    show_primary: true, primary_text: "旧作品", primary_link: "/old",
    show_secondary: true, secondary_text: "旧联系", secondary_link: "/contact",
    secondary_group: { secondary_text: "已保存", extra: 7 },
  };
  const primary = { show_primary: false, primary_text: "", extra: "kept" };
  const result = migrateThemeSettings({
    about_settings: { hero_actions: actions },
    pages: { about: { hero_actions: { primary_group: primary, secondary_group: { secondary_link: "" } } } },
  });
  assert.deepEqual(result.pages.about.hero_actions, {
    ...actions,
    primary_group: { ...primary, primary_link: "/old" },
    secondary_group: { show_secondary: true, secondary_text: "已保存", secondary_link: "", extra: 7 },
  });
  assert.deepEqual(migrateThemeSettings(result), result);
});

test("关于页缺少按钮配置时不新增分组，单个旧字段只补对应字段", () => {
  assert.deepEqual(migrateThemeSettings({}).pages, {});
  for (const about of [{}, { hero_actions: null }, { hero_actions: {} }, {
    hero_actions: { primary_group: { primary_text: "已分组" }, extra: "保留" },
  }]) {
    assert.deepEqual(migrateThemeSettings({ pages: { about } }).pages.about, about);
  }
  const result = migrateThemeSettings({ about_settings: { hero_actions: { show_secondary: false } } });
  assert.deepEqual(result.pages.about.hero_actions, {
    show_secondary: false, secondary_group: { show_secondary: false },
  });
});

test("关于页迁移补齐函数只复制有变化的对象", () => {
  const primary = Object.freeze({ primary_text: "" });
  const secondary = Object.freeze({ show_secondary: false });
  const actions = Object.freeze({
    primary_group: primary, primary_text: "旧文案", primary_link: "/work",
    secondary_group: secondary, show_secondary: true,
  });
  const result = withLegacyAboutActions(actions);
  assert.notStrictEqual(result, actions);
  assert.deepEqual(result.primary_group, { primary_text: "", primary_link: "/work" });
  assert.strictEqual(result.secondary_group, secondary);
  const savedNull = { secondary_link: "/old", secondary_group: { secondary_link: null } };
  for (const value of [undefined, null, {}, [], { show_primary: undefined }, { primary_group: primary }, savedNull, result]) {
    assert.strictEqual(withLegacyAboutActions(value), value);
  }
  assert.deepEqual(withLegacyAboutActions({ show_primary: false, primary_group: { show_primary: undefined } }).primary_group,
    { show_primary: false });
});

test("通过目录符号链接运行迁移 CLI 会输出可用的 ConfigMap JSON", t => {
  const directory = mkdtempSync(join(tmpdir(), "sky-about-migration-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const scripts = join(directory, "linked-scripts");
  symlinkSync(import.meta.dirname, scripts, "junction");
  const source = join(directory, "export.json");
  const metadata = { name: "fixture-theme-config" };
  writeFileSync(source, JSON.stringify({
    kind: "ConfigMap", metadata, data: { about_settings: JSON.stringify({ hero_actions: { show_primary: false } }) },
  }));
  const stdout = execFileSync(process.execPath, [join(scripts, "migrate-theme-settings.mjs"), source], { encoding: "utf8" });
  assert.ok(stdout.trim(), "迁移 CLI 成功退出但未输出配置");
  const result = JSON.parse(stdout);
  assert.equal(result.kind, "ConfigMap");
  assert.deepEqual(result.metadata, metadata);
  assert.deepEqual(JSON.parse(result.data.pages).about.hero_actions, {
    show_primary: false, primary_group: { show_primary: false },
  });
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

test("配置迁移保留商城页面设置并将旧 home_showcase 迁入首页 shop_settings", () => {
  const pageShop = {
    basic_info: { page_title: "工作室商店", page_subtitle: "", show_catalog_count: false },
    display_settings: {
      catalog_filter_layout: "toolbar",
      card_aspect: "3:4",
      desktop_columns: "3",
      mobile_columns: "1",
      page_size: 12,
      enable_card_hover_gallery: false,
      enable_share: false,
      enable_related_products: false,
      related_count: 6,
      enable_guest_cart_badge: false,
      enable_3d_ring_gallery: false,
    },
    cover_fallback: { mode: "image", image: "/upload/shop-fallback.webp" },
  };
  const input = {
    plugins: {
      shop: { ...pageShop, home_showcase: { enable: true, title: "精选好物", count: 6 } },
      visible_modules: { shop: false },
    },
    pages: { index: { index_layout: { enabled: true, modules: ["tabs_group", "shop", "links"] } } },
    components: {
      post_lists: {
        defaults: { navigation_style: "chips" },
        overrides: [{ host: "shop", navigation_style: "underline" }],
      },
    },
  };
  const migrated = migrateThemeSettings(input);
  assert.deepEqual(migrated.plugins.shop, pageShop);
  assert.deepEqual(migrated.pages.index.shop_settings, { enable_shop: true, shop_title: "精选好物", shop_count: 6 });
  assert.equal(migrated.plugins.visible_modules.shop, false);
  assert.deepEqual(migrated.pages.index.index_layout.modules, ["tabs_group", "shop", "links"]);
  assert.deepEqual(migrated.components.post_lists.overrides, input.components.post_lists.overrides);
  assert.deepEqual(migrateThemeSettings(migrated), migrated);

  // 新旧并存时默认保留当前显式关闭值并报告冲突
  const conflicts = [];
  const mixed = migrateThemeSettings(
    {
      plugins: { shop: { home_showcase: { enable: true, title: "旧标题", count: 8 } } },
      pages: { index: { shop_settings: { enable_shop: false, shop_title: "新标题" } } },
    },
    { onConflict: (field) => conflicts.push(field) },
  );
  assert.deepEqual(mixed.pages.index.shop_settings, { enable_shop: false, shop_title: "新标题", shop_count: 8 });
  assert.equal(Object.hasOwn(mixed.plugins.shop, "home_showcase"), false);
  assert.deepEqual(conflicts, ["pages.index.shop_settings.enable_shop", "pages.index.shop_settings.shop_title"]);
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

test("settings.yaml 非标量 YAML 别名引用不超过 Halo SnakeYAML 上限 50", () => {
  const raw = readFileSync(new URL("../settings.yaml", import.meta.url), "utf8");
  const { nonScalarAliases } = countNonScalarYamlAliases(raw);
  assert.ok(
    nonScalarAliases <= 50,
    `settings.yaml contains ${nonScalarAliases} non-scalar YAML aliases (SnakeYAML maxAliasesForCollections is 50)`,
  );
});
