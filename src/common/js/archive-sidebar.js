export function mountArchiveSidebar(root, signal) {
  const archiveBase = root.dataset.archivesBase?.replace(/\/$/, '') || '/archives';
  // 日期筛选仅使用归档模板已校验的年月，非法日期沿用原路由。
  const dayMonth = root.closest('[data-archive-month]')?.dataset.archiveMonth;
  const currentPath = dayMonth ? `${archiveBase}/${dayMonth}` : window.location.pathname.replace(/(?:\/page\/\d+)?\/?$/, '');
  const year = currentPath.startsWith(archiveBase + '/') ? currentPath.slice(archiveBase.length + 1).split('/')[0] : '';
  const activeBtn = /^\d{4}$/.test(year) ? root.querySelector(`.archive-toggle-btn[data-year="${year}"]`) : null;

  root.querySelectorAll('.archive-toggle-btn').forEach(btn => {
    if (btn.dataset.initialized) return;
    btn.dataset.initialized = 'true';

    const icon = btn.querySelector('.archive-year-icon');
    const chevron = btn.querySelector('.archive-chevron');
    const wrapper = btn.nextElementSibling;
    const setExpanded = (expanded) => {
      const value = String(expanded);
      if (btn.dataset.expanded !== value) btn.dataset.expanded = value;
      if (btn.getAttribute('aria-expanded') !== value) btn.setAttribute('aria-expanded', value);
      btn.classList.toggle('text-primary', expanded);
      btn.classList.toggle('bg-base-content/5', expanded);
      icon?.classList.toggle('opacity-40', !expanded);
      icon?.classList.toggle('text-primary', expanded);
      chevron?.classList.toggle('rotate-180', expanded);
      if (wrapper) {
        wrapper.toggleAttribute('inert', !expanded);
        wrapper.classList.toggle('grid-rows-[1fr]', expanded);
        wrapper.classList.toggle('grid-rows-[0fr]', !expanded);
      }
    };

    // 直接应用路由对应的最终状态，避免先收起再展开当前年份。
    const initiallyOpen = btn.dataset.expanded === 'true';
    const open = activeBtn ? btn === activeBtn : initiallyOpen;
    if (open || initiallyOpen) setExpanded(open);

    btn.addEventListener('click', () => setExpanded(btn.dataset.expanded !== 'true'), { signal });
    signal?.addEventListener('abort', () => {
      delete btn.dataset.initialized;
    }, { once: true });
  });

  if (!activeBtn) return;
  root.querySelectorAll('.archive-month-link').forEach(link => {
    if (link.pathname === currentPath) {
      link.setAttribute('aria-current', dayMonth ? 'location' : 'page');
      link.classList.remove('text-base-content/60', 'border-transparent');
      link.classList.add('text-primary', 'bg-primary/5', 'font-bold', 'border-primary');
    } else if (link.hasAttribute('aria-current')) {
      link.removeAttribute('aria-current');
      link.classList.add('text-base-content/60', 'border-transparent');
      link.classList.remove('text-primary', 'bg-primary/5', 'font-bold', 'border-primary');
    }
  });
}
