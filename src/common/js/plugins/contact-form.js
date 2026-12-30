/* @halo-contract plugin=PluginContactForm surface=custom:embed,custom:lifecycle contract=2.2.0 */
import { loadPluginScript } from "../plugin-assets.js";

const contactAsset = "/plugins/PluginContactForm/assets/static/contact-form-display.iife.js";
const contactPositions = new Set(["left_bottom", "left_center", "right_bottom", "right_center", "center"]);
const contactHosts = [
  "halo-contact-form",
  "halo-contact-form-single",
  "halo-contact-form-auto-loader",
  "halo-contact-form-auto-display",
  "halo-contact-form-floating",
  "halo-contact-form-popup",
  "halo-contact-form-trigger",
  "halo-contact-form-legacy",
  "halo-contact-form-toast",
  "halo-contact-form-toast-container",
]
  .map((tag) => `body > ${tag}`)
  .join(", ");

export const CONTACT_FORM_RESOURCE_PATTERNS = [
  /^\/plugins\/PluginContactForm\/assets\/static\/contact-form-(?:display|loader)\.iife\.js$/,
  /^\/contact-form\/embed\.js$/,
];

function extractJsonArray(source, startIndex) {
  if (source[startIndex] !== "[") return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return source.slice(startIndex, i + 1);
    }
  }
  return null;
}

export function readContacts(source) {
  const match = /(?:^|[;\r\n])\s*(?:(?:var|let|const)\s+|(?:window|globalThis)\.)autoContactFrom\s*=\s*/.exec(source);
  if (!match) return [];
  const data = extractJsonArray(source, match.index + match[0].length);
  if (!data) return [];
  try {
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function showContactForms(contacts, signal) {
  if (!customElements.get("halo-contact-form-auto-display")) await loadPluginScript(contactAsset);
  if (signal.aborted) return;
  const positions = new Map();
  let popup = false;
  for (const config of contacts) {
    const options = config?.displayFormConfig;
    const mode = options?.displayForm;
    if (mode !== "aside_button" && mode !== "page_popup") continue;
    let offset = 0;
    if (mode === "page_popup") {
      if (popup) continue;
      popup = true;
    } else {
      const rawPosition = options.displayPosition;
      const position = rawPosition && contactPositions.has(rawPosition) ? rawPosition : "right_center";
      offset = positions.get(position) || 0;
      positions.set(position, offset + 56);
    }
    const element = document.createElement("halo-contact-form-auto-display");
    element.style.setProperty("--halo-contact-form-stack-offset", offset + "px");
    element.config = config;
    document.body.append(element);
  }
}

export function cleanupContactFormHosts() {
  document.querySelectorAll(contactHosts).forEach((host) => host.remove());
  if ("autoContactFrom" in window) window.autoContactFrom = [];
  if ("contactFormTracking" in window) window.contactFormTracking = [];
}
