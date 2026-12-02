#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

// Real Spring/Thymeleaf rendering plus Jsoup assertions. Supply the same library
// versions used by Halo through THYMELEAF_TEST_CLASSPATH (a directory/* is valid).
const classpath = process.env.THYMELEAF_TEST_CLASSPATH;
if (!classpath) throw new Error("Set THYMELEAF_TEST_CLASSPATH to Thymeleaf, Spring and Jsoup jars");
const root = fileURLToPath(new URL("..", import.meta.url));
const output = fs.mkdtempSync(path.join(os.tmpdir(), "sky-equipment-route-"));
const java = String.raw`
import java.nio.file.*;
import java.util.*;
import org.thymeleaf.IEngineConfiguration;
import org.thymeleaf.spring6.SpringTemplateEngine;
import org.thymeleaf.templateresolver.FileTemplateResolver;
import org.thymeleaf.templateresource.ITemplateResource;
import org.thymeleaf.templateresource.StringTemplateResource;
import org.thymeleaf.context.Context;
import org.thymeleaf.context.IExpressionContext;
import org.thymeleaf.dialect.AbstractDialect;
import org.thymeleaf.dialect.IExpressionObjectDialect;
import org.thymeleaf.expression.IExpressionObjectFactory;
import org.thymeleaf.linkbuilder.StandardLinkBuilder;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;

public class EquipmentRouteChecks {
  static int assertions;
  static int failures;
  static Map<String,Object> m(Object... kv) {
    var map = new LinkedHashMap<String,Object>();
    for (int i = 0; i < kv.length; i += 2) map.put((String) kv[i], kv[i + 1]);
    return map;
  }
  static void check(boolean ok, String message) {
    assertions++;
    if (!ok) failures++;
    System.out.println((ok ? "PASS " : "FAIL ") + message);
  }
  public static class Annotations {
    public String get(Map<?,?> target, String key) { return getOrDefault(target, key, null); }
    public String getOrDefault(Map<?,?> target, String key, String fallback) {
      var metadata = (Map<?,?>) target.get("metadata");
      if (metadata.get("annotations") instanceof Map<?,?> values && values.containsKey(key)) {
        return (String) values.get(key);
      }
      return fallback;
    }
  }
  static class AnnotationDialect extends AbstractDialect implements IExpressionObjectDialect {
    AnnotationDialect() { super("Fixture annotations"); }
    public IExpressionObjectFactory getExpressionObjectFactory() {
      return new IExpressionObjectFactory() {
        public Set<String> getAllExpressionObjectNames() { return Set.of("annotations"); }
        public Object buildObject(IExpressionContext context, String name) { return new Annotations(); }
        public boolean isCacheable(String name) { return true; }
      };
    }
  }
  static class EquipmentTemplateResolver extends FileTemplateResolver {
    @Override protected ITemplateResource computeTemplateResource(IEngineConfiguration config, String owner, String name,
        String resource, String encoding, Map<String,Object> attributes) {
      // Only the surrounding site chrome is stubbed. The layout, sidebar dispatch, scope, layer and cards run from disk.
      String fragment = switch (name) {
        case "modules/theme-script" -> "head";
        case "modules/seo-head" -> "meta(title, description, canonical, image, type)";
        case "modules/font-loader" -> "fonts";
        case "modules/nav" -> "navbar";
        case "modules/footer" -> "footer";
        case "modules/floating-dock" -> "dockWithConfig(host, fallback)";
        default -> null;
      };
      if (fragment != null) return new StringTemplateResource("<th:block th:fragment=\"" + fragment + "\" />");
      return super.computeTemplateResource(config, owner, name, resource, encoding, attributes);
    }
  }
  static Map<String,Object> equipment(String name, String group) {
    return equipment(name, group, "/item/" + name, null, Map.of());
  }
  static Map<String,Object> equipment(String name, String group, String url, String cover, Map<String,String> annotations) {
    return m("metadata", m("name", name, "annotations", annotations), "spec", m("displayName", name, "groupName", group,
      "url", url, "cover", cover, "description", "Fixture item"));
  }
  static Map<String,Object> group(String name, List<?> items) {
    return m("metadata", m("name", name), "spec", m("displayName", name, "description", "Group " + name),
      "status", m("equipmentCount", items.size()), "equipments", items);
  }
  static Context routeContext(String selected, List<?> groups, Map<String,Object> styleSettings, Map<String,Object> extraConfig) {
    var context = new Context();
    context.setVariable("param", m("group", selected.isEmpty() ? null : List.of(selected)));
    var settings = m("basic_info", m("page_title", null, "page_subtitle", null, "page_description", null),
      "style_settings", styleSettings);
    var config = new LinkedHashMap<>(extraConfig);
    config.put("plugins", m("equipment", settings));
    context.setVariable("theme", m("config", config, "spec", m("version", "fixture")));
    context.setVariable("groups", groups);
    return context;
  }
  static Context cardContext(String layout, String finish, List<?> items, Map<String,Object> extraConfig) {
    var styleSettings = m("mode", layout, "tab_style", "pills", "hero_background", "/fixtures/hero.jpg");
    if (finish != null) styleSettings.put("card_finish", finish);
    var context = routeContext("", List.of(group("group-a", items)), styleSettings, extraConfig);
    context.setVariable("equipments", m("items", items, "total", items.size(), "page", 1, "totalPages", 1,
      "hasPrevious", false, "hasNext", false, "prevUrl", null, "nextUrl", null));
    return context;
  }
  static Document cardPage(SpringTemplateEngine engine, String layout, String finish, List<?> items) {
    var context = cardContext(layout, finish, items, Map.of());
    return Jsoup.parse(engine.process("modules/equipments/style-" + layout, Set.of("style-" + layout), context));
  }
  static Document legacyLayoutPage(SpringTemplateEngine engine, List<?> items, Map<String,Object> background) {
    var components = m("sidebar_settings", m("position", "right", "widgets", List.of()),
      "sidebar_overrides", null, "sidebar_suites", null);
    var context = cardContext("simple", "chrome", items, m("visual", m("global_background", background), "components", components));
    context.setVariable("site", m("title", "Fixture", "logo", null, "favicon", null));
    return Jsoup.parse(engine.process("modules/equipments/layout", Set.of("html"), context));
  }
  static void checkFinish(Document page, String name, String finish, String style) {
    var scenes = page.select(".holo-scene[data-finish][data-style]:contains(" + name + ")");
    check(scenes.size() == 1 && scenes.attr("data-finish").equals(finish) && scenes.attr("data-style").equals(style),
      name + " expects " + finish + "/" + style + ", rendered " + scenes.attr("data-finish") + "/" + scenes.attr("data-style"));
    var legend = Map.of("signature","棱镜 × 虹彩","prism","棱镜","rainbow","虹彩","pearl","珍珠","sparkle","星闪","chrome","镜铬","etched","蚀刻");
    check(scenes.select(".holo-finish").text().equals(legend.get(finish)), name + " prints the correct finish");
  }
  static void finishChecks(SpringTemplateEngine engine) {
    var finishes = List.of("signature", "prism", "rainbow", "pearl", "sparkle", "chrome", "etched");
    var plain = equipment("page-default", "group-a");
    // Pair different finishes on the same page. Each value is both inherited and explicitly selected.
    for (int i = 0; i < finishes.size(); i++) {
      String themeFinish = finishes.get(i);
      String itemFinish = finishes.get((i + 1) % finishes.size());
      var override = equipment("item-override", "group-a", "/item/override", null,
        Map.of("cardFinish", itemFinish, "cardStyle", "theme"));
      var page = cardPage(engine, "tech", themeFinish, List.of(plain, override));
      checkFinish(page, "page-default", themeFinish, "material");
      checkFinish(page, "item-override", itemFinish, "theme");
    }
    var fallbacks = List.of(Map.entry("empty-finish", ""), Map.entry("space-finish", " "),
      Map.entry("inherit-finish", "inherit"), Map.entry("unknown-finish", "retired"));
    var items = fallbacks.stream().map(entry -> equipment(entry.getKey(), "group-a", null, null,
      Map.of("cardFinish", entry.getValue()))).toList();
    var page = cardPage(engine, "tech", "pearl", items);
    for (var entry : fallbacks) checkFinish(page, entry.getKey(), "pearl", "material");
    checkFinish(cardPage(engine, "tech", "retired", List.of(plain)), "page-default", "signature", "material");
  }
  static void legacyCardChecks(SpringTemplateEngine engine) {
    var items = new ArrayList<Map<String,Object>>();
    items.add(equipment("unconfigured", "group-a", null, null, Map.of()));
    for (String style : List.of("gold", "silver", "rainbow", "theme")) {
      items.add(equipment("legacy-" + style, "group-a", null, null, Map.of("cardStyle", style)));
    }
    var custom = equipment("legacy-custom", "group-a", "/item/controller", "/fixtures/controller.jpg",
      Map.of("cardStyle", "custom", "customColor", "#36a7cd", "specs", "接口：USB-C | 80\n比例: 16:9",
        "featuredSpec", " 比例 ", "detailFocus", "61, 37"));
    items.add(custom);
    items.add(equipment("blank-url", "group-a", "  ", "", Map.of("cardStyle", "custom", "customColor", "#abcdef-invalid")));

    var page = cardPage(engine, "tech", null, items);
    checkFinish(page, "unconfigured", "signature", "material");
    for (String style : List.of("gold", "silver", "rainbow", "custom", "theme")) {
      checkFinish(page, "legacy-" + style, "signature", List.of("gold", "silver", "rainbow").contains(style) ? "material" : style);
    }
    var grid = page.expectFirst(".collection-folio");
    var scenes = grid.select(".holo-scene[data-finish][data-style]");
    check(scenes.size() == items.size() && scenes.stream().allMatch(scene ->
      scene.select(".holo-card").size() == 1 && scene.select(".holo-shadow").size() == 1),
      "each legacy equipment renders one card surface and shadow");
    var links = grid.select(".exhibit-mount a, .exhibit-mount [role=link]");
    var linked = grid.expectFirst(".holo-scene:contains(legacy-custom)");
    var cardLink = linked.selectFirst(".holo-back a.holo-source[href='/item/controller'][target=_blank][rel=noopener]");
    check(cardLink != null && links.size() == 1 && links.first() == cardLink,
      "only the back links to the original URL, leaving the front free to flip");
    var declarations = linked.attr("style").replaceAll("\\s+", "").split(";");
    check(Arrays.asList(declarations).contains("--custom-color:#36a7cd"), "custom plating retains its safe color");
    check(linked.select(".holo-product img[src='/fixtures/controller.jpg']").size() == 1 && linked.select(".holo-proof img[loading=lazy][src='/fixtures/controller.jpg']").size() == 1, "linked equipment keeps its cover");
    var notes = linked.closest(".collection-leaf").expectFirst(".exhibit-notes");
    check(notes.select("dt").eachText().equals(List.of("接口", "比例"))
      && notes.select("dd").eachText().equals(List.of("USB-C", "16:9")), "spec labels and values remain readable without progress syntax");
    check(notes.select(".data-grid > div[data-featured] dt").eachText().equals(List.of("比例"))
      && notes.select(".holo-proof[data-detail]").attr("style").equals("--detail-x:61%;--detail-y:37%"),
      "a valid featured label and crop work with existing values and cover images");
    var invalidFocus = equipment("invalid-focus", "group-a", null, "/fixtures/cover.png",
      Map.of("detailFocus", "101, 37", "featuredSpec", "不存在", "specs", "接口: USB-C"));
    var invalidNotes = cardPage(engine, "tech", null, List.of(invalidFocus)).expectFirst(".exhibit-notes");
    check(invalidNotes.select(".holo-proof img").size() == 1
      && invalidNotes.select(".holo-proof[data-detail], .data-grid [data-featured]").isEmpty(),
      "unknown labels and out-of-range focus coordinates leave ordinary specs and cover available");
    for (String name : List.of("unconfigured", "blank-url")) {
      var bare = grid.expectFirst(".holo-scene:contains(" + name + ")");
      check(bare.select("input.holo-switch[type=checkbox][aria-controls]").size() == 1 && bare.closest("a, [role=link], [inert]") == null
        && bare.closest(".collection-leaf").hasAttr("hidden") == !name.equals("unconfigured")
        && bare.select("a, [href], [role=link]").isEmpty(),
        name + " has a native keyboard flip control without an external link");
      check(bare.select("img").isEmpty() && bare.select(".holo-placeholder").size() == 1,
        name + " renders the cover placeholder");
    }
    check(grid.select("[style*='#abcdef-invalid']").isEmpty(), "invalid custom color is excluded from inline CSS");

    var relic = List.of(equipment("old-item", "group-a", "/item/old", "/fixtures/item.jpg", Map.of("cardFinish", "etched")));
    for (String wallpaper : Arrays.asList(null, "/fixtures/wallpaper.jpg", "/fixtures/hero.jpg")) {
      var background = m("enable_custom", wallpaper != null, "wallpaper_mode", "image",
        "wallpaper_source", "custom", "image_url", wallpaper);
      var migrated = legacyLayoutPage(engine, relic, background);
      check(migrated.select("#swup[data-page-entry=equipment] .holo-scene[data-finish=etched] .holo-product img[src='/fixtures/item.jpg']").size() == 1
        && migrated.select(".ec-card, .eq-hero, link[href*=equipment-simple], link[href*=fonts.googleapis.com]").isEmpty(),
        "a saved simple layout opens the 3D collection with its original equipment");
      var wall = migrated.select("#swup-page-extras .sky-wallpaper img.sky-wallpaper-image");
      check(wall.size() == (wallpaper == null ? 0 : 1) && (wallpaper == null || wall.attr("src").equals(wallpaper)),
        "the site wallpaper is preserved without the retired hero");
    }
    var colors = List.of(equipment("inherit-color", "group-a"),
      equipment("native-color", "group-a", null, null, Map.of("cardStyle", "material")),
      equipment("old-silver", "group-a", null, null, Map.of("cardStyle", "silver")),
      equipment("own-color", "group-a", null, null, Map.of("cardStyle", "custom", "customColor", " #2B8 ")));
    for (String source : List.of("material", "theme", "custom", "retired")) {
      var context = routeContext("", List.of(group("group-a", colors)),
        m("color_source", source, "custom_color", "#ffab12", "card_finish", "chrome"), Map.of());
      context.setVariable("equipments", cardContext("tech", "chrome", colors, Map.of()).getVariable("equipments"));
      var rendered = Jsoup.parse(engine.process("modules/equipments/style-tech", Set.of("style-tech"), context));
      String effective = source.equals("retired") ? "material" : source;
      checkFinish(rendered, "inherit-color", "chrome", effective);
      checkFinish(rendered, "old-silver", "chrome", effective);
      checkFinish(rendered, "native-color", "chrome", "material");
      checkFinish(rendered, "own-color", "chrome", "custom");
      check(rendered.select(".holo-scene[style*='#ffab12']").size() == (source.equals("custom") ? 2 : 0)
        && rendered.select(".holo-scene[style*='#2B8']").size() == 1, "the chosen custom color belongs to the right owner");
    }
  }
  static void wallpaperChecks(SpringTemplateEngine engine) {
    var items = List.of(equipment("wallpaper-item", "group-a"));
    var override = m("source", "inherit", "image", "/fixtures/equipment-wallpaper.jpg",
      "appearance_mode", "custom", "focus", "top", "focus_mobile", "right",
      "light_strength", 13, "dark_strength", 17);
    var background = m("enable_custom", true, "wallpaper_mode", "image",
      "wallpaper_source", "custom", "image_url", "/fixtures/site-wallpaper.jpg",
      "image_focus", "left", "image_focus_mobile", "bottom",
      "image_light_strength", 61, "image_dark_strength", 23, "overrides", m("equipment", override));
    for (String source : List.of("inherit", "banner", "custom", "solid")) {
      override.put("source", source);
      var page = legacyLayoutPage(engine, items, background);
      var wall = page.select("#swup-page-extras .sky-wallpaper");
      check(wall.select("img.sky-wallpaper-image").eachAttr("src").equals(List.of("/fixtures/site-wallpaper.jpg"))
        && wall.attr("data-wallpaper-focus").equals("left") && wall.attr("data-wallpaper-mobile-focus").equals("bottom")
        && wall.attr("style").contains("--wallpaper-light:61%;") && wall.attr("style").contains("--wallpaper-dark:23%;"),
        "retired equipment wallpaper source " + source + " inherits the site image and appearance");
    }

    background.put("wallpaper_mode", "grid");
    override.put("source", "solid");
    var grid = legacyLayoutPage(engine, items, background);
    check(grid.select("#swup .equipment-header-grid").size() == 1
      && grid.select(".sky-wallpaper, .sky-global-grid").isEmpty(),
      "the site grid renders in the equipment header with a retired solid override");

    background.put("wallpaper_mode", "solid");
    override.put("source", "custom");
    var plain = legacyLayoutPage(engine, items, background);
    check(plain.select(".sky-wallpaper, .sky-global-grid, .equipment-header-grid").isEmpty(),
      "the site solid background suppresses a retired equipment wallpaper");
  }
  static void collectionCardChecks(SpringTemplateEngine engine) {
    var first = equipment("lead-item", "group-a", "/item/lead", "/fixtures/lead.png", Map.of());
    var second = equipment("second-item", "group-a", "/item/second", "/fixtures/second.jpg", Map.of());
    var third = equipment("third-item", "group-a");
    var fourth = equipment("fourth-item", "group-a");
    var items = List.of(first, second, third, fourth);
    var context = cardContext("tech", "signature", items, Map.of());
    var selectors = Set.of("style-tech");
    String template = "modules/equipments/style-tech";
    var page = Jsoup.parse(engine.process(template, selectors, context));
    var names = List.of("lead-item", "second-item", "third-item", "fourth-item");
    check(page.select(".collection-leaf .exhibit-mount > .holo-scene > .holo-card > .holo-rotor > .holo-face .holo-print h2").eachText().equals(names),
        "each equipment is printed on its own complete face in route order");
    for (var scene : page.select(".collection-leaf .exhibit-mount > .holo-scene")) {
      check(scene.select(".holo-edges > i").size() == 10 && scene.select(".holo-face:not([aria-hidden]) > .holo-media .holo-window").size() == 1
          && scene.select(".holo-face > .holo-rim[aria-hidden]").size() == 1,
          "each equipment card includes its ten edge planes, front artwork and rim");
      var input = scene.expectFirst(".holo-switch[type=checkbox]");
      var back = scene.expectFirst(".holo-rotor > .holo-back");
      check(back.select("> .holo-window[aria-hidden] > .holo-foil").size() == 1
        && back.select("> .holo-rim[aria-hidden]").size() == 1, "the back carries the same foil layers and rim as the front");
      check(input.attr("aria-controls").equals(back.id()) && !back.id().isBlank()
          && scene.expectFirst(".holo-front-toggle").attr("for").equals(input.id())
          && back.expectFirst(".holo-return").attr("for").equals(input.id())
          && back.select(".exhibit-notes h3").text().equals(scene.select(".holo-face h2").text()),
          "native flip controls and back notes belong to the same equipment");
    }
    check(page.select(".collection-folio .holo-product img[loading=eager][fetchpriority=high]").eachAttr("src").equals(List.of("/fixtures/lead.png"))
        && page.select(".collection-folio .holo-product img[loading=lazy]").eachAttr("src").equals(List.of("/fixtures/second.jpg")),
        "only the first equipment cover receives high loading priority");
    var directory = page.expectFirst(".equipment-header nav.equipment-index > details.equipment-directory");
    check(directory.select("> .equipment-index-track > a.index-entry").eachAttr("href").equals(List.of("/equipments", "/equipments?group=group-a"))
        && directory.select("> summary .index-current").text().equals("全部藏品") && !directory.hasAttr("open")
        && page.select(".folio-controls .exhibit-notes").isEmpty(),
        "one native disclosure contains the real group routes and the equipment details remain on the card back");
    check(page.select(".equipment-header h1").size() == 1 && page.select(".equipment-header nav[aria-label]").size() == 1,
        "the collection keeps its heading and group navigation");

    check(page.select(".collection-leaf:not([hidden])").eachAttr("data-piece").equals(List.of("lead-item"))
      && page.select(".collection-leaf[hidden]").size() == 3, "only one exhibit is visible on first load");
    var firstLeaf = page.expectFirst(".collection-leaf:not([hidden])");
    check(firstLeaf.expectFirst("a[data-step=1]").attr("href").equals("/equipments?piece=second-item")
      && firstLeaf.select("[data-step=-1][aria-disabled=true]").size() == 1, "first exhibit has a native next link and a disabled start");
    for (var choice : List.of("second-item", "~last", "missing-item")) {
      context.setVariable("param", m("group", List.of("group-a"), "piece", List.of(choice)));
      var selected = Jsoup.parse(engine.process(template, selectors, context));
      var leaf = selected.select(".collection-leaf:not([hidden])");
      String expected = choice.equals("second-item") ? choice : (choice.equals("~last") ? "fourth-item" : "lead-item");
      check(leaf.size() == 1 && leaf.attr("data-piece").equals(expected), "direct request selects exactly " + expected);
      if (choice.equals("second-item")) {
        check(leaf.select("a[data-step=-1]").attr("href").equals("/equipments?group=group-a&piece=lead-item")
          && leaf.select("a[data-step=1]").attr("href").equals("/equipments?group=group-a&piece=third-item"),
          "both directions preserve group and choose the adjacent item");
        check(leaf.select("img[loading=eager][fetchpriority=high]").size()==1
          && selected.select(".collection-leaf[hidden] img[fetchpriority=high]").isEmpty(), "only selected cover gets priority on a direct request");
      }
    }
    context.setVariable("param", m("group", List.of("group-a")));
    var grouped = Jsoup.parse(engine.process(template, selectors, context));
    check(grouped.select(".holo-face .holo-group").isEmpty()
        && grouped.select(".equipment-index [aria-current=page]").text().contains("group-a")
        && grouped.select(".collection-folio .holo-face h2").eachText().equals(names)
        && firstLeaf.select(".holo-face .holo-group").text().equals("group-a"),
        "only the unfiltered card shows a group name alongside the page group index");
    context.setVariable("param", m("group", null));
    var paged = new LinkedHashMap<Object, Object>((Map<?, ?>) context.getVariable("equipments"));
    paged.put("page", 2);
    context.setVariable("equipments", paged);
    check(Jsoup.parse(engine.process(template, selectors, context)).select(".collection-folio .holo-face h2").eachText().equals(names),
        "later pages keep all equipment as full cards in route order");
    check(cardPage(engine, "tech", "signature", List.of(third)).select(".holo-face .holo-media .holo-placeholder").size() == 1,
        "a single coverless equipment keeps its complete card with a placeholder");
    check(cardPage(engine, "tech", "signature", List.of(third, first, second)).select(".holo-face h2").eachText()
        .equals(List.of("third-item", "lead-item", "second-item")), "a missing cover does not reorder the collection");
  }
  public static void main(String[] args) throws Exception {
    var resolver = new EquipmentTemplateResolver();
    resolver.setPrefix(args[0] + "/templates/");
    resolver.setSuffix(".html"); resolver.setTemplateMode("HTML"); resolver.setCacheable(false);
    var engine = new SpringTemplateEngine();
    engine.setTemplateResolver(resolver); engine.addDialect(new AnnotationDialect());
    engine.setLinkBuilder(new StandardLinkBuilder() {
      protected String computeContextPath(IExpressionContext context, String base, Map<String,Object> params) { return ""; }
    });
    var a1 = equipment("a-one", "group-a"); var a2 = equipment("a-two", "group-a");
    var b1 = equipment("b-one", "group-b");
    var groups = List.of(group("group-a", List.of(a1, a2)), group("group-b", List.of(b1)));
    for (String tab : List.of("directory", "tabs", "index", "pills", "chips", "underline", "glass", "unknown")) {
      for (String selected : List.of("", "group-a", "missing-group", " ", " group-a ")) {
        boolean noGroup = selected.isBlank();
        boolean missingGroup = !noGroup && !selected.equals("group-a");
        var legacy = List.of("pills", "chips", "underline", "glass").contains(tab);
        var context = routeContext(selected, groups, m(legacy ? "tab_style" : "group_navigation", tab), Map.of());
        String layout = switch (tab) {
          case "tabs", "chips", "underline" -> "tabs";
          case "glass", "index" -> "index";
          default -> "directory";
        };
        var routed = missingGroup ? List.of() : List.of(a2);
        String suffix = noGroup ? "" : "?group=" + selected.replace(" ", "%20");
        context.setVariable("equipments", m("items", routed, "total", routed.isEmpty() ? 0 : 2,
          "page", 2, "totalPages", routed.isEmpty() ? 0 : 2, "hasPrevious", !routed.isEmpty(), "hasNext", false,
          "prevUrl", "/equipments" + suffix, "nextUrl", "/equipments/page/3" + suffix));
        String html = engine.process("modules/equipments/style-tech", Set.of("style-tech"), context);
        var doc = Jsoup.parse(html);
        String label = "tech/" + tab + "/" + (selected.isEmpty() ? "all" : selected);
        check(doc.select("[data-group-nav=" + layout + "] .equipment-index .equipment-index-track").size() == 1, label + " configured navigation style rendered once");
        check(doc.select(".equipment-index a[href='/equipments']").size() == 1, label + " all route clears group");
        check(doc.select(".equipment-index a[href='/equipments?group=group-a']").size() == 1, label + " group link is a route");
        check(doc.select("a[aria-current=page]").size() == (missingGroup ? 0 : 1), label + " one selected route");
        String active = noGroup ? "/equipments" : "/equipments?group=" + selected;
        check(missingGroup || doc.select("a[aria-current=page]").attr("href").equals(active), label + " selected route matches group");
        if (!layout.equals("tabs")) {
          String groupCaption = noGroup ? "全部藏品" : missingGroup ? "选择分组" : "group-a";
          check(doc.select(".equipment-directory > summary .index-current").eachText().equals(List.of(groupCaption)),
            label + " compact directory caption matches the server route, including unknown groups");
        }
        check(doc.select("a[href^='/item/']").size() == routed.size(), label + " only routed page items rendered");
        check(doc.select("a[href='/item/a-one'], a[href='/item/b-one']").isEmpty(), label + " no full-group data leaks into route");
        String prev = "/equipments" + suffix + (suffix.isEmpty() ? "?" : "&") + "piece=~last";
        check(routed.isEmpty() || doc.select("a[rel=prev]").attr("href").equals(prev), label + " previous route and group preserved, folio opens the previous last exhibit");
        check(!routed.isEmpty() || doc.select("[role=status]").size() == 1, label + " empty route is readable");
        Files.writeString(Path.of(args[1], "tech-" + tab + "-" + (selected.isEmpty() ? "all" : selected) + ".html"), html);
        context.setVariable("equipments", m("items", List.of(a1), "total", 2, "page", 1,
          "totalPages", 2, "hasPrevious", false, "hasNext", true,
          "prevUrl", "/equipments" + suffix, "nextUrl", "/equipments/page/2" + suffix));
        var firstPage = Jsoup.parse(engine.process("modules/equipments/style-tech", Set.of("style-tech"), context));
        check(firstPage.select("a[rel=next]").attr("href").equals("/equipments/page/2" + suffix), label + " official next URL preserved");
      }
    }
    finishChecks(engine);
    legacyCardChecks(engine);
    wallpaperChecks(engine);
    collectionCardChecks(engine);
    if (failures > 0) throw new AssertionError(failures + " equipment route assertions failed");
    System.out.println(assertions + " equipment route assertions passed");
  }
}
`;
const fixture = path.join(output, "EquipmentRouteChecks.java");
fs.writeFileSync(fixture, java);
for (const [cmd, args] of [
  ["javac", ["-encoding", "UTF-8", "-proc:none", "-cp", classpath, "-d", output, fixture]],
  ["java", ["-cp", `${output}${path.delimiter}${classpath}`, "EquipmentRouteChecks", root, output]],
]) {
  const result = spawnSync(cmd, args, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
console.log(`Equipment route fixtures: ${output}`);
