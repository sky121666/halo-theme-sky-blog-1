export function readCapsuleLyrics(result) {
  const timed = [];
  for (const raw of String(result.formats?.yrc || "").split(/\r?\n/)) {
    const row = /^\[(\d+),(\d+)\](.*)$/.exec(raw);
    if (!row) continue;
    const marks = [...row[3].matchAll(/\((\d+),(\d+),\d+\)/g)];
    const words = marks.map((mark, i) => ({
      time: Number(mark[1]), end: Number(mark[1]) + Number(mark[2]),
      text: row[3].slice(mark.index + mark[0].length, marks[i + 1]?.index),
    }));
    if (!words.length) continue;
    timed.push({ time: Number(row[1]), end: Number(row[1]) + Number(row[2]), text: words.map(word => word.text).join(""), words });
  }
  if (timed.length) {
    timed.sort((a, b) => a.time - b.time);
    return timed.flatMap((row, i) => {
      const end = timed[i + 1]?.time;
      return end - row.end > 4500 ? [row, { time: row.end, end, interlude: true, text: "间奏" }] : [row];
    });
  }
  return (result.lines || []).filter(line => Number.isFinite(line.t) && typeof line.text === "string" && line.text.trim())
    .map(line => ({ time: line.t, text: line.text })).sort((a, b) => a.time - b.time);
}

