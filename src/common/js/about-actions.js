const buttonFields = {
  primary_group: ["show_primary", "primary_text", "primary_link"],
  secondary_group: ["show_secondary", "secondary_text", "secondary_link"],
};

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Fill missing button fields from saved flat settings, copying only changed groups. */
export function withLegacyAboutActions(actions) {
  if (!isRecord(actions)) return actions;
  let result = actions;
  for (const [name, fields] of Object.entries(buttonFields)) {
    const group = actions[name] ?? {};
    if (!isRecord(group)) continue;
    const missing = fields.filter(key =>
      Object.hasOwn(actions, key) && actions[key] !== undefined &&
      (!Object.hasOwn(group, key) || group[key] === undefined),
    );
    if (!missing.length) continue;

    if (result === actions) result = { ...actions };
    const filled = { ...group };
    for (const key of missing) filled[key] = actions[key];
    result[name] = filled;
  }
  return result;
}
