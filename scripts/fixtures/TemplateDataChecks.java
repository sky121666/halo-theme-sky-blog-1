import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Element;
import org.jsoup.parser.Parser;
import org.springframework.context.support.StaticApplicationContext;
import org.springframework.integration.json.JsonPropertyAccessor;
import org.thymeleaf.context.Context;
import org.thymeleaf.context.IExpressionContext;
import org.thymeleaf.dialect.AbstractDialect;
import org.thymeleaf.dialect.IExpressionObjectDialect;
import org.thymeleaf.expression.IExpressionObjectFactory;
import org.thymeleaf.linkbuilder.StandardLinkBuilder;
import org.thymeleaf.spring6.SpringTemplateEngine;
import org.thymeleaf.spring6.expression.ThymeleafEvaluationContext;
import org.thymeleaf.templateresolver.FileTemplateResolver;
import org.thymeleaf.templateresolver.StringTemplateResolver;

/** Render production data-dependent elements offline, without a Halo service or business writes. */
public class TemplateDataChecks {
  public enum MediaType { PHOTO, VIDEO, AUDIO, POST }
  private static final SpringTemplateEngine ENGINE = engine();
  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static int checks;
  private static int failures;

  private static Map<String, Object> map(Object... values) {
    var result = new LinkedHashMap<String, Object>();
    for (int i = 0; i < values.length; i += 2) result.put((String) values[i], values[i + 1]);
    return result;
  }

  private static SpringTemplateEngine engine() {
    var result = new SpringTemplateEngine();
    result.setLinkBuilder(new StandardLinkBuilder() {
      @Override
      protected String computeContextPath(IExpressionContext context, String base, Map<String, Object> parameters) {
        return "";
      }
    });
    return result;
  }

  private static String render(String html, Map<String, Object> variables) {
    var context = new Context();
    context.setVariables(variables);
    var evaluation = new ThymeleafEvaluationContext(new StaticApplicationContext(), null);
    evaluation.addPropertyAccessor(new JsonPropertyAccessor());
    context.setVariable(ThymeleafEvaluationContext.THYMELEAF_EVALUATION_CONTEXT_CONTEXT_VARIABLE_NAME,
      evaluation);
    return ENGINE.process(html, context);
  }

  private static void check(boolean condition, String label) {
    checks++;
    if (!condition) {
      failures++;
      System.err.println("FAIL " + label);
    }
  }

  private static Element parse(Path root, String name) throws Exception {
    return Jsoup.parse(Files.readString(root.resolve("templates/" + name)));
  }

  private static void counts(Path root) throws Exception {
    int nodes = 0;
    for (String file : List.of("modules/categories/category-switch.html", "modules/tags/tag-switch.html",
      "modules/widgets/categories.html", "modules/widgets/tags.html")) {
      for (Element node : parse(root, file).getAllElements()) {
        if (!node.attr("th:text").contains("postCount")) continue;
        nodes++;
        // Keep the production element's local count scope, including th:if/with ordering.
        Element scoped = node.clone();
        for (Element parent = node.parent(); parent != null; parent = parent.parent()) {
          if (parent.attr("th:with").startsWith("postCount=")) {
            scoped = new Element("th:block").attr("th:with", parent.attr("th:with")).appendChild(scoped);
            break;
          }
        }
        for (Integer visible : new Integer[] {2, 0, null}) {
          // The official VO's public count deliberately differs from the raw extension status.
          var category = map("postCount", visible, "status", map("postCount", 5, "visiblePostCount", 3));
          String result = Jsoup.parse(render(scoped.outerHtml(), map("c", category, "t", category,
            "category", category, "child", category, "tag", category))).text().replace("(", "").replace(")", "");
          check(visible != null && visible == 2 ? result.equals("2") : result.isEmpty() || result.equals("0"),
            file + " count=" + visible + " rendered=" + result);
        }
      }
    }
    check(nodes > 0, "production count elements were exercised");
  }

  private static void excerpts(Path root) throws Exception {
    Element source = parse(root, "modules/categories/list-minimal.html");
    Element paragraph = source.getElementsByAttributeValue("th:text", "${excerptText}").first().parent();
    Element scoped = paragraph;
    if (paragraph.parent().attr("th:with").contains("excerptText")) scoped = paragraph.parent();
    for (String[] sample : new String[][] {
      {"Manual excerpt", "Automatic excerpt", "Manual excerpt"},
      {"", "Automatic excerpt", "Automatic excerpt"},
      {null, "Automatic excerpt", "Automatic excerpt"},
      {"", "", ""},
      {null, null, ""}
    }) {
      var post = map("spec", map("excerpt", sample[0] == null ? null : map("raw", sample[0])),
        "status", map("excerpt", sample[1], "permalink", "/archives/fixture"));
      var document = Jsoup.parse(render(scoped.outerHtml(), map("post", post)));
      check(document.text().equals(sample[2]), "excerpt rendered=" + document.text() + " expected=" + sample[2]);
      check(!sample[2].isEmpty() || document.select("p").isEmpty(), "empty excerpt has no paragraph");
    }
  }

  private static void docs(Path root) throws Exception {
    String banner = parse(root, "modules/doc-content.html").selectFirst(".doc-restricted-banner").outerHtml();
    for (Boolean restricted : new Boolean[] {true, false, null}) {
      var project = map("spec", map("authorizeRequired", restricted));
      var result = Jsoup.parse(render(banner, map("project", project)));
      check(result.select(".doc-restricted-banner").size() == (Boolean.TRUE.equals(restricted) ? 1 : 0),
        "Docsme authorized banner=" + restricted);
    }
    check(Jsoup.parse(render(banner, map("project", null))).select(".doc-restricted-banner").isEmpty(),
      "missing project has no authorization banner");
  }

  private static void modernCards(Path root) throws Exception {
    Element source = parse(root, "modules/categories/list-modern.html")
      .getElementsByAttributeValue("th:fragment", "modern(posts, settings)").first().clone();
    source.removeAttr("th:fragment");
    // Missing/empty covers, real (including unreachable) URLs, and both fallback policies.
    for (String[] sample : new String[][] {
      {null, "false", "missing_only", null, null, "", "", ""},
      {"", "false", "missing_only", null, null, "Manual excerpt", "Auto excerpt", "Manual excerpt"},
      {null, "false", "missing_only", null, null, "", "Auto excerpt", "Auto excerpt"},
      {"/cover.jpg", "false", "missing_only", null, "/cover.jpg", "", "Auto excerpt", "Auto excerpt"},
      {"/unreachable-cover.jpg", "false", "missing_only", null, "/unreachable-cover.jpg", "", "", ""},
      {null, "true", "missing_only", "/fallback.jpg", "/fallback.jpg", "", "", ""},
      {"/cover.jpg", "true", "missing_only", "/fallback.jpg", "/cover.jpg", "", "", ""},
      {"/cover.jpg", "true", "always", "/fallback.jpg", "/fallback.jpg", "", "", ""}
    }) {
      boolean noCover = sample[4] == null;
      var post = map("metadata", map("name", "fixture", "annotations", map()),
        "spec", map("title", "Fixture title", "cover", sample[0], "pinned", true, "visible", null,
          "excerpt", map("raw", sample[5]), "publishTime", java.util.Date.from(java.time.Instant.parse("2025-02-03T12:00:00Z"))),
        "status", map("permalink", "/archives/fixture", "excerpt", sample[6]),
        "categories", List.of(), "tags", List.of(), "stats", map("visit", 12, "upvote", 0, "comment", 0));
      var settings = map("cover_fallback", map("enable", Boolean.valueOf(sample[1]), "mode", sample[2], "default_image", sample[3]),
        "cover_fallback_enable", false, "cover_fallback_mode", "missing_only", "cover_fallback_url", null);
      var result = Jsoup.parse(render(source.outerHtml(), map("posts", map("items", List.of(post)),
        "settings", settings, "currentUser", null)));
      String label = "modern cover=" + sample[0] + " fallback=" + sample[1] + "/" + sample[2];
      check(result.select("article").size() == 1, label + " renders exactly one card");
      check(result.select("figure").size() == (noCover ? 0 : 1), label + " reserves media only with a URL");
      check(result.select("img").size() == (noCover ? 0 : 1), label + " preserves the image branch");
      if (!noCover) check(result.selectFirst("img").attr("src").startsWith(sample[4]), label + " uses configured cover");
      check(result.selectFirst("h3 a").attr("href").equals("/archives/fixture"), label + " preserves article navigation");
      check(result.selectFirst("h3").text().equals("Fixture title"), label + " preserves title");
      check(result.text().contains("02-03") && result.text().contains("置顶") && result.text().contains("12"),
        label + " preserves date, pin, and visits");
      check(result.select("p").text().equals(sample[7]), label + " preserves excerpt precedence");
      if (noCover && sample[7].isEmpty()) check(result.select("p").isEmpty(), label + " omits the empty excerpt");
    }
  }

  private static void moments(Path root) throws Exception {
    momentAuthorFilter(root);
    for (String name : List.of("content", "detail")) {
      // XML parsing preserves self-closing th:block fragments before Thymeleaf sees them.
      var document = Jsoup.parse(Files.readString(root.resolve("templates/modules/moments/" + name + ".html")),
        "", Parser.xmlParser());
      String fragment = document.selectFirst(".moment-media").outerHtml();
      for (int count : new int[] {0, 1, 9, 10}) {
        var media = new java.util.ArrayList<Map<String, Object>>();
        for (int i = 0; i < count; i++) media.add(map("type", MediaType.PHOTO, "url", "/photo-" + i + ".png"));
        var result = Jsoup.parse(render(fragment, map("content", map("medium", media))));
        check(result.select("img").size() == count, "moments " + name + " preserves " + count + " photos");
        check(count < 10 || result.select("a[href='/photo-9.png']").size() == 1,
          "moments " + name + " historic overflow retains an original-image link");
      }
      var media = List.of(map("type", MediaType.VIDEO, "url", "/video.mp4"),
        map("type", MediaType.PHOTO, "url", "/photo.png"), map("type", MediaType.AUDIO, "url", "/audio.mp3"));
      var result = Jsoup.parse(render(fragment, map("content", map("medium", media))));
      check(result.select("img").size() == 1 && result.select("video").size() == 1 && result.select("audio").size() == 1,
        "moments " + name + " retains mixed media");
    }
  }

  public record MomentFilterPage(int page, int size, int total, List<String> items) {
    public int getTotalPages() { return (total + size - 1) / size; }
    public boolean hasPrevious() { return page > 1; }
    public boolean hasNext() { return page < getTotalPages(); }
  }

  public static class MomentOwnerFinder {
    Map<String, Object> query;
    public MomentFilterPage list(Map<String, Object> filters) {
      query = filters;
      return new MomentFilterPage((int) filters.get("page"), (int) filters.get("size"), 3, List.of("author item"));
    }
  }

  private static void momentAuthorFilter(Path root) throws Exception {
    var layout = parse(root, "modules/moments/layout.html").selectFirst("html");
    var source = parse(root, "modules/moments/content.html").getElementById("moments-list");
    var view = new Element("div").attr("th:with", layout.attr("th:with"));
    var rows = source.getElementsByAttributeValueStarting("th:each", "moment :").first();
    view.appendElement("p").attr("th:each", rows.attr("th:each")).attr("th:text", "${moment}");
    view.appendChild(source.selectFirst("a[rel=prev]").parent().parent().clone());
    for (boolean filtered : List.of(false, true)) {
      for (int page : List.of(1, 2)) {
        var finder = new MomentOwnerFinder();
        var route = new MomentFilterPage(page, 2, 6, List.of("site item"));
        var param = map("owner", filtered ? List.of("sky") : List.of(), "tag", filtered ? List.of("life&work") : List.of());
        var html = Jsoup.parse(render(view.outerHtml(), map("param", param, "moments", route, "momentFinder", finder)));
        check(filtered ? map("page", page, "size", 2, "owner", "sky", "tagName", "life&work").equals(finder.query)
          : finder.query == null, "moment query follows the requested author, tag and page");
        check(html.select("p").text().equals(filtered ? "author item" : "site item"), "moment list uses its query result");
        var next = html.select("a[rel=next]").attr("href");
        var previous = html.select("a[rel=prev]").attr("href");
        if (filtered) {
          check(next.equals(page == 1 ? "/moments/page/2?owner=sky&tag=life%26work" : ""), "author pagination stops at its own last page");
          check(previous.equals(page == 2 ? "/moments?owner=sky&tag=life%26work" : ""), "previous page retains both moment filters");
        } else {
          var nextUrl = java.net.URI.create(next);
          check(nextUrl.getPath().equals("/moments/page/" + (page + 1))
            && (nextUrl.getRawQuery() == null || nextUrl.getRawQuery().isEmpty()), "unfiltered moment list keeps the plugin route");
        }
      }
    }
  }


  private static void photoDimensions(Path root) throws Exception {
    String image = parse(root, "modules/photos/content.html").selectFirst("#photo-grid img").outerHtml();
    for (Integer[] size : new Integer[][] {{600, 300}, {300, 600}, {0, 400}, {-1, 400}, {400, null}, {null, null}}) {
      var exif = size[0] == null ? null : map("imageWidth", size[0], "imageHeight", size[1]);
      var photo = map("spec", map("displayName", "Photo", "url", "/original.jpg"), "exif", exif);
      Element result = Jsoup.parse(render(image, map("photo", photo))).selectFirst("img");
      boolean valid = size[0] != null && size[0] > 0 && size[1] != null && size[1] > 0;
      check(valid ? result.attr("width").equals(size[0].toString()) : !result.hasAttr("width"),
        "photo width uses only a complete positive EXIF pair: " + java.util.Arrays.toString(size));
      check(valid ? result.attr("height").equals(size[1].toString()) : !result.hasAttr("height"),
        "photo height uses only a complete positive EXIF pair: " + java.util.Arrays.toString(size));
    }
  }

  private static void equipmentSpecs(Path root) throws Exception {
    var document = Jsoup.parse(Files.readString(root.resolve("templates/modules/equipments/card.html")),
      "", Parser.xmlParser());
    var fragment = document.selectFirst(".data-grid").clone();
    // Supply the annotation value directly while retaining the production line parser and output.
    fragment.removeAttr("th:if").removeAttr("th:with");
    for (String[] sample : new String[][] {
      {"CPU: Intel", "CPU Intel"},
      {"内存：32 GB | 80", "内存 32 GB"},
      {"URL: https://example.com/path?a=b", "URL https://example.com/path?a=b"},
      {"比例: 16:9", "比例 16:9"},
      {"说明: 中文：英文", "说明 中文：英文"},
      {"", ""}, {"CPU:", ""}, {"CPU：", ""}, {":", ""}, {"：", ""}, {"|", ""},
      {" | 80", ""}, {": 未命名", ""},
      {"CPU: Intel\n:\n|\n内存：32 GB | 80", "CPU Intel 内存 32 GB"}
    }) {
      try {
        var result = Jsoup.parse(render(fragment.outerHtml(), map("specsText", sample[0])));
        check(result.text().equals(sample[1]), "equipment card input=" + sample[0].replace("\n", "\\n")
          + " rendered=" + result.text() + " expected=" + sample[1]);
      } catch (RuntimeException error) {
        check(false, "equipment card cannot render input=" + sample[0].replace("\n", "\\n")
          + " error=" + error.getMessage());
      }
    }
  }

