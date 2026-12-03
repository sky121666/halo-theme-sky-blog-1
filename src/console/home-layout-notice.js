export function homeLayoutNotice({ selected, options, enabled }) {
  if (!Array.isArray(selected) || !options?.length) return "";
  const ids = new Set(selected.map((item) => (typeof item === "string" ? item : item?.id)));
  if (!options.some(({ value }) => ids.has(value))) return "请添加要显示的模块，或关闭「自定义模块布局」。";

  const missing = [];
  const inactive = [];
  for (const { value, label } of options) {
    const state = enabled?.[value];
    if (state === true && !ids.has(value)) missing.push(label);
    if (state === false && ids.has(value)) inactive.push(label);
  }
  const messages = [];
  if (missing.length) messages.push(`${missing.join("、")}已开启，尚未加入首页模块布局。`);
  if (inactive.length) messages.push(`${inactive.join("、")}已加入布局，尚未在「内容模块」中开启。`);
  return messages.join("");
}
