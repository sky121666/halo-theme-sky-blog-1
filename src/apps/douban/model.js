/* @halo-contract plugin=plugin-douban surface=rest-api contract=1.2.6 */
/** Douban 1.2.6 exposes flat DTOs; older releases wrap these fields in spec/faves. */
export function normalizeDoubanItem(item) {
  const entry = item && typeof item === "object" ? item : {};
  const spec = entry.spec || entry;
  const favesScore = entry.favesScore ?? entry.faves?.score;
  return {
    ...spec,
    ...(favesScore != null ? { favesScore } : {}),
    favesCreateTime: entry.favesCreateTime ?? entry.faves?.createTime ?? "",
    favesRemark: entry.favesRemark ?? entry.faves?.remark ?? "",
  };
}
