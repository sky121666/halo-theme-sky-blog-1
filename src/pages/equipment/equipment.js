import "./equipment.css";
import { createPage } from "../../common/js/page.js";
import { detectPhotoCovers } from "./holo-cover.js";
import { mountFolio } from "./equipment-folio.js";

const page = createPage();
page.onMount(mountFolio);
export const { mount, registerAlpine } = page;

const maxTilt = 12;
const restX = 34;
const restY = 22;
const lightDamping = 2 * Math.sqrt(160);
const lightProperties = ["--lx", "--ly", "--rx", "--ry", "--lit"];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const axis = (value) => ({ value, speed: 0 });
const arrows = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, -0.2], ArrowDown: [0, 0.2] };

function spring(axis, target, stiffness, damping, dt, min, max) {
  axis.speed += (stiffness * (target - axis.value) - damping * axis.speed) * dt;
  const next = axis.value + axis.speed * dt;
  axis.value = clamp(next, min, max);
  if (next !== axis.value) axis.speed = 0;
  if (!dt || (Math.abs(axis.value - target) < 0.015 && Math.abs(axis.speed) < 0.06)) {
    axis.value = target;
    axis.speed = 0;
    return false;
  }
  return true;
}

function steadyTilt(axis, dt) {
  axis.speed = 0;
  axis.value = dt ? axis.value * Math.exp(-24 * dt) : 0;
  if (Math.abs(axis.value) < .02) axis.value = 0;
  return axis.value !== 0;
}

function write(style, name, value, unit = "", digits = 2) {
  const text = value.toFixed(digits) + unit;
  if (style.getPropertyValue(name) !== text) style.setProperty(name, text);
}

function transform(motion, layer, value) {
  if (motion.transforms[layer] === value) return;
  motion[layer].transform = value;
  motion.transforms[layer] = value;
}

function resetSurface(motion) {
  motion.card.removeProperty("transform");
  motion.shadow.removeProperty("--shadow-x");
  motion.shadow.removeProperty("--shadow-y");
  motion.shadow.removeProperty("--shadow-on");
  for (const name of lightProperties) {
    motion.front.removeProperty(name);
    motion.back.removeProperty(name);
  }
}

function paintFace(face, x, y, lx, ly, strength) {
  write(face, "--rx", x, "deg");
  write(face, "--ry", y, "deg");
  write(face, "--lx", lx, "%");
  write(face, "--ly", ly, "%");
  write(face, "--lit", strength, "", 3);
}

function paint(motion, input, swayX, swayY, strength, dt, reading) {
  const aimed = input?.x != null;
  const reversed = motion.switch.checked;
  const rx = aimed ? (1 - 2 * input.y) * maxTilt : swayX;
  const ry = aimed ? (2 * input.x - 1) * maxTilt : swayY;
  const lx = aimed ? input.x * 100 : restX + swayY * 3;
  const ly = aimed ? input.y * 100 : restY - swayX * 3;
  // 两面共用倾角和弹簧。滚动资料时无回弹地收平，并固定当前光位。
  const tiltX = reading ? steadyTilt(motion.rx, dt) : spring(motion.rx, dt ? rx : 0, 140, 15, dt, -maxTilt, maxTilt);
  const tiltY = reading ? steadyTilt(motion.ry, dt) : spring(motion.ry, dt ? ry : 0, 140, 15, dt, -maxTilt, maxTilt);
  const lightX = spring(motion.lx, reading ? motion.lx.value : lx, 160, lightDamping, reading ? 0 : dt, 0, 100);
  const lightY = spring(motion.ly, reading ? motion.ly.value : ly, 160, lightDamping, reading ? 0 : dt, 0, 100);
  motion.on += (strength - motion.on) * (1 - Math.exp(-7 * dt));
  if (!dt || Math.abs(strength - motion.on) < 0.001) motion.on = strength;

  const x = motion.rx.value;
  const y = motion.ry.value;
  transform(motion, "card", dt ? `translateY(${(-Math.min(4, Math.hypot(x, y) * .32)).toFixed(2)}px) rotateX(${x.toFixed(2)}deg) rotateY(${y.toFixed(2)}deg)` : "");
  write(motion.shadow, "--shadow-x", -y * 1.8, "px");
  write(motion.shadow, "--shadow-y", x * 1.2, "px");
  write(motion.shadow, "--shadow-on", motion.on, "", 3);
  if (!reversed || motion.turning) paintFace(motion.front, x, y, motion.lx.value, motion.ly.value, motion.on);
  if (reversed || motion.turning) paintFace(motion.back, x, y, motion.lx.value, motion.ly.value, motion.on);
  return tiltX || tiltY || lightX || lightY || motion.on !== strength || motion.turning;
}

