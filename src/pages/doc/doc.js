/**
 * 文档页脚本
 * 功能: 目录生成、版本选择器、图片懒加载
 */

import './doc.css';
import { mountContentDrawer } from '../../common/js/modal-focus.js';
import { renderDocsMath } from './math.js';

// 导入公共文章内容脚本

// 导入 TOC 公共工具函数
import {
  buildDynamicTocTree,
  createDynamicTocHTML,
  watchTocReadingPosition,
  smoothScrollToHeading,
  restoreHeadingFragment,
  isPlainTocClick
} from '../../common/js/toc-utils.js';

let _pageAbort = null;

function getPageSignal() {
  return _pageAbort?.signal;
}

function on(target, type, handler, options = {}) {
  if (!target) return;
  const opts = { ...options };
  if (!Object.prototype.hasOwnProperty.call(opts, 'signal') && getPageSignal()) {
    opts.signal = getPageSignal();
  }
  target.addEventListener(type, handler, opts);
}

function isDocPage() {
  // 目录页没有正文/TOC，但同样需要文档树抽屉和版本选择器。
  return Boolean(document.querySelector('.doc-layout'));
}

function cleanupDocPage() {
  _pageAbort?.abort();
  _pageAbort = null;
}

/**
 * 图片懒加载由 article-content.js 统一处理
 * TOC 函数已从 toc-utils.js 导入
 */

// 目录生成与阅读位置同步
function initTOC() {
  const tocNav = document.getElementById('toc-nav');
  const tocCard = document.getElementById('toc-card');
  const content = document.getElementById('article-content');
  const allHeadings = content?.querySelectorAll('h1, h2, h3, h4, h5, h6') || [];
  const hasHeadings = Boolean(tocNav && allHeadings.length);

  document.querySelectorAll('.doc-toc-drawer-trigger').forEach((trigger) => {
    trigger.hidden = !hasHeadings;
  });
  if (tocCard) tocCard.style.display = hasHeadings ? '' : 'none';
  if (tocNav) tocNav.innerHTML = '';
  const tocDrawerNav = document.getElementById('doc-toc-drawer-nav');
  if (tocDrawerNav) tocDrawerNav.innerHTML = '';
  if (!hasHeadings) return;

  const levels = Array.from(allHeadings, (h) => +h.tagName[1]);
  const minLevel = Math.min(...levels);
  const headings = Array.from(allHeadings).filter(
    (h) => +h.tagName[1] <= minLevel + 2
  );

  if (!headings.length) {
    if (tocCard) tocCard.style.display = 'none';
    return;
  }

  // 构建树形目录结构
  const tocTree = buildDynamicTocTree(headings, minLevel);
  const tocList = createDynamicTocHTML(tocTree, {
    onClick: (element) => smoothScrollToHeading(element, 80)
  });

  // 生成HTML结构
  tocNav.appendChild(tocList);

  return watchTocReadingPosition(headings, tocNav, tocDrawerNav, getPageSignal());
}

