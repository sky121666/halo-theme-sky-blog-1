import { accessIndicators } from "./access-state.js";
import { MANAGED_QUERY_KEYS } from "./history.js";

export const VALID_VIEWS = new Set(["friends", "apply", "board"]);
export const VALID_SCOPES = new Set(["all", "unread", "favorite", "later"]);
export const DIRECTORY_STATUSES = new Set([
  "unknown",
  ...Array.from(accessIndicators.keys(), (key) => key.toLowerCase()),
]);
export const PAGE_SIZE = 20;

export const LINK_FEED_API = "/apis/api.link.halo.run/v1alpha1/linkfeeds";
export const LINK_FEED_CONSOLE_API = "/apis/console.api.link.halo.run/v1alpha1/rss/items";
export const LINK_FEED_UNREAD_SUMMARY_API = `${LINK_FEED_CONSOLE_API}/-/unread-summary`;
export const LINK_DETAIL_API = "/apis/console.api.link.halo.run/v1alpha1/links/-/detail";
export const LINK_FEED_DISCOVERY_API = "/apis/console.api.link.halo.run/v1alpha1/rss/discovery";
export const LINK_AI_STATUS_API = "/apis/console.api.link.halo.run/v1alpha1/links/-/ai-status";
export const LINK_CORE_API = "/apis/core.halo.run/v1alpha1/links";
export const CURRENT_USER_API = "/apis/api.console.halo.run/v1alpha1/users/-";
export const USER_PERMISSIONS_API = "/apis/api.console.halo.run/v1alpha1/users";

export { MANAGED_QUERY_KEYS };
