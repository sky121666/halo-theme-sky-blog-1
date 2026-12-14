/**
 * 瞬间页面脚本
 */
import './moments.css';
import { initMomentPublishModal } from './moment-publish.js';
import { skyDebug } from '../../common/js/debug.js';
import { fetchWithTimeout } from '../../common/js/http.js';
import { beginLinkRestore, createPage } from "../../common/js/page.js";

const page = createPage();
export const { mount, registerAlpine } = page;
page.onMount(initMomentPublishModal);

function observeMomentTags(list) {
  const rail = list.querySelector('[data-moment-tags]');
  const active = rail?.querySelector('[aria-current="page"]');
  if (!active) return;
  let width = 0;
  const reveal = () => {
    const previous = width;
    width = rail.clientWidth;
    if (!width || (previous && width >= previous)) return;
    const item = active.getBoundingClientRect();
    const left = item.left - rail.getBoundingClientRect().left;
    const right = left + item.width;
    // 首次定位后，只纠正缩窄前可见的标签，保留用户主动横滑的位置。
    if (previous && (left < -1 || right > previous + 1)) return;
    const delta = left < 0 ? left : Math.max(0, right - width);
    if (Math.abs(delta) > 1) rail.scrollBy({ left: delta + Math.sign(delta) * 8, behavior: 'instant' });
  };
  const observer = new ResizeObserver(reveal);
  observer.observe(rail);
  return observer;
}

// 离屏卡片恢复真实高度后，原滚动坐标未必仍对应同一位置。列表刷新也会替换分页和详情链接。
page.onMount(({ content, signal, initial }) => {
  const list = content.querySelector('#moments-list');
  if (!list) return;
  let tags = observeMomentTags(list);
  let commentFrame;
  document.addEventListener('sky:moments-list-refreshed', () => {
    tags?.disconnect();
    tags = observeMomentTags(list);
  }, { signal });
  // Home 回顶时，上方卡片由占位切到真实高度，浏览器锚定会抵消一部分原生滚动。
  let homeTimer;
  const restoreAnchor = () => list.style.removeProperty('overflow-anchor');
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Home' || event.defaultPrevented || event.isComposing) return;
    if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const target = event.target;
    if (target !== document.body && target !== content && !target.closest?.('#moments-list a[href]')) return;
    clearTimeout(homeTimer);
    list.style.overflowAnchor = 'none';
    homeTimer = setTimeout(restoreAnchor, 600);
  }, { signal });
  signal.addEventListener('abort', () => {
    tags?.disconnect();
    cancelAnimationFrame(commentFrame);
    clearTimeout(homeTimer);
    restoreAnchor();
  }, { once: true });

  const selector = '[data-moments-pager] a[rel], a[data-moment-detail]';
  list.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const comment = event.target.closest('button[aria-controls^="moment-comments-"]');
    if (comment) {
      cancelAnimationFrame(commentFrame);
      commentFrame = requestAnimationFrame(() => {
        if (!comment.isConnected || comment.getAttribute('aria-expanded') !== 'true') return;
        // 评论组件进入视口才加载。只为编辑区和底部工具栏让出空间，不等异步挂载再滚动。
        const { top, bottom } = comment.getBoundingClientRect();
        const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(comment);
        const delta = Math.min(top - parseFloat(scrollMarginTop), bottom + parseFloat(scrollMarginBottom) - window.innerHeight);
        if (delta > 0) window.scrollBy({ top: delta, behavior: 'instant' });
      });
      return;
    }
    const link = event.target.closest(selector);
    if (!link || link.origin !== location.origin || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    const anchor = {
      path: link.pathname + link.search,
      top: link.getBoundingClientRect().top,
      keyboard: event.detail === 0 && document.activeElement === link,
    };
    history.replaceState({ ...history.state, skyMomentAnchor: anchor }, '');
  }, { signal });

  const saved = history.state?.skyMomentAnchor ?? history.state?.skyMomentPager;
  if (initial || !Number.isFinite(saved?.top)) return;
  const link = [...list.querySelectorAll(selector)].find((item) => item.pathname + item.search === saved.path);
  if (!link) return;

  const restore = beginLinkRestore(signal, link, saved.top);
  document.addEventListener('swup:visit:end', ({ detail: { visit } }) => {
    const from = new URL(visit.from.url, location.href);
    if (!visit.history.popstate || visit.to.hash || from.pathname + from.search !== saved.path) return restore.cancel();
    // 减少动效时 visit:end 可能早于首帧布局。再核对两帧，用户操作或切页立即停止。
    const align = (remaining) => {
      if (restore.signal.aborted || !link.isConnected) return restore.cancel();
      restore.align();
      if (remaining) return requestAnimationFrame(() => align(remaining - 1));
      if (saved.keyboard && (document.activeElement === content || document.activeElement === document.body)) {
        link.focus({ preventScroll: true });
      }
      restore.cancel();
    };
    align(2);
  }, { once: true, signal: restore.signal });
});