  private static void authorMedia(Path root) throws Exception {
    var document = Jsoup.parse(Files.readString(root.resolve("templates/modules/author/content.html")),
      "", Parser.xmlParser());
    String fragment = document.getElementsByAttributeValue("th:if", "${not #lists.isEmpty(content.medium)}")
      .first().outerHtml();
    for (int count : new int[] {0, 1, 9, 10}) {
      var media = new java.util.ArrayList<Map<String, Object>>();
      for (int i = 0; i < count; i++) media.add(map("type", MediaType.PHOTO, "url", "/photo-" + i + ".png"));
      var result = Jsoup.parse(render(fragment,
        map("content", map("medium", media), "author", map("spec", map("displayName", "Fixture")))));
      check(result.select("img").size() == count, "author moment preserves " + count + " photos");
      check(result.select("a[href][data-no-swup] > img").size() == count,
        "author moment retains accessible original-image links for " + count + " photos");
      if (count == 10) {
        check(result.select("a[href='/photo-9.png'] > img[src='/photo-9.png']").size() == 1,
          "author historic tenth photo can be reached through its original-image link");
        check(!result.text().contains("+1"), "author moment has no nonfunctional overflow overlay");
      }
    }
    var media = new java.util.ArrayList<Map<String, Object>>();
    media.add(map("type", MediaType.VIDEO, "url", "/video.mp4"));
    media.add(map("type", MediaType.AUDIO, "url", "/audio.mp3"));
    for (int i = 0; i < 8; i++) media.add(map("type", MediaType.PHOTO, "url", "/mixed-" + i + ".png"));
    var result = Jsoup.parse(render(fragment,
      map("content", map("medium", media), "author", map("spec", map("displayName", "Fixture")))));
    check(result.select("img").size() == 8 && result.select("video").size() == 1 && result.select("audio").size() == 1,
      "author mixed media retains photos following video and audio");
  }

  private static void authBrandAssets(Path root) throws Exception {
    var document = Jsoup.parse(Files.readString(root.resolve("templates/gateway_fragments/layout.html")),
      "", Parser.xmlParser());
    var featureList = new Element("th:block").attr("th:with", document.selectFirst("html").attr("th:with"))
      .appendChild(document.selectFirst(".features-list").clone());
    for (String mode : List.of("custom", "empty", "missing")) {
      var settings = map("auth_layout", "split", "brand_style", "features");
      for (String key : List.of("card_effect", "brand_slogan", "features_welcome", "feature_1_title", "feature_1_desc",
        "feature_2_title", "feature_2_desc", "feature_3_title", "feature_3_desc", "auth_side_image", "auth_logo",
        "auth_site_title", "auth_site_title_simple")) settings.put(key, null);
      for (int i = 1; i <= 3; i++) settings.put("feature_" + i + "_icon", mode.equals("custom")
        ? "<svg data-fixture-icon='" + i + "' viewBox='0 0 24 24'><path d='M0 0h1v1'/></svg>"
        : mode.equals("empty") ? "" : null);
      var result = Jsoup.parse(render(featureList.outerHtml(),
        map("theme", map("config", map("pages", map("auth", map("auth_settings", settings)))))));
      for (int i = 1; i <= 3; i++) {
        Element icon = result.select(".feature-icon").get(i - 1);
        check(mode.equals("custom") ? icon.select("svg[data-fixture-icon='" + i + "']").size() == 1
          : icon.getAllElements().stream().anyMatch(element -> element.className().contains("icon-[heroicons--")),
          "auth feature icon " + i + " renders " + mode + " configuration");
      }
    }
    for (String[] sample : new String[][] {
      {null, null, null}, {"", "", null}, {null, "/site-logo.png", "/site-logo.png"},
      {"/auth-logo.png", "/site-logo.png", "/auth-logo.png"}
    }) {
      var result = Jsoup.parse(render(document.selectFirst(".features-logo").outerHtml(),
        map("authLogo", sample[0], "authSiteTitle", null, "site", map("title", "Fixture", "logo", sample[1]))));
      Element image = result.selectFirst("img");
      check(sample[2] == null ? image == null : image != null && image.attr("src").equals(sample[2]),
        "auth feature logo uses a nonempty custom or site image: " + java.util.Arrays.toString(sample));
    }
  }

  private static void aboutGithubColorScope(Path root) throws Exception {
    var document = Jsoup.parse(Files.readString(root.resolve("templates/modules/about/content.html")),
      "", Parser.xmlParser());
    String fragment = document.selectFirst(".sf-projects-grid").outerHtml();
    for (boolean calendar : new boolean[] {true, false}) {
      for (boolean stats : new boolean[] {true, false}) {
        var result = Jsoup.parse(render(fragment, map("githubUsername", "fixture", "showGithubCalendar", calendar,
          "showGithubStats", stats, "showArticleHeatmap", false)));
        check(result.select("#github-stats-img").size() == (stats ? 1 : 0), "about GitHub stats setting=" + stats);
        check(result.select("#about-color-probe").size() == (calendar || stats ? 1 : 0),
          "about theme colors available with calendar=" + calendar + " stats=" + stats);
      }
    }
  }

  private static void categorySidebarWidth(Path root) throws Exception {
    var document = Jsoup.parse(Files.readString(root.resolve("templates/modules/categories/content.html")),
      "", Parser.xmlParser());
    var section = document.getElementsByAttributeValue("th:fragment", "category-collection").first()
      .selectFirst("section").clone().empty();
    for (boolean sidebar : new boolean[] {true, false}) {
      var result = Jsoup.parse(render(section.outerHtml(), map("showSidebar", sidebar))).selectFirst("section");
      check(result.hasClass("max-w-6xl") == !sidebar && result.hasClass("mx-auto") == !sidebar,
        "category collection width follows sidebar setting=" + sidebar);
    }
  }

  private static Map<String, Object> categoryNode(String name, List<Map<String, Object>> children) {
    return map("metadata", map("name", name), "spec", map("displayName", name),
      "status", map("permalink", "/categories/" + name), "postCount", 2, "children", children);
  }

  private static void footerDockSpacing(Path root) throws Exception {
    var footer = parse(root, "modules/footer.html").selectFirst("footer");
    check(footer.hasAttr("data-sky-footer") && footer.attr("th:with").isEmpty()
      && !footer.classNames().contains("pb-16"), "footer spacing follows rendered dock instead of global config");
    var backdrop = footer.selectFirst(".sky-footer-backdrop");
    check(footer.hasClass("overflow-hidden") && backdrop != null && backdrop.hasClass("bg-base-100/80")
      && backdrop.hasClass("backdrop-blur-xl") && backdrop.attr("aria-hidden").equals("true"),
      "footer keeps its tint and blur in the decorative layer");
    var styles = Files.readString(root.resolve("src/common/css/floating-dock.css"));
    var shared = parse(root, "modules/floating-dock.html");
    var shell = shared.selectFirst(".sky-dock");
    var probe = new Element("div").attr("th:attr", shell.attr("th:attr"));
    for (String style : List.of("bottom", "side")) {
      var result = Jsoup.parse(render(probe.outerHtml(), map("side", style.equals("side"), "items", List.of())));
      check(result.select("[data-sky-dock='" + style + "']").size() == 1, "shared shell marks " + style + " once");
      check(styles.contains("#swup-page-extras [data-sky-dock=\"" + style + "\"]"), style + " spacing follows updated scene");
    }
    for (String fragment : List.of("post/floating-dock.html", "doc/floating-dock.html")) {
      var dock = parse(root, "modules/" + fragment);
      check(dock.select(".sky-dock").isEmpty() && dock.outerHtml().contains("modules/floating-dock :: dockFor"),
        fragment + " consumes the shared shell");
    }
  }

  private static void postListRules(Path root) throws Exception {
    var resolver = parse(root, "modules/component-settings.html")
      .getElementsByAttributeValue("th:fragment", "postList(host, content)").first();
    var fragment = parse(root, "modules/categories/post-list.html").getAllElements().stream()
      .filter(el -> el.attr("th:fragment").startsWith("styledList(")).findFirst().orElseThrow();
    var card = parse(root, "modules/categories/list-modern.html").getAllElements().stream()
      .filter(el -> el.attr("th:with").contains("coverUrl=")).findFirst().orElseThrow();
    var probe = new Element("div").attr("th:with", resolver.attr("th:with"));
    probe.appendElement("p").attr("id", "navigation").attr("th:text", "${listNavigationStyle}");
    var listing = probe.appendElement("div").attr("th:with", fragment.attr("th:with"));
    listing.appendElement("p").attr("id", "style").attr("th:text", "${style}");
    listing.appendElement("p").attr("id", "cover").attr("th:with", card.attr("th:with"))
      .attr("th:text", "${coverUrl}");
    var defaults = map("list_style", "modern", "navigation_style", "glass", "cover_mode", "missing_only", "cover_image", "/global.jpg");
    var legacy = map("list_style", "magazine", "cover_fallback_enable", true, "cover_fallback_mode", "always",
      "cover_fallback_url", "/old.jpg");
    var groups = List.of(
      map("hosts", List.of("index", "category"), "list_style_mode", "custom", "list_style", "media_text",
        "navigation_style", "inherit", "cover_mode", "inherit"),
      map("hosts", List.of("index", "category"), "list_style_mode", "custom", "list_style", "magazine",
        "navigation_style", "chips", "cover_mode", "always", "cover_image", "/group.jpg"),
      map("hosts", List.of("index", "category"), "navigation_style", "pills"));
    var override = map("host", "index", "list_style_mode", "custom", "list_style", "minimal",
      "navigation_style", "underline", "cover_mode", "off");
    var inheritImage = map("host", "index", "list_style_mode", "inherit", "navigation_style", "unknown",
      "cover_mode", "missing_only", "cover_image", "");
    var active = map("defaults", defaults, "suites", groups, "overrides", List.of(override), "index", legacy);
    var cleared = map("defaults", defaults, "suites", List.of(), "overrides", List.of(), "index", legacy);
    var noImage = map("defaults", defaults, "suites", groups, "overrides", List.of(inheritImage));
    var oldOnly = map("index", legacy, "category", map("list_style", "minimal",
      "cover_fallback", map("enable", true, "mode", "always", "default_image", "/old-nested.jpg")));
    var cases = List.of(
      map("config", active, "host", "index", "navigation", "underline", "style", "minimal", "cover", "/original.jpg"),
      map("config", active, "host", "category", "navigation", "chips", "style", "media_text", "cover", "/group.jpg?id=fixture"),
      map("config", active, "host", "category", "forcedStyle", "magazine", "navigation", "chips",
        "style", "magazine", "cover", "/group.jpg?id=fixture"),
      map("config", active, "host", "tag", "navigation", "glass", "style", "modern", "cover", "/original.jpg"),
      map("config", noImage, "host", "index", "original", "", "navigation", "chips", "style", "media_text", "cover", "/group.jpg?id=fixture"),
      map("config", cleared, "host", "index", "original", "", "navigation", "glass", "style", "modern", "cover", "/global.jpg?id=fixture"),
      map("config", oldOnly, "host", "index", "navigation", "chips", "style", "modern", "cover", "/old.jpg?id=fixture"),
      map("config", oldOnly, "host", "category", "navigation", "chips", "style", "modern", "cover", "/old-nested.jpg?id=fixture"),
      map("config", map("defaults", map("navigation_style", "inherit")), "host", "tag", "navigation", "chips",
        "style", "modern", "cover", "/original.jpg")
    );
    for (var sample : cases) {
      var theme = map("config", MAPPER.valueToTree(map("components", map("post_lists", sample.get("config")))));
      var post = map("metadata", map("name", "fixture"), "spec", map("cover", sample.getOrDefault("original", "/original.jpg")));
      var result = Jsoup.parse(render(probe.outerHtml(), map("theme", theme, "post", post,
        "host", sample.get("host"), "forcedStyle", sample.get("forcedStyle"))));
      check(result.select("#navigation").text().equals(sample.get("navigation")),
        "list navigation priority " + sample.get("host"));
      check(result.select("#style").text().equals(sample.get("style")), "list style priority " + sample.get("host"));
      check(result.select("#cover").text().equals(sample.get("cover")), "list cover priority " + sample.get("host"));
    }
  }

  public static class DisabledPluginFinder {
    public boolean available(String name) { return false; }
    public boolean available(String name, String version) { return false; }
  }

  private static void sidebarVisibility(Path root) throws Exception {
    var resolver = parse(root, "modules/component-settings.html")
      .getElementsByAttributeValue("th:fragment", "sidebar(host, content)").first();
    var aside = parse(root, "modules/index/content.html").selectFirst("aside").clone().empty();
    var toc = parse(root, "modules/post/floating-dock.html").selectFirst("button[data-drawer-open=post-toc-drawer]").clone();
    var probe = new Element("div").attr("th:with", resolver.attr("th:with"));
    probe.appendChild(aside).appendChild(toc);
    for (var sample : List.of(
      map("host", "article", "widgets", List.of(), "sidebar", false, "toc", false),
      map("host", "article", "widgets", List.of("author_card"), "sidebar", true, "toc", false),
      map("host", "article", "widgets", List.of(map("widget", "toc")), "sidebar", true, "toc", true),
      map("host", "index", "widgets", List.of("toc", "steam_card", "online_stats"), "sidebar", false, "toc", false)
    )) {
      var rule = map("host", sample.get("host"), "display", "inherit", "override_widgets", true, "widgets", sample.get("widgets"));
      var config = MAPPER.valueToTree(map("components", map("sidebar_overrides", List.of(rule)),
        "pages", map("article", map("dock_settings", map("enable_toc_drawer", true)))));
      var rendered = Jsoup.parse(render(probe.outerHtml(), map("theme", map("config", config),
        "host", sample.get("host"), "pluginFinder", new DisabledPluginFinder())));
      check((rendered.selectFirst("aside") != null) == (boolean) sample.get("sidebar"),
        "sidebar reserved only for available widgets " + sample.get("widgets"));
      check(rendered.selectFirst("button[data-drawer-open]").hasClass("lg:hidden!") == (boolean) sample.get("toc"),
        "desktop TOC button follows the actual sidebar TOC " + sample.get("widgets"));
    }

    var widgetList = new Element("ol").attr("th:with", resolver.attr("th:with"));
    widgetList.appendElement("li").attr("th:each", "widget : ${sidebarWidgets}").attr("th:text", "${widget}");
    var legacyWidgets = List.of("author_card", "blog_stats", "categories", "tags", "popular_posts");
    var customOrder = List.of("recent_posts", "author_card");
    for (var sample : List.of(
      map("case", "missing list", "settings", map(), "expected", legacyWidgets),
      map("case", "explicitly empty list", "settings", map("widgets", List.of()), "expected", List.of()),
      map("case", "saved order", "settings", map("widgets", customOrder), "expected", customOrder)
    )) {
      var config = MAPPER.valueToTree(map("components", map("sidebar_settings", sample.get("settings"))));
      var rendered = Jsoup.parse(render(widgetList.outerHtml(), map("theme", map("config", config),
        "host", "index", "pluginFinder", new DisabledPluginFinder())));
      check(rendered.select("li").eachText().equals(sample.get("expected")), "global sidebar " + sample.get("case"));
    }
  }

  private static void emptyHomeColumns(Path root) throws Exception {
    var tabs = parse(root, "modules/widgets/tabs_group.html")
      .getElementsByAttributeValue("th:fragment", "tabs_group(context)").first().clone().removeAttr("th:fragment");
    var document = Jsoup.parse(render(tabs.outerHtml(), map("showPostsTab", false, "showMomentsTab", false)));
    check(document.select("[role=tablist], [role=tabpanel], .mb-8").isEmpty(), "disabled homepage columns leave no empty toolbar");
  }

  private static void categorySwitch(Path root) throws Exception {
    var fragmentEngine = engine();
    var resolver = new FileTemplateResolver();
    resolver.setPrefix(root.resolve("templates").toString() + "/");
    resolver.setSuffix(".html");
    fragmentEngine.setTemplateResolver(resolver);
    var children = new ArrayList<Map<String, Object>>();
    for (int i = 0; i < 20; i++) children.add(categoryNode("child-" + i, List.of()));
    var categories = List.of(categoryNode("parent", children));
    for (String style : List.of("pills", "chips", "underline", "glass")) {
      for (boolean selected : new boolean[] {false, true}) {
        var context = new Context();
        context.setVariables(map("categories", categories, "currentCategory", selected ? children.get(19) : null,
          "site", map("routes", map("categoriesUri", "/topics"))));
        context.setVariable(ThymeleafEvaluationContext.THYMELEAF_EVALUATION_CONTEXT_CONTEXT_VARIABLE_NAME,
          new ThymeleafEvaluationContext(new StaticApplicationContext(), null));
        var result = Jsoup.parse(fragmentEngine.process("modules/categories/category-switch", Set.of(style), context));
        check(result.select("a[data-category-item]").size() == 21, style + " retains all descendants");
        check(result.select("a[href='/topics']").size() == 1, style + " retains configured collection route");
        check(result.select("button[type='button']").size() == 1, style + " has a native expansion button");
        check(result.select("a[aria-current='page']").size() == (selected ? 1 : 0), style + " identifies current descendant");
        check(!selected || result.selectFirst("a[aria-current='page']").attr("href").endsWith("/child-19"),
          style + " selects the last child");
      }
    }
  }