function activeIndex(items, ms) {
  let lo = 0, hi = items.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (items[mid].time <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

function wordNodes(parent, row) {
  if (!row.words) { parent.textContent = row.text; return []; }
  const spans = row.words.map(word => {
    const el = document.createElement("span");
    el.className = "nc-word";
    el.textContent = word.text;
    return el;
  });
  parent.replaceChildren(...spans);
  return spans;
}

function breakDots(parent, label) {
  const dots = Array.from({ length: 3 }, () => document.createElement("b"));
  const group = document.createElement("span");
  group.className = "nc-break-dots";
  group.setAttribute("aria-hidden", "true");
  group.append(...dots);
  parent.replaceChildren(group);
  if (label) parent.append("间奏");
  return dots;
}

// Only the current line owns timed spans. The rest of the scrollback is plain text.
export function capsuleLyricsView({ lines, ticker, scroller }) {
  let rows = [], buttons = [], active = -1, word = -1, panelWords = [], stripWords = [];
  let traceShape = "", dots = [], centerFrame = 0;
  let lineLayer, stripTrack, stripOverflow = 0, lastOffset = 0;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  function shiftStrip(offset) {
    const next = Math.round(Math.min(stripOverflow, Math.max(0, offset)));
    if (next === lastOffset || !stripTrack) return;
    lastOffset = next;
    stripTrack.style.transform = `translateX(${-next}px)`;
  }
  function followWord() {
    const el = stripWords[word];
    if (el) shiftStrip(el.offsetLeft + el.offsetWidth / 2 - (ticker.clientWidth - 20) * .4);
  }
  function measureStrip() {
    if (!stripTrack || !ticker.clientWidth) return;
    stripOverflow = Math.max(0, stripTrack.offsetWidth - (ticker.clientWidth - 20));
    followWord();
  }
  function showStrip(row, fallback, interlude, animate) {
    const previous = lineLayer;
    const layer = document.createElement("span");
    layer.className = "nc-line";
    stripWords = [];
    stripTrack = undefined;
    lastOffset = stripOverflow = 0;
    if (interlude) {
      layer.dataset.interlude = "";
      layer.setAttribute("aria-label", "间奏");
      dots = breakDots(layer, false);
    } else {
      stripTrack = document.createElement("span");
      stripTrack.className = "nc-track";
      if (row) stripWords = wordNodes(stripTrack, row);
      else stripTrack.textContent = fallback;
      layer.append(stripTrack);
    }
    if (animate && previous && !reduced.matches) {
      previous.className = "nc-line nc-line-leave";
      previous.setAttribute("aria-hidden", "true");
      previous.addEventListener("animationend", () => previous.remove(), { once: true });
      layer.classList.add("nc-line-enter");
      ticker.replaceChildren(previous, layer);
    } else ticker.replaceChildren(layer);
    lineLayer = layer;
    measureStrip();
  }
  function load(next) {
    stopFollow();
    rows = next;
    active = word = -1;
    panelWords = stripWords = [];
    traceShape = "";
    lineLayer = stripTrack = undefined;
    ticker.replaceChildren();
    buttons = rows.map((row, i) => {
      const el = document.createElement("button");
      el.type = "button";
      el.dataset.row = String(i);
      el.tabIndex = i === 0 ? 0 : -1;
      if (row.interlude) {
        el.dataset.interlude = "";
        breakDots(el, true);
      } else el.textContent = row.text;
      return el;
    });
    lines.replaceChildren(...buttons);
    scroller.scrollTop = 0;
  }
  function focusRow(row) {
    const current = lines.querySelector('[tabindex="0"]');
    if (current) current.tabIndex = -1;
    row.tabIndex = 0;
  }
  function stopFollow() {
    cancelAnimationFrame(centerFrame);
    centerFrame = 0;
  }
  function center(smooth = false) {
    stopFollow();
    const el = buttons[Math.max(0, active)];
    if (!el || !scroller.clientHeight) return;
    const anchor = scroller.clientHeight * .36;
    scroller.style.setProperty("--nc-before", Math.max(0, anchor - buttons[0].offsetHeight / 2) + "px");
    scroller.style.setProperty("--nc-after", Math.max(0, scroller.clientHeight - anchor - buttons.at(-1).offsetHeight / 2) + "px");
    const target = () => Math.min(scroller.scrollHeight - scroller.clientHeight, Math.max(0, el.offsetTop + el.offsetHeight / 2 - anchor));
    if (!smooth || reduced.matches) { scroller.scrollTop = target(); return; }
    let last = performance.now(), pos = scroller.scrollTop;
    function advance(now) {
      const end = target(), delta = end - pos;
      if (Math.abs(delta) < .6) { scroller.scrollTop = end; return; }
      pos += delta * (1 - .89 ** (Math.max(1, now - last) / (1000 / 60)));
      last = now;
      scroller.scrollTop = pos;
      centerFrame = requestAnimationFrame(advance);
    }
    centerFrame = requestAnimationFrame(advance);
  }
  function update(ms, shape, autoCenter, fallback, scrubbing) {
    const index = activeIndex(rows, ms);
    const row = rows[index];
    const interlude = row?.interlude === true;
    const changed = index !== active || traceShape !== shape;
    if (changed) {
      const animate = traceShape === "capsule";
      const advance = traceShape === shape && index === active + 1 && active >= 0 && !scrubbing;
      const previousTabStop = lines.querySelector('[tabindex="0"]');
      if (buttons[active]) {
        buttons[active].removeAttribute("aria-current");
        if (rows[active].interlude) breakDots(buttons[active], true);
        else buttons[active].textContent = rows[active].text;
      }
      for (const i of [active - 1, active + 1]) buttons[i]?.removeAttribute("data-near");
      active = index; word = -1; traceShape = shape; dots = [];
      panelWords = stripWords = [];
      if (buttons[index]) {
        buttons[index].setAttribute("aria-current", "true");
        for (const i of [index - 1, index + 1]) buttons[i]?.setAttribute("data-near", "");
        if (shape === "expanded") {
          if (interlude) dots = breakDots(buttons[index], true);
          else panelWords = wordNodes(buttons[index], row);
        }
      }
      buttons[0]?.toggleAttribute("data-upcoming", index < 0);
      if (!lines.contains(document.activeElement)) {
        if (previousTabStop) previousTabStop.tabIndex = -1;
        if (buttons[Math.max(0, index)]) buttons[Math.max(0, index)].tabIndex = 0;
      }
      if (autoCenter && shape === "expanded") center(advance);
      if (shape === "capsule") showStrip(row ?? rows[0], fallback, interlude, animate);
    }
    if (!row) return;
    if (interlude) {
      const progress = Math.min(1, Math.max(0, (ms - row.time) / (row.end - row.time)));
      const fade = Math.min(1, (1 - progress) / .12);
      dots.forEach((dot, i) => {
        const step = Math.max(0, Math.min(1, progress * 3 - i));
        dot.style.opacity = String((.2 + step * .78) * fade);
        if (!reduced.matches) dot.style.transform = `scale(${(.72 + step * .36 + Math.sin(ms * .0034 - i * .9) * .12) * (.4 + .6 * fade)})`;
      });
      return;
    }
    if (!row.words) {
      const until = rows[index + 1]?.time;
      if (shape === "capsule" && stripOverflow && until > row.time && !reduced.matches) {
        shiftStrip(stripOverflow * (ms - row.time) / (until - row.time));
      }
      return;
    }
    const words = shape === "capsule" ? stripWords : panelWords;
    const current = activeIndex(row.words, ms);
    if (current !== word) {
      for (let i = Math.max(0, Math.min(current, word)); i <= Math.max(current, word); i++) {
        words[i]?.toggleAttribute("data-sung", i < current);
        words[i]?.toggleAttribute("data-current", i === current);
      }
      word = current;
      if (shape === "capsule") followWord();
    }
    if (words[current]) {
      const token = row.words[current];
      const fill = Math.min(1, Math.max(0, (ms - token.time) / Math.max(1, token.end - token.time)));
      const tokenStyle = words[current].style;
      tokenStyle.setProperty("--nc-fill", (fill * 100).toFixed(1) + "%");
      if (!reduced.matches) {
        const lift = Math.sin(fill * Math.PI);
        tokenStyle.setProperty("--nc-lift", (-1.8 * lift).toFixed(2) + "px");
        tokenStyle.setProperty("--nc-bloom", (6 * lift).toFixed(1) + "px");
      }
    }
  }
  return { load, center, stopFollow, update, measureStrip, focusRow, rowAt: index => rows[index] };
}
