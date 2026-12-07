export function homeLayoutNotice({ selected, options, enabled }) {
  if (!Array.isArray(selected) || !options?.length) return "";
  const ids = new Set(selected.map((item) => (typeof item === "string" ? item : item?.id)));
  if (!options.some(({ value }) => ids.has(value))) return "请添加要显示的模块，或关闭「自定义模块布局」。";

  const missing = [];
  const inactiveBySource = new Map();
  for (const { value, label, source = "内容模块" } of options) {
    const state = enabled?.[value];
    if (state === true && !ids.has(value)) missing.push(label);
    if (state === false && ids.has(value)) {
      const labels = inactiveBySource.get(source) ?? [];
      labels.push(label);
      inactiveBySource.set(source, labels);
    }
  }
  const messages = [];
  if (missing.length) messages.push(`${missing.join("、")}已开启，尚未加入首页模块布局。`);
  for (const [source, labels] of inactiveBySource) {
    messages.push(`${labels.join("、")}已加入布局，尚未在「${source}」中开启。`);
  }
  return messages.join("");
}
