/**
 * 追番页面脚本 - Bilibili Bangumi
 */

import './bangumi.css';
import { createPage } from "../../common/js/page.js";

const page = createPage();
export const { mount, registerAlpine } = page;

// 默认筛选链接带查询参数，和 /bangumis 指向同一页。后续页仍可用它回到第一页。
page.onMount(({ content, signal }) => {
  const active = content.querySelectorAll('[data-bangumi-page="1"] .bangumi-nav-item[aria-current="true"]');
  for (const link of active) {
    link.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (!document.documentElement.classList.contains('is-changing')) event.preventDefault();
    }, { signal });
  }
});

/**
 * 鼠标悬停切换背景
 */
function initHoverBackground({ content, extras, signal }) {
  const grid = content.querySelector('.bangumi-grid');
  const bgImg = extras.querySelector('#bangumi-bg-img');
  if (!grid || !bgImg) return;

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let pending;
  let timer;
  function showCover(img) {
    pending = null;
    // 封面失败或仍在加载时保留上一张背景，不重复请求坏图。
    if (!img?.naturalWidth || img.hidden) return;
    const src = img.currentSrc || img.src;
    if (!src || bgImg.src === src) return;
    if (reduced.matches) {
      bgImg.src = src;
      return;
    }
    bgImg.style.opacity = '0';
    timer = window.setTimeout(() => {
      bgImg.src = src;
      timer = window.setTimeout(() => { bgImg.style.opacity = '0.4'; }, 50);
    }, 200);
  }

  grid.addEventListener('mouseover', (event) => {
    const card = event.target.closest('.bangumi-card');
    if (!card || card.contains(event.relatedTarget)) return;
    window.clearTimeout(timer);
    bgImg.style.opacity = '0.4';
    pending = card.querySelector('.bangumi-cover img');
    if (pending?.complete) showCover(pending);
  }, { signal });
  grid.addEventListener('load', (event) => {
    if (event.target === pending) showCover(pending);
  }, { capture: true, signal });
  grid.addEventListener('mouseleave', () => { pending = null; }, { signal });
  return () => window.clearTimeout(timer);
}

page.onMount(initHoverBackground);
