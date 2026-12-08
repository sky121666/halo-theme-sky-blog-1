/**
 * 天气联动背景效果渲染引擎（卡通真实感融合版 V3）
 */

import { skyDebug } from "../../common/js/debug.js";
import {
  DEFAULT_PHYSICS_DATA,
  WEATHER_CACHE_KEY,
  applyPhysicsVariables,
  defaultWeatherType,
  normalizeWeatherBg,
  readCachedWeatherRecord,
} from "./weather-state.js";

const WTLogger = {
  info: (...args) => {
    if (window.SYS_WEATHER_DEBUG) {
      skyDebug.log("weather-bg", ...args);
    }
  },
  warn: (...args) => skyDebug.warn("weather-bg", ...args),
};

const SVGS = {
  sunBody: `<svg viewBox="0 0 200 200" class="w-full h-full fill-current text-yellow-400">
              <circle cx="100" cy="100" r="60" />
              <g class="sun-face" fill="#cc9900">
                <circle cx="75" cy="90" r="8" />
                <circle cx="125" cy="90" r="8" />
                <path d="M70 120 Q100 145 130 120" stroke="#cc9900" stroke-width="6" fill="none" stroke-linecap="round" />
                <ellipse cx="60" cy="105" rx="6" ry="3" fill="#ff7e7e" opacity="0.6" />
                <ellipse cx="140" cy="105" rx="6" ry="3" fill="#ff7e7e" opacity="0.6" />
              </g>
            </svg>`,
  sunRays: `<svg viewBox="0 0 200 200" class="w-full h-full stroke-current text-yellow-400">
              <g stroke-width="12" stroke-linecap="round">
                <path d="M100 20 L100 0 M100 180 L100 200 M20 100 L0 100 M180 100 L200 100 M43 43 L29 29 M157 157 L171 171 M43 157 L29 171 M157 43 L171 29" />
              </g>
            </svg>`,
  moon: `<svg viewBox="0 0 200 200" class="w-full h-full fill-current text-yellow-100">
           <path d="M100 15 A 85 85 0 1 1 100 185 A 65 65 0 1 0 100 15 Z" />
           <circle cx="80" cy="80" r="12" fill="rgba(0,0,0,0.1)" />
           <circle cx="120" cy="120" r="8" fill="rgba(0,0,0,0.1)" />
           <circle cx="90" cy="140" r="5" fill="rgba(0,0,0,0.1)" />
         </svg>`,
  cloud: `<svg viewBox="0 0 25 25" class="w-full h-full fill-current">
            <path d="M19.5,10 C19.5,6.96 17.04,4.5 14,4.5 C11.6,4.5 9.55,6.03 8.8,8.2 C8.54,8.13 8.27,8.1 8,8.1 C5.24,8.1 3,10.34 3,13.1 C3,15.86 5.24,18.1 8,18.1 L19.5,18.1 C21.98,18.1 24,16.08 24,14 C24,11.92 21.98,10 19.5,10 Z" />
          </svg>`,
};

function buildDaytimeMeadow(effectLayer) {
  const sceneContainer = document.createElement("div");
  sceneContainer.className = "sunny-scene-container";

  const lawn = document.createElement("div");
  lawn.className = "sunny-lawn";
  sceneContainer.appendChild(lawn);

  for (let i = 0; i < 40; i++) {
    const blade = document.createElement("div");
    blade.className = "sunny-grass-blade";
    blade.style.left = `${Math.random() * 100}%`;
    blade.style.height = `${15 + Math.random() * 25}px`;
    blade.style.animationDelay = `${-Math.random() * 4}s`;
    lawn.appendChild(blade);
  }

  const flowerTypes = ["flower-type-tulip", "flower-type-daisy", "flower-type-sunflower"];
  for (let i = 0; i < 12; i++) {
    const flower = document.createElement("div");
    const typeClass = flowerTypes[Math.floor(Math.random() * flowerTypes.length)];
    flower.className = `sunny-flower-detailed ${typeClass}`;

    const head = document.createElement("div");
    head.className = "flower-head";
    flower.appendChild(head);

    flower.style.left = `${5 + Math.random() * 90}%`;
    flower.style.height = `${40 + Math.random() * 40}px`;
    flower.style.animationDelay = `${-Math.random() * 5}s`;
    flower.style.transform = `scale(${0.7 + Math.random() * 0.5})`;
    lawn.appendChild(flower);
  }

  effectLayer.appendChild(sceneContainer);
}

