#!/usr/bin/env node

// 商城模板静态契约检查。
// 只做源码层面的断言：资源引用、CSRF、防同名递归、页面级 <main> 归属。
// 真实渲染与交易流程由浏览器验收负责，见 docs/system/development/dev.md#本地验收。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const failures = [];

function read(file) {
  const target = path.join(root, file);
  if (!fs.existsSync(target)) {
    failures.push(`文件不存在：${file}`);
    return null;
  }
  return fs.readFileSync(target, "utf8");
}

function count(source, pattern) {
  return [...source.matchAll(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`))].length;
}

// 注释里的说明文字不是标记，按等长空白屏蔽后再匹配，避免误报。
function maskComments(source) {
  return source.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\r\n]/g, " "));
}

function expect(file, condition, message) {
  if (!condition) failures.push(`${file}：${message}`);
}

const modules = [
  "templates/shop/modules/products.html",
  "templates/shop/modules/product.html",
  "templates/shop/modules/cart.html",
  "templates/shop/modules/checkout.html",
  "templates/shop/modules/payments.html",
  "templates/shop/modules/order.html",
];

const customStyles = read("templates/shop/modules/custom-styles.html");
if (customStyles !== null) {
  const file = "templates/shop/modules/custom-styles.html";
  const links = [...customStyles.matchAll(/<link\b[^>]*>/g)].map((match) => match[0]);
  expect(file, links.length === 1, `应恰好有 1 个 <link>，实际 ${links.length} 个`);
  expect(file, links.some((tag) => tag.includes("/assets/css/shop.css")), "应链接 /assets/css/shop.css");
  expect(file, links.every((tag) => tag.includes("?v=")), "样式链接必须在同一行带 ?v= 缓存参数");
  expect(file, !/\brev=/.test(customStyles), "样式链接不应保留临时硬编码 rev= 参数，统一由 theme.spec.version 管理");
  expect(file, !/<style\b/i.test(customStyles), "样式放在 shop.css，不要在这里内联 <style>");
}

for (const file of modules) {
  const raw = read(file);
  if (raw === null) continue;
  const source = maskComments(raw);
  const selfName = path.basename(file, ".html");
  expect(file, !source.includes(`~{shop/modules/${selfName}}`), "禁止引用自身（同名解析会递归）");
  expect(file, count(source, /<main[\s/>]/g) === 0, "内容片段由布局包裹，禁止嵌套 <main>");
  expect(file, !/<html\b[^>]*\bth:replace=/i.test(source), "内容片段不得再套完整 HTML 文档");
  expect(file, !/\sid="(?:page-container|page-cover|article-content)"/.test(source), "不得使用会触发主题单页逻辑的 id");

  const scripts = [...source.matchAll(/<script\b[^>]*>/g)].map((match) => match[0]);
  const entry = scripts.filter((tag) => tag.includes("/assets/js/shop.js"));
  expect(file, entry.length === 1, `应恰好有 1 个指向 /assets/js/shop.js 的脚本，实际 ${entry.length} 个`);
  expect(file, entry.every((tag) => tag.includes('type="module"')), "商城入口必须以 type=\"module\" 加载");
  expect(file, entry.every((tag) => tag.includes("?v=")), "脚本引用必须在同一行带 ?v= 缓存参数");
  expect(file, entry.every((tag) => !/\brev=/.test(tag)), "脚本引用不应保留临时硬编码 rev= 参数");

  for (const tag of [...source.matchAll(/<img\b[^>]*>/g)].map((match) => match[0])) {
    expect(file, /(?:^|\s)(?:alt|th:alt)=/.test(tag), `<img> 缺少 alt：${tag.slice(0, 80)}`);
  }
  for (const tag of [...source.matchAll(/<a\b[^>]*>/g)].map((match) => match[0])) {
    if (!/hasPrevious|hasNext|prevUrl|nextUrl/.test(tag) && !/\brel="(?:prev|next)"/.test(tag)) continue;
    expect(file, !/pointer-events-none|cursor-not-allowed/.test(tag), "分页锚点禁止用 CSS 类禁用");
    expect(file, !/aria-disabled/.test(tag), "分页锚点禁止保留 aria-disabled");
  }
}

const catalog = read("templates/shop/modules/products.html");
if (catalog !== null) {
  const file = "templates/shop/modules/products.html";
  const source = maskComments(catalog);
  expect(file, /<aside\b[^>]*\bdata-shop-desktop-filters(?:\s|>)/.test(source), "商城目录保留左侧筛选栏");
  expect(file, source.includes("data-shop-top-categories") && /<details\b[^>]*\bdata-shop-price-disclosure/.test(source), "顶部筛选包含分类和原生价格展开控件");
  expect(file, count(source, /shop\/modules\/catalog-filters :: desktopPrice\(/g) === 2, "两套桌面布局复用同一个价格表单");
  expect(file, source.includes("data-shop-results"), "目录保留可局部更新的结果区");
  expect(file, !source.includes("homeSource"), "普通目录模块不得夹带首页精选模板查询");
}

const productsEntry = read("templates/shop/products.html");
if (productsEntry !== null) {
  const source = maskComments(productsEntry);
  expect("templates/shop/products.html",
    source.includes("skyShopShowcase") && source.includes("~{shop/modules/recommendations :: homeSource}"),
    "目录入口模板需在外层按单值 skyShopShowcase=1 分发首页精选片段");
}

const settings = read("settings.yaml");
if (settings !== null) {
  const field = settings.split("name: catalog_filter_layout\n")[1]?.split(/\n\s+- \$formkit:/, 1)[0] ?? "";
  const values = [...field.matchAll(/^\s+value: (\w+)\s*$/gm)].map((match) => match[1]);
  expect("settings.yaml", settings.includes("catalog_filter_layout: sidebar") && values.join(",") === "sidebar,sidebar,toolbar",
    "商城默认使用左侧筛选栏，后台提供左侧栏与顶部筛选条两个选项");
  expect("settings.yaml",
    field.includes("/assets/previews/shop/filter-sidebar.svg") && field.includes("/assets/previews/shop/filter-toolbar.svg"),
    "桌面筛选布局应提供左侧筛选栏与顶部筛选条预览图");
  const shopSection = settings.split(/\n\s+- \$formkit: group\n\s+name: shop\n/)[1]?.split(/\n\s+- \$formkit: group\n\s+name: visible_modules\n/, 1)[0] ?? "";
  expect("settings.yaml", shopSection.includes("name: enable_share") && shopSection.includes("id: sky_shop_enable_share"),
    "商城展示设置应包含商品详情分享开关 enable_share");
  expect("settings.yaml", !shopSection.includes("name: home_showcase"),
    "首页精选配置应归入「页面 → 首页 → 内容模块 → 插件模块」，不得留在「插件 → 商城」");
  const indexPlugins = settings.split("data-sky-home-plugins:")[1]?.split(/\n\s+- \$formkit: group\n\s+name: article\n/, 1)[0] ?? "";
  expect("settings.yaml", indexPlugins.includes("name: shop_settings") && indexPlugins.includes("id: enable_shop")
    && indexPlugins.includes("key: index_shop_settings_shop_title_field")
    && indexPlugins.includes("key: index_shop_settings_shop_subtitle_field")
    && indexPlugins.includes("key: index_shop_settings_shop_count_field"),
    "首页插件模块应提供商店精选折叠卡（enable_shop、shop_title、shop_subtitle、shop_count）");
  const recs = read("templates/shop/modules/recommendations.html");
  if (recs !== null) {
    const homeFragment = maskComments(recs).split('th:fragment="homeSource"')[1] ?? "";
    expect("templates/shop/modules/recommendations.html", !homeFragment.includes("custom-styles"),
      "首页精选片段应纯复用 main.css，不再向首页注入整份 shop.css");
  }
  expect("settings.yaml", settings.includes("value: shop_card") && settings.includes("name: shop_card_config"),
    "侧边栏设置应包含可选商店卡片小工具及其参数");
  expect("settings.yaml", shopSection.includes('data-sky-settings-reveal: "sky_plugin_settings_section:editor sky_plugin_section:shop"') && settings.includes("id: sky-plugin-entry-shop"),
    "商城分组应接入表单校验失败回跳定位");
  const postListScopes = settings.split("id: sky_post_list_scopes\n")[1]?.split(/\n\s+- \$formkit:/, 1)[0] ?? "";
  expect("settings.yaml", postListScopes.includes("value: shop"), "文章列表与导航规则应包含商城页（shop）宿主");
  const homeLayoutOptions = settings.split("options: &sky_home_layout_options\n")[1]?.split(/\n\s+- \$cmp:/, 1)[0] ?? "";
  expect("settings.yaml", homeLayoutOptions.includes("value: shop") && !homeLayoutOptions.includes("source: 插件 → 商城"),
    "首页自定义模块布局应包含同表单联动的商店精选（shop）模块");
}

const productCard = read("templates/shop/modules/product-card.html");
if (productCard !== null) {
  const file = "templates/shop/modules/product-card.html";
  const source = maskComments(productCard);
  expect(file, /<div\b[^>]*\bdata-shop-cover(?:\s|>)/.test(source), "有图与无图目录卡必须使用同一个封面位");
  expect(file, !/<div\b[^>]*\bdata-shop-cover\b[^>]*\bth:(?:if|unless)=/.test(source), "图片有无不得导致目录封面位消失");
  expect(file, source.includes("shop/modules/cover :: placeholder"), "目录卡复用无图占位片段");
  expect(file, source.includes('th:href="@{${product.permalink}}"'), "商品卡保留 Halo 提供的 permalink");
}

const cover = read("templates/shop/modules/cover.html");
if (cover !== null) {
  expect("templates/shop/modules/cover.html", !/\bth:(?:u?text)=/.test(maskComments(cover)), "无图占位内不重复商品标题或类型");
}

const product = read("templates/shop/modules/product.html");
if (product !== null) {
  const file = "templates/shop/modules/product.html";
  const source = maskComments(product);
  const boxes = [...source.matchAll(/<shop-buy-box\b[^>]*>/g)].map((match) => match[0]);
  expect(file, boxes.length === 1, `应恰好有 1 个 <shop-buy-box>，实际 ${boxes.length} 个`);
  expect(file, boxes.every((tag) => tag.includes('th:id="${product.id}"')), "shop-buy-box 必须带 th:id=\"${product.id}\"");
  expect(file, boxes.every((tag) => tag.includes('th:csrfToken="${_csrf.token}"')), "shop-buy-box 必须带 th:csrfToken=\"${_csrf.token}\"");
  const utext = [...source.matchAll(/th:utext="([^"]*)"/g)].map((match) => match[1].trim());
  expect(file, utext.length > 0 && utext.every((value) => value === "${product.content}"), "th:utext 只允许输出 product.content");
  const richDescriptions = [...source.matchAll(/<div\b[^>]*th:utext="\$\{product\.content\}"[^>]*>/g)].map((match) => match[0]);
  expect(file, richDescriptions.length === 2 && richDescriptions.every((tag) => /class="[^"]*\bsky-rich-content\b/.test(tag)),
    "紧凑商品说明和介绍页签共用富文本排版");
  expect(file, /<th\b[^>]*\bscope="row"[^>]*th:text="\$\{spec\.name\}"/.test(source), "表格规格名使用语义行表头");
  expect(file, !/<swiper-(?:container|slide)\b|data-zoomable/.test(source), "主题图库接管后不再使用 swiper-* 与 data-zoomable");
  const gallery = source.match(/<div\b[^>]*\bdata-shop-gallery(?:\s|>)[^<]*/)?.[0];
  expect(file, gallery && !/\bth:(?:if|unless)=/.test(gallery), "商品详情始终保留媒体区");
  expect(file, source.includes("shop/modules/cover :: placeholder"), "详情复用无图占位片段");
  expect(file, !/product\.minPrice[^{}\n]*\?\s*'INQUIRY'/.test(source), "详情不能按价格为空推断商品为询价");
  expect(file, source.includes('data-shop-mobile-kind=${pType}'), "手机购买栏保留商品类型以确定订阅与购买文案");
  expect(file, source.includes("enableShare=") && /<button\b[^>]*th:if="\$\{enableShare\}"[^>]*data-shop-share/.test(source)
    && source.includes("icon-[heroicons--share]"),
    "商品详情分享按钮必须受 enable_share 开关控制并使用 Heroicons 图标");
}

const catalogFilters = read("templates/shop/modules/catalog-filters.html");
if (catalogFilters !== null) {
  expect("templates/shop/modules/catalog-filters.html", !catalogFilters.includes('step="0.01"') && catalogFilters.includes('step="1"'),
    "价格区间双滑块应使用整数步进 step=1（手动输入保持两位小数支持）");
}

const dock = read("templates/shop/modules/dock.html");
if (dock !== null) {
  const source = maskComments(dock);
  expect("templates/shop/modules/dock.html", source.includes("enable_share") && source.includes('th:if="${enableShare}"'),
    "悬浮 Dock 分享商品入口必须受 enable_share 开关控制");
}

const order = read("templates/shop/modules/order.html");
if (order !== null) {
  const file = "templates/shop/modules/order.html";
  const source = maskComments(order);
  expect(file, !source.includes("~{shop/modules/order}"), "禁止引用自身（同名解析会递归）");
  expect(file, count(source, /<main[\s/>]/g) === 0, "内容片段由布局包裹，禁止嵌套 <main>");
  expect(file, /th:if="\$\{locked\}"/.test(source), "必须保留 locked 分支");
  expect(file, /th:unless="\$\{locked\}"/.test(source), "必须保留未锁定分支");
  expect(file, source.includes('th:action="|/shop/order/${orderCode}/access-link|"'), "必须保留访问凭据找回表单");
  expect(file, source.includes('name="_csrf"'), "表单必须保留 _csrf 隐藏字段");
  expect(file, /th:if="\$\{canPay\}"/.test(source), "必须保留 canPay 分支");
  expect(file, /th:if="\$\{canCancel\}"/.test(source), "必须保留 canCancel 分支");
  expect(file, source.includes('th:action="|/shop/order/${order.orderCode}/cancel|"'), "必须保留取消订单表单");
  expect(file, !source.includes("confirm("), "取消订单确认必须使用主题 <dialog>，不得调用原生 confirm()");
  expect(file, source.includes("data-shop-cancel-dialog"), "缺少取消订单确认弹窗标记");
  expect(file, /data-shop-receive-open[\s\S]{0,120}aria-haspopup="dialog"[\s\S]{0,60}\bhidden\b/.test(source),
    "确认收货触发按钮应声明 dialog 语义并在无 JS 时保持隐藏");
  expect(file, /th:switch="\$\{fulfillment\.type\?\.name\(\)\}"/.test(source) && source.includes('th:case="*"'),
    "履约类型标题必须提供安全导航与未知类型兜底");
  expect(file, count(source, /<script\b[^>]*>/g) === 1 && /<script type="module"[^>]*\/assets\/js\/shop\.js[^>]*\?v=/.test(source), "应恰好有一个带 ?v= 的 shop.js 模块脚本");
  for (const tag of [...source.matchAll(/<img\b[^>]*>/g)].map((match) => match[0])) {
    expect(file, /(?:^|\s)(?:alt|th:alt)=/.test(tag), `<img> 缺少 alt：${tag.slice(0, 80)}`);
  }
}

const officialTrade = [
  ["cart", "cart", []],
  ["checkout", "checkout", ['th:contextId="${context.id}"', 'th:authenticated="${authenticated}"']],
  ["payments", "payments", ['th:orderCode="${orderCode}"', 'th:authenticated="${authenticated}"']],
];

for (const [moduleName, component, extraAttributes] of officialTrade) {
  const file = `templates/shop/modules/${moduleName}.html`;
  const raw = read(file);
  if (raw === null) continue;
  const source = maskComments(raw);
  const tags = source.match(new RegExp(`<shop-page-${component}\\b[^>]*>`, "g")) ?? [];
  const attributes = ['th:csrfToken="${_csrf.token}"', ...extraAttributes];
  expect(file, tags.length === 1, `应恰好挂载一个 <shop-page-${component}>`);
  for (const attribute of attributes) {
    expect(file, tags[0]?.includes(attribute), `官方组件缺少属性 ${attribute}`);
  }
  expect(file, count(source, /<h1\b/g) === 1, "主题交易页头必须提供单一主标题");
  expect(file, !/<form\b/.test(source), "交易输入与提交由官方组件维护");
}
expect("templates/shop/payments/alipay-redirect.html",
  !fs.existsSync(path.join(root, "templates/shop/payments/alipay-redirect.html")),
  "支付宝表单跳转必须沿用 Halo 内置模板");

const pageShells = [
  ["templates/shop/products.html", "products", true],
  ["templates/shop/product.html", "product", true],
  ["templates/shop/cart.html", "cart", false],
  ["templates/shop/checkout.html", "checkout", false],
  ["templates/shop/payments.html", "payments", false],
  ["templates/shop/order.html", "order", false],
];

const shellContractRe =
  /~\{layout :: shell\(\s*head\s*=\s*~\{::head\},\s*content\s*=\s*~\{::content\},\s*skyPageId\s*=\s*'shop',\s*skyDockHost\s*=\s*'shop'/;

for (const [file, moduleName, usesSeoHead] of pageShells) {
  const raw = read(file);
  if (raw === null) continue;
  const source = maskComments(raw);
  expect(file, shellContractRe.test(source), "必须调用带商城标识与 Dock 宿主的主题布局 shell");
  const entry = moduleName === "products" ? "~{shop/modules/products :: catalog(${filterLayout})}" : `~{shop/modules/${moduleName}}`;
  expect(file, source.includes(entry), `内容必须引用 shop/modules/${moduleName}`);
  for (const module of ["style", "script", "custom-styles"]) {
    expect(file, source.includes(`~{shop/modules/${module}}`), `head 必须引用 shop/modules/${module}`);
  }
  expect(file, count(source, /<main[\s/>]/g) === 0, "页面外壳不得自行嵌套 <main>");
  if (usesSeoHead) {
    expect(file, source.includes("~{modules/seo-head :: meta("), "必须使用主题 SEO 模型");
  } else {
    expect(file, /<meta name="robots" content="noindex, nofollow"/.test(source), "交易页面必须 noindex");
  }
  if (moduleName === "product") {
    expect(file, source.includes("~{modules/share-modal :: shareFor('shopProduct'"), "商品详情页必须挂载 shopProduct 分享弹窗");
  }
}

const success = read("templates/shop/checkout-success.html");
if (success !== null) {
  const file = "templates/shop/checkout-success.html";
  const source = maskComments(success);
  expect(file, shellContractRe.test(source), "必须调用带商城标识与 Dock 宿主的主题布局 shell");
  expect(file, !source.includes("modules/layout"), "不得引用不存在的 modules/layout 片段");
  for (const module of ["style", "script", "custom-styles"]) {
    expect(file, source.includes(`~{shop/modules/${module}}`), `head 必须引用 shop/modules/${module}`);
  }
  expect(file, /<title\b[^>]*th:text=/.test(source), "head 必须提供最终 <title>");
  expect(file, /<meta name="robots" content="noindex, nofollow"/.test(source), "订单提交结果不应被索引");
  expect(file, /<h1\b[^>]*>\s*订单已提交\s*<\/h1>/.test(source), "通用完成页只确认订单已提交");
  expect(file, /th:if="\$\{isSignedIn\}"[^>]*th:href="@\{\/uc\/shop\/orders\}"/.test(source) && source.includes("#authentication"),
    "通用完成页需兼容缺失 authenticated 变量时的已登录会员入口");
  expect(file, !/202511080001|505\.00|2025-11-08/.test(source), "不得保留内置模板里写死的示例订单数据");
}

const navTemplate = read("templates/modules/nav.html");
if (navTemplate !== null) {
  const file = "templates/modules/nav.html";
  const source = maskComments(navTemplate);
  expect(file, /data-shop-cart-link[\s\S]{0,160}\bhidden\b/.test(source), "导航购物车入口必须在 SSR 默认声明 hidden，防止商城禁用/非专业版首屏闪烁");
  expect(file, !/\bsite\.shop|\bglobalInfo\.shopDisabled|\bproductFinder\./.test(source), "导航禁止直连非专业版可能缺失的 Thymeleaf 属性，防止 SpEL 500 崩溃");
  expect(file, !/shop-cart\.(?:css|js)[^"']*\brev=/.test(source), "导航购物车资源不应保留临时硬编码 rev= 参数");
}

// 防止 Vite 8 / LightningCSS 因尾随 -webkit-backdrop-filter 吞掉标准 backdrop-filter，并禁止新增手写 <svg> 图标。
for (const cssFile of [
  "src/pages/shop/styles/tokens.css",
  "src/pages/shop/styles/catalog.css",
  "src/pages/shop/styles/covers.css",
  "src/pages/shop/styles/detail.css",
  "src/pages/shop/styles/trade.css",
  "src/static/css/shop-filter-sidebar.css",
  "src/static/css/shop-filter-toolbar.css",
]) {
  const css = read(cssFile);
  if (css === null) continue;
  expect(cssFile, !/\bbackdrop-filter\s*:[^;]+;\s*-webkit-backdrop-filter\s*:/m.test(css),
    "-webkit-backdrop-filter 不得写在标准 backdrop-filter 之后（LightningCSS 会丢弃标准属性）");
}
for (const tplFile of [
  ...modules,
  "templates/shop/modules/product-card.html",
  "templates/shop/modules/recommendations.html",
  "templates/shop/modules/catalog-filters.html",
  "templates/shop/modules/controls.html",
  "templates/shop/modules/dock.html",
]) {
  const tpl = read(tplFile);
  if (tpl === null) continue;
  expect(tplFile, !/<svg\b/i.test(maskComments(tpl)), "商城模板图标应统一使用 Heroicons（icon-[heroicons--*]），禁止内联 <svg>");
}

// 购物车探测逻辑单元验证：覆盖全局禁用、非专业版与可用态（动态导入真实 TS 源模块）
const { startShopCartIndicator } = await import("../src/common/js/shop-cart-indicator.ts");

async function runCartIndicatorScenario(name, {
  pathname = "/", authenticated = true, guestBadge = true, initialAvail = "1", fetchImpl,
}) {
  const makeClassList = () => {
    const set = new Set();
    return {
      add: (c) => set.add(c),
      remove: (c) => set.delete(c),
      toggle: (c, force) => (force === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : force ? set.add(c) : set.delete(c)),
      contains: (c) => set.has(c),
    };
  };
  const makeLink = (inDock) => {
    const attrs = new Map([["href", "/shop/cart"]]);
    const badge = {
      hidden: true,
      textContent: "",
      classList: makeClassList(),
      get offsetWidth() { return 0; },
    };
    return {
      hidden: true,
      dataset: { authenticated: String(authenticated), shopGuestBadge: String(guestBadge) },
      classList: makeClassList(),
      closest: (sel) => (sel === "[data-sky-dock]" && inDock ? {} : null),
      getAttribute: (k) => attrs.get(k) ?? null,
      setAttribute: (k, v) => attrs.set(k, String(v)),
      removeAttribute: (k) => attrs.delete(k),
      querySelectorAll: (sel) => (sel === "[data-shop-cart-count]" ? [badge] : []),
      _badge: badge,
      _attrs: attrs,
    };
  };
  const headerLink = makeLink(false);
  const dockLink = makeLink(true);
  const links = [headerLink, dockLink];
  const store = new Map(initialAvail ? [["sky-shop-cart-available", initialAvail]] : []);
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevFetch = globalThis.fetch;
  globalThis.window = {
    location: { origin: "http://localhost:8090", href: `http://localhost:8090${pathname}`, pathname },
    sessionStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    addEventListener: () => {},
  };
  globalThis.document = {
    querySelectorAll: (sel) => (sel === "[data-shop-cart-link]" ? links : []),
    addEventListener: () => {},
  };
  globalThis.fetch = fetchImpl;
  try {
    startShopCartIndicator();
    const initiallyHidden = links.every((link) => link.hidden);
    await new Promise((resolve) => setTimeout(resolve, 25));
    return { headerLink, dockLink, store, initiallyHidden };
  } catch (err) {
    failures.push(`购物车指示器场景「${name}」异常：${err?.message || err}`);
    return null;
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
    globalThis.fetch = prevFetch;
  }
}

{
  const requested = [];
  const res = await runCartIndicatorScenario("后台勾选禁用商城功能", {
    fetchImpl: async (url) => {
      requested.push(String(url));
      if (String(url).includes("/actuator/globalinfo")) {
        return { ok: true, status: 200, json: async () => ({ shopDisabled: true }) };
      }
      throw new Error(`禁用后不应继续请求 ${url}`);
    },
  });
  if (res) {
    expect("shop-cart-indicator.ts", res.initiallyHidden, "陈旧会话缓存不得使购物车入口在探测前闪现");
    expect("shop-cart-indicator.ts", res.headerLink.hidden === true && res.dockLink.hidden === true, "禁用商城后必须隐藏所有购物车入口");
    expect("shop-cart-indicator.ts", !res.store.has("sky-shop-cart-available"), "禁用商城后必须清理会话缓存");
    expect("shop-cart-indicator.ts", requested.length === 1 && requested[0].includes("/actuator/globalinfo"), "禁用判定只应访问 globalinfo，不产生 404 请求");
  }
}

{
  const requested = [];
  const res = await runCartIndicatorScenario("非专业版无 shopDisabled 与 commercial 激活", {
    initialAvail: "",
    fetchImpl: async (url) => {
      requested.push(String(url));
      if (String(url).includes("/actuator/globalinfo")) {
        return { ok: true, status: 200, json: async () => ({ siteTitle: "CE", activations: {} }) };
      }
      throw new Error(`非专业版不应产生多余请求 ${url}`);
    },
  });
  if (res) {
    expect("shop-cart-indicator.ts", res.headerLink.hidden === true, "非专业版不得显示购物车入口");
    expect("shop-cart-indicator.ts", requested.length === 1, "非专业版应在 globalinfo 阶段静默收敛");
  }
}

{
  const res = await runCartIndicatorScenario("商城正常开启且位于购物车页", {
    pathname: "/shop/cart",
    initialAvail: "",
    fetchImpl: async (url) => {
      if (String(url).includes("/actuator/globalinfo")) {
        return { ok: true, status: 200, json: async () => ({ shopDisabled: false }) };
      }
      if (String(url).includes("/shop/cart/items")) {
        return { ok: true, status: 200, json: async () => [{ quantity: 2 }, { quantity: 1 }] };
      }
      return { ok: false, status: 404 };
    },
  });
  if (res) {
    expect("shop-cart-indicator.ts", res.headerLink.hidden === false && res.headerLink._badge.textContent === "3", "商城启用且已登录时应展示实时角标 3");
    expect("shop-cart-indicator.ts", res.dockLink._attrs.get("aria-current") === "page", "位于 /shop/cart 时 Dock 购物车按钮应标记 aria-current=page");
    expect("shop-cart-indicator.ts", res.headerLink._attrs.get("aria-current") === "page", "位于 /shop/cart 时顶栏也应标记当前购物车页");
  }
}

{
  const res = await runCartIndicatorScenario("globalinfo 与 /shop/products 全部异常降级", {
    initialAvail: "1",
    fetchImpl: async () => {
      throw new TypeError("network down");
    },
  });
  if (res) {
    expect("shop-cart-indicator.ts", res.headerLink.hidden === true && !res.store.has("sky-shop-cart-available"), "探测异常时必须安全降级隐藏且零未捕获错误");
  }
}

for (const [guestCheckoutEnabled, guestBadge] of [[true, true], [false, true], [true, false]]) {
  const requested = [];
  const res = await runCartIndicatorScenario("游客结算与游客角标开关", {
    authenticated: false,
    guestBadge,
    fetchImpl: async (url) => {
      const { pathname } = new URL(url);
      requested.push(pathname);
      if (pathname === "/actuator/globalinfo") {
        return { ok: true, status: 200, json: async () => ({ shopDisabled: false }) };
      }
      if (pathname.endsWith("/ecommerceconfigs/shop")) {
        return { ok: true, status: 200, json: async () => ({ guestCheckoutEnabled }) };
      }
      if (pathname === "/shop/cart/items") {
        return { ok: true, status: 200, json: async () => [{ quantity: 2 }] };
      }
      throw new Error(`意外请求 ${url}`);
    },
  });
  if (!res) continue;
  const showBadge = guestCheckoutEnabled && guestBadge;
  expect("shop-cart-indicator.ts", !res.headerLink.hidden, "商城启用时保留游客购物车入口");
  expect("shop-cart-indicator.ts", res.headerLink._badge.hidden !== showBadge, "游客角标仅在两个开关同时开启时显示");
  expect("shop-cart-indicator.ts", requested.includes("/shop/cart/items") === showBadge, "关闭任一开关时不得查询游客购物车");
  if (!guestBadge) expect("shop-cart-indicator.ts", requested.length === 1, "关闭主题游客角标时无需探测游客结算设置");
}

if (failures.length > 0) {
  console.error(`商城模板契约验证失败（${failures.length} 项）：`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`商城模板与购物车入口契约验证通过：${modules.length} 个内容模块、官方交易组件、订单提交确认页与 7 组开关降级场景均符合契约。`);
}
