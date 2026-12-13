export function restoreTriggerFocus(trigger) {
  if (!trigger?.isConnected || trigger.closest('[inert]')) return;
  // A native FAB collapses when focus enters the overlay.
  const target = getComputedStyle(trigger).visibility === 'hidden' || !trigger.getClientRects().length
    ? trigger.closest('.fab')?.querySelector('[role="button"][tabindex="0"]')
    : trigger;
  target?.focus({ preventScroll: true });
}

// Shared by the theme's native drawers and moment editor. Visibility and business
// state stay with each caller; this owns only focus, background inert and scroll.
export function createModalFocus({ panel, backdrop, signal, onClose, initialFocus }) {
  let session = null;

  function controls() {
    return [...panel.querySelectorAll(
      'a[href], button, input, select, textarea, [tabindex], [contenteditable="true"]'
    )].filter(element => element.tabIndex >= 0 && !element.matches(':disabled') &&
      !element.closest('[inert]') && element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility !== 'hidden');
  }

  function focusFirst() {
    (controls()[0] || panel).focus();
  }

  function close({ restoreFocus = true } = {}) {
    if (!session) return;
    const previous = session;
    session = null;
    previous.events.abort();
    previous.background.forEach(([element, inert]) => { element.inert = inert; });
    if (document.body.style.overflow === 'hidden') {
      document.body.style.overflow = previous.overflow;
    }
    if (restoreFocus) restoreTriggerFocus(previous.trigger);
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    panel.inert = true;
    panel.setAttribute('aria-hidden', 'true');
  }

  function open(trigger = document.activeElement) {
    if (session || signal?.aborted) return;
    session = {
      trigger,
      events: new AbortController(),
      background: [],
      overflow: document.body.style.overflow,
    };
    panel.inert = false;
    panel.removeAttribute('aria-hidden');
    document.body.style.overflow = 'hidden';
    // Focus before making the old focused element's ancestors inert.
    (initialFocus?.() || controls()[0] || panel).focus({ preventScroll: true });
    for (let branch = panel; branch.parentElement && branch !== document.body; branch = branch.parentElement) {
      for (const sibling of branch.parentElement.children) {
        if (sibling === branch || sibling === backdrop || sibling.contains(backdrop)) continue;
        session.background.push([sibling, sibling.inert]);
        sibling.inert = true;
      }
    }
    const options = { signal: session.events.signal };
    document.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'Tab') {
        const items = controls();
        const index = items.indexOf(document.activeElement);
        if (!items.length || index === -1 || (event.shiftKey ? index === 0 : index === items.length - 1)) {
          event.preventDefault();
          // Allow the scrollable panel to reveal the control at the other end.
          (event.shiftKey ? items.at(-1) || panel : items[0] || panel).focus();
        }
      }
    }, options);
    document.addEventListener('focusin', event => {
      if (!panel.contains(event.target)) focusFirst();
    }, options);
  }

  signal?.addEventListener('abort', () => onClose({ restoreFocus: false }), { once: true });
  return { open, close };
}

export function mountContentDrawer({ id, backdropId, signal, beforeOpen, desktopLinks }) {
  const panel = document.getElementById(id);
  const backdrop = document.getElementById(backdropId);
  if (!panel || !backdrop) return;

  const triggers = [...document.querySelectorAll(`[data-drawer-open="${id}"]`)];
  const focus = createModalFocus({
    panel, backdrop, signal, onClose: close,
    initialFocus: () => panel.querySelector('[data-drawer-close]'),
  });

  function setOpen(open) {
    panel.classList.toggle('open', open);
    backdrop.classList.toggle('open', open);
    for (const trigger of triggers) trigger.setAttribute('aria-expanded', String(open));
  }

  function close(options) {
    window.removeEventListener('resize', checkTrigger);
    setOpen(false);
    focus.close(options);
  }

  function focusContent() {
    const content = document.getElementById('swup');
    if (!content) return;
    if (!content.hasAttribute('tabindex')) content.tabIndex = -1;
    content.focus({ preventScroll: true });
  }

  function checkTrigger() {
    // 由入口自身的响应式样式判断，未配置桌面目录时宽屏也能继续使用抽屉。
    if (triggers.some(trigger => getComputedStyle(trigger).display !== 'none')) return;
    close({ restoreFocus: false });
    const links = [...document.querySelectorAll(desktopLinks)];
    const top = document.querySelector('.nav-wrapper .navbar')?.getBoundingClientRect().bottom || 0;
    const visible = link => {
      const rect = link.getBoundingClientRect();
      return rect.width && rect.top >= top && rect.bottom <= window.innerHeight;
    };
    const current = links.find(link => link.classList.contains('active') && visible(link));
    const target = current || links.find(visible);
    if (!target) return focusContent();
    // 刚交接给桌面目录又折回窄屏时，不能让消失的链接把焦点丢给 body。
    target.addEventListener('focusout', event => {
      if (event.relatedTarget || target.getClientRects().length) return;
      requestAnimationFrame(() => {
        if (signal.aborted || document.activeElement !== document.body) return;
        restoreTriggerFocus(triggers.find(trigger => trigger.getClientRects().length));
        if (document.activeElement === document.body) focusContent();
      });
    }, { once: true, signal });
    target.focus({ preventScroll: true });
  }

  function open(event) {
    if (panel.classList.contains('open') || beforeOpen?.() === false) return;
    setOpen(true);
    focus.open(event.currentTarget);
    if (desktopLinks) window.addEventListener('resize', checkTrigger, { signal });
  }

  for (const trigger of triggers) trigger.addEventListener('click', open, { signal });
  for (const button of panel.querySelectorAll('[data-drawer-close]')) {
    button.addEventListener('click', () => close(), { signal });
  }
  backdrop.addEventListener('click', () => close(), { signal });
  return { close };
}
