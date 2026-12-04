const coverSelector = "#page-header > img#page-cover";
const maxCoverWait = 1600;

// Swup clones the incoming document. Keep the actual loaded image for the first paint.
export function stagePageCover(content, destination, from = destination) {
  const template = content.querySelector(coverSelector);
  const src = template?.getAttribute("src");
  if (!src) return;
  let url;
  try {
    url = new URL(src, destination).href;
  } catch {
    return;
  }
  const srcset = template.getAttribute("srcset");
  const sameDirectory = new URL(".", new URL(from, destination)).href === new URL(".", destination).href;
  const previous = Array.from(document.querySelectorAll("#swup img[data-sky-cover-image]:not([hidden])"))
    .find((image) => {
      if (!image.complete || !image.naturalWidth || image.src !== url || image.closest("picture, [data-swup-persist]")) return false;
      if (image.crossOrigin !== template.crossOrigin || image.referrerPolicy !== template.referrerPolicy) return false;
      if (image.getAttribute("srcset") !== srcset) return false;
      return srcset ? sameDirectory && image.sizes === template.sizes && !!image.currentSrc : image.currentSrc === url;
    });

  // Only the inert response is changed. Direct visits still have a normal SSR image.
  template.removeAttribute("src");
  template.removeAttribute("srcset");
  const image = previous || document.importNode(template, false);
  let ready;
  let finish;
  let mounted = false;
  if (!previous) {
    if (srcset) image.setAttribute("srcset", srcset);
    image.src = url;
    if (image.decode) {
      ready = new Promise((resolve) => {
        // A stalled image must not hold up the text or the navigation indefinitely.
        const timer = setTimeout(() => {
          image.dataset.pageCoverDelayed = "";
          resolve();
        }, maxCoverWait);
        finish = () => {
          clearTimeout(timer);
          resolve();
        };
        const settle = () => {
          delete image.dataset.pageCoverDelayed;
          finish();
        };
        image.decode().then(settle, settle);
      });
    }
  }
  return {
    ready,
    mount(root) {
      const slot = root.querySelector(coverSelector);
      if (!slot) return;
      if (previous) {
        // Keep the decoded request, including for random/no-store cover URLs.
        // The destination owns the image semantics and styling.
        for (const name of image.getAttributeNames()) {
          if (name !== "src" && name !== "srcset" && !slot.hasAttribute(name)) image.removeAttribute(name);
        }
        for (const { name, value } of slot.attributes) {
          if (image.getAttribute(name) !== value) image.setAttribute(name, value);
        }
      }
      slot.replaceWith(image);
      mounted = true;
    },
    cancel() {
      if (!mounted && !previous) {
        image.removeAttribute("srcset");
        image.removeAttribute("src");
      }
      finish?.();
    },
  };
}