// 版本选择器
function initDropdowns() {
  const currentUrl = new URL(window.location.href);
  const selectors = Array.from(document.querySelectorAll('.doc-version-selector'));
  const closeDropdown = (selector) => {
    selector.querySelector('.doc-version-dropdown')?.classList.remove('show');
    selector.querySelector('.doc-version-btn')?.setAttribute('aria-expanded', 'false');
  };
  selectors.forEach((selector, index) => {
    const button = selector.querySelector('.doc-version-btn');
    const dropdown = selector.querySelector('.doc-version-dropdown');
    if (button && dropdown) {
      dropdown.id ||= `doc-selector-options-${index + 1}`;
      button.setAttribute('aria-controls', dropdown.id);
      closeDropdown(selector);
      on(button, 'click', () => {
        const open = !dropdown.classList.contains('show');
        selectors.forEach(closeDropdown);
        dropdown.classList.toggle('show', open);
        button.setAttribute('aria-expanded', String(open));
      });
      on(selector, 'keydown', (event) => {
        if (event.key !== 'Escape' || event.isComposing || !dropdown.classList.contains('show')) return;
        event.preventDefault();
        event.stopPropagation();
        closeDropdown(selector);
        button.focus({ preventScroll: true });
      });
    }
    if (!selector.dataset.docBase) return;
    selector.querySelectorAll('.doc-version-item[href]').forEach((link) => {
      const rootHref = link.dataset.docRootHref || link.getAttribute('href');
      if (!rootHref) return;
      try {
        const currentBase = new URL(selector.dataset.docBase, currentUrl);
        const basePath = currentBase.pathname.replace(/\/+$/, '');
        if (currentBase.origin !== currentUrl.origin ||
            (currentUrl.pathname !== basePath && !currentUrl.pathname.startsWith(`${basePath}/`))) return;

        // Docsme 提供的是版本/语言根链接；保留正文后缀及 Halo LinkBuilder 的预览参数。
        const targetUrl = new URL(rootHref, currentUrl);
        const suffix = currentUrl.pathname.slice(basePath.length);
        if (suffix) targetUrl.pathname = targetUrl.pathname.replace(/\/+$/, '') + suffix;
        link.dataset.docRootHref = rootHref;
        link.href = targetUrl.href;
      } catch {
        // 无法解析时继续使用插件提供的原始链接。
      }
    });
  });

  on(
    document,
    'click',
    (e) => {
      selectors.forEach((selector) => {
        if (!selector.contains(e.target)) closeDropdown(selector);
      });
    },
    { passive: true }
  );
}

// 侧边栏与 Footer 碰撞检测
function initSidebarFooterCollision() {
  const sidebar = document.querySelector('.doc-sidebar');
  const toc = document.querySelector('.doc-toc');
  const footer = document.querySelector('footer');
  const docLayout = document.querySelector('.doc-layout');

  if (!footer || (!sidebar && !toc)) return;

  // 获取导航栏高度，默认为 64
  let navHeight = 64;
  if (docLayout) {
    const val = getComputedStyle(docLayout).getPropertyValue('--doc-nav-height');
    if (val) navHeight = parseInt(val);
  } else {
    // 尝试从 root 获取或直接使用默认
    const val = getComputedStyle(document.documentElement).getPropertyValue('--doc-nav-height');
    if (val) navHeight = parseInt(val);
  }

  const offset = navHeight + 16; // nav + 1rem

  function updateSidebarPositions() {
    const footerRect = footer.getBoundingClientRect();

    // 计算 footer 顶部距离视口顶部的距离
    // 如果 footerRect.top < viewportHeight，说明 footer 已经进入视口（或在视口上方）

    [sidebar, toc].forEach((el) => {
      if (!el) return;

      const elHeight = el.offsetHeight;
      // 计算停止位置：Footer 顶部 - 1rem - 元素高度
      // 这是元素 top 允许的最大值（相对于视口）
      // footerRect.top 是 footer 顶部相对于视口的 Y 坐标
      const stopPositionTop = footerRect.top - 16 - elHeight;

      // 如果计算出的位置小于默认 offset（顶部固定位置），说明 footer 顶到了侧边栏
      if (stopPositionTop < offset) {
        el.style.top = `${stopPositionTop}px`;
      } else {
        // 否则保持在顶部固定位置
        if (el.style.top !== `${offset}px`) {
          el.style.top = `${offset}px`;
        }
      }
    });
  }

  // 使用 passive 事件和 requestAnimationFrame 优化性能，离页时取消挂起帧
  let scrollFrame = null;
  const pageSignal = getPageSignal();
  pageSignal?.addEventListener('abort', () => {
    if (scrollFrame !== null) {
      window.cancelAnimationFrame(scrollFrame);
      scrollFrame = null;
    }
  }, { once: true });
  on(window, 'scroll', () => {
    if (scrollFrame !== null) return;
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = null;
      if (!pageSignal?.aborted) updateSidebarPositions();
    });
  }, { passive: true });

  // 初始化及窗口大小改变时更新
  updateSidebarPositions();
  on(window, 'resize', updateSidebarPositions);
}