  public record ShopEnum(String name) {}

  public static class ShopProductFinder {
    public Map<?, ?> lastQuery;
    private final List<Map<String, Object>> items;

    public ShopProductFinder(List<Map<String, Object>> items) {
      this.items = items;
    }

    public Map<String, Object> list(Map<?, ?> query) {
      lastQuery = query;
      int size = query.get("size") instanceof Number n ? n.intValue() : items.size();
      return map("items", items.subList(0, Math.min(size, items.size())));
    }
  }

  private static SpringTemplateEngine shopFragmentEngine(Path root) {
    var fragmentEngine = engine();
    var files = new FileTemplateResolver();
    files.setPrefix(root.resolve("templates").toString() + "/");
    files.setSuffix(".html");
    files.setResolvablePatterns(Set.of("shop/*", "modules/*", "layout"));
    files.setOrder(1);
    var inline = new StringTemplateResolver();
    inline.setOrder(2);
    fragmentEngine.addTemplateResolver(files);
    fragmentEngine.addTemplateResolver(inline);
    fragmentEngine.addDialect(new SecurityProbeDialect());
    return fragmentEngine;
  }

  private static final class SecurityProbeDialect extends AbstractDialect implements IExpressionObjectDialect {
    SecurityProbeDialect() { super("security-probe"); }

    @Override
    public IExpressionObjectFactory getExpressionObjectFactory() {
      return new IExpressionObjectFactory() {
        @Override
        public Set<String> getAllExpressionObjectNames() { return Set.of("authentication"); }

        @Override
        public Object buildObject(IExpressionContext context, String expressionObjectName) {
          return "authentication".equals(expressionObjectName) ? context.getVariable("authentication") : null;
        }

        @Override
        public boolean isCacheable(String expressionObjectName) { return false; }
      };
    }
  }

  private static Context jsonContext(Map<String, Object> vars) {
    var context = new Context();
    context.setVariables(vars);
    var evaluation = new ThymeleafEvaluationContext(new StaticApplicationContext(), null);
    evaluation.addPropertyAccessor(new JsonPropertyAccessor());
    context.setVariable(ThymeleafEvaluationContext.THYMELEAF_EVALUATION_CONTEXT_CONTEXT_VARIABLE_NAME, evaluation);
    return context;
  }

  private static void shopFilterLayouts(Path root) throws Exception {
    var entry = Jsoup.parse(Files.readString(root.resolve("templates/shop/products.html")), "", Parser.xmlParser());
    var scope = entry.getElementsByAttributeValueStarting("th:with", "filterLayout=").first();
    var probe = new Element("th:block").attr("th:with", scope.attr("th:with"));
    probe.appendChildren(entry.getElementsByAttributeValue("th:fragment", "head").first()
      .children().stream().filter(el -> !el.attr("th:replace").contains("shop/modules/")).map(Element::clone).toList());
    probe.appendChild(entry.getElementsByAttributeValue("th:fragment", "content").first().clone().removeAttr("th:fragment"));

    var fragmentEngine = shopFragmentEngine(root);

    var category = map("id", "themes", "name", "主题", "children",
      List.of(map("id", "blog", "name", "博客主题")));
    var product = map("title", "商品样例", "description", "示例商品描述", "productType", "VIRTUAL",
      "permalink", "/shop/products/sample", "coverImageUrl", null, "minPrice", 0, "maxPrice", 0, "minOriginalPrice", null);
    var query = map("categoryId", List.of("blog"), "keyword", List.of("示例"), "sort", List.of("minPrice,asc"),
      "minPrice", List.of("0"), "maxPrice", List.of("0"));
    var site = map("title", "测试站点", "subtitle", "站点副标题", "logo", "/logo.png", "url", "https://example.test", "seo", null);
    for (String saved : new String[] {null, "sidebar", "toolbar", "unsupported"}) {
      var display = saved == null ? map() : map("catalog_filter_layout", saved);
      var config = map("general", null, "components", null, "plugins", map("shop",
        map("basic_info", null, "display_settings", display, "home_showcase", null)));
      String expected = "toolbar".equals(saved) ? "toolbar" : "sidebar";
      for (boolean json : new boolean[] {false, true}) {
        var context = jsonContext(map("theme", map("config", json ? MAPPER.valueToTree(config) : config, "spec", map("version", "fixture")),
          "site", site, "pluginFinder", new DisabledPluginFinder(),
          "productPage", map("items", List.of(product), "total", 1, "totalPages", 1, "page", 1),
          "categoryTree", List.of(category), "param", query));
        var result = Jsoup.parse(fragmentEngine.process(probe.outerHtml(), context));
        String label = "shop filter " + saved + " JSON=" + json;
        check(result.select("[data-shop-filter-layout=" + expected + "]").size() == 1, label + " emits the resolved layout");
        check(result.select("link[rel=stylesheet]").eachAttr("href").equals(List.of("/assets/css/shop-filter-" + expected + ".css?v=fixture")),
          label + " loads only the selected layout style");
        check(result.select("[data-shop-desktop-filters]").size() == (expected.equals("sidebar") ? 1 : 0), label + " sidebar selection");
        check(result.select("[data-shop-top-categories], [data-shop-price-disclosure]").size() == (expected.equals("toolbar") ? 2 : 0),
          label + " toolbar selection");
        check(result.select("form[data-shop-desktop-price]").size() == 1 && result.select("form form").isEmpty(),
          label + " keeps one independent desktop price form");
        var price = result.selectFirst("[data-shop-desktop-price]");
        check(price != null && price.select("input[name=minPrice], input[name=maxPrice]").eachAttr("value").equals(List.of("0", "0")),
          label + " retains free price boundaries");
        check(result.select("[data-shop-subbar]:not([hidden]) a[aria-current=page]").eachText().equals(List.of("博客主题")),
          label + " shows the active category branch");
        check(result.select("#shop-filter-drawer [data-shop-cat-link][aria-current=page]").size() == 1
          && result.select("[data-shop-results] a[href='/shop/products/sample']").size() == 1,
          label + " shares the mobile filters and catalogue results");
        check("精选商店 - 测试站点".equals(result.title()), label + " default SEO title");
        var descMeta = result.selectFirst("meta[name=description]");
        check(descMeta != null && "数字主题、插件工具、精选出版物与工作室好物".equals(descMeta.attr("content")), label + " default SEO desc");
      }
    }

    // 自定义标题/副标题（含显式清空）与 postList('shop') 导航样式规则覆盖
    for (var basicCase : List.of(
      map("title", " 工作室小店 ", "subtitle", " 自研工具集合 ", "expectedTitle", "工作室小店", "expectedSub", "自研工具集合", "expectedDesc", "自研工具集合", "navStyle", "underline"),
      map("title", "", "subtitle", "", "expectedTitle", "精选商店", "expectedSub", "", "expectedDesc", "站点副标题", "navStyle", "glass")
    )) {
      var navStyle = (String) basicCase.get("navStyle");
      var postLists = "underline".equals(navStyle)
        ? map("defaults", map("navigation_style", "chips"), "suites", List.of(), "overrides", List.of(map("host", "shop", "navigation_style", "underline")))
        : map("defaults", map("navigation_style", "chips"), "suites", List.of(map("hosts", List.of("index", "shop"), "navigation_style", "glass")), "overrides", List.of());
      var config = map("general", null, "components", map("post_lists", postLists), "plugins", map("shop",
        map("basic_info", map("page_title", basicCase.get("title"), "page_subtitle", basicCase.get("subtitle"), "show_catalog_count", false),
          "display_settings", map("catalog_filter_layout", "toolbar"), "home_showcase", null)));
      for (boolean json : new boolean[] {false, true}) {
        var context = jsonContext(map("theme", map("config", json ? MAPPER.valueToTree(config) : config, "spec", map("version", "fixture")),
          "site", site, "pluginFinder", new DisabledPluginFinder(),
          "productPage", map("items", List.of(product), "total", 1, "totalPages", 1, "page", 2),
          "categoryTree", List.of(category),
          "param", map("categoryId", null, "keyword", null, "sort", null, "minPrice", null, "maxPrice", null)));
        var result = Jsoup.parse(fragmentEngine.process(probe.outerHtml(), context));
        String label = "shop seo/nav " + navStyle + " JSON=" + json;
        var expectedTitle = (String) basicCase.get("expectedTitle");
        var expectedSub = (String) basicCase.get("expectedSub");
        check((expectedTitle + " - 测试站点").equals(result.title()), label + " applies configured SEO title");
        var descMeta = result.selectFirst("meta[name=description]");
        check(descMeta != null && basicCase.get("expectedDesc").equals(descMeta.attr("content")), label + " applies configured SEO desc");
        check(expectedTitle.equals(result.selectFirst(".sky-shop-hero__title").text()), label + " applies H1 title");
        var subEl = result.selectFirst(".sky-shop-hero__subtitle");
        check(expectedSub.isEmpty() ? subEl == null : (subEl != null && expectedSub.equals(subEl.text())), label + " handles subtitle empty vs set");
        check(result.selectFirst("[data-shop-hero-count]") == null, label + " hides catalog count when false");
        check(navStyle.equals(result.selectFirst("[data-shop-catalog]").attr("data-nav-style")), label + " resolves postList shop rule");
      }
    }

    for (var sample : List.of(
      map("settings", null, "expected", ""),
      map("settings", map("mode", "placeholder", "image", "/upload/saved.webp"), "expected", ""),
      map("settings", map("mode", "image", "image", "  /upload/fallback.webp  "), "expected", "/upload/fallback.webp"),
      map("settings", map("mode", "image", "image", "https://images.example.test/cover.webp?fit=square&v=1"),
        "expected", "https://images.example.test/cover.webp?fit=square&v=1"),
      map("settings", map("mode", "image", "image", "https://images.example.test/a b's.png"),
        "expected", "https://images.example.test/a%20b%27s.png"),
      map("settings", map("mode", "image", "image", ""), "expected", ""),
      map("settings", map("mode", "image", "image", "javascript:alert(1)"), "expected", ""),
      map("settings", map("mode", "image", "image", "//images.example.test/cover.webp"), "expected", "")
    )) {
      var config = map("plugins", map("shop", map("cover_fallback", sample.get("settings"))));
      for (boolean json : new boolean[] {false, true}) {
        var context = jsonContext(map("theme", map("config", json ? MAPPER.valueToTree(config) : config)));
        var result = Jsoup.parse(fragmentEngine.process("shop/modules/cover", Set.of("placeholder"), context));
        var fallback = result.selectFirst(".sky-shop-cover-placeholder");
        var expected = (String) sample.get("expected");
        check(fallback != null && fallback.hasClass("sky-shop-cover-placeholder--custom") == !expected.isEmpty()
          && fallback.attr("style").equals(expected.isEmpty() ? "" : "--sky-shop-cover-fallback: url('" + expected + "')"),
          "shop cover fallback " + sample.get("settings") + " JSON=" + json);
      }
    }
  }

