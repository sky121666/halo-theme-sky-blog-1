const draftKey = "sky-links:application-draft";
const draftFields = [
  "type",
  "url",
  "displayName",
  "description",
  "logo",
  "email",
  "backlink",
  "groupName",
  "updateDescription",
  "rssUrl",
];

export function fillApplySubscriptions(form, addresses) {
  const input = form.elements.namedItem("rssUrl");
  if (input && addresses && !input.value.trim()) input.value = addresses;
}

export function mountApplyFields(form) {
  if (!form) return;
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftKey) || "null");
    if (saved) {
      for (const name of draftFields) {
        const input = form.elements.namedItem(name);
        if (input && typeof saved[name] === "string") input.value = saved[name];
      }
      form.elements.namedItem("type").value = saved.type === "update" ? "update" : "add";
    }
  } catch {
    // Form input still works if the browser disallows session storage.
  }
}

export function mountApplyAvatar(form, normalizeUrl, signal) {
  const avatar = form?.querySelector("[data-apply-avatar]");
  const dialog = form?.closest("dialog");
  if (!avatar || !dialog) return () => {};

  const image = avatar.querySelector("[data-apply-avatar-image]");
  const fallback = avatar.querySelector("[data-apply-avatar-fallback]");
  const letter = avatar.querySelector("[data-apply-avatar-letter]");
  const icon = avatar.querySelector("[data-apply-avatar-icon]");
  const status = form.querySelector("[data-apply-avatar-status]");
  const { displayName, url, logo, type } = form.elements;
  let source = "";
  let timer;

  function showFallback() {
    image.hidden = true;
    fallback.hidden = false;
    avatar.classList.add("avatar-placeholder");
  }

  function update(delay = 0) {
    const visible = dialog.open && !form.hidden && type.value === "add";
    if (visible) {
      const website = normalizeUrl(url.value);
      const host = website ? new URL(website).hostname.replace(/^www\./i, "") : "";
      const initial = Array.from(displayName.value.trim() || host)[0]?.toLocaleUpperCase() || "";
      letter.textContent = initial;
      letter.hidden = !initial;
      icon.hidden = Boolean(initial);
    }

    const next = visible ? normalizeUrl(logo.value) : "";
    if (source === next) return;
    source = next;
    globalThis.clearTimeout(timer);
    status.hidden = true;
    showFallback();
    image.removeAttribute("src");
    if (!source) return;
    if (delay) timer = globalThis.setTimeout(() => { image.src = next; }, delay);
    else image.src = next;
  }

  for (const event of ["load", "error"]) {
    image.addEventListener(event, () => {
      if (!source || !image.complete || image.getAttribute("src") !== source) return;
      if (image.currentSrc && image.currentSrc !== source) return;
      const loaded = image.naturalWidth > 0;
      image.hidden = !loaded;
      fallback.hidden = loaded;
      avatar.classList.toggle("avatar-placeholder", !loaded);
      status.hidden = loaded;
    }, { signal });
  }
  form.addEventListener("input", (event) => {
    if ([displayName, url, logo].includes(event.target)) update(220);
  }, { signal });
  dialog.addEventListener("close", () => update(), { signal });
  signal.addEventListener("abort", () => {
    globalThis.clearTimeout(timer);
    image.removeAttribute("src");
  }, { once: true });

  return update;
}

export function saveApplyFields(form) {
  try {
    const fields = Object.fromEntries(draftFields.map((name) => [name, form.elements.namedItem(name)?.value || ""]));
    if (fields.type !== "update" && Object.entries(fields).every(([name, value]) => name === "type" || !value.trim())) {
      sessionStorage.removeItem(draftKey);
    } else {
      sessionStorage.setItem(draftKey, JSON.stringify(fields));
    }
  } catch {
    // The active form remains the source of truth.
  }
}