// 初始化抽屉
function initDrawers(revealCurrentToc) {
  const tocDrawerNav = document.getElementById('doc-toc-drawer-nav');
  const signal = getPageSignal();
  const sidebar = mountContentDrawer({
    id: 'doc-sidebar-drawer',
    backdropId: 'doc-sidebar-overlay',
    signal,
    beforeOpen: () => toc?.close({ restoreFocus: false }),
  });

  const toc = mountContentDrawer({
    id: 'doc-toc-drawer',
    backdropId: 'doc-toc-overlay',
    signal,
    beforeOpen: () => {
      const tocNav = document.getElementById('toc-nav');
      if (!tocDrawerNav || !tocNav?.querySelector('.toc-link')) return false;
      sidebar?.close({ restoreFocus: false });
      if (!tocDrawerNav.querySelector('.toc-list')) {
        tocDrawerNav.innerHTML = tocNav.innerHTML;
        bindTocDrawerEvents(tocDrawerNav, () => toc.close({ restoreFocus: false }));
      }
      revealCurrentToc?.();
    },
  });
}

function bindTocDrawerEvents(container, close) {
  const links = container.querySelectorAll('.toc-link');
  links.forEach(link => {
    link.setAttribute('data-no-swup', '');
    on(link, 'click', (e) => {
      if (!isPlainTocClick(e)) return;
      e.preventDefault();
      const headingId = link.getAttribute('data-heading-id') || link.getAttribute('href').slice(1);
      const heading = document.getElementById(headingId);
      if (heading) {
        close();
        smoothScrollToHeading(heading, 80, { focus: true });
      }
    });
  });
}

// 文档树目录折叠/展开（独立按钮托管，避免 <summary> 内嵌链接冲突）
function setFolderOpen(folder, toggle, list, open) {
  toggle.setAttribute('aria-expanded', String(open));
  list.hidden = !open;
  if (folder) folder.dataset.open = String(open);
}

function initDocNavTree() {
  document.querySelectorAll('.doc-nav-tree').forEach((tree) => {
    tree.querySelectorAll('.active').forEach((activeEl) => {
      let folder = activeEl.closest('.doc-nav-folder');
      while (folder && tree.contains(folder)) {
        const toggle = folder.querySelector(':scope > .doc-nav-folder-row > .doc-nav-folder-toggle');
        const controlsId = toggle?.getAttribute('aria-controls');
        const list = (controlsId && document.getElementById(controlsId)) || folder.querySelector(':scope > ul');
        if (toggle && list && toggle.getAttribute('aria-expanded') !== 'true') {
          setFolderOpen(folder, toggle, list, true);
        }
        folder = folder.parentElement?.closest('.doc-nav-folder') || null;
      }
    });

    on(tree, 'click', (event) => {
      const toggle = event.target instanceof Element ? event.target.closest('.doc-nav-folder-toggle') : null;
      if (!toggle || !tree.contains(toggle)) return;
      const folder = toggle.closest('.doc-nav-folder');
      const controlsId = toggle.getAttribute('aria-controls');
      const list = (controlsId && document.getElementById(controlsId)) || folder?.querySelector(':scope > ul');
      if (!list) return;
      setFolderOpen(folder, toggle, list, toggle.getAttribute('aria-expanded') !== 'true');
    });
  });
}

// 初始化
function init() {
  cleanupDocPage();
  _pageAbort = new AbortController();
  // initLazyLoad(); - 已由 article-content.js 统一处理
  const revealCurrentToc = initTOC();
  initDropdowns();
  initDocNavTree();
  initSidebarFooterCollision();
  initDrawers(revealCurrentToc);
}

export function mount({ initial }) {
  if (!isDocPage()) return;
  init();
  void restoreHeadingFragment(document.getElementById('article-content'), getPageSignal());
  // 首屏由 Docsme 的 DOMContentLoaded 回调渲染；提前处理会让官方回调
  // 把生成后的文字再次当作 TeX。主题只补上无 DOMContentLoaded 的 站内切换路径。
  if (!initial) {
    void renderDocsMath({ signal: getPageSignal() });
  }
  return cleanupDocPage;
}