  private static void shopProductAndShowcase(Path root) throws Exception {
    var fragmentEngine = shopFragmentEngine(root);
    var entry = Jsoup.parse(Files.readString(root.resolve("templates/shop/product.html")), "", Parser.xmlParser());
    var scope = entry.getElementsByAttributeValueStarting("th:with", "enableShare=").first();
    var probe = new Element("th:block").attr("th:with", scope.attr("th:with"));
    probe.appendChildren(entry.getElementsByAttributeValue("th:fragment", "head").first()
      .children().stream().filter(el -> !el.attr("th:replace").contains("shop/modules/")).map(Element::clone).toList());
    probe.appendChild(entry.getElementsByAttributeValue("th:fragment", "content").first().clone().removeAttr("th:fragment"));
    probe.appendChild(entry.getElementsByAttributeValue("th:fragment", "shopExtras").first().clone().removeAttr("th:fragment"));

    var site = map("title", "测试站点", "subtitle", "副标题", "logo", "/logo.png", "url", "https://example.test", "seo", null);
    var csrf = map("token", "csrf-fixture");
    var relatedItems = List.of(
      map("id", "p1", "title", "当前商品", "description", "", "productType", "PHYSICAL", "permalink", "/shop/products/p1",
        "coverImageUrl", null, "minPrice", 99, "maxPrice", 99, "minOriginalPrice", null),
      map("id", "p2", "title", "推荐甲", "description", "说明", "productType", "VIRTUAL", "permalink", "/shop/products/p2",
        "coverImageUrl", "/img/p2.webp", "minPrice", 29, "maxPrice", 29, "minOriginalPrice", null),
      map("id", "p3", "title", "推荐乙", "description", "", "productType", "SUBSCRIPTION", "permalink", "/shop/products/p3",
        "coverImageUrl", null, "minPrice", 9, "maxPrice", 99, "minOriginalPrice", null)
    );
    var richProduct = map(
      "id", "p1", "title", "多图实物", "description", "精装笔记本", "productType", "PHYSICAL",
      "permalink", "/shop/products/p1", "categoryId", "cat-1",
      "coverImageUrl", "   ",
      "images", List.of(" /img/a.webp ", "/img/b.webp", "/img/c.webp"),
      "content", "<p>带图介绍</p><img src=\"/img/detail.webp\" alt=\"细节\" />",
      "specDefinition", List.of(map("name", "颜色", "values", List.of(map("value", "墨黑"), map("value", "米白"))))
    );
    var compactProduct = map(
      "id", "p4", "title", "短说明无图", "description", "", "productType", "UNKNOWN_FUTURE",
      "permalink", "/shop/products/p4", "categoryId", null,
      "coverImageUrl", "", "images", null,
      "content", "<p>这是一段简短的商品说明。</p>",
      "specDefinition", List.of()
    );

    for (Boolean shareSetting : new Boolean[] {null, true, false}) {
      var display = map("enable_related_products", true, "related_count", 2, "enable_3d_ring_gallery", true);
      if (shareSetting != null) display.put("enable_share", shareSetting);
      var config = map(
        "general", null,
        "components", map("nav", map("right_settings", map("show_shop_cart", false)),
          "floating_dock", null, "share_overrides", null, "share_suites", null, "share_settings", null),
        "plugins", map("shop", map("display_settings", display, "cover_fallback", null))
      );
      boolean expectedShare = !Boolean.FALSE.equals(shareSetting);
      for (boolean json : new boolean[] {false, true}) {
        var finder = new ShopProductFinder(relatedItems);
        var vars = map(
          "theme", map("config", json ? MAPPER.valueToTree(config) : config, "spec", map("version", "fixture")),
          "site", site, "pluginFinder", new DisabledPluginFinder(), "_csrf", csrf, "product", richProduct, "productFinder", finder, "side", false
        );
        var result = Jsoup.parse(fragmentEngine.process(probe.outerHtml(), jsonContext(vars)));
        String label = "shop product share=" + shareSetting + " JSON=" + json;
        check((result.selectFirst("[data-shop-share]") != null) == expectedShare, label + " header share button");
        check((result.selectFirst("[x-data=shareModal]") != null) == expectedShare, label + " share modal mount");
        var ogImg = result.selectFirst("meta[property=og:image]");
        check(ogImg != null && ogImg.attr("content").endsWith("/img/a.webp"), label + " empty cover falls back to first image");
        check(result.select("[data-shop-tab]").size() == 2, label + " renders desc and specs tabs");
        check(result.select(".sky-shop-shelf .sky-shop-card").size() == 2, label + " renders 2 related products excluding self");
        check(result.selectFirst("shop-buy-box[id=p1][csrftoken=csrf-fixture]") != null, label + " keeps official buy box");

        var dockResult = Jsoup.parse(fragmentEngine.process("shop/modules/dock", Set.of("productActions"), jsonContext(vars)));
        check((dockResult.selectFirst("button[aria-label=分享商品]") != null) == expectedShare, label + " dock share button");

        var compactVars = map(
          "theme", map("config", json ? MAPPER.valueToTree(config) : config, "spec", map("version", "fixture")),
          "site", site, "pluginFinder", new DisabledPluginFinder(), "_csrf", csrf, "product", compactProduct
        );
        var compactResult = Jsoup.parse(fragmentEngine.process(probe.outerHtml(), jsonContext(compactVars)));
        var compactOg = compactResult.selectFirst("meta[property=og:image]");
        check(compactOg != null && compactOg.attr("content").endsWith("/logo.png"), label + " no media falls back to site logo");
        check("商品".equals(compactResult.selectFirst(".sky-shop-detail__meta span:last-child").text()), label + " unknown type label fallback");
        check(compactResult.selectFirst("[data-shop-tabs]") == null && compactResult.select(".sky-rich-content").size() == 1,
          label + " short text without specs uses compact description");
      }
    }

    // compactContent 注释与结构化标题边界：注释中的伪标签/大于号不污染判定，h1-h6/hr 走全宽详情区
    var commentConfig = map("plugins", map("shop", map("display_settings", map("enable_related_products", false), "cover_fallback", null)));
    for (var contentCase : List.of(
      map("name", "comment-with-table", "html", "<!-- <table><tr><td>draft</td></tr></table> --><p>简短说明</p>", "expectTabs", false, "expectRich", 1),
      map("name", "comment-only-gt", "html", "<!-- a > b 仅注释 -->  &nbsp; ", "expectTabs", false, "expectRich", 0),
      map("name", "short-heading", "html", "<h2>亮点</h2><p>一句</p>", "expectTabs", true, "expectRich", 1)
    )) {
      var prod = map("id", "pc", "title", "样例", "description", "", "productType", "VIRTUAL",
        "permalink", "/shop/products/pc", "categoryId", null, "coverImageUrl", "", "images", null,
        "content", contentCase.get("html"), "specDefinition", List.of());
      var rendered = Jsoup.parse(fragmentEngine.process("shop/modules/product", jsonContext(map(
        "theme", map("config", commentConfig, "spec", map("version", "fixture")),
        "site", site, "pluginFinder", new DisabledPluginFinder(), "_csrf", csrf, "product", prod
      ))));
      String cLabel = "shop compactContent " + contentCase.get("name");
      check((rendered.selectFirst("[data-shop-tabs]") != null) == (boolean) contentCase.get("expectTabs"), cLabel + " tabs placement");
      check(rendered.select(".sky-rich-content").size() == (int) contentCase.get("expectRich"), cLabel + " content visibility");
    }

    // cover_fallback.image 危险协议与非法字符必须在首页精选与侧栏小卡同时拦截，合法路径正常透传为 src / data-fallback-src
    for (String badUrl : List.of("javascript:alert(1)", "data:image/svg+xml,<svg/>", "//evil.test/x.png", "https://a.test/x\"y.png")) {
      var badCfg = map("plugins", map("shop", map("cover_fallback", map("mode", "image", "image", badUrl))));
      var badHome = Jsoup.parse(fragmentEngine.process("shop/modules/recommendations", Set.of("homeSource"), jsonContext(map(
        "theme", map("config", badCfg, "spec", map("version", "fixture")), "productFinder", new ShopProductFinder(relatedItems)
      )))).selectFirst("template[data-shop-home-source]");
      var badHomeDoc = Jsoup.parse(badHome.html());
      check(badHomeDoc.select("img[src*=" + (badUrl.startsWith("//") ? "evil.test" : badUrl.substring(0, 5)) + "], img[data-fallback-src]").isEmpty(),
        "homeSource rejects unsafe cover_fallback: " + badUrl);
      var badCard = Jsoup.parse(fragmentEngine.process("modules/widgets/shop-card", Set.of("response"), jsonContext(map(
        "theme", map("config", badCfg, "spec", map("version", "fixture")), "productFinder", new ShopProductFinder(relatedItems)
      )))).selectFirst("template[data-shop-sidebar-source]");
      var badCardDoc = Jsoup.parse(badCard.html());
      check(badCardDoc.select("img[src*=" + (badUrl.startsWith("//") ? "evil.test" : badUrl.substring(0, 5)) + "], img[data-fallback-src]").isEmpty(),
        "shop-card rejects unsafe cover_fallback: " + badUrl);
      check(badCardDoc.select("[onerror]").isEmpty(), "shop-card avoids inline onerror handlers");
    }
    var okFallbackCfg = map("plugins", map("shop", map("cover_fallback", map("mode", "image", "image", "/upload/my fallback.png"))));
    var okCardDoc = Jsoup.parse(Jsoup.parse(fragmentEngine.process("modules/widgets/shop-card", Set.of("response"), jsonContext(map(
      "theme", map("config", okFallbackCfg, "spec", map("version", "fixture")), "productFinder", new ShopProductFinder(relatedItems)
    )))).selectFirst("template[data-shop-sidebar-source]").html());
    check(okCardDoc.select("img[src='/upload/my%20fallback.png']").size() == 2, "shop-card uses encoded fallback when cover missing");
    check(okCardDoc.select("img[src='/img/p2.webp'][data-fallback-src='/upload/my%20fallback.png']").size() == 1,
      "shop-card attaches one-shot data-fallback-src for existing cover");

    // 首页精选自定义标题、副标题与数量边界（新 pages.index.shop_settings 优先，兼容旧 plugins.shop.home_showcase）
    for (var homeCase : List.of(
      map("cfg", map("plugins", map("shop", map("home_showcase", null))), "title", "商店新上架", "subtitle", "Featured Shop", "size", 4),
      map("cfg", map("plugins", map("shop", map("home_showcase", map("enable", true, "title", " 近期上新 ", "count", 6)))), "title", "近期上新", "subtitle", "Featured Shop", "size", 6),
      map("cfg", map("pages", map("index", map("shop_settings", map("enable_shop", true, "shop_title", " 首页好物 ", "shop_subtitle", " Curated Goods ", "shop_count", 5))),
        "plugins", map("shop", map("home_showcase", map("enable", true, "title", "旧标题", "count", 8)))), "title", "首页好物", "subtitle", "Curated Goods", "size", 5),
      map("cfg", map("pages", map("index", map("shop_settings", map("enable_shop", true, "shop_title", "", "shop_subtitle", "  ", "shop_count", 99)))), "title", "商店新上架", "subtitle", "Featured Shop", "size", 4),
      map("cfg", map("pages", map("index", map("shop_settings", map("enable_shop", true, "shop_title", "精选", "shop_count", 1)))), "title", "精选", "subtitle", "Featured Shop", "size", 4)
    )) {
      @SuppressWarnings("unchecked")
      var config = (Map<String, Object>) homeCase.get("cfg");
      for (boolean json : new boolean[] {false, true}) {
        var finder = new ShopProductFinder(relatedItems);
        var vars = map(
          "theme", map("config", json ? MAPPER.valueToTree(config) : config, "spec", map("version", "fixture")),
          "productFinder", finder
        );
        var raw = fragmentEngine.process("shop/modules/recommendations", Set.of("homeSource"), jsonContext(vars));
        var parsed = Jsoup.parse(raw);
        var tpl = parsed.selectFirst("template[data-shop-home-source]");
        String label = "shop homeSource " + homeCase.get("title") + "/" + homeCase.get("size") + " JSON=" + json;
        var tplDoc = tpl != null ? Jsoup.parse(tpl.html()) : null;
        check(tplDoc != null && homeCase.get("title").equals(tplDoc.selectFirst("#sky-shop-home-title").text()),
          label + " resolves heading");
        check(tplDoc != null && homeCase.get("subtitle").equals(tplDoc.selectFirst("#sky-shop-home-subtitle").text()),
          label + " resolves subtitle");
        check(tplDoc != null && tplDoc.select("link[href*=shop.css]").isEmpty(),
          label + " avoids injecting shop.css on homepage");
        check(Integer.valueOf((int) homeCase.get("size")).equals(finder.lastQuery.get("size")), label + " clamps size to 2..8");
      }
    }

    // 侧边栏商店卡片响应片段（标题回退、数量限制 1..6、免费/区间/询价格式）
    for (var cardCase : List.of(
      map("cfg", null, "title", "精选好物", "size", 3),
      map("cfg", map("title", " 工作室推荐 ", "count", 5), "title", "工作室推荐", "size", 5),
      map("cfg", map("title", "", "count", 9), "title", "精选好物", "size", 3)
    )) {
      var config = map("components", map("sidebar_settings", map("shop_card_config", cardCase.get("cfg"))));
      for (boolean json : new boolean[] {false, true}) {
        var finder = new ShopProductFinder(relatedItems);
        var vars = map(
          "theme", map("config", json ? MAPPER.valueToTree(config) : config, "spec", map("version", "fixture")),
          "productFinder", finder
        );
        var tpl = Jsoup.parse(fragmentEngine.process("modules/widgets/shop-card", Set.of("response"), jsonContext(vars)))
          .selectFirst("template[data-shop-sidebar-source]");
        String label = "shop sidebar card " + cardCase.get("title") + " JSON=" + json;
        check(tpl != null && cardCase.get("title").equals(Jsoup.parse(tpl.html()).selectFirst("h3").text()),
          label + " resolves card heading");
        check(Integer.valueOf((int) cardCase.get("size")).equals(finder.lastQuery.get("size")),
          label + " clamps size to 1..6");
      }
    }

    // 入口分发：仅单值 skyShopShowcase=1 且开启精选时只返回精选 <template>，其他情况走完整目录且不调用精选查询
    var entryDoc = Jsoup.parse(Files.readString(root.resolve("templates/shop/products.html")), "", Parser.xmlParser());
    var outerBlock = entryDoc.selectFirst("th\\:block");
    var dispatchProbe = new Element("th:block").attr("th:with", outerBlock.attr("th:with"));
    for (var child : outerBlock.children()) {
      if (child.hasAttr("th:if")) {
        dispatchProbe.appendChild(child.clone());
      } else if (child.hasAttr("th:unless")) {
        var catalogBranch = new Element("th:block").attr("th:unless", child.attr("th:unless")).attr("th:with", child.attr("th:with"));
        catalogBranch.appendChild(child.getElementsByAttributeValue("th:fragment", "content").first().clone().removeAttr("th:fragment"));
        dispatchProbe.appendChild(catalogBranch);
      }
    }
    var sampleProduct = map("id", "p1", "title", "精选样例", "description", "描述", "productType", "VIRTUAL",
      "permalink", "/shop/products/p1", "coverImageUrl", null, "minPrice", 19, "maxPrice", 19, "minOriginalPrice", null);
    for (var reqCase : List.of(
      map("name", "missing", "showcase", null, "enable", true, "newEnable", null, "mode", "catalog"),
      map("name", "empty", "showcase", List.of(""), "enable", true, "newEnable", null, "mode", "catalog"),
      map("name", "blank", "showcase", List.of(" 1 "), "enable", true, "newEnable", null, "mode", "catalog"),
      map("name", "zero", "showcase", List.of("0"), "enable", true, "newEnable", null, "mode", "catalog"),
      map("name", "duplicate", "showcase", List.of("1", "1"), "enable", true, "newEnable", null, "mode", "catalog"),
      map("name", "duplicate-card", "showcase", List.of("card", "card"), "enable", true, "newEnable", null, "mode", "catalog"),
      map("name", "single-legacy-enabled", "showcase", List.of("1"), "enable", true, "newEnable", null, "mode", "home"),
      map("name", "single-new-enabled", "showcase", List.of("1"), "enable", false, "newEnable", true, "mode", "home"),
      map("name", "single-new-override-off", "showcase", List.of("1"), "enable", true, "newEnable", false, "mode", "empty"),
      map("name", "single-disabled", "showcase", List.of("1"), "enable", false, "newEnable", null, "mode", "empty"),
      map("name", "sidebar-card", "showcase", List.of("card"), "enable", false, "newEnable", false, "mode", "card")
    )) {
      var pagesCfg = reqCase.get("newEnable") == null ? map()
        : map("index", map("shop_settings", map("enable_shop", reqCase.get("newEnable"), "shop_title", "新精选", "shop_count", 2)));
      var config = map("general", null, "components", map("post_lists", null, "sidebar_settings", map("shop_card_config", map("title", "商店卡片", "count", 2))),
        "pages", pagesCfg, "plugins", map("shop",
          map("basic_info", null, "display_settings", map("catalog_filter_layout", "sidebar"),
            "home_showcase", map("enable", reqCase.get("enable"), "title", "精选好物", "count", 2))));
      var query = map("categoryId", null, "keyword", null, "sort", null, "minPrice", null, "maxPrice", null,
        "skyShopShowcase", reqCase.get("showcase"));
      for (boolean json : new boolean[] {false, true}) {
        var finder = new ShopProductFinder(List.of(sampleProduct));
        var context = jsonContext(map(
          "theme", map("config", json ? MAPPER.valueToTree(config) : config, "spec", map("version", "fixture")),
          "site", site, "pluginFinder", new DisabledPluginFinder(), "productFinder", finder,
          "productPage", map("items", List.of(sampleProduct), "total", 1, "totalPages", 1, "page", 1),
          "categoryTree", List.of(), "param", query
        ));
        var html = fragmentEngine.process(dispatchProbe.outerHtml(), context);
        var doc = Jsoup.parse(html);
        String mode = (String) reqCase.get("mode");
        String label = "shop showcase dispatch " + reqCase.get("name") + " JSON=" + json;
        if ("catalog".equals(mode)) {
          check(doc.select("[data-shop-catalog]").size() == 1, label + " renders full catalog");
          check(doc.select("template[data-shop-home-source], template[data-shop-sidebar-source]").isEmpty(),
            label + " omits hidden fragment templates");
          check(finder.lastQuery == null, label + " skips showcase productFinder query");
        } else if ("home".equals(mode)) {
          check(doc.select("[data-shop-catalog]").isEmpty() && doc.select("script").isEmpty(), label + " skips catalog and scripts");
          check(doc.select("template[data-shop-home-source]").size() == 1, label + " emits single showcase template");
          check(finder.lastQuery != null, label + " queries productFinder once");
        } else if ("card".equals(mode)) {
          check(doc.select("[data-shop-catalog]").isEmpty() && doc.select("script").isEmpty(), label + " skips catalog and scripts");
          check(doc.select("template[data-shop-sidebar-source]").size() == 1, label + " emits single sidebar card template");
          check(finder.lastQuery != null, label + " queries productFinder once");
        } else {
          check(doc.select("[data-shop-catalog]").isEmpty() && doc.select("template[data-shop-home-source]").isEmpty(),
            label + " emits empty response when showcase disabled");
          check(finder.lastQuery == null, label + " skips productFinder when showcase disabled");
        }
      }
    }
  }