function createBokeh(effectLayer) {
  const bokeh = document.createElement("div");
  bokeh.className = "bokeh-particle";
  const size = 20 + Math.random() * 60;
  bokeh.style.cssText = `
    width: ${size}px; height: ${size}px;
    left: ${Math.random() * 100}%; top: ${Math.random() * 80}%;
    opacity: ${0.1 + Math.random() * 0.2};
    animation-duration: ${15 + Math.random() * 20}s;
    animation-delay: ${-Math.random() * 20}s;
  `;
  effectLayer.appendChild(bokeh);
}

function renderSunny(effectLayer) {
  buildDaytimeMeadow(effectLayer);

  const sunContainer = document.createElement("div");
  sunContainer.className = "sun-container";

  const rays = document.createElement("div");
  rays.className = "sun-rays";
  rays.innerHTML = SVGS.sunRays;
  sunContainer.appendChild(rays);

  const body = document.createElement("div");
  body.className = "sun-body";
  body.innerHTML = SVGS.sunBody;
  sunContainer.appendChild(body);

  const glow = document.createElement("div");
  glow.className = "sun-glow-outer";
  sunContainer.appendChild(glow);

  effectLayer.appendChild(sunContainer);

  for (let i = 0; i < 15; i++) {
    createBokeh(effectLayer);
  }
}

function createCartoonCloud(effectLayer, state, isNight) {
  const cloud = document.createElement("div");
  cloud.className = "cloud-cartoon " + (isNight ? "night" : "day");
  cloud.innerHTML = SVGS.cloud;

  const scale = 0.6 + Math.random() * 1.2;
  const top = 5 + Math.random() * 50;
  const windForce = state.windForce || 1.0;
  const baseDuration = 60 + (1.8 - scale) * 40 + Math.random() * 30;
  const duration = baseDuration / windForce;
  const opacity = isNight ? 0.3 + Math.random() * 0.2 : 0.85 + Math.random() * 0.15;
  const startOffset = Math.random() * 300;

  cloud.style.cssText = `
    top: ${top}%;
    left: 0;
    --cloud-scale: ${scale};
    --cloud-start-offset: ${startOffset}px;
    opacity: ${opacity};
    animation-duration: ${duration}s;
    animation-delay: ${-Math.random() * duration}s;
    z-index: ${20 + Math.floor(scale * 10)};
    color: ${isNight ? "#a0a4b8" : "#ffffff"};
  `;
  effectLayer.appendChild(cloud);
}

function renderMoon(effectLayer, isCloudy) {
  const moonContainer = document.createElement("div");
  moonContainer.className = "moon-container";
  if (isCloudy) moonContainer.classList.add("cloudy-moon");

  const moonIcon = document.createElement("div");
  moonIcon.className = "moon-icon";
  moonIcon.innerHTML = SVGS.moon;
  moonContainer.appendChild(moonIcon);

  const glow = document.createElement("div");
  glow.className = "moon-glow";
  moonContainer.appendChild(glow);

  effectLayer.appendChild(moonContainer);
}

function renderStars(effectLayer, count, isDim = false) {
  for (let i = 0; i < count; i++) {
    const star = document.createElement("div");
    star.className = "star";
    if (isDim) star.classList.add("dim");

    const size = 1 + Math.random() * 3;
    star.style.cssText = `
      width: ${size}px; height: ${size}px;
      left: ${Math.random() * 100}%; top: ${Math.random() * 60}%;
      animation-duration: ${2 + Math.random() * 3}s;
      animation-delay: ${-Math.random() * 3}s;
    `;
    effectLayer.appendChild(star);
  }
}

