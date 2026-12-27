/* @halo-contract plugin=ai-assistant surface=custom:summary,custom:rag,custom:lifecycle contract=3.1.0 */

const ragHosts = [
  "rag-ui",
  "halo-rag-ui",
  "rag-widget",
  "rag-chat-widget",
  "rag-search-widget",
  "ai-rag-widget",
  "ai-assistant-widget",
  "halo-ai-assistant",
  '[id^="rag-ui"]',
  '[id^="halo-ai-assistant"]',
  "[data-rag-ui]",
]
  .map((selector) => `body > ${selector}`)
  .join(", ");

export const AI_ASSISTANT_RESOURCE_PATTERNS = [
  /^\/plugins\/ai-assistant\/assets\/static\/ai-summary\/index\.js$/,
  /^\/plugins\/ai-assistant\/assets\/static\/rag-ui\/rag-ui\.js$/,
];

export function readOfficialModuleImports(source) {
  const imports = Array.from(source.matchAll(/(?:import\s+|import\s*\()(['"])([^'"]+)\1/g), (match) => match[2]);
  return imports.filter((path) => /^\/plugins\/ai-assistant\/assets\/static\/rag-ui\/rag-ui\.js(?:\?.*)?$/.test(path));
}

export function cleanupAiAssistantHosts() {
  document.querySelectorAll(ragHosts).forEach((host) => {
    host.close?.();
    host.remove();
  });
}
