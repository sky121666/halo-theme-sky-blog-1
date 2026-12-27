export function sameOriginUrl(value) {
  try {
    const url = new URL(value, location.href);
    if (url.origin === location.origin) return url;
  } catch {
    // The upstream asset declaration may be invalid.
  }
  return null;
}