function renderNightSceneBase(effectLayer, reducedMotion = false) {
  const sceneContainer = document.createElement("div");
  sceneContainer.className = "night-scene-container";
  sceneContainer.id = "night-scene";
  const removalTimers = new Set();
  const scheduleRemoval = (element, delay) => {
    const timer = window.setTimeout(() => {
      removalTimers.delete(timer);
      element.remove();
    }, delay);
    removalTimers.add(timer);
  };

  ["sm-1", "sm-2"].forEach((mClass) => {
    const el = document.createElement("div");
    el.className = `spooky-mountain ${mClass}`;
    sceneContainer.appendChild(el);
  });

  for (let i = 0; i < 6; i++) {
    const tree = document.createElement("div");
    tree.className = "spooky-tree";
    const height = 180 + Math.random() * 100;
    const width = height * 0.6;
    tree.style.cssText = `
      left: ${-10 + Math.random() * 110}%;
      width: ${width}px;
      height: ${height}px;
      z-index: ${Math.round(2 + Math.random() * 2)};
      transform: scaleX(${Math.random() > 0.5 ? 1 : -1});
    `;
    sceneContainer.appendChild(tree);
  }

  effectLayer.appendChild(sceneContainer);
  if (reducedMotion) return;

  const createEyes = () => {
    if (document.hidden || !sceneContainer.isConnected) return;
    const eyes = document.createElement("div");
    const isYellow = Math.random() > 0.7;
    eyes.className = `spooky-eye-pair ${isYellow ? "eyes-yellow" : ""}`;
    eyes.style.left = `${Math.random() * 100}%`;
    eyes.style.bottom = `${20 + Math.random() * 100}px`;
    eyes.style.animationDelay = `${Math.random() * 2}s`;
    sceneContainer.appendChild(eyes);
    scheduleRemoval(eyes, 4000);
  };
  const eyeInterval = setInterval(createEyes, 2000);

  const createGhostFirefly = () => {
    if (document.hidden || !sceneContainer.isConnected) return;
    const fly = document.createElement("div");
    fly.className = "ghost-firefly";
    fly.style.left = `${Math.random() * 100}%`;
    fly.style.bottom = `${Math.random() * 50}%`;
    sceneContainer.appendChild(fly);
    scheduleRemoval(fly, 8000);
  };
  const fireflyInterval = setInterval(createGhostFirefly, 1500);

  sceneContainer._cleanup = () => {
    clearInterval(eyeInterval);
    clearInterval(fireflyInterval);
    removalTimers.forEach((timer) => window.clearTimeout(timer));
    removalTimers.clear();
  };
}

function renderCloudy(effectLayer, state, isNight, reducedMotion = false) {
  if (isNight) {
    renderNightSceneBase(effectLayer, reducedMotion);
    renderStars(effectLayer, 30, true);
    renderMoon(effectLayer, true);
  } else {
    buildDaytimeMeadow(effectLayer);
  }

  const cloudCount = isNight ? 5 : 8;
  for (let i = 0; i < cloudCount; i++) {
    createCartoonCloud(effectLayer, state, isNight);
  }
}

function renderNightClear(effectLayer, reducedMotion = false) {
  renderNightSceneBase(effectLayer, reducedMotion);
  renderStars(effectLayer, 50, true);
  renderMoon(effectLayer, false);
}

