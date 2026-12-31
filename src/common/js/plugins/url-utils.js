export function sameOriginUrl(value) {
  try {
    const url = new URL(value, location.href);
    if (url.origin === location.origin) return url;
  } catch {
    // The upstream asset declaration may be invalid.
  }
  return null;
}

export function normalizeHttpUrl(value) {
  const address = String(value ?? "").trim();
  if (!address) return "";
  try {
    const url = new URL(address);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

export function resolveHttpUrl(value, baseUrl) {
  const address = String(value ?? "").trim();
  if (!address) return "";
  try {
    const url = new URL(address, baseUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}