const UPVOTED_MOMENTS_KEY = 'halo.upvoted.moment.names';
const momentUpvoteStates = new Map();
const statusTimers = new Map();

function readUpvotedMomentNames() {
  try {
    const value = JSON.parse(localStorage.getItem(UPVOTED_MOMENTS_KEY) || '[]');
    return Array.isArray(value) ? value.filter((name) => typeof name === 'string') : [];
  } catch (error) {
    skyDebug.warn('moments', '本地点赞记录损坏，已忽略', error);
    return [];
  }
}

function rememberMomentUpvote(momentName, currentNames) {
  const nextNames = Array.from(new Set([...currentNames, momentName]));
  try {
    localStorage.setItem(UPVOTED_MOMENTS_KEY, JSON.stringify(nextNames));
  } catch (error) {
    // 服务端已经接受点赞；本地持久化失败不能反向显示为“点赞失败”。
    skyDebug.warn('moments', '点赞已成功，但本地记录无法保存', error);
  }
}

function removeMomentStatus(status) {
  window.clearTimeout(statusTimers.get(status));
  statusTimers.delete(status);
  status.remove();
}

function showMomentActionStatus(btn, message) {
  const previous = btn.parentElement?.querySelector('[data-moment-action-status]');
  if (previous) removeMomentStatus(previous);
  const status = document.createElement('span');
  status.dataset.momentActionStatus = 'true';
  status.className = 'text-error ml-2 text-xs';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.textContent = message;
  btn.insertAdjacentElement('afterend', status);
  statusTimers.set(status, window.setTimeout(() => removeMomentStatus(status), 4000));
}

function readMomentUpvoteCount(btn) {
  return parseInt(btn.querySelector('.upvote-count')?.textContent || '0', 10) || 0;
}

function currentMomentButtons(momentName, origin) {
  const buttons = Array.from(document.querySelectorAll('[data-moment-name]'))
    .filter((btn) => btn.dataset.momentName === momentName);
  if (origin && !buttons.includes(origin)) buttons.push(origin);
  return buttons;
}

function restoreMomentUpvoteButton(btn, upvotedNames) {
  const state = momentUpvoteStates.get(btn.dataset.momentName);
  btn.disabled = state?.pending === true;
  if (state?.pending) btn.setAttribute('aria-busy', 'true');
  else btn.removeAttribute('aria-busy');

  const confirmed = Boolean(state?.confirmed || upvotedNames.includes(btn.dataset.momentName));
  // Halo's tracker is a one-way action, not a like/unlike toggle.
  btn.setAttribute('aria-disabled', String(confirmed || state?.pending === true));
  if (!confirmed) {
    btn.setAttribute('aria-label', `点赞瞬间，已有 ${readMomentUpvoteCount(btn)} 次点赞`);
    return;
  }
  const icon = btn.querySelector('span[class*="icon"]');
  if (icon) {
    icon.className = icon.className.replace('icon-[heroicons--heart]', 'icon-[heroicons--heart-solid]');
    btn.classList.add('text-error');
    btn.classList.remove('text-base-content/50');
  }
  const count = btn.querySelector('.upvote-count');
  if (count && state?.confirmed) {
    count.textContent = String(Math.max(readMomentUpvoteCount(btn), state.count));
  }
  btn.setAttribute('aria-label', `已点赞，已有 ${readMomentUpvoteCount(btn)} 次点赞`);
}

function syncMomentUpvoteButtons(momentName, origin) {
  const upvotedNames = readUpvotedMomentNames();
  currentMomentButtons(momentName, origin).forEach((btn) => restoreMomentUpvoteButton(btn, upvotedNames));
}

/**
 * 瞬间点赞功能
 * 使用 Halo 官方 trackers API
 */
