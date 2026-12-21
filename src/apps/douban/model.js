/* @halo-contract plugin=plugin-douban surface=rest-api contract=1.2.7 */
/** Douban 1.2.7 returns flat DTOs. */
export function normalizeDoubanItem(item) {
  const entry = item && typeof item === "object" ? item : {};
  return {
    ...entry,
    favesCreateTime: entry.favesCreateTime ?? "",
    favesRemark: entry.favesRemark ?? "",
  };
}