function renderFoggy(effectLayer, reducedMotion = false) {
  const sceneContainer = document.createElement("div");
  sceneContainer.className = "mist-scene-container";
  sceneContainer.id = "mist-scene";
  const animations = new Set();

  const sun = document.createElement("div");
  sun.className = "mist-sun";
  sceneContainer.appendChild(sun);

  ["m-1", "m-2", "m-3"].forEach((mClass) => {
    const el = document.createElement("div");
    el.className = `mist-mountain ${mClass}`;
    sceneContainer.appendChild(el);
  });

  ["t-1", "t-2", "t-3", "t-4"].forEach((tClass) => {
    const el = document.createElement("div");
    el.className = `mist-tree ${tClass}`;
    sceneContainer.appendChild(el);
  });

  const layerEls = [];
  ["mist-layer-2", "mist-layer-1", "mist-layer-3"].forEach((lClass) => {
    const el = document.createElement("div");
    el.className = `mist-fog-layer ${lClass}`;
    sceneContainer.appendChild(el);
    layerEls.push(el);
  });

  effectLayer.appendChild(sceneContainer);
  if (reducedMotion) return;

  const createFogPuff = () => {
    if (document.hidden || !sceneContainer.isConnected) return;
    const puff = document.createElement("div");
    puff.className = "mist-fog-puff";

    const size = Math.random() * 180 + 60;
    const topPos = Math.random() * 35 + 55;
    const duration = Math.random() * 10 + 12;
    const moveDistance = (Math.random() - 0.5) * 400;

    puff.style.cssText = `
      width: ${size}px; height: ${size}px;
      top: ${topPos}%; left: ${Math.random() * 100}%;
    `;

    const animation = puff.animate(
      [
        { transform: "translate(0, 0) scale(0.5)", opacity: 0 },
        { opacity: 0.5, offset: 0.2 },
        { opacity: 0.5, offset: 0.8 },
        { transform: `translate(${moveDistance}px, -80px) scale(1.8)`, opacity: 0 },
      ],
      {
        duration: duration * 1000,
        easing: "linear",
        fill: "forwards",
      },
    );

    sceneContainer.appendChild(puff);
    animations.add(animation);
    animation.onfinish = () => {
      animations.delete(animation);
      puff.remove();
    };
  };

  const puffInterval = setInterval(createFogPuff, 600);

  const handleParallax = (e) => {
    const x = e.clientX / window.innerWidth;
    if (layerEls[1]) layerEls[1].style.transform = `translateX(${-x * 50}px)`;
    if (layerEls[0]) layerEls[0].style.transform = `translateX(${x * 20}px) scaleX(-1)`;
    if (layerEls[2]) layerEls[2].style.transform = `translateX(${-x * 90}px)`;
  };
  document.addEventListener("mousemove", handleParallax, { passive: true });

  sceneContainer._cleanup = () => {
    clearInterval(puffInterval);
    document.removeEventListener("mousemove", handleParallax);
    animations.forEach((animation) => animation.cancel());
    animations.clear();
  };
}

function buildCartoonMeadowScene(groundProps) {
  const bgContainer = document.createElement("div");
  bgContainer.className = "rain-meadow-container";

  ["rm-hill-2", "rm-hill-1", "rm-hill-3"].forEach((cls) => {
    const hill = document.createElement("div");
    hill.className = `rain-meadow-hill ${cls}`;
    bgContainer.appendChild(hill);
  });
  groundProps.appendChild(bgContainer);

  const puddle = document.createElement("div");
  puddle.className = "rain-puddle";
  puddle.style.cssText = "width: 80px; height: 25px; left: 25%; bottom: 15px;";
  groundProps.appendChild(puddle);

  const road = document.createElement("div");
  road.className = "flat-rain-path";
  groundProps.appendChild(road);

  const house = document.createElement("div");
  house.className = "flat-rain-house";
  house.innerHTML = `<div class="house-chimney"></div><div class="house-window"></div>`;
  groundProps.appendChild(house);

  const lamp = document.createElement("div");
  lamp.className = "flat-rain-lamp";
  lamp.innerHTML = `<div class="lamp-head"></div><div class="lamp-light"></div>`;
  groundProps.appendChild(lamp);
}

