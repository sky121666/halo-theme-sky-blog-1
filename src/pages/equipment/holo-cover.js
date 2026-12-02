// 只采样浏览器实际选中并已加载的图片。材质、懒加载和 srcset 仍由原节点管理。
export function detectPhotoCovers(root, signal) {
  const size = 16;
  const width = size + 2;
  let context;

  function edgeTint(data, y) {
    const rgb = [0, 0, 0];
    for (let x = 0; x < size; x++) {
      const offset = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel++) rgb[channel] += data[offset + channel];
    }
    return `rgb(${rgb.map((sum) => Math.round(sum / size)).join(" ")})`;
  }

  async function inspect(media, image) {
    const src = image.currentSrc || image.src;
    if (!src || !image.naturalWidth || !image.naturalHeight || signal.aborted) return;
    // 小尺寸透明图按源像素限制放大，留出的空间用于呈现材质。
    media.style.setProperty("--cover-max-width", `${Math.round(image.naturalWidth * 1.08)}px`);
    media.style.setProperty("--cover-max-height", `${Math.round(image.naturalHeight * 1.08)}px`);
    const wide = image.naturalWidth >= 1.45 * image.naturalHeight;
    if (wide) media.dataset.coverShape = "wide";
    if (media.hasAttribute("data-cover") && !wide) return;
    try {
      const { origin } = new URL(src, document.baseURI);
      if (origin === "null" || origin !== window.location.origin) return;
      await image.decode?.();
      if (signal.aborted || src !== (image.currentSrc || image.src)) return;

      if (context === undefined) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = size;
        context = canvas.getContext("2d", { willReadFrequently: true });
      }
      if (!context) return;
      context.clearRect(0, 0, width, size);
      context.drawImage(image, 0, 0, size, size);
      // 把原图四角采到右边，保住缩小时容易漏掉的透明边，同时不干扰居中计算。
      const corners = context.createPattern(image, "repeat");
      if (corners) {
        corners.setTransform({ e: size + 1, f: 1 });
        context.fillStyle = corners;
        context.fillRect(size, 0, 2, 2);
        context.fillStyle = "#000";
      }

      const { data } = context.getImageData(0, 0, width, size);
      let opaque = true;
      let left = size, top = size, right = 0, bottom = 0;
      for (let y = 0; y < size; y++) {
        const rowWidth = corners && y < 2 ? width : size;
        for (let x = 0; x < rowWidth; x++) {
          const alpha = data[(y * width + x) * 4 + 3];
          if (alpha < 250) opaque = false;
          if (x >= size || alpha < 48) continue;
          left = Math.min(left, x);
          top = Math.min(top, y);
          right = Math.max(right, x + 1);
          bottom = Math.max(bottom, y + 1);
        }
      }
      if (opaque) {
        media.dataset.cover = "photo";
        if (wide) {
          media.style.setProperty("--photo-top", edgeTint(data, 0));
          media.style.setProperty("--photo-bottom", edgeTint(data, size - 1));
        }
      } else if (right > left && bottom > top) {
        // 以透明图的实际主体居中，缩放上限也为悬停留出空间。
        const fraction = Math.max(right - left, bottom - top) / size;
        const x = (size - left - right) / 2;
        const y = (size - top - bottom) / 2;
        media.style.setProperty("--cutout-scale", Math.min(1.42, 1.08 / fraction).toFixed(3));
        media.style.setProperty("--cutout-x", `${Math.abs(x) <= 0.5 ? 0 : (100 * x) / size}%`);
        media.style.setProperty("--cutout-y", `${Math.abs(y) <= 0.5 ? 0 : (100 * y) / size}%`);
      }
    } catch (error) {
      // 同源地址也可能重定向到外站。重置画布可解除污染，供下一张同源图片复用。
      if (error?.name === "SecurityError" && context) context.canvas.width = width;
    }
  }

  for (const media of root.querySelectorAll(".holo-media")) {
    const image = media.querySelector(".holo-product img");
    if (!image) continue;
    if (image.complete && image.naturalWidth) void inspect(media, image);
    else image.addEventListener("load", () => void inspect(media, image), { once: true, signal });
  }
}
