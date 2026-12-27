/* @halo-contract plugin=shiki surface=code-dom,script-injection contract=1.5.2 */
import { skyDebug } from "../debug.js";
import { sameOriginUrl } from "./url-utils.js";

export const SHIKI_SCRIPT_PATTERN = /^\/plugins\/shiki\/assets\/static\/shiki-code\.js$/;

export function readShiki(source) {
  if (!source.includes("renderCodeBlock(")) return undefined;
  const path = source.match(/from\s+(['"])([^'"]+\/shiki-code\.js(?:\?[^'"]*)?)\1/);
  if (!path) return undefined;
  const options = {};
  for (const name of ["lightTheme", "darkTheme", "variant", "fontSize"]) {
    const value = source.match(new RegExp(`(?:(['"])${name}\\1|\\b${name})\\s*:\\s*(['"])([^'"]+)\\2`));
    if (value) options[name] = value[3];
  }
  const excluded = source.match(/(?:(['"])excludedLanguages\1|\bexcludedLanguages)\s*:\s*\[([^\]]*)\]/)?.[2] || "";
  const excludedLanguages = Array.from(excluded.matchAll(/(['"])([^'"]+)\1/g), (item) => item[2].toLowerCase());
  return { path: path[2], options, excludedLanguages };
}

export async function renderExtraShiki(content, options, signal) {
  const url = sameOriginUrl(options.path);
  if (!url || !SHIKI_SCRIPT_PATTERN.test(url.pathname)) return;
  await import(/* @vite-ignore */ url.href);
  if (signal.aborted || !content.isConnected) return;
  for (const code of content.querySelectorAll("pre > code")) {
    if (code.closest("shiki-code") || !code.parentElement?.parentNode) continue;
    const lang = Array.from(code.classList).find((name) => /^(lang|language)-/.test(name));
    if (lang && options.excludedLanguages.includes(lang.replace(/^(lang|language)-/, "").toLowerCase())) continue;
    const block = document.createElement("shiki-code");
    for (const [name, value] of Object.entries(options.options)) {
      block.setAttribute(
        name.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase()),
        value,
      );
    }
    const pre = code.parentElement;
    pre.before(block);
    block.append(pre);
  }
}

export function isNestedShikiNode(node) {
  return node.localName === "shiki-code" && node.parentElement?.localName === "shiki-code";
}

/**
 * Shiki 1.5.2 在站内返回已含服务端 <shiki-code> 的正文时，会再次把其
 * 直属 pre 包成新的 <shiki-code>。仅保留持有真实 pre 的内层宿主，避免
 * 每次往返都新增一层 Shadow DOM 和重复渲染。
 */
export function normalizeNestedShikiBlocks(content) {
  if (!content) return;

  let normalizedCount = 0;
  let nestedBlocks = Array.from(content.querySelectorAll("shiki-code > shiki-code"));

  while (nestedBlocks.length > 0) {
    const previousCount = normalizedCount;
    nestedBlocks.forEach(function (inner) {
      const outer = inner.parentElement;
      if (outer?.tagName === "SHIKI-CODE" && outer.childElementCount === 1 && outer.firstElementChild === inner) {
        outer.replaceWith(inner);
        normalizedCount += 1;
      }
    });
    // 多子节点宿主不能安全解包；本轮无进展时保留原结构并停止。
    if (normalizedCount === previousCount) break;
    nestedBlocks = Array.from(content.querySelectorAll("shiki-code > shiki-code"));
  }

  if (normalizedCount > 0) {
    skyDebug.warn("shiki", "已归一化 重复代码块包装", { count: normalizedCount });
  }
}
