/* @halo-contract plugin=plugin-katex surface=script-injection contract=3.0.0 */
import { skyDebug } from "./debug.js";

const ASSET_PATH = "/plugins/plugin-katex/assets/static/katex.min.js";
let loading;

function isOfficialAsset(source, document) {
  try {
    const url = new URL(source, document.baseURI);
    return url.origin === new URL(document.baseURI).origin && url.pathname === ASSET_PATH ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function findOfficialMathAsset(document = globalThis.document) {
  return Array.from(document.querySelectorAll("#swup script[src], head script[src]"))
    .map((script) => isOfficialAsset(script.src || script.getAttribute("src"), document))
    .find(Boolean);
}

function loadKatex(source, document, window) {
  if (typeof window.katex?.render === "function") return Promise.resolve(window.katex);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = source;
    script.async = true;
    let timer;
    const complete = (error) => {
      clearTimeout(timer);
      script.remove();
      if (error) reject(error);
      else resolve(window.katex);
    };
    script.addEventListener("load", () => complete(
      typeof window.katex?.render === "function" ? undefined : new Error("KaTeX API unavailable"),
    ), { once: true });
    script.addEventListener("error", () => complete(new Error("KaTeX asset failed")), { once: true });
    timer = setTimeout(() => complete(new Error("KaTeX asset timeout")), 10000);
    document.head.append(script);
  }).finally(() => { loading = undefined; });
  return loading;
}

export async function renderContentMath({
  content,
  source,
  signal,
  document = globalThis.document,
  window = globalThis.window,
} = {}) {
  const root = content || document.getElementById("article-content");
  if (!root || signal?.aborted) return;
  const asset = isOfficialAsset(source, document) || findOfficialMathAsset(document);
  if (!asset) return;
  // 3.0.0 的默认编辑器输出属性，及第三方编辑器配置中常见的 class
  // 选择器都保留在这里。已生成的 `.katex` 内容会在下方跳过，避免重入。
  const nodes = Array.from(root.querySelectorAll(
    "[math-inline], [math-display], .math-inline, .math-display",
  ));
  if (!nodes.some((node) => !node.querySelector(".katex, .katex-error"))) return;

  try {
    const katex = await loadKatex(asset, document, window);
    if (signal?.aborted || !root.isConnected) return;
    for (const node of nodes) {
      if (!node.isConnected || !root.contains(node) || node.querySelector(".katex, .katex-error")) continue;
      try {
        katex.render(node.innerText || node.textContent || "", node, {
          displayMode: node.hasAttribute("math-display") || node.classList.contains("math-display"),
          throwOnError: false,
        });
      } catch {
        skyDebug.warn("content-math", "公式渲染失败，保留正文");
      }
    }
  } catch {
    skyDebug.warn("content-math", "公式资源不可用，保留原文，下次进入时重试");
  }
}
