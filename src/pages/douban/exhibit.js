import { normalizeDoubanItem } from "../../apps/douban/model.js";

export const MEDIA = {
  movie: { label: "影视", icon: "icon-[heroicons--film]", statuses: ["已看", "在看", "想看"] },
  book: { label: "图书", icon: "icon-[heroicons--book-open]", statuses: ["已读", "在读", "想读"] },
  music: { label: "音乐", icon: "icon-[heroicons--musical-note]", statuses: ["已听", "在听", "想听"] },
  game: { label: "游戏", icon: "icon-[heroicons--puzzle-piece]", statuses: ["已玩", "在玩", "想玩"] },
  drama: { label: "舞台剧", icon: "icon-[heroicons--ticket]", statuses: ["已看", "在看", "想看"] },
};

export function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

export function icon(className = "icon-[heroicons--archive-box]") {
  const element = createEl("span", `douban-icon ${className}`);
  element.setAttribute("aria-hidden", "true");
  return element;
}

function publicUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

function formatScore(value, maximum) {
  if (value == null || String(value).trim() === "") return "";
  const score = Number(value);
  return score > 0 && score <= maximum ? (score * (10 / maximum)).toFixed(1) : "";
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function recordFrom(item) {
  const spec = normalizeDoubanItem(item);
  const media = Object.hasOwn(MEDIA, spec.type) ? MEDIA[spec.type] : null;
  const genres = Array.isArray(spec.genres) ? spec.genres.filter(Boolean) : [];
  const subtitle = String(spec.cardSubtitle ?? "")
    .trim()
    .split(/\s+\/\s+/u);
  const intro = subtitle.filter((part) => {
    if (!part || part === String(spec.year)) return false;
    const words = part.split(/\s+/u);
    return words.length !== genres.length || !words.every((word) => genres.includes(word));
  });
  return {
    title: spec.name || "未命名条目",
    type: media ? spec.type : "",
    label: media?.label || spec.type || "作品",
    icon: media?.icon,
    poster: publicUrl(spec.poster),
    link: publicUrl(spec.link),
    year: spec.year || "",
    date: formatDate(spec.favesCreateTime),
    remark: String(spec.favesRemark ?? "").trim(),
    score: formatScore(spec.score, 10),
    personal: formatScore(spec.favesScore, 5),
    details: [spec.year, ...intro].filter(Boolean).join(" · "),
    summary: [spec.year, ...intro.slice(0, 2)].filter(Boolean).join(" · "),
    genres,
  };
}

function recordLink(record, className, text) {
  const link = createEl("a", className, text);
  link.href = record.link;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function createCover(record, { eager = false } = {}) {
  const cover = createEl("div", "douban-cover");
  cover.dataset.media = record.type;
  const fallback = createEl("div", "douban-cover-fallback");
  fallback.append(icon(record.icon), createEl("span", "", record.title));
  cover.append(fallback);

  if (!record.poster) {
    cover.classList.add("is-missing");
    return cover;
  }

  const img = createEl("img");
  img.alt = `${record.title} 封面`;
  img.loading = eager ? "eager" : "lazy";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.addEventListener(
    "error",
    () => {
      img.remove();
      cover.classList.add("is-missing");
    },
    { once: true },
  );
  img.src = record.poster;
  cover.append(img);
  return cover;
}

function scoreRow(record, compact = false) {
  const scores = createEl("div", "douban-scores");
  const appendScore = (value, label, personal = false) => {
    if (!value) return;
    const score = createEl("div", personal ? "douban-score douban-personal-score" : "douban-score");
    const number = createEl("strong", "", value);
    if (personal) {
      const star = createEl("sup", "", "★");
      star.setAttribute("aria-hidden", "true");
      number.append(star);
    }
    score.append(createEl("span", "douban-score-label", label), number);
    scores.append(score);
  };
  appendScore(record.score, compact ? "豆瓣" : "豆瓣评分");
  appendScore(record.personal, compact ? "我的" : "我的评分", true);
  return scores;
}

export function createCard(item, variant, openReader) {
  const record = recordFrom(item);
  const article = createEl("article", `douban-work douban-work-${variant}`);
  const coverLink = record.link ? recordLink(record, "douban-cover-link") : createEl("div", "douban-cover-link");
  if (record.link) coverLink.setAttribute("aria-label", `打开《${record.title}》原条目`);
  coverLink.append(createCover(record, { eager: variant !== "mini" && variant !== "list" }));

  const info = createEl("div", "douban-work-info");
  const title = createEl("h2");
  title.append(record.link ? recordLink(record, "", record.title) : record.title);
  const compact = variant === "mini";
  if (!compact) {
    const tag = createEl("span", "douban-type-pill");
    tag.append(icon(record.icon), createEl("span", "", [record.label, record.genres[0]].filter(Boolean).join(" · ")));
    info.append(tag);
  }
  info.append(title);
  const meta = compact ? [record.label, record.year].filter(Boolean).join(" · ") : record.summary;
  if (meta) info.append(createEl("p", "douban-meta", meta));
  if (record.score || record.personal) info.append(scoreRow(record, compact));
  if (record.remark && !compact) info.append(createEl("p", "douban-remark", record.remark));
  if (record.date && !compact) {
    const date = createEl("time", "douban-date", `${record.date} 收藏`);
    date.dateTime = record.date;
    info.append(date);
  }
  const reader = createEl("button", "douban-reader-link", "记录详情");
  reader.type = "button";
  reader.setAttribute("aria-label", `查看《${record.title}》完整记录`);
  reader.setAttribute("aria-haspopup", "dialog");
  reader.addEventListener("click", () => openReader(record));
  info.append(reader);
  article.append(coverLink, info);
  return article;
}

export function showReader(dialog, record) {
  dialog.querySelector("[data-douban-reader-title]").textContent = record.title;
  const content = dialog.querySelector("[data-douban-reader-content]");
  const layout = createEl("div", "douban-reader-grid");
  layout.append(createCover(record, { eager: true }));
  const info = createEl("div");
  info.append(createEl("p", "douban-meta", [record.label, record.details].filter(Boolean).join(" · ")));
  if (record.score || record.personal) info.append(scoreRow(record));
  if (record.date) info.append(createEl("p", "douban-date", `${record.date} 收藏`));
  if (record.genres.length) info.append(createEl("p", "douban-meta", record.genres.join(" · ")));
  if (record.link) {
    const link = recordLink(record, "btn btn-sm douban-source-link", "打开原条目");
    link.append(icon("icon-[heroicons--arrow-top-right-on-square]"));
    info.append(link);
  }
  layout.append(info);
  content.replaceChildren(layout);
  if (record.remark) content.append(createEl("p", "douban-reader-remark", record.remark));
  if (!dialog.open) dialog.showModal();
}