function renderRainSystem(container, effectLayer, state, isStormy, reducedMotion = false) {
  for (let i = 0; i < (isStormy ? 8 : 5); i++) {
    createCartoonCloud(effectLayer, state, true);
  }

  const width = window.innerWidth;
  const baseCount = isStormy ? width / 10 : width / 25;
  const count = Math.min(isStormy ? 150 : 60, Math.max(20, Math.floor(baseCount)));

  const windForce = state.windForce || 1.0;
  const windForceX = state.windForceX || -1.0;

  const config = isStormy
    ? {
        count,
        speedBase: 14 * Math.max(1, windForce * 0.8),
        wind: 6 * windForceX,
        thickness: 3,
        color: "rgba(130, 180, 255, 0.8)",
      }
    : {
        count,
        speedBase: 8 * Math.max(1, Math.sqrt(windForce)),
        wind: 2 * windForceX,
        thickness: 2,
        color: "rgba(174, 217, 255, 0.6)",
      };

  const rainCanvas = document.createElement("canvas");
  rainCanvas.className = "rain-canvas";
  rainCanvas.id = "rain-canvas";
  effectLayer.appendChild(rainCanvas);

  const lightningCanvas = document.createElement("canvas");
  lightningCanvas.className = "lightning-canvas";
  lightningCanvas.id = "lightning-canvas";
  effectLayer.appendChild(lightningCanvas);

  const flashOverlay = document.createElement("div");
  flashOverlay.className = "flash-overlay";
  flashOverlay.id = "flash-overlay";
  effectLayer.appendChild(flashOverlay);

  const groundProps = document.createElement("div");
  groundProps.className = "rain-ground-props";
  buildCartoonMeadowScene(groundProps);
  effectLayer.appendChild(groundProps);

  const ctxRain = rainCanvas.getContext("2d");
  const ctxLight = lightningCanvas.getContext("2d");
  if (!ctxRain || !ctxLight) return;

  let w = 0;
  let h = 0;
  const drops = [];
  const splashes = [];
  let animationId = null;
  let nextLightningTime = 0;
  const effectTimers = new Set();
  const scheduleEffect = (callback, delay) => {
    const timer = window.setTimeout(() => {
      effectTimers.delete(timer);
      callback();
    }, delay);
    effectTimers.add(timer);
  };

  function resize() {
    w = rainCanvas.width = lightningCanvas.width = effectLayer.offsetWidth || window.innerWidth;
    h = rainCanvas.height = lightningCanvas.height = effectLayer.offsetHeight || window.innerHeight;
    drops.forEach((d) => {
      if (d.x > w) d.x = Math.random() * w;
    });
  }
  resize();

  let resizeTimeout;
  const handleResize = () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(resize, 200);
  };
  window.addEventListener("resize", handleResize);

  class Splash {
    constructor(x, y) {
      this.x = x;
      this.y = y;
      this.life = 8;
      this.particles = [];
      for (let i = 0; i < 3; i++) {
        this.particles.push({ vx: (Math.random() - 0.5) * 4, vy: -Math.random() * 3, px: 0, py: 0 });
      }
    }
    update() {
      this.life--;
      this.particles.forEach((p) => {
        p.px += p.vx;
        p.py += p.vy;
        p.vy += 0.3;
      });
    }
    draw() {
      const alpha = this.life / 8;
      ctxRain.fillStyle = `rgba(200, 230, 255, ${alpha})`;
      this.particles.forEach((p) => {
        ctxRain.beginPath();
        ctxRain.arc(this.x + p.px, this.y + p.py, 2, 0, Math.PI * 2);
        ctxRain.fill();
      });
    }
  }

  class Drop {
    constructor(randomY = false) {
      this.x = Math.random() * w;
      this.y = randomY ? Math.random() * h : -50;
      this.z = Math.random();
      this.speed = config.speedBase * (1 + this.z) + Math.random() * 2;
      this.len = 10 + this.z * 15;
      this.thick = config.thickness * (0.5 + this.z * 0.5);
      this.vx = config.wind * (1 + (1 - this.z));
    }
    update() {
      this.x += this.vx;
      this.y += this.speed;
      if (this.y > h - 40) {
        if (Math.random() > 0.85) splashes.push(new Splash(this.x, h - 40));
        this.reset();
      }
      if (this.x < 0) this.x = w;
      if (this.x > w) this.x = 0;
    }
    reset() {
      this.x = Math.random() * w;
      this.y = -50;
      this.z = Math.random();
      this.speed = config.speedBase * (1 + this.z) + Math.random() * 2;
    }
    draw() {
      ctxRain.beginPath();
      ctxRain.moveTo(this.x, this.y);
      ctxRain.lineTo(this.x - this.vx * 2, this.y - this.len);
      ctxRain.strokeStyle = config.color;
      ctxRain.lineWidth = this.thick;
      ctxRain.lineCap = "round";
      ctxRain.stroke();
    }
  }

  for (let i = 0; i < config.count; i++) drops.push(new Drop(true));

  if (reducedMotion) {
    container.classList.remove("weather-shake");
    flashOverlay.style.opacity = "0";
    ctxRain.clearRect(0, 0, w, h);
    drops.forEach((d) => d.draw());
    window.removeEventListener("resize", handleResize);
    return;
  }

  function drawLightningBolt() {
    ctxLight.clearRect(0, 0, w, h);
    ctxLight.beginPath();
    let x = w * 0.2 + Math.random() * w * 0.6;
    let y = 0;
    ctxLight.moveTo(x, y);

    while (y < h * 0.7) {
      x += (Math.random() - 0.5) * 80;
      y += 20 + Math.random() * 40;
      ctxLight.lineTo(x, y);
    }

    ctxLight.strokeStyle = "#fff";
    ctxLight.shadowBlur = 25;
    ctxLight.shadowColor = "#f1c40f";
    ctxLight.lineWidth = 3;
    ctxLight.stroke();
    ctxLight.shadowBlur = 0;

    scheduleEffect(() => ctxLight.clearRect(0, 0, w, h), 120);
  }

  function triggerLightning() {
    const isFierce = state.windForce > 2.0;

    flashOverlay.style.opacity = isFierce ? "0.9" : "0.6";
    scheduleEffect(() => {
      flashOverlay.style.opacity = "0";
    }, 80);
    scheduleEffect(() => {
      flashOverlay.style.opacity = isFierce ? "0.4" : "0.2";
    }, 120);
    scheduleEffect(() => {
      flashOverlay.style.opacity = "0";
    }, 200);

    if (isFierce) {
      container.classList.add("weather-shake");
      scheduleEffect(() => container.classList.remove("weather-shake"), 400);
    }

    drawLightningBolt();
  }

  function loop() {
    if (!rainCanvas.isConnected) return;

    if (!document.hidden) {
      ctxRain.clearRect(0, 0, w, h);
      drops.forEach((d) => {
        d.update();
        d.draw();
      });

      for (let i = splashes.length - 1; i >= 0; i--) {
        splashes[i].update();
        splashes[i].draw();
        if (splashes[i].life <= 0) splashes.splice(i, 1);
      }

      if (isStormy) {
        const now = Date.now();
        if (now > nextLightningTime) {
          triggerLightning();
          const baseInterval = Math.max(800, 2000 - (state.windForce - 1) * 400);
          nextLightningTime = now + baseInterval + Math.random() * 3000;
        }
      }
    }

    animationId = requestAnimationFrame(loop);
  }

  nextLightningTime = Date.now() + 1000;
  loop();

  const cleanupContainer = document.createElement("div");
  cleanupContainer.id = "rain-system";
  cleanupContainer.style.display = "none";
  cleanupContainer._cleanup = () => {
    cancelAnimationFrame(animationId);
    clearTimeout(resizeTimeout);
    effectTimers.forEach((timer) => window.clearTimeout(timer));
    effectTimers.clear();
    container.classList.remove("weather-shake");
    window.removeEventListener("resize", handleResize);
  };
  effectLayer.appendChild(cleanupContainer);
}