page.onMount(({ content, signal }) => {
  const root = content.querySelector("#equipment");
  const scenes = root?.querySelectorAll(".holo-scene");
  if (!scenes?.length || signal.aborted) return;
  detectPhotoCovers(root, signal);

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const visible = new Map();
  const motions = new Map();
  const options = { signal, passive: true };
  const sceneOf = (node) => node?.closest?.(".holo-scene");
  let foreground = false;
  let disposed = false;
  let pointer, focused, active, press, blockedClick, scrolling, scrollTimer;
  let preferPointer = true;
  let idle, preferredIdle, idleTime = 0;
  let frame = 0, last = 0;

  function wake() {
    if (!frame && foreground && motions.size && !signal.aborted) frame = requestAnimationFrame(tick);
  }

  function stopFrame() {
    if (frame) cancelAnimationFrame(frame);
    frame = last = 0;
  }

  function track(scene) {
    if (!motions.has(scene)) {
      motions.set(scene, {
        card: scene.querySelector(".holo-card").style, front: scene.querySelector(".holo-face").style,
        back: scene.querySelector(".holo-back").style, switch: scene.querySelector(".holo-switch"),
        shadow: scene.querySelector(".holo-shadow").style, transforms: {},
        rx: axis(0), ry: axis(0), lx: axis(restX), ly: axis(restY), on: 0,
      });
    }
    return motions.get(scene);
  }

  function tick(now) {
    frame = 0;
    const elapsed = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
    const dt = reduced.matches || !observer ? 0 : elapsed;
    last = now;
    if (active === pointer && pointer?.measure) {
      const box = pointer.scene.getBoundingClientRect();
      if (box.width && box.height) {
        pointer.x = clamp((pointer.clientX - box.left) / box.width, 0, 1);
        pointer.y = clamp((pointer.clientY - box.top) / box.height, 0, 1);
      }
      pointer.measure = false;
    }

    let swayX = 0, swayY = 0;
    if (idle) {
      idleTime += dt;
      swayX = 2.2 * Math.sin(.9 * idleTime + .6) + .8 * Math.sin(2.3 * idleTime);
      swayY = 3.2 * Math.sin(.7 * idleTime) + .9 * Math.sin(1.9 * idleTime + 1.2);
    }
    let moving = false;
    for (const [scene, motion] of motions) {
      const input = active?.scene === scene ? active : null;
      const swaying = scene === idle;
      const reading = scene === scrolling || (motion.switch.checked && press?.scene === scene && press.axis === "y");
      const strength = input ? 1 : swaying ? .42 : 0;
      const settling = paint(motion, input, swaying ? swayX : 0, swaying ? swayY : 0, strength, dt, reading);
      if (settling || swaying) moving = true;
      else if (!input && !reading) {
        resetSurface(motion);
        motions.delete(scene);
      }
    }
    if (moving) wake();
    else last = 0;
  }

  function canMove(scene) {
    return scene !== scrolling && !scene?.closest("[data-exhibit-swipe]") && !(press?.axis === "y" && press.scene === scene);
  }

  function available(input) {
    return input && canMove(input.scene) && (!observer || visible.has(input.scene)) ? input : null;
  }

  function select() {
    if (!foreground || signal.aborted) return;
    const next = preferPointer ? available(pointer) || available(focused) : available(focused) || available(pointer);
    if (next) preferredIdle = next.scene;
    if (active?.scene !== next?.scene) {
      active?.scene.removeAttribute("data-equipment-light");
      if (next) {
        track(next.scene);
        next.scene.setAttribute("data-equipment-light", "");
      }
    }
    active = next;
    const canSway = (scene) => visible.get(scene) >= .35 && canMove(scene);
    let nextIdle = null;
    if (!next && !reduced.matches && observer) {
      if (canSway(preferredIdle)) nextIdle = preferredIdle;
      else if (canSway(idle)) nextIdle = idle;
      else nextIdle = Array.from(visible.keys()).find(canSway);
    }
    if (nextIdle !== idle) {
      idle?.removeAttribute("data-equipment-idle");
      idle = nextIdle;
      idleTime = 0;
      if (idle) {
        idle.setAttribute("data-equipment-idle", "");
        track(idle);
      }
    }
    if (motions.size) wake();
    else stopFrame();
  }

  function aim(scene, event) {
    if (pointer?.scene !== scene) pointer = { scene };
    pointer.clientX = event.clientX;
    pointer.clientY = event.clientY;
    pointer.measure = true;
    preferPointer = true;
    select();
  }

  function releasePress() {
    const gesture = press;
    press = null;
    if (gesture?.captured && gesture.scene.hasPointerCapture(gesture.id)) gesture.scene.releasePointerCapture(gesture.id);
  }

  function dragAxis(event, threshold = 8) {
    const dx = Math.abs(event.clientX - press.x);
    const dy = Math.abs(event.clientY - press.y);
    if (!press.axis && Math.max(dx, dy) >= threshold) press.axis = dx > dy * 1.25 ? "x" : "y";
    return press.axis;
  }

  function move(event) {
    if (!foreground || !event.isPrimary || (press && press.id !== event.pointerId)) return;
    const scene = press?.scene || sceneOf(event.target);
    if (!scene || (!press && event.pointerType === "touch")) return;
    if (press) {
      const axis = dragAxis(event);
      if (axis === "y") {
        if (pointer) {
          pointer = null;
          select();
        }
        return;
      }
      // pan-y 由样式交给浏览器。确认横拖以后才捕获，轻点仍由正面的原生标签处理翻面。
      if (axis === "x" && !press.captured && event.isTrusted && !scene.hasPointerCapture(press.id)) {
        scene.setPointerCapture(press.id);
        press.captured = true;
      }
    }
    aim(scene, event);
  }

  root.addEventListener("change", (event) => {
    if (event.target.matches(".holo-switch")) {
      const scene = sceneOf(event.target);
      if (!event.target.checked && scrolling === scene) {
        clearTimeout(scrollTimer);
        scrolling = null;
      }
      track(scene);
      select();
    }
  }, { signal });
  function syncTurn(event) {
    if (event.propertyName !== "--folio-turn" || !event.target.matches(".holo-scene")) return;
    const motion = motions.get(event.target);
    if (!motion) return;
    motion.turning = event.type === "transitionrun";
    wake();
  }
  for (const event of ["transitionrun", "transitionend", "transitioncancel"]) {
    root.addEventListener(event, syncTurn, { signal });
  }
  root.addEventListener("pointerover", (event) => {
    if (!press && !sceneOf(event.target)?.contains(event.relatedTarget)) move(event);
  }, options);
  root.addEventListener("pointermove", move, options);
  root.addEventListener("pointerdown", (event) => {
    if (!foreground || !event.isPrimary || event.button !== 0) return;
    if (press && press.id !== event.pointerId) return;
    blockedClick = null;
    const scene = sceneOf(event.target);
    if (!scene || event.target.closest(".holo-back a, .holo-back label")) return;
    press = { scene, id: event.pointerId, x: event.clientX, y: event.clientY };
    aim(scene, event);
  }, options);
  root.addEventListener("pointerout", (event) => {
    if (!event.isPrimary || !pointer || pointer.scene.contains(event.relatedTarget)) return;
    if (sceneOf(event.target) !== pointer.scene || press?.axis === "x") return;
    if (press?.id === event.pointerId) releasePress();
    pointer = null;
    select();
  }, options);
  root.addEventListener("dragstart", (event) => {
    // 桌面浏览器可能先启动链接原生拖放，随后取消整个 pointer 手势。
    if (press?.scene.contains(event.target) && pointer?.scene === press.scene && dragAxis(pointer, 1) === "x") {
      event.preventDefault();
    }
  }, { signal });

  function endPress(event) {
    if (press?.id !== event.pointerId) return;
    const { scene } = press;
    if ((event.type === "pointerup" ? dragAxis(event) : press.axis) === "x") {
      blockedClick = { scene, until: performance.now() + 700 };
    }
    releasePress();
    if (event.type !== "pointerup" || event.pointerType !== "mouse" || !scene.matches(":hover")) pointer = null;
    select();
  }
  window.addEventListener("pointerup", endPress, options);
  window.addEventListener("pointercancel", endPress, options);
  root.addEventListener("click", (event) => {
    if (!blockedClick || event.detail === 0 || blockedClick.scene !== sceneOf(event.target)) return;
    const suppress = performance.now() <= blockedClick.until;
    blockedClick = null;
    if (suppress) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, { capture: true, signal });

  function focus(scene, keyboard = false) {
    // 焦点落在场景内的开关、链接或资料区即可。场景本身不可聚焦，不能用来判断 :focus-visible。
    if (!scene || !root.contains(scene) || (!keyboard && !document.activeElement?.matches(":focus-visible"))) focused = null;
    else if (focused?.scene !== scene) focused = { scene };
    preferPointer = pointer?.scene === scene;
    select();
  }
  root.addEventListener("focusin", (event) => focus(sceneOf(event.target)), options);
  root.addEventListener("focusout", (event) => {
    if (focused && !focused.scene.contains(event.relatedTarget)) focus(sceneOf(event.relatedTarget));
  }, options);
  root.addEventListener("keydown", (event) => {
    if (!foreground || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "Escape" && !Object.hasOwn(arrows, event.key)) return;
    const scene = sceneOf(event.target);
    if (!scene?.contains(document.activeElement) || scene.querySelector(".holo-switch").checked) return;
    if (focused?.scene !== scene) focus(scene, true);
    const offset = arrows[event.key];
    if (event.key === "Escape") {
      delete focused.x;
      delete focused.y;
    } else {
      const from = active?.scene === focused.scene ? active : focused;
      focused.x = clamp((from.x ?? 0.5) + offset[0], 0, 1);
      focused.y = clamp((from.y ?? 0.5) + offset[1], 0, 1);
    }
    event.preventDefault();
    preferPointer = false;
    select();
  }, { signal });

  function forget(scene) {
    const motion = motions.get(scene);
    if (motion) resetSurface(motion);
    motions.delete(scene);
    scene.removeAttribute("data-equipment-light");
    scene.removeAttribute("data-equipment-idle");
  }
  const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver((entries) => {
    if (disposed) return;
    for (const { target, isIntersecting, intersectionRatio } of entries) {
      if (isIntersecting && intersectionRatio >= 0.01) visible.set(target, intersectionRatio);
      else {
        visible.delete(target);
        if (pointer?.scene === target) pointer = null;
        if (press?.scene === target) releasePress();
        if (idle === target) idle = null;
        forget(target);
      }
    }
    select();
  }, { threshold: [0.01, 0.35] }) : null;
  for (const scene of scenes) observer?.observe(scene);

  function pause() {
    foreground = false;
    stopFrame();
    releasePress();
    clearTimeout(scrollTimer);
    pointer = focused = active = idle = blockedClick = scrolling = null;
    for (const scene of motions.keys()) forget(scene);
  }
  function resume() {
    if (disposed) return;
    foreground = !document.hidden && document.hasFocus();
    if (foreground) focus(sceneOf(document.activeElement));
    else pause();
  }
  reduced.addEventListener("change", select, options);
  content.addEventListener("sky:equipment-swipe-end", select, options);
  function remeasure() {
    if (pointer && pointer === active) {
      pointer.measure = true;
      wake();
    }
  }
  window.addEventListener("scroll", (event) => {
    const scene = event.target.matches?.(".exhibit-notes") ? sceneOf(event.target) : null;
    if (!scene || !scene.querySelector(".holo-switch").checked) {
      remeasure();
      return;
    }
    // 连续滚动资料时让卡片回正，停下后继续响应指针与待机动作。
    if (scrolling !== scene) {
      scrolling = scene;
      select();
    }
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      scrolling = null;
      if (pointer) pointer.measure = true;
      select();
    }, 220);
  }, { ...options, capture: true });
  window.addEventListener("resize", remeasure, options);
  document.addEventListener("visibilitychange", resume, options);
  window.addEventListener("blur", pause, options);
  window.addEventListener("focus", resume, options);
  window.addEventListener("pagehide", pause, options);
  window.addEventListener("pageshow", resume, options);
  function dispose() {
    if (disposed) return;
    disposed = true;
    observer?.disconnect();
    pause();
  }
  signal.addEventListener("abort", dispose, { once: true });
  resume();
  return dispose;
});