  private static void shopOrderAndSuccess(Path root) throws Exception {
    var fragmentEngine = shopFragmentEngine(root);
    var csrf = map("token", "csrf-order");
    var spec = map("version", "fixture");
    var now = LocalDateTime.of(2026, 12, 7, 15, 30);

    // 1. 访客锁定态（含 sent 提示）
    var lockedHtml = fragmentEngine.process("shop/modules/order", jsonContext(map(
      "theme", map("spec", spec), "_csrf", csrf, "locked", true, "orderCode", "ORD2026120701",
      "param", map("sent", List.of("1"))
    )));
    var lockedDoc = Jsoup.parse(lockedHtml);
    check(lockedDoc.selectFirst("form[action='/shop/order/ORD2026120701/access-link'] input[name=_csrf][value=csrf-order]") != null,
      "shop order locked renders access link form with CSRF");
    check(lockedDoc.selectFirst(".shop-order-locked__sent") != null, "shop order locked shows sent status");

    // 2. 已支付已履约（会员态 canReceive + 商品小计/运费 + 未知履约类型 + 虚拟资源 + CDK + 残缺地址无多余空格）
    var paidOrder = map(
      "orderCode", "ORD2026120702",
      "paymentStatus", new ShopEnum("PAID"),
      "status", new ShopEnum("OPEN"),
      "refundStatus", new ShopEnum("NONE"),
      "fulfillmentStatus", new ShopEnum("FULFILLED"),
      "createdAt", now, "paidAt", now, "fulfilledAt", now, "updatedAt", now,
      "customerNotes", "请尽快发货",
      "items", List.of(map("itemTitle", "旗舰主题", "itemImageUrl", null, "permalink", "/shop/products/theme",
        "subscriptionMetadata", null, "unitPrice", 100.0, "quantity", 1, "subtotal", 100.0)),
      "subtotalAmount", 100.0, "shippingAmount", 12.0, "totalAmount", 112.0,
      "discountAmount", null, "couponDiscountAmount", null, "payableAmount", 112.0, "paidAmount", null,
      "shippingAddress", map("province", "浙江省", "city", "", "district", null, "streetAddress", "西湖区 1 号",
        "lastName", "林", "firstName", "青", "contactPhone", "")
    );
    var fulfillments = List.of(
      map("type", new ShopEnum("DRONE_FUTURE"), "status", new ShopEnum("COMPLETED"), "labels", List.of(), "items", List.of()),
      map("type", new ShopEnum("VIRTUAL"), "status", new ShopEnum("COMPLETED"), "labels", List.of(),
        "items", List.of(map(
          "orderItem", map("itemTitle", "旗舰主题"),
          "instructions", "请妥善保存",
          "digitalResources", List.of(
            map("resourceType", new ShopEnum("STATIC_URL"), "resourceName", "文档", "resourceUrl", "https://docs.example.test"),
            map("resourceType", new ShopEnum("ATTACHMENT"), "resourceName", "安装包", "publicId", "res-1"),
            map("resourceType", null, "resourceName", "无效", "publicId", null)
          ),
          "cdks", List.of(map("code", "KEY-1234", "secret", "SEC-5678"))
        )))
    );
    var paidDoc = Jsoup.parse(fragmentEngine.process("shop/modules/order", jsonContext(map(
      "theme", map("spec", spec), "_csrf", csrf, "locked", false, "authenticated", true,
      "canPay", false, "canCancel", false, "order", paidOrder, "fulfillments", fulfillments
    ))));
    var receiveBtn = paidDoc.selectFirst("[data-shop-receive-open]");
    check(receiveBtn != null && receiveBtn.hasAttr("hidden") && "dialog".equals(receiveBtn.attr("aria-haspopup")),
      "shop order paid+fulfilled renders hidden dialog trigger for receive");
    check(paidDoc.select(".sky-shop-order__total-line").eachText().equals(List.of("商品小计 ¥100.00", "运费 ¥12.00", "应付 ¥112.00")),
      "shop order separates subtotal 100, shipping 12, and payable 112");
    check(paidDoc.select("h2.shop-card__title").eachText().contains("履约信息"),
      "shop order unknown fulfillment type falls back cleanly");
    check(paidDoc.select("a.shop-order-fulfillment__resource").size() == 2,
      "shop order renders valid digital resources and skips null resourceType");
    check("KEY-1234 SEC-5678".equals(paidDoc.selectFirst(".shop-order-fulfillment__cdk [data-shop-copy-value]").attr("data-shop-copy-value")),
      "shop order CDK copy value combines code and secret");
    check("浙江省 西湖区 1 号".equals(paidDoc.selectFirst(".shop-order-address__line").text()),
      "shop order address omits empty segments");
    check("林青".equals(paidDoc.selectFirst(".shop-order-address__contact").text()),
      "shop order contact omits trailing full-width space when phone empty");

    // 2b. 已支付但整单未履约完成（即使单条物流已发货）：收货按钮必须隐藏
    var unfulfilledPaid = new LinkedHashMap<>(paidOrder);
    unfulfilledPaid.put("fulfillmentStatus", new ShopEnum("PARTIALLY_FULFILLED"));
    var unfulfilledDoc = Jsoup.parse(fragmentEngine.process("shop/modules/order", jsonContext(map(
      "theme", map("spec", spec), "_csrf", csrf, "locked", false, "authenticated", true,
      "canPay", false, "canCancel", false, "order", unfulfilledPaid,
      "fulfillments", List.of(map("type", new ShopEnum("SHIPPING"), "status", new ShopEnum("SHIPPED"), "labels", List.of(), "items", List.of()))
    ))));
    check(unfulfilledDoc.selectFirst("[data-shop-receive-open]") == null && unfulfilledDoc.selectFirst("[data-shop-receive-dialog]") == null,
      "shop order hides receive controls when order fulfillmentStatus is not FULFILLED");

    // 3. 费用明细矩阵：双优惠 ¥97、免邮 ¥0.00、未知运费+零元实付、旧订单无 subtotalAmount、部分与全额退款保留原实付且不臆算退款额
    for (var feeCase : List.of(
      map("name", "discounts-97",
        "order", map("orderCode", "ORD-FEE-1", "paymentStatus", new ShopEnum("PENDING"), "status", new ShopEnum("OPEN"),
          "refundStatus", new ShopEnum("NONE"), "fulfillmentStatus", null,
          "createdAt", now, "paidAt", null, "fulfilledAt", null, "updatedAt", null, "customerNotes", null, "items", List.of(),
          "subtotalAmount", 100.0, "shippingAmount", 12.0, "totalAmount", 112.0,
          "discountAmount", 5.0, "couponDiscountAmount", 10.0, "payableAmount", 97.0, "paidAmount", 0.0, "shippingAddress", null),
        "lines", List.of("商品小计 ¥100.00", "运费 ¥12.00", "活动优惠 −¥5.00", "优惠券减免 −¥10.00", "应付 ¥97.00")),
      map("name", "free-shipping",
        "order", map("orderCode", "ORD-FEE-2", "paymentStatus", new ShopEnum("PENDING"), "status", new ShopEnum("OPEN"),
          "refundStatus", new ShopEnum("NONE"), "fulfillmentStatus", null,
          "createdAt", now, "paidAt", null, "fulfilledAt", null, "updatedAt", null, "customerNotes", null, "items", List.of(),
          "subtotalAmount", 49.0, "shippingAmount", 0.0, "totalAmount", 49.0,
          "discountAmount", 0.0, "couponDiscountAmount", 0.0, "payableAmount", 49.0, "paidAmount", null, "shippingAddress", null),
        "lines", List.of("商品小计 ¥49.00", "运费 ¥0.00", "应付 ¥49.00")),
      map("name", "unknown-shipping-paid-zero",
        "order", map("orderCode", "ORD-FEE-3", "paymentStatus", new ShopEnum("PAID"), "status", new ShopEnum("OPEN"),
          "refundStatus", new ShopEnum("NONE"), "fulfillmentStatus", null,
          "createdAt", now, "paidAt", now, "fulfilledAt", null, "updatedAt", null, "customerNotes", null, "items", List.of(),
          "subtotalAmount", 0.0, "shippingAmount", null, "totalAmount", 0.0,
          "discountAmount", null, "couponDiscountAmount", null, "payableAmount", 0.0, "paidAmount", 0.0, "shippingAddress", null),
        "lines", List.of("商品小计 ¥0.00", "应付 ¥0.00", "实付 ¥0.00")),
      map("name", "legacy-total-only",
        "order", map("orderCode", "ORD-FEE-4", "paymentStatus", new ShopEnum("PENDING"), "status", null,
          "refundStatus", null, "fulfillmentStatus", null,
          "createdAt", null, "paidAt", null, "fulfilledAt", null, "updatedAt", null, "customerNotes", null, "items", List.of(),
          "subtotalAmount", null, "shippingAmount", null, "totalAmount", 88.0,
          "discountAmount", null, "couponDiscountAmount", null, "payableAmount", 88.0, "paidAmount", null, "shippingAddress", null),
        "lines", List.of("订单总额 ¥88.00", "应付 ¥88.00")),
      map("name", "partial-refund",
        "order", map("orderCode", "ORD-FEE-5", "paymentStatus", new ShopEnum("PAID"), "status", null,
          "refundStatus", new ShopEnum("PARTIAL"), "fulfillmentStatus", null,
          "createdAt", null, "paidAt", now, "fulfilledAt", null, "updatedAt", null, "customerNotes", null, "items", List.of(),
          "subtotalAmount", 100.0, "shippingAmount", 12.0, "totalAmount", 112.0,
          "discountAmount", null, "couponDiscountAmount", null, "payableAmount", 112.0, "paidAmount", 112.0, "shippingAddress", null),
        "lines", List.of("商品小计 ¥100.00", "运费 ¥12.00", "应付 ¥112.00", "实付 ¥112.00", "退款状态 部分退款")),
      map("name", "full-refund",
        "order", map("orderCode", "ORD-FEE-6", "paymentStatus", new ShopEnum("REFUNDED"), "status", new ShopEnum("ARCHIVED"),
          "refundStatus", new ShopEnum("FULL"), "fulfillmentStatus", new ShopEnum("FULFILLED"),
          "createdAt", now, "paidAt", now, "fulfilledAt", now, "updatedAt", now, "customerNotes", null, "items", List.of(),
          "subtotalAmount", 100.0, "shippingAmount", 0.0, "totalAmount", 100.0,
          "discountAmount", null, "couponDiscountAmount", null, "payableAmount", 100.0, "paidAmount", 100.0, "shippingAddress", null),
        "lines", List.of("商品小计 ¥100.00", "运费 ¥0.00", "应付 ¥100.00", "实付 ¥100.00", "退款状态 全额退款"))
    )) {
      var doc = Jsoup.parse(fragmentEngine.process("shop/modules/order", jsonContext(map(
        "theme", map("spec", spec), "_csrf", csrf, "locked", false, "authenticated", false,
        "canPay", false, "canCancel", true, "order", feeCase.get("order"), "fulfillments", List.of()
      ))));
      check(doc.select(".sky-shop-order__total-line").eachText().equals(feeCase.get("lines")),
        "shop order fee breakdown " + feeCase.get("name") + " -> " + doc.select(".sky-shop-order__total-line").eachText());
    }

    // 4. checkout-success 覆盖显式 authenticated 与路由未传 authenticated（回退 #authentication / 空上下文）
    var successEntry = Jsoup.parse(Files.readString(root.resolve("templates/shop/checkout-success.html")), "", Parser.xmlParser());
    var successContent = successEntry.getElementsByAttributeValue("th:fragment", "content").first().clone().removeAttr("th:fragment").outerHtml();
    for (var authCase : List.of(
      map("name", "explicit-true", "vars", map("authenticated", true), "expectOrders", true),
      map("name", "explicit-false", "vars", map("authenticated", false, "authentication", map("name", "member1")), "expectOrders", false),
      map("name", "omitted-signed-in", "vars", map("authentication", map("name", "member1")), "expectOrders", true),
      map("name", "omitted-anonymous", "vars", map("authentication", map("name", "anonymousUser")), "expectOrders", false),
      map("name", "omitted-no-security", "vars", map(), "expectOrders", false)
    )) {
      @SuppressWarnings("unchecked")
      var caseVars = (Map<String, Object>) authCase.get("vars");
      var doc = Jsoup.parse(fragmentEngine.process(successContent, jsonContext(caseVars)));
      boolean expectOrders = (boolean) authCase.get("expectOrders");
      check((doc.selectFirst("a[href='/uc/shop/orders']") != null) == expectOrders
        && doc.selectFirst("a[href='/shop/products']") != null,
        "checkout-success " + authCase.get("name"));
    }
  }

  public static class AuthorPageFinder {
    Map<?, ?> params;

    public Map<String, Object> list(Map<?, ?> query) {
      params = query;
      return page((int) query.get("page"), (int) query.get("size"));
    }

    static Map<String, Object> page(int page, int size) {
      long total = 21;
      long totalPages = (total + size - 1) / size;
      var items = java.util.Collections.nCopies((int) Math.max(0, Math.min(size, total - (page - 1L) * size)), "post");
      return map("items", items, "size", size, "page", page, "totalPages", totalPages, "hasNext", page < totalPages,
        "nextUrl", "/authors/owner/page/" + (page + 1), "prevUrl", "/authors/owner");
    }
  }

  private static void authorPagination(Path root) throws Exception {
    var source = parse(root, "modules/author/content.html");
    var content = source.getElementsByAttributeValue("th:fragment", "author-content").first();
    var pagination = source.getAllElements().stream().filter(el -> el.attr("th:with").contains("previousUrl="))
      .findFirst().orElseThrow();
    var probe = new Element("div").attr("th:with", content.attr("th:with"));
    probe.appendElement("p").attr("th:text", "${#lists.size(authorPosts.items)}");
    probe.appendChild(pagination.clone());
    probe.appendChild(source.selectFirst("[data-author-page-recovery]").parent().clone());
    var author = map("metadata", map("name", "owner"), "status", map("permalink", "/authors/owner"));
    for (int size : List.of(5, 10, 50, 99)) {
      var finder = new AuthorPageFinder();
      var theme = map("config", MAPPER.valueToTree(map("pages", map("author", map("content_settings", map("page_size", size))))));
      int page = size == 50 ? 1 : 2;
      var rendered = Jsoup.parse(render(probe.outerHtml(), map("theme", theme, "author", author,
        "posts", AuthorPageFinder.page(page, 10), "postFinder", finder)));
      boolean usesFinder = size == 5 || size == 50;
      check(usesFinder ? map("page", page, "size", size, "owner", "owner").equals(finder.params) : finder.params == null,
        "author pagination query for size " + size);
      check(rendered.select("p").text().equals(size == 5 ? "5" : size == 50 ? "21" : "10"),
        "author renders configured page size " + size);
      check(rendered.select("a[rel=next]").attr("href").equals(size == 50 ? "" : "/authors/owner/page/3"),
        "author next link matches actual page count " + size);
      check(rendered.select("a[rel=prev]").attr("href").equals(size == 50 ? "" : "/authors/owner"),
        "author previous link retains core routes " + size);
    }
    var theme = map("config", MAPPER.valueToTree(map("pages", map("author", map("content_settings", map("page_size", 10))))));
    var overflow = Jsoup.parse(render(probe.outerHtml(), map("theme", theme, "author", author,
      "posts", AuthorPageFinder.page(4, 10))));
    check(overflow.select("a[rel=prev], a[rel=next]").isEmpty() && overflow.text().contains("这一页已不存在"),
      "out-of-range author page explains stale page index");
    check(overflow.select("[data-author-page-recovery]").attr("href").equals("/authors/owner/page/3"),
      "out-of-range author page returns to the last available page");
  }

  // Render the same resolver and its consumer together, including the JSON-backed Halo config.
  private static Element wallpaperScope(Path root, String bindings, Element contents) throws Exception {
    var scope = parse(root, "modules/global-background.html").getElementsByAttributeValueStarting("th:fragment", "scope(")
      .first().clone().removeAttr("th:fragment").empty();
    scope.appendChild(contents.clone().removeAttr("th:fragment"));
    return new Element("th:block").attr("th:with", bindings).appendChild(scope);
  }

