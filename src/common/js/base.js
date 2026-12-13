import { decorateExternalLinks } from "./external-links.js";

/**
 * Sky Theme - 基础公共脚本
 * 全局页面副作用与懒加载观察器
 */

/**
 * 全局事件处理器
 */
const pageEffects = {
  _imageObserver: null,
  _animationObserver: null,
  _stopLoops: null,
  _animationFallbackTimer: null,
  _loadingImageObserver: null,

  /**
   * 页面加载完成事件
   */
  onPageLoad() {
    this.cleanupPageObservers();

    // 初始化懒加载图片
    this.initLazyImages();

    // 初始化懒加载动画
    this.initLazyAnimations();
    this.observeLoopingDecorations();

    // 初始化外部链接
    this.initExternalLinks();

    // 监听当前内容区域后续插入的 loading="lazy" 图片
    this.initLoadingImageObserver();
  },

  /**
   * 释放上一页绑定的 Observer 与定时器。
   */
  cleanupPageObservers() {
    this._imageObserver?.disconnect();
    this._imageObserver = null;
    this._animationObserver?.disconnect();
    this._animationObserver = null;
    this._stopLoops?.();
    this._stopLoops = null;
    this._loadingImageObserver?.disconnect();
    this._loadingImageObserver = null;
    if (this._animationFallbackTimer !== null) {
      window.clearTimeout(this._animationFallbackTimer);
      this._animationFallbackTimer = null;
    }
  },

  /**
   * 初始化懒加载图片（仅接管尚未写入 src 的 data-src，避免误伤灯箱属性）
   */
  initLazyImages() {
    const images = document.querySelectorAll('img[data-src]:not([src]), img[data-src][src=""]');
    if (images.length === 0) return;

    if ("IntersectionObserver" in window) {
      const imageObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              const img = entry.target;
              img.src = img.dataset.src;
              img.classList.remove("lazy");
              imageObserver.unobserve(img);
            }
          });
        },
        { rootMargin: "240px 0px" },
      );

      this._imageObserver = imageObserver;
      images.forEach((img) => imageObserver.observe(img));
    } else {
      // 降级方案
      images.forEach((img) => {
        img.src = img.dataset.src;
        img.classList.remove("lazy");
      });
    }
  },

  /**
   * 初始化外部链接
   */
  initExternalLinks() {
    decorateExternalLinks(document, window.location);
  },

  // 只观察装饰层和指定小组件，动态插入的占位元素也随容器暂停。
  observeLoopingDecorations() {
    if (typeof IntersectionObserver !== "function") return;
    const containers = document.querySelectorAll(
      '[data-sky-loop], .sky-footer-backdrop, [data-widget="onlineStats"], [data-widget="bangumiSidebar"], [data-widget="steamCard"]',
    );
    if (!containers.length) return;
    // 只恢复仍在视口内的循环动画，避免回到标签页时唤醒离屏元素。
    const visible = new Set();
    const onVisibilityChange = () => {
      for (const target of visible) target.toggleAttribute("data-sky-loops-paused", document.hidden);
    };
    const observer = new IntersectionObserver((entries) => {
      if (this._stopLoops !== stop) return;
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) visible.add(target);
        else visible.delete(target);
        target.toggleAttribute("data-sky-loops-paused", !isIntersecting || document.hidden);
      }
    });
    const stop = () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
    this._stopLoops = stop;
    document.addEventListener("visibilitychange", onVisibilityChange);
    containers.forEach((container) => observer.observe(container));
  },

  /**
   * 初始化懒加载动画 (Anti-Flicker)
   * 监听页面元素进入视口，添加 .visible 类触发克制淡入上浮
   */
  initLazyAnimations() {
    const animElements = document.querySelectorAll(".lazy-anim");
    if (animElements.length === 0) return;

    if ("IntersectionObserver" in window) {
      const animObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("visible");
              animObserver.unobserve(entry.target);
            }
          });
        },
        {
          rootMargin: "120px 0px",
          threshold: 0.01,
        },
      );

      this._animationObserver = animObserver;
      animElements.forEach((el) => animObserver.observe(el));

      // 备用方案：3秒后强制显示所有未触发的元素
      this._animationFallbackTimer = window.setTimeout(() => {
        this._animationFallbackTimer = null;
        animElements.forEach((el) => {
          if (!el.classList.contains("visible")) {
            el.classList.add("visible");
          }
        });
      }, 3000);
    } else {
      // 降级方案：不支持 Observer 直接显示
      animElements.forEach((el) => el.classList.add("visible"));
    }
  },

  /**
   * 为原生 loading="lazy" 图片管理零闪烁淡入状态，并跟踪当前内容区域的动态插入。
   * 已缓存命中的图片直接标记 ready/loaded，绝不经历 opacity: 0 闪烁。
   */
  initLoadingImageObserver() {
    const photoGrid = document.getElementById("photo-grid");
    const markImage = (img) => {
      // 图库自行管理加载失败和重试，公共回调不能把失败图片重新标为 loaded。
      if (img.dataset.skyImg || photoGrid?.contains(img)) return;
      if (img.hasAttribute("data-shop-cover-image") || img.closest("[data-shop-gallery], .hover-gallery, .ncm-capsule, .music-shelf")) return;
      if (img.complete) {
        img.dataset.skyImg = "ready";
        img.classList.add("loaded");
        return;
      }
      img.dataset.skyImg = "pending";
      const reveal = () => {
        img.removeEventListener("load", reveal);
        img.removeEventListener("error", reveal);
        img.dataset.skyImg = "ready";
        img.classList.add("loaded");
      };
      img.addEventListener("load", reveal);
      img.addEventListener("error", reveal);
    };

    document.querySelectorAll('img[loading="lazy"]').forEach(markImage);
    if (!("MutationObserver" in window)) return;

    // Mermaid 重绘时会逐层插入 SVG，图内资源由绘图插件管理。
    const diagram = 'text-diagram[data-type="mermaid"]';
    const hasDiagram = Boolean(document.getElementById("article-content")?.querySelector(diagram));
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (!mutation.addedNodes.length || photoGrid?.contains(mutation.target)) return;
        if (hasDiagram && mutation.target.closest(diagram)) return;
        mutation.addedNodes.forEach((node) => {
          if (!(node instanceof Element) || !node.isConnected) return;
          if (node.matches('img[loading="lazy"]')) markImage(node);
          if (node.firstElementChild) node.querySelectorAll('img[loading="lazy"]').forEach(markImage);
        });
      });
    });

    const observeTarget = document.getElementById("swup") || document.body;
    observer.observe(observeTarget, { childList: true, subtree: true });
    this._loadingImageObserver = observer;
  },
};

export function mountPageEffects() {
  pageEffects.onPageLoad();
  return () => pageEffects.cleanupPageObservers();
}
