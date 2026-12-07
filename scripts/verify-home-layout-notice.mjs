import assert from "node:assert/strict";
import test from "node:test";
import { homeLayoutNotice } from "../src/console/home-layout-notice.js";

const options = [
  { value: "heatmap", label: "热力图" },
  { value: "docs", label: "文档中心" },
  { value: "tabs_group", label: "文章与瞬间" },
  { value: "gallery", label: "图库" },
  { value: "links", label: "友链" },
];

function notice(selected, enabled) {
  return homeLayoutNotice({ selected, options, enabled });
}

test("空清单和仅含失效 ID 的清单优先提示添加模块", () => {
  for (const selected of [[], ["retired", { id: "removed" }, null]]) {
    assert.equal(notice(selected, { docs: true }), "请添加要显示的模块，或关闭「自定义模块布局」。");
  }
});

test("清单或候选模块尚未就绪时静默", () => {
  assert.equal(notice(null, { docs: true }), "");
  assert.equal(notice(undefined, { docs: true }), "");
  assert.equal(homeLayoutNotice({ selected: ["gallery"], options: [] }), "");
});

test("已开启但未加入的模块沿用原提示，兼容字符串与旧对象 ID", () => {
  assert.equal(
    notice(["heatmap", { id: "gallery" }], { heatmap: true, gallery: true, docs: true, links: true }),
    "文档中心、友链已开启，尚未加入首页模块布局。",
  );
});

test("已加入且明确关闭时按选项标签提示，两种方向可同时出现", () => {
  const selected = [{ id: "gallery" }, "gallery", { id: "retired" }];
  const closed = "图库已加入布局，尚未在「内容模块」中开启。";
  assert.equal(notice(selected, { gallery: false }), closed);
  assert.equal(notice(selected, { gallery: false, docs: true }), "文档中心已开启，尚未加入首页模块布局。" + closed);
});

test("未知或非布尔开关不触发任何方向的提示", () => {
  assert.equal(notice(["gallery"]), "");
  for (const state of [undefined, null, {}, 0, 1, "", "false", "true"]) {
    assert.equal(notice(["gallery"], { gallery: state, docs: state }), "");
  }
});

test("文章与瞬间使用组合后的三态，未知时仍提示其他模块的问题", () => {
  assert.equal(notice(["tabs_group"], { tabs_group: false }), "文章与瞬间已加入布局，尚未在「内容模块」中开启。");
  assert.equal(notice(["gallery"], { tabs_group: true }), "文章与瞬间已开启，尚未加入首页模块布局。");
  assert.equal(notice(["tabs_group"], { tabs_group: null, docs: true }), "文档中心已开启，尚未加入首页模块布局。");
});

test("按选项顺序列出已加入且关闭的模块，无关模块与就绪布局静默", () => {
  const enabled = { heatmap: false, docs: false, links: false, gallery: true, retired: true };
  assert.equal(
    notice(["links", "heatmap", { id: "docs" }, "gallery"], enabled),
    "热力图、文档中心、友链已加入布局，尚未在「内容模块」中开启。",
  );
  assert.equal(notice([{ id: "gallery" }, "retired"], enabled), "");
});

test("来自插件分组的商店精选提示正确的开启位置", () => {
  const withShop = [...options, { value: "shop", label: "商店精选", source: "插件 → 商城" }];
  assert.equal(
    homeLayoutNotice({ selected: ["gallery"], options: withShop, enabled: { gallery: true, shop: true } }),
    "商店精选已开启，尚未加入首页模块布局。",
  );
  assert.equal(
    homeLayoutNotice({ selected: ["gallery", "shop"], options: withShop, enabled: { gallery: true, shop: false } }),
    "商店精选已加入布局，尚未在「插件 → 商城」中开启。",
  );
  assert.equal(
    homeLayoutNotice({ selected: ["gallery", "shop"], options: withShop, enabled: { gallery: false, shop: false } }),
    "图库已加入布局，尚未在「内容模块」中开启。商店精选已加入布局，尚未在「插件 → 商城」中开启。",
  );
  assert.equal(
    homeLayoutNotice({ selected: ["gallery", "shop"], options: withShop, enabled: { gallery: true, shop: null } }),
    "",
  );
});
