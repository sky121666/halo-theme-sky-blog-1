/* @halo-contract plugin=restricted-reading surface=custom:answer-dialog contract=1.10.0 */

const restrictionHosts = [
  "content-restrict-answer-modal",
  "content-restrict-base-modal",
  "content-restrict-loading",
  "content-restrict-mp-modal",
  "content-restrict-pay-modal",
  "content-restrict-toast",
  "content-restrict-toast-container",
]
  .map((tag) => `body > ${tag}`)
  .join(", ");

export const RESTRICTED_READING_RESOURCE_PATTERN =
  /^\/plugins\/restricted-reading\/assets\/static\/content-restrict-widget\.iife\.js$/;

export function mountRestrictedReadingThemeSync() {
  const syncRestrictedTheme = () => {
    const dark = document.documentElement.dataset.colorScheme === "dark";
    document.documentElement.classList?.toggle("color-scheme-dark", dark);
    document.querySelectorAll("content-restrict-widget").forEach((widget) => {
      widget.classList.toggle("color-scheme-dark", dark);
    });
    document.querySelectorAll(restrictionHosts).forEach((modal) => {
      modal.classList.toggle("color-scheme-dark", dark);
      modal.querySelectorAll("content-restrict-base-modal").forEach((inner) => {
        inner.classList.toggle("color-scheme-dark", dark);
      });
    });
  };
  const observer = new MutationObserver(syncRestrictedTheme);
  observer.observe(document.body, { childList: true });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-color-scheme"] });
  syncRestrictedTheme();

  return () => {
    observer.disconnect();
    document.querySelectorAll(restrictionHosts).forEach((modal) => {
      modal.close?.();
      modal.remove();
    });
  };
}
