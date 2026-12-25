import { getNode } from "@formkit/core";
import { keepControlVisible, mountKeyboardOrder } from "./settings-order.js";

const listSelector = "[data-sky-settings-array]";
// Halo 2.28 uses native buttons for modal rows and VAccordionItem triggers for item-form-mode="accordion".
const modalCardSelector = ".drag-handle + button";
const accordionCardSelector = ".array-accordion-item:not(.array-accordion-item--draft) button:has(.drag-handle)";
const cardSelector = `${modalCardSelector}, ${accordionCardSelector}`;
const editorSelector = '[role="dialog"]:has(form[id^="array-item-form-"])';
const inlineEditorFormSelector = '.array-accordion-item form[id^="array-item-form-"]';
const editSelector = "[data-sky-settings-array-edit]";
const addSelector = "[data-sky-settings-array-add]";
const removeSelector = "[data-sky-settings-array-remove]";
const nativeRemoveSelector =
  'button[aria-label="删除"], button[aria-label="Delete"], button[aria-label="Remove"], button[data-action="delete"], button[data-action="remove"]';
const actions = `${editSelector}, ${addSelector}, ${removeSelector}`;
const postListHosts = new Map([
  ["index", "首页"],
  ["category", "分类页"],
  ["tag", "标签页"],
]);
const postListStyleModes = new Map([
  ["inherit", "样式跟随上级"],
  ["custom", "自定义样式"],
]);
const postListCoverModes = new Map([
  ["inherit", "封面跟随上级"],
  ["off", "关闭替代封面"],
  ["missing_only", "无封面时替代"],
  ["always", "始终使用替代封面"],
]);

function isAccordionList(list, node) {
  return node?.props.itemFormMode === "accordion" || Boolean(list.querySelector(".array-accordion"));
}

function getListCards(list) {
  return [...list.querySelectorAll(cardSelector)].filter((card) => card.closest(listSelector) === list);
}

function getCardLabelContainer(card) {
  return card.matches(accordionCardSelector) ? card.querySelector(".drag-handle + span") || card : card;
}

function setCardLabels(card, labels) {
  const container = getCardLabelContainer(card);
  const spans = [...container.querySelectorAll(":scope > span")];
  while (spans.length < labels.length) {
    const span = container.ownerDocument.createElement("span");
    container.append(span);
    spans.push(span);
  }
  spans.forEach((span, index) => {
    const label = labels[index];
    if (label == null) span.remove();
    else if (span.textContent !== label) span.textContent = label;
  });
}

function syncPostListSummary(card, rule, arrayId) {
  if (!rule || !["post_list_suites", "post_list_overrides"].includes(arrayId)) return;
  const hostLabels = (rule.hosts || [rule.host]).filter(Boolean).map((host) => postListHosts.get(host) || host);
  const primary =
    arrayId === "post_list_suites" ? rule.title || "未命名的多类型共用规则" : hostLabels[0] || "未选择页面类型";
  const hosts = arrayId === "post_list_suites" && hostLabels.length ? `适用 ${hostLabels.join("、")}` : null;
  setCardLabels(
    card,
    [
      primary,
      hosts,
      postListStyleModes.get(rule.list_style_mode || "inherit"),
      postListCoverModes.get(rule.cover_mode || "inherit"),
    ].filter((label) => label != null),
  );
}

function syncMenu(card, rule, menus) {
  const container = getCardLabelContainer(card);
  const previous = container.querySelector("[data-sky-menu-summary]");
  if (rule?.override_menu !== true || rule.display === "off" || rule.display === false) {
    previous?.remove();
    return;
  }

  const name = menus.get(rule.dock_menu || "primary");
  const label = name ? `菜单 · ${name}` : "菜单已定制";
  if (previous) {
    if (previous.textContent !== label) previous.textContent = label;
    return;
  }

  const badge = container.ownerDocument.createElement("span");
  badge.setAttribute("data-sky-menu-summary", "");
  badge.textContent = label;
  container.append(badge);
}