  private static void doubanBanner(Path root) throws Exception {
    var content = parse(root, "modules/douban/content.html");
    var page = content.selectFirst(".douban-page").clone().empty()
      .appendChild(content.selectFirst(".douban-sky-scene").clone());
    var scene = wallpaperScope(root, "host='douban', db=${theme.config?.['plugins']?.['douban']}, bannerSource=${db?.['banner_source'] ?: 'custom'}, candidate=${db?.['banner_image']}, defaultBanner='/cloud.jpg'",
      page);
    var existingUrl = "https://fixture.test/banner?size=large&format=webp";
    record BannerCase(Map<String, Object> config, String expected) {}
    var cases = new ArrayList<BannerCase>(List.of(
      new BannerCase(map(), ""),
      new BannerCase(map("plugins", map()), ""),
      new BannerCase(map("plugins", map("douban", map())), ""),
      new BannerCase(map("plugins", map("douban", map("banner_image", existingUrl))), existingUrl)
    ));
    var values = map("/upload/banner.webp", "/upload/banner.webp", "  " + existingUrl + "  ", existingUrl,
      " ", "", "//outside.test/banner", "", "javascript:alert(1)", "", "/upload/banner.WEBM#t=2", "");
    for (var value : values.entrySet()) {
      var config = map("plugins", map("douban", map("banner_source", "custom", "banner_image", value.getKey())));
      cases.add(new BannerCase(config, (String) value.getValue()));
    }
    var homepage = "/upload/homepage.webp";
    var imageHeader = map("enable_header", true, "background_type", "image", "background_image", homepage);
    var pages = map("index", map("background_settings", imageHeader));
    for (var mode : map("default", "", "home", homepage, "custom", existingUrl, "future-mode", "").entrySet()) {
      var config = map("pages", pages,
        "plugins", map("douban", map("banner_source", mode.getKey(), "banner_image", existingUrl)));
      cases.add(new BannerCase(config, (String) mode.getValue()));
    }
    for (var header : List.of(
      map(), map("enable_header", false, "background_type", "image", "background_image", homepage),
      map("background_type", "video", "background_image", homepage),
      map("background_type", "effect", "background_image", homepage),
      map("background_type", "image", "background_image", " ")
    )) {
      var config = map("pages", map("index", map("background_settings", header)),
        "plugins", map("douban", map("banner_source", "home", "banner_image", existingUrl)));
      cases.add(new BannerCase(config, ""));
    }
    for (var sample : cases) {
      for (Object config : new Object[] {sample.config(), MAPPER.valueToTree(sample.config())}) {
        var rendered = Jsoup.parse(render(scene.outerHtml(), map("theme", map("config", config))));
        var img = rendered.select(".douban-sky-image");
        check(sample.expected().isEmpty() ? img.isEmpty() : img.size() == 1 && img.attr("src").equals(sample.expected()),
          "Douban banner " + sample.config() + " " + config.getClass().getSimpleName());
      }
    }
    var override = map("source", "inherit");
    var bg = map("enable_custom", true, "wallpaper_mode", "image", "wallpaper_source", "home", "overrides", map("douban", override));
    var config = map("pages", pages, "plugins", map("douban", map("banner_source", "custom", "banner_image", existingUrl)),
      "visual", map("global_background", bg));
    var vars = map("theme", map("config", config));
    check(Jsoup.parse(render(scene.outerHtml(), vars)).select(".douban-page[data-douban-background=wallpaper] .douban-sky-image[loading=lazy]:not([fetchpriority])").size() == 1,
      "Douban loads a different banner lazily when a wallpaper owns the scene");
    override.put("source", "banner");
    check(Jsoup.parse(render(scene.outerHtml(), vars)).select(".douban-sky-image").isEmpty(), "Douban does not duplicate its shared picture");
    override.put("source", "solid");
    check(Jsoup.parse(render(scene.outerHtml(), vars)).select(".douban-page[data-douban-background=site] .douban-sky-image[loading=eager]").size() == 1,
      "Douban keeps the banner when the body uses the site color");
  }

  private static void pluginBackgrounds(Path root) throws Exception {
    var bg = map("enable_custom", true, "wallpaper_mode", "image", "wallpaper_source", "home");
    var vars = map("theme", map("config", map("visual", map("global_background", bg))));
    var bindings = "host='page',bannerSource='default',candidate='',defaultBanner=''";
    var steamSelector = "[x-data*=gameBg]";
    var steam = wallpaperScope(root, bindings, parse(root, "modules/steam/layout.html").selectFirst(steamSelector).clone().empty());
    var cover = parse(root, "modules/bangumi/layout.html").selectFirst("#bangumi-bg-container");
    var bangumi = wallpaperScope(root, bindings, cover);
    vars.put("firstBangumi", true);
    vars.put("bgCover", "/cover.webp@preview");
    for (var mode : List.of("image", "solid", "grid")) {
      bg.put("wallpaper_mode", mode);
      check(Jsoup.parse(render(steam.outerHtml(), vars)).select(steamSelector).isEmpty(),
        "Steam reserves the background for the enabled site setting: " + mode);
      var doc = Jsoup.parse(render(bangumi.outerHtml(), vars));
      check(doc.select("#bangumi-bg-container:not([hidden]) img:not([src])").size() == 1,
        "Bangumi keeps the site background initially and can preview a hovered cover: " + mode);
    }
    bg.put("enable_custom", false);
    check(Jsoup.parse(render(steam.outerHtml(), vars)).select(steamSelector).size() == 1,
      "Steam retains its visual fallback when site styling is disabled");
    check(Jsoup.parse(render(bangumi.outerHtml(), vars)).select("#bangumi-bg-container:not([hidden]) img[src=/cover.webp]").size() == 1,
      "Bangumi starts with the first cover when site styling is disabled");
    vars.put("bgCover", null);
    check(Jsoup.parse(render(bangumi.outerHtml(), vars)).select("#bangumi-bg-container:not([hidden]) img:not([src])").size() == 1,
      "A missing first cover still allows previews for later Bangumi cards");
    vars.put("firstBangumi", null);
    check(Jsoup.parse(render(bangumi.outerHtml(), vars)).select("#bangumi-bg-container").isEmpty(),
      "An empty Bangumi list needs no preview layer");
  }

  private static void bangumiSidebarShell(Path root) throws Exception {
    var template = parse(root, "modules/widgets/bangumi-card.html");
    var widget = template.getElementsByAttributeValue("th:fragment", "card").first();
    var cases = List.of(map(), map("type_num", "2", "status", "0", "size", "12", "layout", "shelf"));
    for (var settings : cases) {
      var config = map("components", map("sidebar_settings", map("bangumi_card_config", settings)));
      for (Object shape : new Object[] {config, MAPPER.valueToTree(config)}) {
        var doc = Jsoup.parse(render(widget.outerHtml(), map("theme", map("config", shape))));
        var shell = doc.selectFirst("[data-widget=bangumiSidebar]");
        String query = settings.isEmpty() ? "typeNum=1&status=2" : "typeNum=2&status=0";
        String size = settings.isEmpty() ? "6" : "12";
        check(shell.attr("data-bangumi-source").equals("/bangumis?" + query + "&size=" + size + "&skyBangumi=card")
            && shell.selectFirst("header a").attr("href").equals("/bangumis?" + query)
            && doc.select("[data-widget=bangumiCarousel]").isEmpty(),
          "Bangumi sidebar renders its configured links without a remote finder: " + shape.getClass().getSimpleName());
      }
    }
    var total = template.getElementsByAttribute("th:data-bangumi-all-total").first();
    for (int status : new int[] {0, 2}) {
      var doc = Jsoup.parse(render(total.outerHtml(), map("status", status, "records", map("total", 28))));
      var value = doc.selectFirst("dd");
      check(value.hasAttr("data-bangumi-all-total") == (status != 0) && value.text().equals(status == 0 ? "28" : "—"),
        "Bangumi totals are requested separately only for a filtered status");
    }
  }

  private static void linksCover(Path root) throws Exception {
    record CoverCase(String label, Map<String, Object> config, String source) {}

    var template = parse(root, "modules/links/content.html");
    var header = template.selectFirst(".links-page-head");
    check(template.select(".links-frame > .links-heading .links-page-head").size() == 1
        && template.select(".links-frame > .links-layout > .links-main").size() == 1
        && template.select(".links-frame > .links-layout > .links-sidebar").size() == 1,
      "The links masthead spans the frame independently of the content and sidebar columns");
    var scene = wallpaperScope(root, "host='links', bannerSource=${displayCfg?.['cover_source']}, candidate=${displayCfg?.['cover_image']}, defaultBanner='/scenery.webp'",
      template.selectFirst(".links-page-scene"));
    var attachment = "/upload/cover.webp";
    var sharedUrl = "https://fixture.test/cover?width=1200&format=webp";
    var cases = new ArrayList<CoverCase>(List.of(
      new CoverCase("missing pages", map(), ""),
      new CoverCase("missing index", map("pages", map()), ""),
      new CoverCase("missing banner", map("pages", map("index", map())), "")
    ));
    for (var media : List.of(
      map("label", "uploaded attachment", "type", "image", "enabled", true, "value", attachment, "expected", attachment),
      map("label", "existing URL", "type", "image", "enabled", true, "value", sharedUrl, "expected", sharedUrl),
      map("label", "blank image", "type", "image", "enabled", true, "value", " ", "expected", ""),
      map("label", "disabled banner", "type", "image", "enabled", false, "value", attachment, "expected", ""),
      map("label", "effect banner", "type", "effect", "enabled", true, "value", attachment, "expected", ""),
      map("label", "video with fragment", "type", "image", "enabled", true, "value", "/upload/cover.WEBM#t=2", "expected", "")
    )) {
      var background = map("enable_header", media.get("enabled"), "background_type", media.get("type"),
        "background_image", media.get("value"));
      cases.add(new CoverCase((String) media.get("label"),
        map("pages", map("index", map("background_settings", background))), (String) media.get("expected")));
    }
    var missingImage = map("enable_header", true, "background_type", "image");
    cases.add(new CoverCase("missing image", map("pages", map("index", map("background_settings", missingImage))), ""));
    for (var sample : cases) {
      for (Object config : new Object[] {sample.config(), MAPPER.valueToTree(sample.config())}) {
        var document = Jsoup.parse(render(scene.outerHtml(), map("theme", map("config", config),
          "displayCfg", map("cover_source", "home"))));
        var cover = document.select(".links-hero-art");
        check(sample.source().isEmpty() ? cover.isEmpty() : cover.size() == 1 && cover.attr("src").equals(sample.source()),
          "links cover " + sample.label() + " " + config.getClass().getSimpleName());
      }
    }
    for (String use : List.of("layout", "home")) {
      var image = map("enable_header", true, "background_type", "image", "background_image", attachment);
      var sceneTheme = map("config", map("pages", map("index", map("background_settings", image))));
      var shown = Jsoup.parse(render(scene.outerHtml(), map("theme", sceneTheme,
        "displayCfg", map("cover_source", use))));
      String expected = use.equals("home") ? "cover" : "layout";
      check(shown.selectFirst(".links-page-scene").attr("data-links-scene-source").equals(expected)
        && shown.select(".links-hero-art").size() == (expected.equals("cover") ? 1 : 0), "layout scene " + use);
    }
    var home = map("pages", map("index", map("background_settings",
      map("enable_header", false, "background_type", "effect", "background_image", "/upload/unused.webp"))));
    record CustomCase(String mode, String value, String expected) {}
    for (var sample : List.of(
      new CustomCase("custom", attachment, attachment),
      new CustomCase("custom", "  " + sharedUrl + "  ", sharedUrl),
      new CustomCase("custom", "/attachments/random?size=lg", "/attachments/random?size=lg"),
      new CustomCase("custom", "", ""),
      new CustomCase("custom", "/upload/banner.WEBM?size=1000#t=1", ""),
      new CustomCase("custom", "//outside.test/image", ""),
      new CustomCase("custom", "file:///tmp/image.png", ""),
      new CustomCase("layout", attachment, ""),
      new CustomCase("future-value", attachment, ""))) {
      var display = map("cover_source", sample.mode(), "cover_image", sample.value());
      for (Object setting : new Object[] {display, MAPPER.valueToTree(display)}) {
        var rendered = Jsoup.parse(render(scene.outerHtml(), map("theme", map("config", home), "displayCfg", setting)));
        var img = rendered.select(".links-hero-art");
        boolean withCover = !sample.expected().isEmpty();
        check(rendered.selectFirst(".links-page-scene").attr("data-links-scene-source").equals(withCover ? "cover" : "layout")
          && (withCover ? img.size() == 1 && img.attr("src").equals(sample.expected()) : img.isEmpty()),
          "links background " + sample.mode() + " " + sample.value() + " " + setting.getClass().getSimpleName());
      }
    }
    var textOnly = Jsoup.parse(render(header.outerHtml(), map("theme", map("config", map()),
      "pageTitle", "我的友邻", "cfg", map("page_description", " 我收藏的网站与博客。 "))));
    check(textOnly.select(".links-page-head > h1").text().equals("我的友邻")
      && textOnly.select(".links-page-head > p").text().equals("我收藏的网站与博客。"),
      "links masthead renders the configured title and description without a cover");
    var blankDescription = Jsoup.parse(render(header.outerHtml(), map("theme", map("config", map()),
      "pageTitle", "友情链接", "cfg", map("page_description", " "))));
    check(blankDescription.select(".links-page-head > p").isEmpty(), "links masthead omits a blank description");
  }

  public record HomeLinksFinder(List<Map<String, Object>> groups) {
    public List<Map<String, Object>> groupBy() { return groups; }
  }

  public static class HomeLinksPluginFinder {
    public boolean available(String name, String version) {
      return name.equals("PluginLinks") && version.equals(">=2.2.1");
    }
  }

  private static void homeLinksLimit(Path root) throws Exception {
    record Sample(String label, Object limit, List<String> groups, int count, List<String> firstLinks) {}

    var widget = Files.readString(root.resolve("templates/modules/widgets/links.html"));
    var groups = new ArrayList<Map<String, Object>>();
    for (var entry : List.of(Map.entry("personal", 4), Map.entry("empty", 0),
        Map.entry("friends", 9), Map.entry("archive", 404))) {
      var links = new ArrayList<Map<String, Object>>();
      for (int i = 1; i <= entry.getValue(); i++) {
        String id = entry.getKey() + i;
        links.add(map("spec", map("displayName", id, "url", "https://fixture.test/" + id, "logo", "", "description", "")));
      }
      groups.add(map("metadata", map("name", entry.getKey()), "links", links));
    }

    var samples = List.of(
      new Sample("numeric string across groups", "6", List.of(), 6,
        List.of("personal1", "personal2", "personal3", "personal4", "friends1", "friends2")),
      new Sample("selection before limiting in finder order", 2, List.of("archive", "friends"), 2, List.of("friends1", "friends2")),
      new Sample("legacy decimal count", "2.5", List.of(), 3, List.of("personal1", "personal2", "personal3")),
      new Sample("zero shows all", 0, List.of(), 417, List.of("personal1")),
      new Sample("missing count shows all", null, List.of(), 417, List.of("personal1")),
      new Sample("invalid count shows selected group", "invalid", List.of("friends"), 9, List.of("friends1")),
      new Sample("limit above group size", 100, List.of("friends"), 9, List.of("friends1")),
      new Sample("empty group", "6", List.of("empty"), 0, List.of()),
      new Sample("unknown group", "6", List.of("missing"), 0, List.of()));
    for (var sample : samples) {
      var settings = map("enable_links", true, "links_title", "友链", "links_subtitle", "", "links_groups", sample.groups());
      if (sample.limit() != null) settings.put("links_count", sample.limit());
      var config = map("pages", map("index", map("links_settings", settings)));
      for (Object shape : new Object[] {config, MAPPER.valueToTree(config)}) {
        var page = Jsoup.parse(render(widget, map("theme", map("config", shape),
          "pluginFinder", new HomeLinksPluginFinder(), "linkFinder", new HomeLinksFinder(groups))));
        var cards = page.select("#index-links-grid > a");
        var expected = sample.firstLinks().stream().map(id -> "https://fixture.test/" + id).toList();
        check(cards.size() == sample.count() && cards.eachAttr("href").stream().limit(expected.size()).toList().equals(expected)
            && page.select("[data-index-links-empty]").size() == (sample.count() == 0 ? 1 : 0),
          "home links: " + sample.label() + " " + shape.getClass().getSimpleName());
      }
    }
    var disabledConfig = map("pages", map("index", map("links_settings", map("enable_links", true,
      "links_title", "友链", "links_subtitle", ""))));
    var fallback = Jsoup.parse(render(widget, map("theme", map("config", disabledConfig), "pluginFinder", new DisabledPluginFinder())));
    check(fallback.text().contains("需要安装友链插件") && fallback.select("#index-links-grid").isEmpty(),
      "home links renders the plugin fallback without a link finder");
  }

