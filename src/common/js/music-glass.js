// A neutral map leaves the centre transparent. Only the rounded rim bends the backdrop.
const svgNS = "http://www.w3.org/2000/svg";
let lastMap;
let serial = 0;

function rimMap(width, height, radius) {
  const key = [width, height, radius].join("/");
  if (lastMap?.key === key) return lastMap;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width / 2);
  canvas.height = Math.ceil(height / 2);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const rim = Math.min(20, height / 7, width / 7);
  const pixels = ctx.createImageData(canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const px = (x + .5) * width / canvas.width - width / 2;
      const py = (y + .5) * height / canvas.height - height / 2;
      const dx = Math.abs(px) - width / 2 + radius;
      const dy = Math.abs(py) - height / 2 + radius;
      const corner = Math.hypot(Math.max(0, dx), Math.max(0, dy));
      const depth = radius - corner - Math.min(Math.max(dx, dy), 0);
      const bend = 127 * Math.max(0, 1 - Math.max(0, depth) / rim) ** 2.6;
      const nx = corner ? Math.max(0, dx) / corner : Number(dx >= dy);
      const ny = corner ? Math.max(0, dy) / corner : Number(dy > dx);
      const i = 4 * (y * canvas.width + x);
      pixels.data[i] = 128 - Math.sign(px) * nx * bend;
      pixels.data[i + 1] = 128 - Math.sign(py) * ny * bend;
      pixels.data[i + 2] = 128;
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  lastMap = { key, url: canvas.toDataURL(), scale: 1.25 * rim };
  return lastMap;
}

function node(parent, name, attributes) {
  const element = document.createElementNS(svgNS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  parent.append(element);
  return element;
}

export function mountMusicGlass(root) {
  if (!root || !/Chrom(?:e|ium)\//.test(navigator.userAgent) || !CSS.supports("backdrop-filter", 'url("#lens")')) return;
  if (!root.querySelector(".music-disc") && !document.querySelector(".sky-wallpaper, .sky-global-grid")) return;
  const pane = root.querySelector(".music-glass-pane");
  if (!pane) return;
  const accessibility = matchMedia("(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)");
  const svg = node(root, "svg", { width: 0, height: 0, "aria-hidden": "true", class: "music-optics" });
  const id = "sky-music-rim-" + ++serial;
  const filter = node(svg, "filter", { id, x: 0, y: 0, width: 1, height: 1, "color-interpolation-filters": "sRGB" });
  const image = node(filter, "feImage", { preserveAspectRatio: "none", result: "rim" });
  const bends = ["r", "g", "b"].map((channel, index) => {
    const bend = node(filter, "feDisplacementMap", { in: "SourceGraphic", in2: "rim", xChannelSelector: "R", yChannelSelector: "G" });
    const m = Array(20).fill(0);
    m[index * 6] = 1;
    m[18] = 1;
    node(filter, "feColorMatrix", { values: m.join(" "), result: channel });
    return bend;
  });
  node(filter, "feComposite", { in: "r", in2: "g", operator: "arithmetic", k2: 1, k3: 1, result: "rg" });
  node(filter, "feComposite", { in: "rg", in2: "b", operator: "arithmetic", k2: 1, k3: 1 });
  let revision = 0;
  let key;
  function refresh() {
    const generation = ++revision;
    const w = pane.offsetWidth, h = pane.offsetHeight;
    if (accessibility.matches || Math.min(w, h) < 32) {
      key = undefined;
      pane.style.removeProperty("--music-lens");
      return;
    }
    const map = rimMap(w, h, parseFloat(getComputedStyle(pane).borderTopLeftRadius) || 0);
    if (!map || map.key === key) return;
    const preload = new Image();
    preload.src = map.url;
    void preload.decode().then(() => {
      if (revision !== generation) return;
      image.setAttribute("href", map.url);
      bends.forEach((bend, i) => bend.setAttribute("scale", String(map.scale * [1.035, 1, .965][i])));
      pane.style.setProperty("--music-lens", 'url("#' + id + '")');
      key = map.key;
    }).catch(() => { /* Keep the CSS glass when image decoding is unavailable. */ });
  }
  const sizes = new ResizeObserver(refresh);
  sizes.observe(pane);
  accessibility.addEventListener("change", refresh);
  return () => {
    revision++;
    sizes.disconnect();
    accessibility.removeEventListener("change", refresh);
    pane.style.removeProperty("--music-lens");
    svg.remove();
  };
}

// Read the artwork already displayed. Cross-origin artwork keeps the theme's denser tint.
export function readMusicArtwork(img) {
  const canvas = document.createElement("canvas");
  canvas.width = 5;
  canvas.height = 3;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  try {
    ctx.drawImage(img, 0, 0, 5, 3);
    const pixels = ctx.getImageData(0, 0, 5, 3).data;
    const tones = [];
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] > 127) tones.push((.299 * pixels[i] + .587 * pixels[i + 1] + .114 * pixels[i + 2]) / 255);
    }
    if (tones.length < 5) return null;
    tones.sort((a, b) => a - b);
    const middle = tones.slice(2, -2);
    return { light: middle.reduce((a, b) => a + b, 0) / middle.length, texture: middle.at(-1) - middle[0] };
  } catch { return null; }
}
