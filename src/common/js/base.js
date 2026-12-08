import { decorateExternalLinks } from "./external-links.js";

/**
 * Sky Theme - 基础公共脚本
 * 包含全局工具函数和公共功能
 */

/**
 * 工具函数集合
 */
window.SkyUtils = {
  /**
   * 防抖函数
   * @param {Function} func 要防抖的函数
   * @param {number} wait 等待时间
   * @returns {Function} 防抖后的函数
   */
  debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
      const later = () => {
        clearTimeout(timeout);
        func(...args);
      };
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
    };
  },

  /**
   * 节流函数
   * @param {Function} func 要节流的函数
   * @param {number} limit 限制时间
   * @returns {Function} 节流后的函数
   */
  throttle(func, limit) {
    let inThrottle;
    return function (...args) {
      if (!inThrottle) {
        func.apply(this, args);
        inThrottle = true;
        setTimeout(() => (inThrottle = false), limit);
      }
    };
  },

  /**
   * 格式化日期
   * @param {Date|string} date 日期
   * @param {string} format 格式
   * @returns {string} 格式化后的日期字符串
   */
  formatDate(date, format = "YYYY-MM-DD") {
    const d = new Date(date);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");

    return format.replace("YYYY", year).replace("MM", month).replace("DD", day);
  },

  /**
   * 获取相对时间
   * @param {Date|string} date 日期
   * @returns {string} 相对时间字符串
   */
  getRelativeTime(date) {
    const now = new Date();
    const target = new Date(date);
    const diff = now - target;

    const seconds = Math.floor(diff / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) return `${days}天前`;
    if (hours > 0) return `${hours}小时前`;
    if (minutes > 0) return `${minutes}分钟前`;
    return "刚刚";
  },

  /**
   * 复制文本到剪贴板
   * @param {string} text 要复制的文本
   * @returns {Promise<boolean>} 是否复制成功
   */
  async copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 降级方案
      const textArea = document.createElement("textarea");
      textArea.value = text;
      document.body.appendChild(textArea);
      textArea.select();
      const success = document.execCommand("copy");
      document.body.removeChild(textArea);
      return success;
    }
  },

  /**
   * 平滑滚动到指定元素
   * @param {string|Element} target 目标元素或选择器
   * @param {number} offset 偏移量
   */
  scrollToElement(target, offset = 0) {
    const element = typeof target === "string" ? document.querySelector(target) : target;
    if (!element) return;

    const elementPosition = element.getBoundingClientRect().top;
    const offsetPosition = elementPosition + window.scrollY - offset;

    window.scrollTo({
      top: offsetPosition,
      behavior: "smooth",
    });
  },
};

/**
 * 全局事件处理器
 */
const pageEffects = {
  _imageObserver: null,
  _animationObserver: null,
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
    const markImage = (img) => {
      if (img.dataset.skyImg) return;
      // 商城图库、悬停画廊与封面由各自状态机控制，不叠加全局懒加载缩放/淡入
      if (img.hasAttribute("data-shop-cover-image") || img.closest("[data-shop-gallery], .hover-gallery")) return;
      if (img.complete) {
        img.dataset.skyImg = "ready";
        img.classList.add("loaded");
        return;
      }
      img.dataset.skyImg = "pending";
      const reveal = () => {
        img.dataset.skyImg = "ready";
        img.classList.add("loaded");
      };
      img.addEventListener("load", reveal, { once: true });
      img.addEventListener("error", reveal, { once: true });
    };

    document.querySelectorAll('img[loading="lazy"]').forEach(markImage);
    if (!("MutationObserver" in window)) return;

    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (!(node instanceof Element)) return;
          if (node.matches('img[loading="lazy"]')) markImage(node);
          node.querySelectorAll('img[loading="lazy"]').forEach(markImage);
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
