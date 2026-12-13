// 光场只覆盖收藏台。每三个 CSS 像素采一个点，柔和的色边由浏览器放大。
const vertexSource = `
  attribute vec2 position;
  void main() { gl_Position = vec4(position, 0., 1.); }
`;
const fragmentSource = `
  precision highp float;
  uniform vec2 resolution, flow, tilt;
  float hash(vec2 p) {
    vec3 s = fract(vec3(p.xyx) * .1031);
    s += dot(s, s.yzx + 33.33);
    return fract((s.x + s.y) * s.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x),
               mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
  }
  float fbm(vec2 p) {
    float sum = 0., weight = .5;
    for (int i = 0; i < 4; ++i) {
      sum += weight * noise(p);
      p = mat2(1.6, 1.2, -1.2, 1.6) * p + vec2(1.9, 3.7);
      weight *= .5;
    }
    return sum;
  }
  void main() {
    vec2 p = (gl_FragCoord.xy - resolution * .5) / resolution.y * 1.25 + flow + tilt;
    vec2 q = vec2(fbm(p + flow), fbm(p + vec2(1.7, 9.2) - flow));
    vec2 r = vec2(fbm(p + 3.5*q + vec2(8.3, 1.5) + flow), fbm(p + 3.5*q + vec2(2.7, 8.4) - flow));
    float f = fbm(p + 3.5*r);
    float density = .72*f + .28*clamp(.8*length(r), 0., 1.);
    float luminance = mix(.10, .94, smoothstep(.22, .77, density));
    gl_FragColor = vec4(vec3(luminance), .84);
  }
`;

function createFluid(canvas) {
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const pos = gl.getAttribLocation(program, "position");
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  const [res, flow, tilt] = ["resolution", "flow", "tilt"].map((name) => gl.getUniformLocation(program, name));
  return {
    paint(time, x, y) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(res, canvas.width, canvas.height);
      gl.uniform2f(flow, .33 * Math.cos(time), .33 * Math.sin(time));
      gl.uniform2f(tilt, -.008 * y, .008 * x);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

export function mountAtmosphere(folio, signal, reduced) {
  const layer = folio.closest(".equipment-page").querySelector(".folio-atmosphere");
  const canvas = layer.querySelector("canvas");
  let face, mount, renderer, attempted = false, active = false, reading = false, disposed = false;
  let focused = document.hasFocus();
  let frame = 0, previous = 0, phase = .4;

  function select(leaf) {
    const scene = leaf.querySelector(".holo-scene");
    reading = scene.querySelector(".holo-switch").checked;
    face = scene.querySelector(reading ? ".holo-back" : ".holo-face").style;
    const nextMount = leaf.querySelector(".exhibit-mount");
    if (mount !== nextMount) {
      mount = nextMount;
      layer.dataset.finish = scene.dataset.finish;
      layer.dataset.style = scene.dataset.style;
      layer.style.setProperty("--custom-color", scene.style.getPropertyValue("--custom-color"));
      resize();
    }
    sync();
  }

  function draw(now) {
    frame = requestAnimationFrame(draw);
    if (now - previous < 32) return;
    const dt = previous ? Math.min((now - previous) / 1000, .1) : 1 / 30;
    previous = now;
    phase += dt * Math.PI / 20;
    // CSS 统一提供两种渲染路径的色光。WebGL 只在上面叠加缓慢流动的明暗纹理。
    renderer.paint(phase, parseFloat(face.getPropertyValue("--rx")) || 0, parseFloat(face.getPropertyValue("--ry")) || 0);
    layer.toggleAttribute("data-fluid", true);
  }

  function sync() {
    const live = active && !!face && !reading && !disposed && !document.hidden && focused && !reduced.matches;
    layer.toggleAttribute("data-moving", live);
    if (live && !attempted) {
      attempted = true;
      renderer = createFluid(canvas);
    }
    if (live && renderer && !frame) frame = requestAnimationFrame(draw);
    if (!live || !renderer) {
      cancelAnimationFrame(frame);
      frame = previous = 0;
      // 翻面与离开视口时留住最后一帧，静止阅读不会突然切换光场。
      if (!renderer || reduced.matches || disposed) layer.removeAttribute("data-fluid");
    }
  }

  function resize() {
    if (!mount) return;
    const root = layer.getBoundingClientRect();
    // 用静止的命中区域定位光源，避开翻页时正在旋转的实体卡。
    const bay = mount.parentElement.getBoundingClientRect();
    layer.style.setProperty("--light-x", (bay.left - root.left + bay.width / 2) + "px");
    layer.style.setProperty("--light-y", (bay.top - root.top + bay.height / 2) + "px");
    layer.style.setProperty("--light-width", mount.offsetWidth + "px");
    layer.style.setProperty("--light-height", mount.offsetHeight + "px");
    const w = Math.max(1, Math.min(420, Math.ceil(canvas.clientWidth / 3)));
    const h = Math.max(1, Math.min(360, Math.ceil(canvas.clientHeight / 3)));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  }
  const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(([entry]) => {
    active = entry.isIntersecting;
    sync();
  }) : null;
  observer?.observe(folio);
  const size = typeof ResizeObserver === "function" ? new ResizeObserver(resize) : null;
  size?.observe(layer);
  size?.observe(folio);
  resize();
  document.addEventListener("visibilitychange", sync, { signal });
  window.addEventListener("blur", () => {
    focused = false;
    sync();
  }, { signal });
  window.addEventListener("focus", () => {
    focused = true;
    sync();
  }, { signal });
  reduced.addEventListener("change", sync, { signal });
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    renderer = null;
    sync();
  }, { signal });
  canvas.addEventListener("webglcontextrestored", () => { attempted = false; sync(); }, { signal });
  return { select, dispose() {
    disposed = true;
    observer?.disconnect();
    size?.disconnect();
    sync();
    renderer?.dispose();
  } };
}