async function handleMomentUpvote(btn) {
  const momentName = btn.dataset.momentName;
  if (!momentName) return;
  const existingState = momentUpvoteStates.get(momentName);
  if (existingState?.pending) return;
  
  // 检查是否已点赞
  const upvotedNames = readUpvotedMomentNames();
  if (existingState?.confirmed || upvotedNames.includes(momentName)) {
    showMomentActionStatus(btn, '已经点过赞了');
    return; // 已点赞
  }

  const state = {
    pending: true,
    confirmed: false,
    count: readMomentUpvoteCount(btn),
    controller: new AbortController(),
  };
  momentUpvoteStates.set(momentName, state);
  syncMomentUpvoteButtons(momentName, btn);
  try {
    const response = await fetchWithTimeout('/apis/api.halo.run/v1alpha1/trackers/upvote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        group: 'moment.halo.run',
        plural: 'moments',
        name: momentName
      }),
      signal: state.controller.signal,
    }, 10000);
    if (state.controller.signal.aborted) return;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.confirmed = true;
    state.count += 1;
    rememberMomentUpvote(momentName, readUpvotedMomentNames());
  } catch (err) {
    if (!state.controller.signal.aborted) {
      skyDebug.error('moments', '点赞失败', err);
      showMomentActionStatus(currentMomentButtons(momentName, btn)[0], '点赞失败，请稍后重试');
    }
  } finally {
    state.pending = false;
    if (!state.controller.signal.aborted && momentUpvoteStates.get(momentName) === state) {
      if (!state.confirmed) momentUpvoteStates.delete(momentName);
      syncMomentUpvoteButtons(momentName, btn);
    }
  }
}

function restoreMomentUpvotes(root = document) {
  const upvotedNames = readUpvotedMomentNames();

  root.querySelectorAll('[data-moment-name]').forEach((btn) => restoreMomentUpvoteButton(btn, upvotedNames));
}

// 页面加载和局部刷新后恢复点赞状态，不重复初始化发布弹窗。
page.onMount(function() {
  const momentButtons = document.querySelectorAll('[data-moment-name]');
  const publishModal = document.getElementById('moment-publish-modal');
  const momentMedia = document.querySelector('.moment-media');
  if (momentButtons.length === 0 && !publishModal && !momentMedia) return;

  window.handleMomentUpvote = handleMomentUpvote;
  restoreMomentUpvotes();
  const onListRefresh = () => {
    for (const status of statusTimers.keys()) {
      if (!status.isConnected) removeMomentStatus(status);
    }
    const list = document.getElementById('moments-list');
    if (list) restoreMomentUpvotes(list);
  };
  const onClick = (event) => {
    const modal = document.getElementById('moment-publish-modal');
    if (modal && event.target === modal) {
      window.closeMomentModal?.();
      return;
    }
    const trigger = event.target instanceof Element ? event.target.closest('[data-moment-action]') : null;
    if (!trigger) return;
    const action = trigger.getAttribute('data-moment-action');
    if (action === 'upvote') void handleMomentUpvote(trigger);
    else if (action === 'open-modal') window.openMomentModal?.(trigger);
    else if (action === 'close-modal') window.closeMomentModal?.();
    else if (action === 'select-images') window.selectImages?.();
    else if (action === 'select-video') window.selectVideo?.();
    else if (action === 'select-audio') window.selectAudio?.();
    else if (action === 'emoji') window.showEmojiSelector?.(document.getElementById('moment-content'), trigger);
    else if (action === 'toggle-tag') window.toggleTagInput?.();
  };
  const onInput = (event) => {
    if (event.target instanceof HTMLTextAreaElement && event.target.id === 'moment-content') {
      window.updateCharCount?.(event.target);
    }
  };
  const onChange = (event) => {
    if (event.target instanceof HTMLInputElement && event.target.id === 'moment-file-input') {
      window.handleFileSelect?.(event);
    }
  };
  const onKeydown = (event) => {
    if (event.target instanceof HTMLInputElement && event.target.id === 'moment-tags' && event.key === 'Enter') {
      event.preventDefault();
      window.addMomentTag?.();
    }
  };
  document.addEventListener('sky:moments-list-refreshed', onListRefresh);
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('keydown', onKeydown);

  return function() {
    document.removeEventListener('sky:moments-list-refreshed', onListRefresh);
    document.removeEventListener('click', onClick);
    document.removeEventListener('input', onInput);
    document.removeEventListener('change', onChange);
    document.removeEventListener('keydown', onKeydown);
    momentUpvoteStates.forEach((state) => state.controller.abort());
    momentUpvoteStates.clear();
    for (const status of statusTimers.keys()) removeMomentStatus(status);
    if (window.handleMomentUpvote === handleMomentUpvote) {
      window.handleMomentUpvote = undefined;
    }
  };
});