function renderSnowy(effectLayer, state) {
  const sceneContainer = document.createElement("div");
  sceneContainer.className = "snow-scene-container";

  ["sh-1", "sh-2"].forEach((hClass) => {
    const el = document.createElement("div");
    el.className = `snow-hill ${hClass}`;
    sceneContainer.appendChild(el);
  });

  const ground = document.createElement("div");
  ground.className = "snow-ground";
  sceneContainer.appendChild(ground);

  const igloo = document.createElement("div");
  igloo.className = "snow-igloo";
  const entrance = document.createElement("div");
  entrance.className = "snow-igloo-entrance";
  igloo.appendChild(entrance);
  sceneContainer.appendChild(igloo);

  ["sp-1", "sp-2", "sp-3"].forEach((pClass) => {
    const el = document.createElement("div");
    el.className = `snow-pine ${pClass}`;
    sceneContainer.appendChild(el);
  });

  effectLayer.appendChild(sceneContainer);

  const snowContainer = document.createElement("div");
  snowContainer.className = "snow-container";

  const windForce = state.windForce || 1.0;
  const windForceX = state.windForceX || -1.0;
  const windOffset = -20 * windForceX;

  for (let i = 0; i < 80; i++) {
    const flake = document.createElement("div");
    flake.className = "snow-flake-svg";

    const isLarge = Math.random() < 0.3;
    const size = isLarge ? 12 + Math.random() * 10 : 4 + Math.random() * 8;
    const baseDuration = isLarge ? 6 + Math.random() * 4 : 3 + Math.random() * 5;
    const duration = baseDuration / Math.max(0.5, Math.sqrt(windForce));

    flake.innerHTML =
      Math.random() > 0.4
        ? `<svg viewBox="0 0 24 24" class="w-full h-full fill-current"><circle cx="12" cy="12" r="8"/></svg>`
        : `<svg viewBox="0 0 24 24" class="w-full h-full stroke-current" stroke-width="2"><path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M4.93 19.07L19.07 4.93"/></svg>`;

    flake.style.cssText = `
      left: ${Math.random() * 100}%;
      width: ${size}px; height: ${size}px;
      opacity: ${isLarge ? 0.95 : 0.6 + Math.random() * 0.3};
      --wind-offset: ${windOffset}px;
      animation-duration: ${duration}s;
      animation-delay: ${-Math.random() * duration}s;
    `;
    snowContainer.appendChild(flake);
  }
  effectLayer.appendChild(snowContainer);
}