  private static void homeLinkDescriptions(Path root) throws Exception {
    var card = parse(root, "modules/widgets/links.html").getElementsByAttributeValue("th:href", "${link.spec.url}").first();
    card.removeAttr("th:each");
    for (String[] sample : new String[][] {
      {"前段<br>后段", "前段 后段"},
      {" 首行<br/><BR />\r\n<strong class='note'>祝你开心</strong> ", "首行 祝你开心"},
      {"第一行\r\n\t第二行", "第一行 第二行"},
      {"博客 \"A&B\"，2 < 3，5 > 4", "博客 \"A&B\"，2 < 3，5 > 4"},
      {null, ""}, {"", ""}, {" \t ", ""}, {"<Br />", ""}
    }) {
      var spec = map("displayName", "Fixture", "url", "/friend", "logo", "", "description", sample[0]);
      var rendered = Jsoup.parse(render(card.outerHtml(), map("link", map("spec", spec)))).selectFirst("a");
      var description = rendered.selectFirst("span + span");
      String expectedText = sample[1].isEmpty() ? "No description" : sample[1];
      check(sample[1].equals(rendered.attr("title")) && expectedText.equals(description.wholeText()) && description.children().isEmpty(),
        "home link description and title for " + sample[0]);
    }
  }

  private static void linkGroupMarks(Path root) throws Exception {
    var mark = parse(root, "modules/links/directory.html")
      .getElementsByAttributeValue("th:fragment", "groupMark(icon)").first().clone()
      .removeAttr("th:fragment");
    var icon = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%3E%3C/svg%3E";
    var configured = Jsoup.parse(render(mark.outerHtml(), map("icon", icon))).selectFirst("[data-link-group-mark]");
    check(configured.hasClass("links-group-icon")
      && configured.attr("style").equals("--links-group-icon: url(\"" + icon + "\")"),
      "link group icon renders qualified SVG data as a mask");
    for (String candidate : new String[] {null, "", "https://example.test/icon.svg",
      "data:image/svg+xml,%3Csvg\"%3E%3C/svg%3E"}) {
      var fallback = Jsoup.parse(render(mark.outerHtml(), map("icon", candidate))).selectFirst("[data-link-group-mark]");
      check(fallback.hasClass("links-group-dot") && !fallback.hasAttr("style"),
        "link group uses a dot when its icon data cannot be used");
    }
  }

  private static void linkDirectoryInitialState(Path root) throws Exception {
    var index = parse(root, "modules/links/directory-index.html").selectFirst("[data-link-directory-index]");
    var overview = index.selectFirst("[data-link-index-overview]").empty();
    var group = parse(root, "modules/links/layouts/land.html").getElementsByAttribute("th:data-link-group-section").first().empty();
    overview.appendChild(group);
    var list = index.selectFirst("[data-link-index-list]");
    var empty = list.selectFirst("[data-link-index-empty-group]");
    list.empty().appendChild(empty);
    var global = index.selectFirst("[data-links-empty]");
    index.empty().removeAttr("th:fragment").appendChild(overview).appendChild(list).appendChild(global);
    var groups = List.of(
      map("metadata", map("name", "empty"), "spec", map("displayName", "工具"), "links", List.of()),
      map("metadata", map("name", "personal"), "spec", map("displayName", "个人"), "links", List.of(map(), map())),
      map("metadata", map("name", "friends"), "spec", map("displayName", "朋友"), "links", List.of(map())));
    for (String selected : List.of("", "empty", "friends")) {
      var page = Jsoup.parse(render(index.outerHtml(), map("groups", groups, "selectedGroup", selected,
        "hasLinkCards", true, "totalSites", 3, "previewLimit", 8, "showLinkStatus", true)));
      check(page.selectFirst("[data-link-index-overview]").hasAttr("hidden") == !selected.isEmpty()
        && page.selectFirst("[data-link-index-list]").hasAttr("hidden") == selected.isEmpty(),
        "catalog overview and list follow group route " + selected);
      check(page.selectFirst("[data-link-group-section=empty]").hasAttr("hidden")
        && !page.selectFirst("[data-link-group-section=friends]").hasAttr("hidden"), "overview skips empty groups");
      check(page.selectFirst("[data-links-empty]").hasAttr("hidden")
        && page.selectFirst("[data-link-index-empty-group]").hasAttr("hidden") == !selected.equals("empty"),
        "catalog shows the selected group empty message only for empty groups");
    }
    var emptyPage = Jsoup.parse(render(index.outerHtml(), map("groups", List.of(), "selectedGroup", "",
      "hasLinkCards", false, "totalSites", 0, "previewLimit", 8, "showLinkStatus", false)));
    check(!emptyPage.selectFirst("[data-links-empty]").hasAttr("hidden")
      && emptyPage.selectFirst("[data-link-index-list]").hasAttr("hidden"), "empty catalog shows one global message");
  }

  private static void linksLayoutSelection(Path root) throws Exception {
    var layout = parse(root, "modules/links/layout.html");
    var probe = new Element("div").attr("th:with", layout.selectFirst("html").attr("th:with"));
    layout.select("link[data-swup-page-style]").forEach(style -> probe.appendChild(style.clone()));
    probe.appendChild(new Element("main")
      .attr("data-page-entry", layout.selectFirst("main#swup").attr("data-page-entry"))
      .attr("th:data-page-entry-version", layout.selectFirst("main#swup").attr("th:data-page-entry-version"))
      .attr("th:data-overview", "${directorySpec['overview']}"));
    var valid = Set.of("land", "silk", "avatars", "editorial", "stars");
    for (String value : new String[] {null, "", "classic", "terrain", "fold", "invalid",
      "modern", "celestial", "land", "silk", "folio", "avatars", "editorial", "stars"}) {
      String expected = value != null && valid.contains(value) ? value : "land";
      var config = map("plugins", map("links", map("display_settings", map("layout_mode", value))));
      for (Object shape : new Object[] {config, MAPPER.valueToTree(config)}) {
        var theme = map("config", shape, "spec", map("version", "test"));
        var page = Jsoup.parse(render(probe.outerHtml(), map("theme", theme)));
        var target = page.selectFirst("main");
        var version = target.attr("data-page-entry-version");
        var styles = List.of("base", "catalog", expected).stream()
          .map(name -> "/assets/css/links-" + name + ".css?v=" + version).toList();
        check(version.startsWith("test-") && page.select("link[data-links-layout-style]").size() == 1
          && page.select("link").eachAttr("href").equals(styles),
          "links layout CSS matches the entry version and layout " + value + " " + shape.getClass().getSimpleName());
        check(target.attr("data-page-entry").equals("links")
          && target.attr("data-overview").equals("modules/links/layouts/" + expected),
          "links layout entry and overview match " + value + " " + shape.getClass().getSimpleName());
      }
    }
  }

  private static void linksCatalogScale(Path root) throws Exception {
    var source = parse(root, "modules/links/directory.html").selectFirst("template[data-link-catalog]");
    var groups = new ArrayList<Map<String, Object>>();
    for (int group = 0; group < 20; group++) {
      var sites = new ArrayList<Map<String, Object>>();
      int size = group == 0 ? 148 : 8;
      for (int site = 0; site < size; site++) {
        String key = "fixture-" + group + "-" + site;
        sites.add(map("metadata", map("name", key), "spec", map("displayName", key,
          "url", "https://" + key + ".test/", "logo", null, "description", "保留 </script> 字面量"),
          "status", null));
      }
      groups.add(map("metadata", map("name", "group-" + group), "spec", map("displayName", "分组 " + group), "links", sites));
    }
    var page = Jsoup.parse(render(source.outerHtml(), map("populatedGroups", groups, "showLinkStatus", false)));
    var keys = new java.util.HashSet<String>();
    int count = 0;
    var batches = page.select("template[data-link-catalog] script[type=application/json]");
    for (var batch : batches) {
      var rows = MAPPER.readTree(batch.data());
      check(rows.isArray() && rows.size() <= 50, "links scale catalog stays within the batch limit");
      for (var row : rows) {
        count++;
        keys.add(row.get(0).asText());
        check(row.size() == 8 && row.get(4).asText().equals("保留 </script> 字面量") && row.get(5).isNull(),
          "links scale catalog preserves public text and respects the disabled status");
      }
    }
    check(page.select("template[data-link-catalog] [data-catalog-group]").size() == 20 && count == 300 && keys.size() == count,
      "links catalog transfers 300 unique sites in 20 groups");
  }

  private static void applicationDetails(Path root) throws Exception {
    var template = parse(root, "modules/links/application.html");
    var form = template.selectFirst("[data-link-apply-form]");
    var siteTemplate = parse(root, "modules/links/application-site.html");
    var details = siteTemplate.selectFirst("[data-links-application-site]").clone().removeAttr("th:fragment");
    var copy = siteTemplate.selectFirst("[data-apply-site-copy]").clone().removeAttr("th:fragment");
    details.getElementsByAttribute("th:replace").first().replaceWith(copy);
    var logo = parse(root, "modules/links/directory.html").getElementsByAttributeValue("th:fragment", "identityMark(name, candidate)").first().clone().removeAttr("th:fragment");
    var logoCall = details.getElementsByAttribute("th:replace").first();
    logoCall.replaceWith(new Element("th:block").attr("th:with", "name=${siteName}, candidate=${siteLogo}").appendChild(logo));
    var config = MAPPER.valueToTree(map("blogger_title", "Fixture site", "blogger_logo", "https://fixture.test/logo.png",
      "blogger_description", "Fixture description", "blogger_rss", "https://fixture.test/rss.xml",
      "blogger_email", "public@fixture.test"));
    var site = map("title", "Default title", "url", "https://fixture.test", "logo", null, "subtitle", null);
    var scope = form.closest("section[th:with]");
    var content = new Element("div").attr("th:with", scope.attr("th:with")).appendChild(details);
    var info = Jsoup.parse(render(content.outerHtml(), map("applyCfg", config, "site", site)));
    check(info.select("dd").eachText().equals(List.of("https://fixture.test ↗", "查看图片 ↗", "Fixture description", "https://fixture.test/rss.xml", "public@fixture.test"))
      && info.select(".v9-own strong, .v9-own small").eachText().equals(List.of("Fixture site")), "link application renders site fields: values=" + info.select("dd").eachText()
        + ", identity=" + info.select(".v9-own strong, .v9-own small").eachText());
    check(info.select("dd a").first().attr("href").equals("https://fixture.test"), "link application can open the configured site URL");
    check(info.select("dd a").last().attr("href").equals("https://fixture.test/logo.png"),
      "link application can open the configured site logo");
    check(info.select("img").attr("src").equals("https://fixture.test/logo.png"),
      "link application renders the configured site logo");
    check(info.select("details, summary").isEmpty(), "site details are directly visible");
    check(info.select("button[data-links-copy]").attr("data-links-copy").lines().count() == 6
      && info.select("[data-links-application-site] button[data-links-copy]").size() == 1,
      "link application copies one site detail per line from the reference heading");

    check(template.select("details, summary").isEmpty()
      && template.select("[name=logo], [name=email], [name=backlink], [name=rssUrl]").size() == 4,
      "application fields are available without expanding a disclosure");
    var sections = form.selectFirst("[data-apply-scroll]").children();
    check(sections.size() == 4
      && sections.get(0).hasAttr("data-apply-intro")
      && sections.get(1).select("[name=url], [name=displayName], [name=updateDescription]").size() == 3
      && sections.get(2).select("textarea[name=rssUrl]").size() == 1
      && sections.get(3).hasAttr("data-apply-guest-field"),
      "application order is site reference, identity and update fields, extras, then captcha");
    var dialog = form.closest("dialog[data-apply-dialog]");
    check(dialog != null && template.select("[data-apply-open][aria-haspopup=dialog]").attr("aria-controls").equals(dialog.id())
      && form.select("[data-apply-submission] [data-apply-submit]").size() == 1
      && form.select("[data-apply-scroll] [data-apply-submit]").isEmpty()
      && dialog.select("[data-apply-receipt], [data-apply-output]").size() == 2,
      "application opener targets a dialog with a persistent submit action and separate outcome views");
    var entry = parse(root, "modules/links/content.html").selectFirst("a[data-apply-entry][data-apply-open]");
    check(dialog.closest("[data-links-view-panel]") == null && entry != null
      && entry.attr("aria-controls").equals(dialog.id()) && entry.attr("th:href").equals("@{/links(view='apply')}"),
      "main-page application opens above either view and links to the application page as a fallback");
    var destination = template.selectFirst("[data-apply-destination]");
    var section = destination.closest("section[th:with]");
    var target = new Element("section").attr("th:with", section.attr("th:with"));
    target.appendChild(destination.clone());
    target.appendChild(section.selectFirst("[data-apply-board]").clone());
    for (String url : List.of("/about#comments", "https://fixture.test/exchange", "/#", "ftp://fixture.test", "//fixture.test")) {
      boolean custom = url.equals("/about#comments") || url.startsWith("https://");
      var targetConfig = MAPPER.createObjectNode().put("apply_url", url);
      for (String field : List.of("blogger_title", "blogger_logo", "blogger_description", "blogger_rss", "blogger_email")) targetConfig.putNull(field);
      var doc = Jsoup.parse(render(target.outerHtml(), map("applyCfg", targetConfig, "site", site, "canUseComments", true)));
      check(doc.select("[data-apply-destination]").attr("href").equals(custom ? url : ""), "link application target " + url);
      check(doc.select("[data-apply-board]").isEmpty() == custom, "link application board fallback " + url);
    }
  }

  private static Map<String, Object> feedEntry(String id, LocalDateTime publishedAt) {
    return map("id", id, "linkName", "source", "url", "https://fixture.test/" + id, "title", id,
      "summary", "", "author", "", "authorUrl", "", "authorLogo", "",
      "publishedAt", publishedAt, "fetchedAt", null, "updatedAt", null);
  }

  private static void feedDates(Path root) throws Exception {
    var list = parse(root, "modules/links/feed.html").selectFirst("[data-feed-list]");
    var items = List.of(
      feedEntry("newest", LocalDateTime.of(2026, 11, 26, 19, 21)),
      feedEntry("unknown", null),
      feedEntry("same-year", LocalDateTime.of(2026, 11, 21, 10, 30)),
      feedEntry("older", LocalDateTime.of(2025, 12, 1, 17, 4)),
      feedEntry("same-day", LocalDateTime.of(2025, 12, 1, 16, 15)));
    var page = Jsoup.parse(render(list.outerHtml(), map("linkFeedPage", map("items", items))));
    check(page.select(".links-feed-date small").eachText().equals(List.of("2026", "2025"))
      && page.select(".links-feed-date time").size() == 3,
      "public feed prints years once when dates resume or cross a year");
    check(page.select(".links-feed-meta time").eachText().equals(List.of("19:21", "10:30", "17:04", "16:15")),
      "public feed shows the same publication time before the interactive list is mounted");
  }