export function mountSettingsArrays(form) {
  if (!form.querySelector(listSelector)) return;
  const { ownerDocument } = form;
  const listeners = new AbortController();
  const { signal } = listeners;
  const inlineEditors = new Map();
  let modalObserver;
  let modalFrame;
  let modalTimeout;
  let disposeModalOrder;
  let accordionObserver;
  let accordionFrame;
  let accordionTimeout;
  let removeFrame;
  let cardsFrame;

  function syncInlineEditors() {
    for (const [editorForm, dispose] of inlineEditors) {
      if (!editorForm.isConnected) {
        dispose?.();
        inlineEditors.delete(editorForm);
      }
    }
    for (const editorForm of form.querySelectorAll(`${listSelector} ${inlineEditorFormSelector}`)) {
      if (!inlineEditors.has(editorForm)) {
        inlineEditors.set(editorForm, mountKeyboardOrder(editorForm));
      }
    }
  }

  function syncCards() {
    const menus = new Map(
      (getNode("sky_dock_global_menu")?.props.options || []).map((option) => [option.value, option.label]),
    );
    for (const list of form.querySelectorAll(listSelector)) {
      const node = getNode(list.dataset.skySettingsArray);
      const rules = node?.value || [];
      const accordion = isAccordionList(list, node);
      const add = [...list.querySelectorAll('button[type="button"]')].find(
        (button) => button.closest(listSelector) === list && button.textContent.trim() === node?.props.addLabel,
      );
      if (add) {
        add.setAttribute("data-sky-settings-array-add", "");
        if (accordion) add.removeAttribute("aria-haspopup");
        else add.setAttribute("aria-haspopup", "dialog");
      }
      getListCards(list).forEach((card, index) => {
        if (!card.matches(editSelector)) {
          card.setAttribute("data-sky-settings-array-edit", "");
        }
        if (accordion) card.removeAttribute("aria-haspopup");
        else card.setAttribute("aria-haspopup", "dialog");
        if (list.hasAttribute("data-sky-dock-rules")) syncMenu(card, rules[index], menus);
        syncPostListSummary(card, rules[index], list.dataset.skySettingsArray);

        const remove = card.nextElementSibling;
        if (!remove?.matches(nativeRemoveSelector) && !remove?.matches(removeSelector)) return;
        const labelContainer = getCardLabelContainer(card);
        const title = [...labelContainer.querySelectorAll("span")]
          .map((label) => label.textContent.trim())
          .find(Boolean);
        const disabled = remove.disabled === true;
        remove.setAttribute("data-sky-settings-array-remove", "");
        remove.setAttribute("aria-label", `删除 ${title || `第 ${index + 1} 项`}`);
        remove.setAttribute("aria-disabled", String(disabled));
        remove.setAttribute("tabindex", disabled ? "-1" : "0");
      });
    }
    syncInlineEditors();
  }

  function stopWatchingDialog() {
    modalObserver?.disconnect();
    cancelAnimationFrame(modalFrame);
    clearTimeout(modalTimeout);
    modalTimeout = undefined;
    modalObserver = undefined;
    disposeModalOrder?.();
    disposeModalOrder = undefined;
  }

  function stopWatchingAccordion() {
    accordionObserver?.disconnect();
    cancelAnimationFrame(accordionFrame);
    clearTimeout(accordionTimeout);
    accordionTimeout = undefined;
    accordionObserver = undefined;
  }

  function watchDialog(trigger, list) {
    const index = getListCards(list).indexOf(trigger);
    let dialog;
    const attachDialog = () => {
      if (dialog) return true;
      dialog = ownerDocument.querySelector(editorSelector);
      if (!dialog) return false;
      clearTimeout(modalTimeout);
      modalTimeout = undefined;
      disposeModalOrder = mountKeyboardOrder(dialog.querySelector("form"));
      return true;
    };
    modalObserver = new MutationObserver(() => {
      if (!attachDialog()) return;
      if (dialog.isConnected) return;

      stopWatchingDialog();
      modalFrame = requestAnimationFrame(() => {
        if (!list.isConnected) return;
        syncCards();
        // Halo recreates the row when the edited rule changes.
        const cards = getListCards(list);
        const target = trigger.isConnected && !trigger.matches(":disabled") ? trigger : cards[index] || cards.at(-1);
        (target || list.querySelector(addSelector))?.focus();
      });
    });
    modalObserver.observe(ownerDocument.body, { subtree: true, childList: true });
    if (!attachDialog()) {
      modalTimeout = setTimeout(() => {
        if (!attachDialog()) stopWatchingDialog();
      }, 400);
    }
  }

  function watchAccordion(trigger, list) {
    stopWatchingAccordion();
    const index = getListCards(list).indexOf(trigger);
    const findEditorForm = () =>
      [...list.querySelectorAll(inlineEditorFormSelector)].find(
        (editorForm) => editorForm.closest(listSelector) === list,
      );
    let editorForm;
    const attachEditor = () => {
      if (editorForm) return true;
      editorForm = findEditorForm();
      if (!editorForm) return false;
      clearTimeout(accordionTimeout);
      accordionTimeout = undefined;
      syncInlineEditors();
      return true;
    };
    accordionObserver = new MutationObserver(() => {
      if (!attachEditor()) return;
      if (editorForm.isConnected) return;

      stopWatchingAccordion();
      accordionFrame = requestAnimationFrame(() => {
        if (!list.isConnected) return;
        syncCards();
        const active = ownerDocument.activeElement;
        if (active && active !== ownerDocument.body && active.isConnected) return;
        const cards = getListCards(list);
        const target = trigger.isConnected && !trigger.matches(":disabled") ? trigger : cards[index] || cards.at(-1);
        (target || list.querySelector(addSelector))?.focus();
      });
    });
    accordionObserver.observe(list, { subtree: true, childList: true });
    if (!attachEditor()) {
      accordionTimeout = setTimeout(() => {
        if (!attachEditor()) stopWatchingAccordion();
      }, 400);
    }
  }

  function focusAfterRemoval(trigger, list) {
    const cards = getListCards(list);
    const index = cards.indexOf(trigger.previousElementSibling);
    cancelAnimationFrame(removeFrame);
    removeFrame = requestAnimationFrame(() => {
      if (!list.isConnected) return;
      const remaining = getListCards(list);
      if (remaining.length >= cards.length) return;
      syncCards();
      const target = remaining[index] || remaining.at(-1) || list.querySelector(addSelector);
      target?.focus();
    });
  }

  form.addEventListener(
    "click",
    (event) => {
      if (!(event.target instanceof Element)) return;
      const trigger = event.target.closest(actions);
      const list = trigger?.closest(listSelector);
      if (!list) return;
      if (trigger.matches(removeSelector)) {
        if (trigger.getAttribute("aria-disabled") !== "true") focusAfterRemoval(trigger, list);
      } else if (isAccordionList(list, getNode(list.dataset.skySettingsArray))) {
        watchAccordion(trigger, list);
      } else if (!modalObserver) {
        watchDialog(trigger, list);
      }
    },
    { capture: true, signal },
  );

  form.addEventListener(
    "focusin",
    (event) => {
      if (!modalObserver && event.target instanceof Element && event.target.matches(actions)) {
        keepControlVisible(event.target);
      }
    },
    { signal },
  );

  const scheduleSyncCards = () => {
    if (cardsFrame !== undefined) return;
    cardsFrame = requestAnimationFrame(() => {
      cardsFrame = undefined;
      if (form.isConnected) syncCards();
    });
  };
  const cardsObserver = new MutationObserver(scheduleSyncCards);
  cardsObserver.observe(form, { childList: true, characterData: true, subtree: true });
  syncCards();
  const disposeOrder = mountKeyboardOrder(form);

  return () => {
    listeners.abort();
    cardsObserver.disconnect();
    cancelAnimationFrame(cardsFrame);
    cardsFrame = undefined;
    disposeOrder?.();
    stopWatchingDialog();
    stopWatchingAccordion();
    for (const dispose of inlineEditors.values()) dispose?.();
    inlineEditors.clear();
    cancelAnimationFrame(removeFrame);
  };
}