function setupScrollListener(container) {
  const scrollMask = container.querySelector(".scroll-mask");
  if (!scrollMask) return;
  let scrollFrame = null;
  const handleScroll = () => {
    if (scrollFrame !== null) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = null;
      scrollMask.style.opacity = window.scrollY > 50 ? "0.3" : "0";
    });
  };
  window.addEventListener("scroll", handleScroll, { passive: true });
  return () => {
    window.removeEventListener("scroll", handleScroll);
    if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
  };
}

/**
 * 挂载首页天气背景联动引擎，返回卸载清理函数。
 */
export function mountWeatherBackground() {
  WTLogger.info("init() 开始执行");
  const container = document.getElementById("weather-effect-root");
  if (!container) {
    WTLogger.info("weather-effect-root 元素不存在，背景类型未启用天气联动");
    return;
  }

  const effectLayer = container.querySelector(".weather-effect-layer");
  if (!effectLayer) {
    WTLogger.warn(".weather-effect-layer 不存在");
    return;
  }

  const state = {
    type: "sunny",
    temp: 20,
    windForce: 1.0,
    windForceX: -1.0,
  };

  function loadInitialWeather() {
    WTLogger.info("loadWeatherData() 读取 key:", WEATHER_CACHE_KEY);
    const data = readCachedWeatherRecord();
    if (data?.weatherBg) {
      state.type = normalizeWeatherBg(data.weatherBg);
      WTLogger.info("从缓存加载天气成功，type =", state.type);
      applyPhysicsVariables(container, data.weather || DEFAULT_PHYSICS_DATA, state);
      return;
    }
    state.type = defaultWeatherType();
    applyPhysicsVariables(container, DEFAULT_PHYSICS_DATA, state);
    WTLogger.info("无缓存，使用默认天气", state.type);
  }

  const reducedMotionQuery =
    typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

  function renderEffect() {
    const reducedMotion = reducedMotionQuery?.matches === true;
    Array.from(effectLayer.children).forEach((child) => child._cleanup?.());
    container.classList.remove("weather-shake");
    effectLayer.innerHTML = "";

    const weatherEffect = container.querySelector(".weather-effect");
    if (weatherEffect) {
      weatherEffect.className = "weather-effect weather-" + state.type;
      if (!weatherEffect.style.getPropertyValue("--wind-force")) {
        weatherEffect.style.setProperty("--wind-force", "1.0");
      }
    }

    const atmosphere = document.createElement("div");
    atmosphere.className = "atmosphere-glow";
    effectLayer.appendChild(atmosphere);

    switch (state.type) {
      case "sunny":
        renderSunny(effectLayer);
        break;
      case "cloudy":
        renderCloudy(effectLayer, state, false, reducedMotion);
        break;
      case "night-clear":
        renderNightClear(effectLayer, reducedMotion);
        break;
      case "night-cloudy":
        renderCloudy(effectLayer, state, true, reducedMotion);
        break;
      case "foggy":
        renderFoggy(effectLayer, reducedMotion);
        break;
      case "rainy":
        renderRainSystem(container, effectLayer, state, false, reducedMotion);
        break;
      case "snowy":
        renderSnowy(effectLayer, state);
        break;
      case "stormy":
        renderRainSystem(container, effectLayer, state, true, reducedMotion);
        break;
    }

    const bottomFade = document.createElement("div");
    bottomFade.className = "bottom-fade";
    effectLayer.appendChild(bottomFade);
  }

  loadInitialWeather();
  renderEffect();
  const cleanupScrollListener = setupScrollListener(container);

  const onMotionChange = () => renderEffect();
  if (reducedMotionQuery) {
    if (typeof reducedMotionQuery.addEventListener === "function") {
      reducedMotionQuery.addEventListener("change", onMotionChange);
    } else if (typeof reducedMotionQuery.addListener === "function") {
      reducedMotionQuery.addListener(onMotionChange);
    }
  }

  const weatherHandler = (event) => {
    const newBg = event.detail?.weatherBg;
    const rawData = event.detail?.rawData;
    WTLogger.info("收到 sky-weather-updated 事件", {
      weatherBg: newBg,
      hasWeatherData: Boolean(rawData),
    });
    if (!newBg) return;

    state.type = normalizeWeatherBg(newBg);
    if (rawData) applyPhysicsVariables(container, rawData, state);
    renderEffect();
  };
  window.addEventListener("sky-weather-updated", weatherHandler);

  return () => {
    WTLogger.info("执行 weather-effects cleanup");
    window.removeEventListener("sky-weather-updated", weatherHandler);
    if (reducedMotionQuery) {
      if (typeof reducedMotionQuery.removeEventListener === "function") {
        reducedMotionQuery.removeEventListener("change", onMotionChange);
      } else if (typeof reducedMotionQuery.removeListener === "function") {
        reducedMotionQuery.removeListener(onMotionChange);
      }
    }
    cleanupScrollListener?.();
    container.classList.remove("weather-shake");
    Array.from(effectLayer.children).forEach((child) => child._cleanup?.());
  };
}
