import { restoreTriggerFocus } from "../../common/js/modal-focus.js";
import { saveApplyFields } from "./application-fields.js";
import { copyText, parseLinksState, plainClick } from "./format.js";
import { isSameLinksResource } from "./history.js";

/**
 * 集中绑定友链中心 DOM 事件委托、弹窗关闭与 popstate 路由同步。
 * 所有监听器绑定共享 `signal`，离页自动解绑并清理复制提示定时器。
 */
export function bindLinksEvents({
  root,
  dock,
  mountedUrl,
  signal,
  motion,
  directory,
  feed,
  capabilities,
  state,
  dialogs,
  feedController,
  applyController,
  linkDialog,
  feedDialog,
  applyDialog,
  schedulePageTimer,
  toast,
  normalizeLocation,
  commitRoute,
  navigate,
  focusBoard,
  render,
}) {
  const siteCopyTimers = new Map();
  signal.addEventListener(
    "abort",
    () => {
      for (const timer of siteCopyTimers.values()) globalThis.clearTimeout(timer);
      siteCopyTimers.clear();
    },
    { once: true },
  );

  function followApplyDestination(link) {
    if (link.getAttribute("href")?.startsWith("#")) {
      const hash = new URL(link.href).hash;
      applyDialog?.close();
      commitRoute({}, { replace: true, announce: false });
      window.location.hash = hash;
    } else {
      window.location.assign(link.href);
    }
  }

  function handleViewAction(event, target) {
    const viewLink = target.closest("[data-links-view-link]");
    if (viewLink && plainClick(event)) {
      event.preventDefault();
      const view = viewLink.dataset.linksViewLink;
      navigate({ view: view === "links" ? null : view }, { announce: false, scroll: view === "board" });
      return true;
    }
    const applyOpener = target.closest("[data-apply-open]");
    if (applyOpener && (applyOpener.tagName !== "A" || plainClick(event))) {
      if (!applyDialog) return true;
      if (!applyDialog.open) {
        applyOpener.focus({ preventScroll: true });
        if (!dialogs.showDialog(applyDialog)) return true;
        state.applyReturnFocus = applyOpener;
        motion.revealDialog(applyDialog);
        applyController.renderApplyCapability();
        const initialFocus = state.applyComplete
          ? "[data-apply-receipt]"
          : state.applyDraft
            ? "[data-apply-output]"
            : "[autofocus]";
        applyDialog.querySelector(initialFocus)?.focus({ preventScroll: true });
      }
      event.preventDefault();
      return true;
    }
    return false;
  }

  document.addEventListener(
    "click",
    (event) => {
      if (!plainClick(event)) return;
      const link = event.target.closest?.("a[href]");
      if (
        !link ||
        root.contains(link) ||
        link.closest("[data-no-swup]") ||
        link.hasAttribute("download") ||
        (link.target && link.target.toLowerCase() !== "_self")
      ) {
        return;
      }
      let target;
      try {
        target = new URL(link.href, window.location.href);
      } catch {
        return;
      }
      if (
        target.hash ||
        !isSameLinksResource(mountedUrl, target.href) ||
        !isSameLinksResource(mountedUrl, window.location.href)
      ) {
        return;
      }
      event.preventDefault();
      commitRoute(parseLinksState(target), { scroll: true });
    },
    { capture: true, signal },
  );

  for (const type of ["load", "error"]) {
    root.addEventListener(type, (event) => feedController.syncFeedAvatar(event.target), { capture: true, signal });
  }
  for (const image of root.querySelectorAll("[data-feed-avatar-image]")) feedController.syncFeedAvatar(image);

  root.addEventListener(
    "click",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target || handleViewAction(event, target)) return;

      const viewTrigger = target.closest("[data-links-view-trigger]");
      if (viewTrigger && (viewTrigger.tagName !== "A" || plainClick(event))) {
        event.preventDefault();
        const view = viewTrigger.dataset.linksViewTrigger;
        if (viewTrigger.matches("[data-apply-receipt-return]") && state.applyResult === "added") {
          window.location.assign(viewTrigger.href);
          return;
        }
        commitRoute(view === "links" ? {} : { view }, { scroll: true, announce: false });
        if (view === "links") root.querySelector('[data-links-view-link="links"]')?.focus({ preventScroll: true });
        return;
      }

      const indexNavigation = target.closest(
        "[data-link-index-view], [data-link-index-page], [data-link-index-open-group], [data-link-index-return]",
      );
      if (indexNavigation && plainClick(event)) {
        event.preventDefault();
        const { linkIndexView, linkIndexPage, linkIndexOpenGroup } = indexNavigation.dataset;
        if (indexNavigation.hasAttribute("data-link-index-return")) {
          navigate({ view: null, group: null, q: null, directoryView: null, directoryPage: null, directoryStatus: null, link: null });
          directory?.restoreOverview?.({ focusFallback: true });
        } else if (linkIndexView) {
          navigate({
            view: null,
            directoryView: linkIndexView === "list" ? "list" : null,
            ...(!state.route.group ? { directoryPage: null, directoryStatus: null } : {}),
            link: null,
          });
        } else if (linkIndexOpenGroup) {
          directory?.rememberOverview?.(indexNavigation);
          navigate({ view: null, group: linkIndexOpenGroup, directoryPage: null, link: null });
          directory?.focusHeading?.();
        } else {
          navigate({ view: null, directoryPage: linkIndexPage, link: null });
          directory?.focusHeading?.();
        }
        return;
      }

      const groupFilter = target.closest("[data-link-group-filter]");
      if (groupFilter && plainClick(event)) {
        event.preventDefault();
        const group = groupFilter.dataset.linkGroupFilter === "all" ? null : groupFilter.dataset.linkGroupFilter;
        if (group) directory?.rememberOverview?.(groupFilter);
        else directory?.forgetOverview?.();
        navigate({ view: null, group, directoryPage: null, link: null });
        return;
      }

      const detailTrigger = target.closest("[data-link-detail-key]");
      if (detailTrigger && plainClick(event)) {
        event.preventDefault();
        detailTrigger.focus({ preventScroll: true });
        navigate({ view: null, link: detailTrigger.dataset.linkDetailKey });
        return;
      }

      const detailFeed = target.closest("[data-link-detail-feed]");
      if (detailFeed) {
        event.preventDefault();
        navigate(
          {
            view: "friends",
            linkName: detailFeed.dataset.linkDetailFeed,
            groupName: null,
            scope: null,
            itemId: null,
            link: null,
          },
          { announce: false },
        );
        return;
      }

      const feedScope = target.closest("[data-feed-scope]");
      if (feedScope) {
        event.preventDefault();
        if (feedScope.getAttribute("aria-pressed") === "true") return;
        navigate({ view: "friends", scope: feedScope.dataset.feedScope, itemId: null });
        return;
      }

      const feedSource = target.closest("[data-feed-source-action]");
      if (feedSource) {
        event.preventDefault();
        navigate({ view: "friends", linkName: feedSource.dataset.feedSourceAction, groupName: null, itemId: null });
        return;
      }

      if (target.closest("[data-feed-back], [data-feed-clear]")) {
        event.preventDefault();
        const scope = target.closest("[data-feed-back]") ? state.route.scope : null;
        navigate({ view: "friends", scope, groupName: null, linkName: null, itemId: null });
        const fallback = root.querySelector("[data-feed-group-filter]") || root.querySelector('[data-feed-scope="all"]');
        fallback?.focus({ preventScroll: true });
        return;
      }

      if (target.closest("[data-feed-load-more]")) {
        event.preventDefault();
        const request = feedController.activeFeedRequest();
        if (request && feed.hasNext) feedController.loadFeed(request, { replace: false });
        return;
      }

      if (target.closest("[data-feed-retry], [data-feed-more-retry]")) {
        event.preventDefault();
        const request = feedController.activeFeedRequest();
        if (request) feedController.loadFeed(request, { replace: feed.retryReplace, force: true });
        return;
      }

      const feedOpen = target.closest("[data-feed-open]");
      if (feedOpen) {
        event.preventDefault();
        feedOpen.focus({ preventScroll: true });
        navigate({ itemId: feedOpen.dataset.feedOpen });
        return;
      }

      const feedToggle = target.closest("[data-feed-toggle], [data-feed-detail-toggle]");
      if (feedToggle) {
        event.preventDefault();
        const item =
          feed.items.find((entry) => entry.id === feedToggle.dataset.feedId) ||
          state.feedDetails.get(feedToggle.dataset.feedId);
        const field = feedToggle.dataset.feedToggle || feedToggle.dataset.feedDetailToggle;
        if (!item) return;
        const next = field === "favorite" ? !item.favorite : field === "later" ? !item.readLater : !item.read;
        feedController.setFeedFlag(item.id, field, next);
        return;
      }

      const openDialogButton = target.closest("[data-links-open-dialog]");
      if (openDialogButton) {
        event.preventDefault();
        dialogs.showDialog(document.getElementById(openDialogButton.dataset.linksOpenDialog));
        return;
      }

      const copyButton = target.closest("[data-links-copy]");
      if (copyButton) {
        event.preventDefault();
        if (copyButton.hasAttribute("data-link-detail-copy")) {
          dialogs.copyLinkDetail(copyButton);
          return;
        }
        const label = copyButton.querySelector("[data-apply-site-copy-label]");
        const result = (message, type) => {
          if (signal.aborted) return;
          if (!label) return toast(message, type);
          const status = copyButton.closest("[data-apply-site-copy]")?.querySelector("[data-apply-site-copy-status]");
          label.textContent = message;
          if (status) status.textContent = message;
          globalThis.clearTimeout(siteCopyTimers.get(copyButton));
          const timer = globalThis.setTimeout(() => {
            label.textContent = label.dataset.applySiteCopyLabel;
            if (status) status.textContent = "";
            siteCopyTimers.delete(copyButton);
          }, 1800);
          siteCopyTimers.set(copyButton, timer);
        };
        copyText(copyButton.dataset.linksCopy || "", copyButton.closest("dialog") || undefined).then(
          () => result("已复制", "success"),
          () => result("复制失败", "error"),
        );
        return;
      }

      const switchType = target.closest("[data-apply-switch-type]");
      if (switchType) {
        const form = switchType.closest("[data-link-apply-form]");
        if (!form || state.applyBusy) return;
        const type = form.elements.namedItem("type");
        if (type.value === switchType.dataset.applySwitchType) return;
        type.value = switchType.dataset.applySwitchType;
        applyController.cancelApplyIdentification();
        saveApplyFields(form);
        for (const entry of form.querySelectorAll("[data-apply-field-error]")) entry.textContent = "";
        for (const entry of form.querySelectorAll('[aria-invalid="true"]')) entry.removeAttribute("aria-invalid");
        state.applyInvalidField = "";
        applyController.applyStatus("");
        applyController.showCaptchaError("");
        applyController.renderApplyCapability();
        root.querySelector("[data-apply-scroll]")?.scrollTo({ top: 0 });
        root.querySelector("[data-apply-dialog-title]")?.focus({ preventScroll: true });
        return;
      }

      if (target.closest("[data-apply-draft-edit]")) {
        state.applyDraft = false;
        root.querySelector("[data-links-board-draft]")?.setAttribute("hidden", "");
        applyController.applyStatus("");
        applyController.renderApplyReceipt();
        applyController.renderApplyCapability();
        root.querySelector("[data-apply-scroll]")?.scrollTo({ top: 0 });
        root.querySelector("#links-apply-url")?.focus({ preventScroll: true });
        return;
      }

      if (target.closest("[data-apply-again]")) {
        state.applyComplete = false;
        state.applyResult = "";
        state.captchaAttempted = false;
        applyController.renderApplyReceipt();
        applyController.renderApplyCapability();
        root.querySelector("[data-apply-scroll]")?.scrollTo({ top: 0 });
        root.querySelector('[data-link-apply-form] [name="url"]')?.focus({ preventScroll: true });
        return;
      }

      if (capabilities.canManage && target.closest("[data-apply-identify]:not([hidden]):not(:disabled)")) {
        event.preventDefault();
        applyController.identifyApplySite();
        return;
      }

      if (target.closest("[data-apply-captcha-refresh]")) {
        event.preventDefault();
        if (!state.applyBusy) applyController.refreshApplyCaptcha();
        return;
      }

      const draftAction = target.closest("[data-apply-copy], [data-apply-destination-fallback]");
      if (draftAction && (draftAction.tagName !== "A" || plainClick(event))) {
        event.preventDefault();
        if (draftAction.matches("[data-apply-destination-fallback]")) {
          followApplyDestination(draftAction);
          return;
        }
        const output = root.querySelector("[data-apply-markdown]");
        if (!output?.value) return;
        copyText(output.value, draftAction.closest("dialog") || undefined)
          .then(() => {
            if (signal.aborted || !applyDialog?.open || !state.applyDraft) return;
            if (draftAction.matches("[data-apply-board]") && root.dataset.linksCommentsEnabled === "true") {
              navigate({ view: "board" }, { scroll: true });
            } else if (draftAction.matches("[data-apply-destination]")) {
              followApplyDestination(draftAction);
            } else {
              applyController.applyStatus("申请内容已复制。", "success");
            }
          })
          .catch(() => {
            if (signal.aborted || !applyDialog?.open || !state.applyDraft) return;
            if (draftAction.matches("[data-apply-board]")) {
              navigate({ view: "board" }, { scroll: true });
              toast("复制失败，请在留言板手动复制申请内容。", "error");
              return;
            }
            const fallbackLink = root.querySelector("[data-apply-destination-fallback]");
            if (fallbackLink) fallbackLink.hidden = false;
            applyController.applyStatus("复制失败，已选中申请内容，可手动复制。", "error");
            output.focus();
            output.select();
          });
      }
    },
    { signal },
  );

  dock?.addEventListener(
    "click",
    (event) => {
      if (event.target instanceof Element) handleViewAction(event, event.target);
    },
    { signal },
  );

  root.addEventListener(
    "input",
    (event) => {
      const form = event.target.closest?.("[data-link-apply-form]");
      if (!form) return;
      const error = form.querySelector(`[data-apply-field-error="${CSS.escape(event.target.name || "")}"]`);
      if (error) error.textContent = "";
      if (state.applyInvalidField && event.target.name === state.applyInvalidField) {
        state.applyInvalidField = "";
        applyController.applyStatus("");
      }
      event.target.removeAttribute("aria-invalid");
      if (event.target.matches('[name="url"]')) applyController.cancelApplyIdentification();
      if (event.target.matches('[name="captchaCode"]')) applyController.showCaptchaError("");
      else saveApplyFields(form);
    },
    { signal },
  );

  root.addEventListener(
    "change",
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLSelectElement || target instanceof HTMLInputElement)) return;
      if (target.matches("[data-feed-group-filter]")) {
        navigate({ view: "friends", groupName: target.value, linkName: null, itemId: null });
      } else if (target.matches("[data-feed-filter]")) {
        const group = root.querySelector("[data-feed-group-filter]")?.value;
        navigate({
          view: "friends",
          groupName: target.value ? null : group,
          linkName: target.value,
          itemId: null,
        });
      } else {
        const form = target.closest("[data-link-apply-form]");
        if (form && !target.matches('[name="captchaCode"]')) saveApplyFields(form);
      }
    },
    { signal },
  );

  root.addEventListener(
    "submit",
    (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || !form.matches("[data-link-apply-form]")) return;
      event.preventDefault();
      applyController.submitApplyForm(form);
    },
    { signal },
  );

  root.addEventListener(
    "reset",
    (event) => {
      if (!(event.target instanceof HTMLFormElement) || !event.target.matches("[data-link-apply-form]")) return;
      applyController.cancelApplyIdentification();
      const form = event.target;
      schedulePageTimer(() => {
        for (const entry of form.querySelectorAll("[data-apply-field-error]")) entry.textContent = "";
        for (const entry of form.querySelectorAll('[aria-invalid="true"]')) entry.removeAttribute("aria-invalid");
        saveApplyFields(form);
        const status = root.querySelector("[data-apply-status]");
        if (status) status.hidden = true;
        applyController.renderApplyCapability();
      });
    },
    { signal },
  );

  linkDialog?.addEventListener(
    "close",
    () => {
      dialogs.resetDetailCopy();
      linkDialog.querySelector("[data-link-detail-more]")?.removeAttribute("open");
      if (!dialogs.consumeProgrammaticDialogClose(linkDialog) && state.route.link) {
        navigate({ link: null }, { announce: false });
      }
    },
    { signal },
  );

  for (const dialog of [linkDialog, feedDialog, applyDialog]) {
    dialog?.addEventListener(
      "submit",
      (event) => {
        if (event.target.method !== "dialog") return;
        event.preventDefault();
        motion.closeDialog(dialog);
      },
      { signal },
    );
    dialog?.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || event.isComposing || event.defaultPrevented || !dialog.open) return;
        event.preventDefault();
        const more = dialog.querySelector("[data-link-detail-more][open]");
        if (more) {
          more.removeAttribute("open");
          more.querySelector("summary")?.focus({ preventScroll: true });
          return;
        }
        motion.closeDialog(dialog);
      },
      { signal },
    );
  }

  feedDialog?.addEventListener(
    "close",
    () => {
      const programmatic = dialogs.consumeProgrammaticDialogClose(feedDialog);
      if (feedDialog.open) return;
      const previousFocus = state.feedReturnFocus;
      state.feedReturnFocus = null;
      if (!programmatic && state.route.itemId) navigate({ itemId: null }, { announce: false });
      // Native dialog focus restoration may target a row replaced while the
      // dialog was open. Restore only an orphaned/dialog focus, never another control.
      const active = document.activeElement;
      if (!active || active === document.body || feedDialog.contains(active)) {
        feedController.restoreFeedFocus(root.querySelector("[data-feed-list]"), previousFocus);
      }
    },
    { signal },
  );

  applyDialog?.addEventListener(
    "close",
    () => {
      if (applyDialog.open) return;
      state.captchaAttempted = false;
      state.captchaId = "";
      state.captchaController?.abort();
      state.captchaController = null;
      applyController.cancelApplyIdentification();
      applyController.showCaptchaError("");
      const active = document.activeElement;
      const opener = state.applyReturnFocus;
      state.applyReturnFocus = null;
      if (active === document.body || applyDialog.contains(active)) {
        restoreTriggerFocus(opener);
      }
    },
    { signal },
  );

  applyDialog?.querySelector("[data-apply-scroll]")?.addEventListener(
    "mousedown",
    (event) => {
      if (!plainClick(event)) return;
      // Let the click run before a focus change can scroll the WebKit dialog.
      if (event.target.closest?.("button:not(:disabled), a[href]")) event.preventDefault();
    },
    { signal },
  );

  window.addEventListener(
    "popstate",
    () => {
      if (!isSameLinksResource(mountedUrl, window.location.href)) return;
      if (applyDialog?.open) applyDialog.close();
      const focusFallback = Boolean(document.activeElement?.closest("[data-link-index-header], [data-link-index-list]"));
      normalizeLocation();
      render();
      if (state.route.view === "board") focusBoard();
      else directory?.restoreOverview?.({ focusFallback });
    },
    { signal },
  );
}
