import { accessIndicators, unknownAccessIndicator } from "./access-state.js";
import { applyLinksStateToUrl, copyText, formatDate, icon, normalizeHttpUrl } from "./format.js";

export function createLinksDialogs({ root, signal, motion, links, feedSources, feed, capabilities, state, onSetFeedFlag }) {
  const programmaticDialogCloses = new WeakMap();
  let detailCopy;
  let displayedLink;

  function resetDetailCopy() {
    if (!detailCopy) return;
    globalThis.clearTimeout(detailCopy.timer);
    detailCopy.originalIcon?.classList.remove("opacity-0");
    detailCopy.feedback?.remove();
    setText("[data-link-detail-copy-status]", "");
    detailCopy = undefined;
  }

  async function copyLinkDetail(button) {
    resetDetailCopy();
    const dialog = button.closest("dialog");
    const request = { key: state.route.link, originalIcon: button.querySelector("[data-copy-icon]") };
    detailCopy = request;
    const copied = await copyText(button.dataset.linksCopy, dialog).catch(() => false);
    // 同一个弹窗会复用到下一站点，只反馈当前站点的最后一次操作。
    if (detailCopy !== request || !dialog.open || state.route.link !== request.key) return;

    const label = button.getAttribute("aria-label") || button.textContent.trim();
    const feedback = icon(copied ? "icon-[heroicons--check] size-5 text-success" : "size-fit text-xs font-medium text-error");
    feedback.classList.add("absolute", "inset-y-0", "m-auto", request.originalIcon ? "inset-x-0" : "end-2");
    if (!copied) feedback.textContent = "重试";
    request.originalIcon?.classList.add("opacity-0");
    button.append(feedback);
    request.feedback = feedback;
    setText("[data-link-detail-copy-status]", label + (copied ? "，已复制" : "失败，请重试"));
    request.timer = globalThis.setTimeout(resetDetailCopy, copied ? 1800 : 3200);
  }

  signal.addEventListener("abort", resetDetailCopy, { once: true });

  function setText(selector, value) {
    const node = root.querySelector(selector);
    if (node) node.textContent = value || "";
  }

  function setLink(selector, href) {
    const node = root.querySelector(selector);
    if (!node) return;
    const value = normalizeHttpUrl(href);
    node.hidden = !value;
    if (value) node.href = value;
  }

  function showDialog(dialog) {
    if (!dialog) return false;
    if (dialog.open) return true;
    try {
      dialog.showModal();
    } catch {
      try {
        dialog.setAttribute("open", "");
      } catch {
        return false;
      }
    }
    return dialog.open;
  }

  function closeDialog(dialog) {
    if (!dialog?.open) return;
    programmaticDialogCloses.set(dialog, (programmaticDialogCloses.get(dialog) || 0) + 1);
    dialog.close();
  }

  function consumeProgrammaticDialogClose(dialog) {
    const count = programmaticDialogCloses.get(dialog) || 0;
    if (!count) return false;
    if (count === 1) programmaticDialogCloses.delete(dialog);
    else programmaticDialogCloses.set(dialog, count - 1);
    return true;
  }

  function syncLinkDialog() {
    const dialog = root.querySelector("[data-link-detail-dialog]");
    const link = links.get(state.route.link);
    if (detailCopy && detailCopy.key !== link?.key) resetDetailCopy();
    if (!link || (state.route.view && state.route.view !== "links")) {
      closeDialog(dialog);
      return;
    }
    const name = link.name || "未命名友链";
    const description = link.description || "";
    const groupLabel = link.groupLabel || "未分组";
    setText("[data-link-detail-name]", name);
    setText("[data-link-detail-description]", description);
    const descriptionNode = root.querySelector("[data-link-detail-description]");
    if (descriptionNode) descriptionNode.hidden = !description;
    setText("[data-link-detail-group]", groupLabel);
    setText("[data-link-detail-url]", link.url);
    const access = root.querySelector("[data-link-detail-access]");
    if (access) {
      access.hidden = root.dataset.linksStatusEnabled === "false";
      if (!access.hidden) {
        const [label, color] = accessIndicators.get(link.accessState) ?? unknownAccessIndicator;
        setText("[data-link-detail-status]", label);
        access.querySelector("[data-link-detail-status-dot]").className = `status status-sm ${color}`;
        const checked = access.querySelector("[data-link-detail-checked]");
        const time = checked?.querySelector("time");
        const date = formatDate(link.accessCheckedAt);
        if (checked) checked.hidden = !date;
        if (date && time) {
          time.dateTime = link.accessCheckedAt;
          time.textContent = date;
        }
      }
    }
    const backlink = root.querySelector("[data-link-detail-backlink-row]");
    if (backlink) {
      const backlinkLabel = {
        CHECKING: "检测中",
        FOUND: "已链回本站",
        MISSING: "未发现本站链接",
        FAILED: "暂时无法验证",
      }[link.backlinkState];
      backlink.hidden = root.dataset.linksStatusEnabled === "false" || !backlinkLabel;
      setText("[data-link-detail-backlink]", backlinkLabel);
    }
    const detailUrl = applyLinksStateToUrl(window.location.href, { link: link.key });
    detailUrl.hash = "";
    const copyValues = {
      name,
      url: link.url,
      description,
      group: groupLabel,
      site: [name, link.url, description].filter(Boolean).join("\n"),
      detail: detailUrl.href,
    };
    for (const button of root.querySelectorAll("[data-link-detail-copy]")) {
      const value = copyValues[button.dataset.linkDetailCopy] || "";
      button.dataset.linksCopy = value;
      button.hidden = !value;
    }
    setLink("[data-link-detail-visit]", link.url);
    const feedButton = root.querySelector("[data-link-detail-feed]");
    if (feedButton) {
      feedButton.hidden = !feedSources.has(link.key);
      feedButton.dataset.linkDetailFeed = link.key;
    }
    const previousImage = root.querySelector("[data-link-detail-logo]");
    const fallback = root.querySelector("[data-link-detail-logo-fallback]");
    if (previousImage) previousImage.alt = name;
    if (previousImage && previousImage.dataset.linkDetailLogoUrl !== link.logo) {
      // Give each request its own node so a late event from another selection
      // cannot replace the current logo or hide its fallback.
      const image = document.createElement("img");
      image.className = previousImage.className;
      image.width = previousImage.width;
      image.height = previousImage.height;
      image.setAttribute("data-link-detail-logo", "");
      image.dataset.linkDetailLogoUrl = link.logo;
      image.alt = name;
      image.hidden = true;
      if (fallback) fallback.hidden = false;
      image.onload = () => {
        if (signal.aborted || !image.isConnected) return;
        image.hidden = false;
        if (fallback) fallback.hidden = true;
      };
      image.onerror = () => {
        if (signal.aborted || !image.isConnected) return;
        image.hidden = true;
        if (fallback) fallback.hidden = false;
      };
      previousImage.replaceWith(image);
      if (link.logo) image.src = link.logo;
    }
    const opening = !dialog?.open;
    if (!showDialog(dialog)) return;
    // WebKit 可能让焦点留在 body，使 Escape 绕过面板的退场和键盘处理。
    if (opening && document.activeElement === document.body) {
      dialog.querySelector("[autofocus]")?.focus({ preventScroll: true });
    }
    // 只有目标变了才打断关闭。权限等异步刷新不应把同一条详情重新打开。
    if (opening || (displayedLink !== link.key && motion.isClosing(dialog))) motion.revealDialog(dialog);
    displayedLink = link.key;
  }

  function syncFeedDialog(request) {
    const dialog = root.querySelector("[data-feed-detail-dialog]");
    if (!capabilities.canReadFeed || signal.aborted) {
      state.feedDetails.clear();
      state.autoMarked.clear();
      state.feedFlagChanges?.clear();
      state.feedDetailItemId = "";
      closeDialog(dialog);
      return;
    }
    const item =
      request?.protectedMode && capabilities.canReadFeed
        ? feed.items.find((entry) => entry.id === state.route.itemId) || state.feedDetails.get(state.route.itemId)
        : null;
    if (
      !item ||
      !dialog?.isConnected ||
      !root.contains(dialog) ||
      !root.querySelector("[data-feed-detail-title]") ||
      !root.querySelector("[data-feed-detail-summary]") ||
      !root.querySelector("[data-feed-detail-visit]")
    ) {
      closeDialog(dialog);
      if (state.feedDetailItemId) state.autoMarked.delete(state.feedDetailItemId);
      state.feedDetailItemId = "";
      return;
    }
    setText("[data-feed-detail-title]", item.title || "未命名动态");
    const sourceName = feedSources.get(item.linkName)?.name;
    const byline = [sourceName, item.author].filter((label, index, names) => label && names.indexOf(label) === index);
    setText("[data-feed-detail-author]", byline.join(" · ") || "友链来源");
    setText("[data-feed-detail-time]", formatDate(item.publishedAt));
    setText("[data-feed-detail-summary]", item.summary || "暂无摘要，可前往原文阅读。");
    const time = root.querySelector("[data-feed-detail-time]");
    if (time) {
      time.dateTime = item.publishedAt || "";
      time.hidden = !item.publishedAt;
    }
    setLink("[data-feed-detail-visit]", item.url);
    for (const button of root.querySelectorAll("[data-feed-detail-toggle]")) {
      const field = button.dataset.feedDetailToggle;
      const active = field === "favorite" ? item.favorite : field === "later" ? item.readLater : item.read;
      const label =
        field === "favorite"
          ? active
            ? "取消收藏"
            : "收藏"
          : field === "later"
            ? active
              ? "移出稍后阅读"
              : "稍后阅读"
            : active
              ? "标记未读"
              : "标记已读";
      button.dataset.feedId = item.id;
      button.setAttribute("aria-pressed", String(active));
      button.setAttribute("aria-label", label);
      button.setAttribute("aria-disabled", String(state.feedActionBusy.has(`${item.id}:${field}`)));
      const labelNode = button.querySelector("[data-feed-detail-toggle-label]");
      if (labelNode) labelNode.textContent = label;
    }
    const opening = !dialog.open;
    if (!showDialog(dialog)) return;
    if (opening || (state.feedDetailItemId !== item.id && motion.isClosing(dialog))) motion.revealDialog(dialog);
    state.feedDetails.set(item.id, item);
    state.feedDetailItemId = item.id;
    if (!state.autoMarked.has(item.id) && (!item.read || item.readLater)) {
      state.autoMarked.add(item.id);
      if (!item.read) onSetFeedFlag(item.id, "read", true, { quiet: true });
      if (item.readLater) onSetFeedFlag(item.id, "later", false, { quiet: true });
    }
  }

  return {
    setText,
    setLink,
    showDialog,
    closeDialog,
    consumeProgrammaticDialogClose,
    copyLinkDetail,
    resetDetailCopy,
    syncLinkDialog,
    syncFeedDialog,
  };
}