  private static void indexWithoutScene(Path root) throws Exception {
    var scope = parse(root, "modules/index/layout.html").selectFirst("html").clone().empty()
      .removeAttr("th:fragment").removeAttr("th:lang");
    var header = parse(root, "modules/index/header.html");
    var banner = header.selectFirst(".index-hero").clone().empty();
    var title = parse(root, "modules/index/header/title.html").selectFirst(".index-hero-title").clone().empty();
    scope.appendChild(banner.appendChild(title));
    scope.appendChild(header.selectFirst(".index-hero-seam").clone());

    for (var settings : List.of(
      map("background_type", "image", "background_image", "  "),
      map("background_type", "none", "background_image", "/old-cover.webp"),
      map("background_type", "image", "background_image", "/valid-cover.webp"),
      map("background_type", "effect", "effect_style", "starry-sky"),
      map("background_type", "weather"),
      map("enable_header", false, "background_type", "image", "background_image", "/valid-cover.webp")
    )) {
      boolean sceneExpected = !Boolean.FALSE.equals(settings.get("enable_header")) &&
        ("weather".equals(settings.get("background_type")) || "effect".equals(settings.get("background_type")) ||
         ("image".equals(settings.get("background_type")) && !settings.get("background_image").toString().isBlank()));
      var config = map("pages", map("index", map("background_settings", settings)));
      for (boolean json : new boolean[] {false, true}) {
        var result = Jsoup.parse(render(scope.outerHtml(), map("theme", map("config", json ? MAPPER.valueToTree(config) : config))));
        var hero = result.selectFirst(".index-hero");
        check(hero != null && hero.hasAttr("x-data") == sceneExpected &&
          hero.hasClass("index-hero-plain") != sceneExpected &&
          hero.selectFirst(".index-hero-title").hasClass("absolute") == sceneExpected,
          "homepage uses one scene decision for layout and parallax, " + settings.get("background_type") + ", json=" + json);
        check((result.selectFirst(".index-hero-seam") != null) == sceneExpected,
          "the default blur follows the banner scene, " + settings.get("background_type") + ", json=" + json);
      }
    }
  }

  private static void indexTransitions(Path root) throws Exception {
    var layout = parse(root, "modules/index/layout.html");
    var scope = layout.selectFirst("html").clone().empty().removeAttr("th:fragment").removeAttr("th:lang");
    var host = layout.selectFirst("#swup").clone().empty().removeAttr("th:data-sky-banner-image");
    var header = parse(root, "modules/index/header.html");
    var wave = header.selectFirst(".index-hero-scenery").getElementsByAttribute("th:if").stream()
      .filter(node -> node.attr("th:if").contains("indexTransitionMode")).findFirst().orElseThrow().clone().empty();
    wave.appendChild(parse(root, "modules/index/header/transition.html").selectFirst(".index-hero-waves").clone());
    host.appendChild(wave).appendChild(header.selectFirst(".index-hero-seam").clone());
    scope.appendChild(host);
    record Scenario(Map<String, Object> settings, String mode, String heights) {}
    for (var scenario : List.of(
      new Scenario(map(), "blur", "12,72"),
      new Scenario(map("show_wave_transition", true, "wave_color", "#546a83"), "wave", ""),
      new Scenario(map("show_wave_transition", false), "none", ""),
      new Scenario(map("mode", "none", "show_wave_transition", true), "none", ""),
      new Scenario(map("mode", "blur", "show_wave_transition", true, "blur_above", 0, "blur_below", 0), "blur", "0,0"),
      new Scenario(map("mode", "blur", "blur_above", "32", "blur_below", 160), "blur", "32,160"),
      new Scenario(map("mode", "unknown", "blur_above", "2px", "blur_below", 161), "blur", "12,72"),
      new Scenario(map("mode", "unknown", "show_wave_transition", "false"), "none", ""),
      new Scenario(map("mode", "wave", "show_wave_transition", false), "wave", "")
    )) {
      for (boolean scene : new boolean[] {true, false}) {
        var index = map("background_settings", map("background_type", scene ? "weather" : "none"),
          "wave_transition_settings", scenario.settings());
        var config = map("pages", map("index", index));
        for (boolean json : new boolean[] {false, true}) {
          var result = Jsoup.parse(render(scope.outerHtml(), map("theme", map("config", json ? MAPPER.valueToTree(config) : config))));
          var main = result.selectFirst("#swup");
          var mode = scene ? scenario.mode() : "none";
          check(main.attr("data-index-transition").equals(mode) &&
            main.select(".index-hero-waves").size() == (mode.equals("wave") ? 1 : 0) &&
            main.select(".index-hero-seam").size() == (mode.equals("blur") ? 1 : 0),
            "one transition per rendered scene: " + mode + ", json=" + json);
          if (mode.equals("blur")) {
            var heights = scenario.heights().split(",");
            check(main.attr("style").equals("--index-blur-above:" + heights[0] + "px;--index-blur-below:" + heights[1] + "px"),
              "blur accepts bounded integer lengths including zero: " + scenario.heights());
          } else {
            check(!main.hasAttr("style"), "blur settings do not affect " + mode);
          }
          if (mode.equals("wave") && scenario.settings().containsKey("wave_color"))
            check(main.selectFirst(".wave-container").attr("style").contains("#546a83"), "legacy wave colour survives");
        }
      }
    }
  }

  private static void indexCoverMasks(Path root) throws Exception {
    var cover = parse(root, "modules/index/header/background.html");
    var masks = cover.selectFirst(".overlay-light").parents().stream()
      .filter(parent -> parent.hasAttr("th:with")).findFirst().orElseThrow().outerHtml();
    for (String[] colors : new String[][] {
      {"", "", "#000000", "#000000"},
      {"white", "custom", "#ffffff", "#905320"},
      {"custom", "theme", "#245780", "var(--color-base-300)"}
    }) {
      var settings = map("light_scheme", colors[0], "light_custom_color", "#245780",
        "dark_scheme", colors[1], "dark_custom_color", "#905320");
      for (boolean json : new boolean[] {false, true}) {
        var result = Jsoup.parse(render(masks, map("indexCover", json ? MAPPER.valueToTree(settings) : settings)));
        check(result.selectFirst(".overlay-light").attr("style").equals("--index-cover-scrim: " + colors[2])
          && result.selectFirst(".overlay-dark").attr("style").equals("--index-cover-scrim: " + colors[3]),
          "banner keeps independent light and dark mask colours, " + colors[0] + "/" + colors[1] + ", json=" + json);
      }
    }
  }

  private static void globalBackground(Path root) throws Exception {
    var layer = parse(root, "modules/global-background.html").getElementsByAttributeValue("th:fragment", "layer").first();
    var fragment = wallpaperScope(root, "host='links', bannerSource='custom', candidate='/local-banner.webp', defaultBanner=''", layer).outerHtml();
    var home = map("enable_header", true, "background_type", "image", "background_image", "https://example.test/sky?id=1");
    var bg = map("enable_custom", true, "image_source", "custom", "background_style", "grid", "image_url", "/sky.webp",
      "image_layout", "edges", "image_light_strength", 0, "image_dark_strength", 101, "image_focus", "invalid");
    var config = map("visual", map("global_background", bg), "pages", map("index", map("background_settings", home)));
    for (boolean json : new boolean[] {false, true}) {
      var doc = Jsoup.parse(render(fragment, map("theme", map("config", json ? MAPPER.valueToTree(config) : config))));
      var art = doc.selectFirst(".sky-wallpaper");
      check(art != null && art.select("img[src=/sky.webp]").size() == 1 && doc.select(".bg-grid-pattern").isEmpty()
        && art.select("img").attr("data-swup-persist").equals("sky-wallpaper:/sky.webp")
        && art.attr("style").contains("--wallpaper-light:0%;") && art.attr("style").contains("--wallpaper-dark:32%;")
        && art.attr("data-wallpaper-focus").equals("center") && art.attr("data-wallpaper-mobile-focus").equals("center"),
        "legacy image wins once over grid/edges, with the same default crop on both devices, json=" + json);
    }
    var vars = map("theme", map("config", config));
    bg.put("wallpaper_mode", "image");
    for (String invalid : List.of("", "//example.test/sky.webp", "/media.MP4?v=1", "/invalid\".jpg", "data:image/png;base64,abc")) {
      bg.put("image_url", invalid);
      check(Jsoup.parse(render(fragment, vars)).select(".sky-wallpaper,.bg-grid-pattern").isEmpty(), "invalid full-screen source falls back to solid");
    }
    bg.put("image_source", "home");
    for (boolean legacy : new boolean[] {false, true}) {
      if (legacy) {
        bg.remove("wallpaper_mode");
        bg.remove("wallpaper_source");
      } else {
        bg.put("wallpaper_source", "home");
      }
      home.put("enable_header", true);
      home.put("background_type", "image");
      check(Jsoup.parse(render(fragment, vars)).select("img").attr("src").equals(home.get("background_image")),
        "extensionless homepage image is supported, legacy=" + legacy);
      Object picture = home.put("background_image", "");
      check(Jsoup.parse(render(fragment, vars)).select(".sky-wallpaper,.sky-global-grid").isEmpty(),
        "empty homepage image falls back to theme color, legacy=" + legacy);
      home.put("background_image", picture);
      for (String type : List.of("none", "effect", "weather")) {
        home.put("background_type", type);
        check(Jsoup.parse(render(fragment, vars)).select(".sky-wallpaper,.sky-global-grid").isEmpty(),
          "non-image homepage falls back to theme color: " + type + ", legacy=" + legacy);
      }
      home.put("background_type", "image");
      home.put("enable_header", false);
      check(Jsoup.parse(render(fragment, vars)).select(".sky-wallpaper,.sky-global-grid").isEmpty(),
        "disabled homepage banner falls back to theme color, legacy=" + legacy);
    }
    home.put("enable_header", true);
    bg.put("wallpaper_mode", "image");
    bg.put("wallpaper_source", "home");
    bg.put("image_focus_mobile", "right");
    var override = map("source", "banner", "focus", "top-left", "image", "/special.webp");
    bg.put("overrides", map("links", override));
    var selected = Jsoup.parse(render(fragment, vars));
    check(selected.select(".sky-wallpaper[data-shared-banner][data-wallpaper-focus=top-left][data-wallpaper-mobile-focus=right] img").attr("src").equals("/local-banner.webp")
      && selected.select("img").attr("data-swup-persist").equals("sky-wallpaper:/local-banner.webp")
      && !selected.select("img").hasAttr("data-fallback")
      && selected.select(".sky-wallpaper").attr("data-fallback").equals(home.get("background_image")),
      "the image can persist while the destination page owns its fallback");
    override.put("focus_mobile", "bottom");
    check(Jsoup.parse(render(fragment, vars)).select(".sky-wallpaper[data-wallpaper-mobile-focus=bottom][data-fallback-mobile-focus=right]").size() == 1,
      "local mobile crop overrides the global choice and failed art can restore the global mobile crop");
    bg.put("image_focus_mobile", "invalid");
    override.put("focus_mobile", "inherit");
    check(Jsoup.parse(render(fragment, vars)).select(".sky-wallpaper[data-wallpaper-mobile-focus=top-left][data-fallback-mobile-focus=center]").size() == 1,
      "mobile inherits the resolved desktop crop when there is no mobile preference");
    override.put("source", "solid");
    check(Jsoup.parse(render(fragment, vars)).select(".sky-wallpaper,.sky-global-grid").isEmpty(), "local theme color suppresses global image");
    override.put("source", "custom");
    check(Jsoup.parse(render(fragment, vars)).select(".sky-wallpaper:not([data-shared-banner]) img").attr("src").equals("/special.webp"), "custom per-page image");
    home.put("background_image", "/local-banner.webp");
    bg.put("image_focus", "bottom-right");
    check(Jsoup.parse(render(fragment, vars)).select(".sky-wallpaper[data-wallpaper-focus=top-left][data-fallback-shared][data-fallback-focus=bottom-right] img").size() == 1,
      "network fallback restores the global crop and suppresses duplicate banner art");
    bg.put("image_light_strength", 61);
    bg.put("image_dark_strength", 23);
    bg.put("image_focus_mobile", "right");
    override.put("focus_mobile", "desktop");
    override.put("light_strength", 0);
    override.put("dark_strength", "");
    for (boolean json : new boolean[] {false, true}) {
      for (String source : List.of("custom", "inherit")) {
        override.put("source", source);
        for (String appearance : List.of("custom", "inherit")) {
          override.put("appearance_mode", appearance);
          var result = Jsoup.parse(render(fragment, map("theme", map("config", json ? MAPPER.valueToTree(config) : config))));
          var image = result.selectFirst(".sky-wallpaper");
          boolean own = appearance.equals("custom");
          check(image.select("img").attr("src").equals(source.equals("custom") ? "/special.webp" : "/local-banner.webp") &&
            image.attr("style").contains(own ? "--wallpaper-light:0%;" : "--wallpaper-light:61%;") &&
            image.attr("style").contains("--wallpaper-dark:23%;") &&
            image.attr("data-wallpaper-focus").equals(own ? "top-left" : "bottom-right") &&
            image.attr("data-wallpaper-mobile-focus").equals(own ? "top-left" : "right"),
            "wallpaper source and appearance inherit independently: " + source + "/" + appearance + ", json=" + json);
          if (source.equals("custom")) check(image.attr("data-fallback-light").equals("61%") &&
            image.attr("data-fallback-dark").equals("23%") && image.attr("data-fallback-mobile-focus").equals("right"),
            "image failures restore the entire site appearance, json=" + json);
        }
      }
    }
    override.put("appearance_mode", "custom");
    override.put("source", "custom");
    override.put("dark_strength", 101);
    override.put("image", "");
    var missing = Jsoup.parse(render(fragment, vars)).selectFirst(".sky-wallpaper");
    check(missing.attr("style").contains("--wallpaper-light:61%;") && missing.attr("data-wallpaper-mobile-focus").equals("right"),
      "missing page picture restores site appearance before rendering");
    override.put("image", "/special.webp");
    check(Jsoup.parse(render(fragment, vars)).selectFirst(".sky-wallpaper").attr("style").contains("--wallpaper-dark:23%;"),
      "out-of-range page visibility inherits site visibility");
    bg.put("wallpaper_mode", "grid");
    check(Jsoup.parse(render(fragment, vars)).select(".sky-wallpaper[data-fallback-grid] img").size() == 1, "page image supersedes grid");
    override.put("source", "solid");
    check(Jsoup.parse(render(fragment, vars)).select(".sky-wallpaper,.sky-global-grid").isEmpty(), "local theme color suppresses global grid");
    override.put("source", "inherit");
    check(Jsoup.parse(render(fragment, vars)).select(".sky-global-grid").size() == 1, "plain grid remains exclusive");
    bg.remove("wallpaper_mode");
    bg.remove("wallpaper_source");
    bg.remove("image_source");
    check(Jsoup.parse(render(fragment, vars)).select(".sky-global-grid").size() == 1, "an older grid-only setup remains grid");
    override.put("source", "custom");
    bg.put("enable_custom", false);
    check(Jsoup.parse(render(fragment, vars)).select("img,.bg-grid-pattern").isEmpty(), "global disable wins over all page preferences");
  }

  public static void main(String[] args) throws Exception {
    Path root = Path.of(args[0]);
    counts(root);
    excerpts(root);
    modernCards(root);
    docs(root);
    moments(root);
    photoDimensions(root);
    equipmentSpecs(root);
    authorMedia(root);
    authBrandAssets(root);
    aboutGithubColorScope(root);
    categorySidebarWidth(root);
    categorySwitch(root);
    shopFilterLayouts(root);
    shopProductAndShowcase(root);
    shopOrderAndSuccess(root);
    footerDockSpacing(root);
    postListRules(root);
    sidebarVisibility(root);
    emptyHomeColumns(root);
    indexWithoutScene(root);
    indexTransitions(root);
    indexCoverMasks(root);
    globalBackground(root);
    pluginBackgrounds(root);
    authorPagination(root);
    doubanBanner(root);
    linksCover(root);
    bangumiSidebarShell(root);
    homeLinksLimit(root);
    homeLinkDescriptions(root);
    linkGroupMarks(root);
    linkDirectoryInitialState(root);
    linksLayoutSelection(root);
    linksCatalogScale(root);
    applicationDetails(root);
    feedDates(root);
    System.out.println("Template data checks: " + (checks - failures) + "/" + checks + " passed");
    if (failures > 0) throw new AssertionError(failures + " template data contract failures");
  }
}
