/**
 * Sky Theme - 文章页面特定脚本
 * 仅在文章页面加载的JavaScript功能
 */

// 导入文章页面特定样式（已包含 article-content.css）
import './post.css';
import { mountContentDrawer } from '../../common/js/modal-focus.js';

// 导入公共文章内容脚本


// 导入 TOC 公共工具函数
import {
  ensureHeadingIds,
  buildDynamicTocTree, 
  createDynamicTocHTML, 
  smoothScrollToHeading,
  watchTocReadingPosition,
  restoreHeadingFragment,
  isPlainTocClick,
  analyzeHeadingHierarchy 
} from '../../common/js/toc-utils.js';
import { createPage } from "../../common/js/page.js";

const page = createPage();
export const { mount, registerAlpine } = page;

/**
 * 文章页 Alpine.js 组件
 * 使用 alpine:init 事件动态注册，避免加载顺序问题
 */
(function() {
  function _registerAlpineComponents() {
    function readUpvotedPostNames() {
        try {
            const names = JSON.parse(localStorage.getItem('halo.upvoted.post.names') || '[]');
            return Array.isArray(names) ? names.filter((name) => typeof name === 'string') : [];
        } catch {
            return [];
        }
    }

    /**
     * 文章摘要打字机效果组件
     */
    Alpine.data('articleExcerpt', () => {
        let timer;
        const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
        let finish;
        return {
            typing: false,

            init() {
                const source = this.$refs.excerptText;
                const target = this.$refs.typedText;
                if (!source?.textContent || !target || motion.matches) return;
                const characters = Array.from(source.textContent);
                const typed = document.createTextNode('');
                target.replaceChildren(typed);
                this.typing = true;
                finish = () => {
                    clearTimeout(timer);
                    this.typing = false;
                    motion.removeEventListener('change', finish);
                };
                motion.addEventListener('change', finish);
                let index = 0;
                const next = () => {
                    const char = characters[index++];
                    typed.appendData(char);
                    if (index === characters.length) {
                        timer = setTimeout(finish, 500);
                        return;
                    }
                    let delay = 50;
                    if ('，。！？、；：'.includes(char)) delay = 200;
                    else if (',.!?;:'.includes(char)) delay = 150;
                    timer = setTimeout(next, delay);
                };
                next();
            },

            destroy() {
                clearTimeout(timer);
                if (finish) motion.removeEventListener('change', finish);
            },
        };
    });

    const likesByArticle = new WeakMap();

    function createArticleLike(owner) {
      const postName = owner.dataset.postName || '';
      const state = Alpine.reactive({
        isLiked: readUpvotedPostNames().includes(postName),
        isPending: false,
        errorMessage: '',
        likeCount: Number.parseInt(owner.dataset.upvoteCount || '0', 10) || 0,
      });
      let request;
      let disposed = false;

      return {
        state,
        clients: 0,

        dispose() {
          disposed = true;
          request?.abort();
        },

        async toggle() {
          if (!postName || state.isLiked || state.isPending || disposed) return;

          state.isPending = true;
          state.errorMessage = '';
          request = new AbortController();
          try {
            const response = await fetch('/apis/api.halo.run/v1alpha1/trackers/upvote', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ group: 'content.halo.run', plural: 'posts', name: postName }),
              signal: request.signal,
            });

            if (disposed || owner.isConnected === false) return;
            if (!response.ok) {
              state.errorMessage = '点赞失败，请稍后重试。';
              return;
            }

            state.isLiked = true;
            state.likeCount += 1;
            const names = new Set(readUpvotedPostNames());
            names.add(postName);
            try {
              localStorage.setItem('halo.upvoted.post.names', JSON.stringify([...names]));
            } catch {
              // 服务端成功后保留本页已点赞状态。
            }
          } catch {
            if (!disposed && owner.isConnected !== false) {
              state.errorMessage = '点赞失败，请检查网络后重试。';
            }
          } finally {
            state.isPending = false;
            request = null;
          }
        },
      };
    }

    Alpine.data('postLike', () => {
      let owner;
      let action;

      return {
        state: null,
        get isLiked() { return this.state?.isLiked ?? false; },
        get isPending() { return this.state?.isPending ?? false; },
        get errorMessage() { return this.state?.errorMessage ?? ''; },
        get likeCount() { return this.state?.likeCount ?? 0; },

        init() {
          owner = this.$el.closest('[data-post-like-owner]')
            || document.querySelector('#swup [data-post-like-owner]');
          if (!owner) return;
          action = likesByArticle.get(owner);
          if (!action) {
            action = createArticleLike(owner);
            likesByArticle.set(owner, action);
          }
          action.clients += 1;
          this.state = action.state;
        },

        destroy() {
          if (!action) return;
          action.clients -= 1;
          if (!action.clients) {
            action.dispose();
            likesByArticle.delete(owner);
          }
          action = null;
        },

        toggleLike() {
          return action?.toggle();
        },
      };
    });

}
  page.useAlpine(_registerAlpineComponents);
})();

/**
 * 文章页面功能管理器
 * 使用单一作用域避免压缩时变量名冲突
 */
(function () {
    'use strict';

    // AbortController for page-level event listeners — aborted on each page replacement
    let _pageAbort = null;

    function isPostPage() {
        return Boolean(
            document.getElementById('article-content') &&
            document.querySelector('[data-post-name]')
        );
    }

    function cleanupPostPage() {
        _pageAbort?.abort();
        _pageAbort = null;
        pageManager._tocDrawer = undefined;
    }

    /**
     * 文章页面管理器
     */
    const pageManager = {
        /**
         * 初始化所有功能
         */
        init() {
            // 中止旧页监听器，创建新信号
            _pageAbort?.abort();
            _pageAbort = new AbortController();
            this._signal = _pageAbort.signal;

            this.initWordCount();
            const revealCurrentToc = this.initTOC();
            this.initHeadingAnchors();
            this.initReadingProgress();
            this.initCodeCopy();
            this.initScrollToTop();
            this.initTocDrawer(revealCurrentToc);
        },

        /**
         * 初始化目录抽屉（原生实现）
         */
        initTocDrawer(revealCurrentToc) {
            const drawerNav = document.getElementById('post-toc-drawer-nav');
            if (!drawerNav) return;
            for (const trigger of document.querySelectorAll('[data-drawer-open="post-toc-drawer"]')) {
                trigger.hidden = !revealCurrentToc;
            }
            drawerNav.replaceChildren();
            if (!revealCurrentToc) return;
            this._tocDrawer = mountContentDrawer({
                id: 'post-toc-drawer',
                backdropId: 'post-toc-overlay',
                signal: this._signal,
                beforeOpen: () => {
                    if (!drawerNav.querySelector('.toc-list')) this.initTocDrawerContent(drawerNav);
                    revealCurrentToc();
                },
            });
        },

        /**
         * 初始化目录抽屉内容
         */
        initTocDrawerContent(drawerNav) {
            // 优先复制侧边栏目录
            const tocNav = document.getElementById('toc-nav');
            if (tocNav && tocNav.innerHTML.trim()) {
                drawerNav.innerHTML = tocNav.innerHTML;
                this.bindTocDrawerEvents(drawerNav);
                return;
            }

            // 自行生成目录
            const articleContent = document.getElementById('article-content');
            if (!articleContent) {
                drawerNav.innerHTML = '<p class="text-base-content/50 text-sm">暂无目录</p>';
                return;
            }

            const headings = articleContent.querySelectorAll('h1, h2, h3, h4, h5, h6');
            if (headings.length === 0) {
                drawerNav.innerHTML = '<p class="text-base-content/50 text-sm">暂无目录</p>';
                return;
            }

            // 生成目录
            const headingArray = Array.from(headings);
            ensureHeadingIds(headingArray);
            const levels = headingArray.map(h => parseInt(h.tagName.charAt(1)));
            const minLevel = Math.min(...levels);

            const ol = document.createElement('ol');
            ol.className = 'toc-list';

            headingArray.forEach((heading) => {
                const level = parseInt(heading.tagName.charAt(1));
                const relativeLevel = level - minLevel;

                const li = document.createElement('li');
                li.className = 'toc-item-wrapper';
                li.style.setProperty('--toc-indent-multiplier', relativeLevel.toString());

                const link = document.createElement('a');
                link.href = `#${encodeURIComponent(heading.id)}`;
                link.setAttribute('data-no-swup', '');
                link.textContent = heading.textContent.trim();
                link.className = 'toc-link';
                link.setAttribute('data-heading-id', heading.id);

                li.appendChild(link);
                ol.appendChild(li);
            });

            drawerNav.appendChild(ol);
            this.bindTocDrawerEvents(drawerNav);
        },

        /**
         * 绑定目录抽屉点击事件
         */
        bindTocDrawerEvents(container) {
            const links = container.querySelectorAll('.toc-link');
            links.forEach(link => {
                link.addEventListener('click', (e) => {
                    if (!isPlainTocClick(e)) return;
                    e.preventDefault();
                    const headingId = link.getAttribute('data-heading-id') || link.getAttribute('href').slice(1);
                    const heading = document.getElementById(headingId);
                    if (heading) {
                        this._tocDrawer?.close({ restoreFocus: false });
                        smoothScrollToHeading(heading, 80, { focus: true });
                    }
                }, { signal: this._signal });
            });
        },

        /**
         * 初始化标题锚点链接
         */
        initHeadingAnchors() {
            const articleContent = document.getElementById('article-content');
            const signal = this._signal;
            if (!articleContent || signal?.aborted) return;

            const headings = articleContent.querySelectorAll('h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]');

            headings.forEach(heading => {
                const id = heading.getAttribute('id');
                if (!id) return;

                // 创建锚点链接包装器
                heading.style.position = 'relative';

                // 创建锚点图标
                const anchor = document.createElement('button');
                anchor.type = 'button';
                anchor.className = 'heading-anchor';
                anchor.innerHTML = '<span class="icon-[heroicons--link] w-4 h-4"></span>';
                anchor.setAttribute('aria-label', '复制链接');
                const feedback = document.createElement('p');
                feedback.className = 'heading-copy-feedback text-error text-sm font-normal';
                feedback.setAttribute('role', 'status');
                feedback.setAttribute('aria-live', 'polite');
                feedback.hidden = true;
                let operation = 0;
                let resetTimer = null;
                const active = (generation) => !signal?.aborted && anchor.isConnected && generation === operation;
                // 点击复制链接
                anchor.addEventListener('click', async (e) => {
                    e.preventDefault();
                    const generation = ++operation;
                    clearTimeout(resetTimer);
                    resetTimer = null;
                    feedback.hidden = true;
                    feedback.textContent = '';
                    feedback.remove();
                    const url = window.location.origin + window.location.pathname + `#${encodeURIComponent(id)}`;

                    try {
                        await navigator.clipboard.writeText(url);
                        if (!active(generation)) return;
                        anchor.innerHTML = '<span class="icon-[heroicons--check] w-4 h-4"></span>';
                        anchor.setAttribute('aria-label', '已复制链接');
                        anchor.setAttribute('title', '已复制链接');
                        resetTimer = setTimeout(() => {
                            if (!active(generation)) return;
                            anchor.innerHTML = '<span class="icon-[heroicons--link] w-4 h-4"></span>';
                            anchor.setAttribute('aria-label', '复制链接');
                            anchor.removeAttribute('title');
                            resetTimer = null;
                        }, 2000);
                    } catch {
                        if (!active(generation)) return;
                        anchor.innerHTML = '<span class="icon-[heroicons--exclamation-triangle] w-4 h-4"></span>';
                        anchor.setAttribute('aria-label', '复制失败，点击重试');
                        anchor.setAttribute('title', '复制失败，点击重试');
                        feedback.textContent = '复制失败，请重试。';
                        feedback.hidden = false;
                        heading.after(feedback);
                    }
                }, { signal });
                signal?.addEventListener('abort', () => {
                    ++operation;
                    clearTimeout(resetTimer);
                    anchor.remove();
                    feedback.remove();
                }, { once: true });

                heading.appendChild(anchor);
            });
        },

        /**
         * 初始化目录导航 - 动态层级识别系统
         */
        initTOC() {
            const tocNavigation = document.getElementById('toc-nav');
            const drawerNav = document.getElementById('post-toc-drawer-nav');
            const tocCard = document.getElementById('toc-card');
            if (!tocNavigation && !drawerNav) return;

            // 只从文章正文内容区域获取标题元素
            const articleContent = document.getElementById('article-content');
            if (!articleContent) {
                if (tocCard) tocCard.style.display = 'none';
                return;
            }

            const headingElements = articleContent.querySelectorAll('h1, h2, h3, h4, h5, h6');
            if (headingElements.length === 0) {
                if (tocCard) tocCard.style.display = 'none';
                return;
            }

            // 没有侧栏时，备用抽屉列出正文全部标题。
            if (!tocNavigation) {
                ensureHeadingIds(headingElements);
                return watchTocReadingPosition(headingElements, tocNavigation, drawerNav, this._signal);
            }

            // 动态识别层级结构 - 自动检测最高级标题
            const hierarchyInfo = analyzeHeadingHierarchy(headingElements);
            if (hierarchyInfo.filteredHeadings.length === 0) {
                if (tocCard) tocCard.style.display = 'none';
                return;
            }

            // 有目录，显示卡片
            if (tocCard) tocCard.style.display = 'block';

            // 构建动态目录树结构
            const tocTree = buildDynamicTocTree(hierarchyInfo.filteredHeadings, hierarchyInfo.minLevel);
            const tocList = createDynamicTocHTML(tocTree, {
                addTooltip: true,
                onClick: (element) => smoothScrollToHeading(element, 80)
            });

            // 清空现有内容并生成HTML结构
            tocNavigation.innerHTML = '';
            tocNavigation.appendChild(tocList);

            // 初始化自适应布局监听
            this.initAdaptiveLayout();
            return watchTocReadingPosition(hierarchyInfo.filteredHeadings, tocNavigation, drawerNav, this._signal);
        },

        /**
         * 初始化自适应布局监听
         */
        initAdaptiveLayout() {
            const tocContainer = document.querySelector('.toc-container');
            if (!tocContainer) return;

            if (window.ResizeObserver) {
                const resizeObserver = new ResizeObserver(() => {
                    this.updateTocLayout();
                });
                resizeObserver.observe(document.documentElement);
                // ResizeObserver 无法使用 signal，使用 abort 信号手动断开
                this._signal.addEventListener('abort', () => resizeObserver.disconnect(), { once: true });
            }

            window.addEventListener('resize', () => {
                clearTimeout(this.resizeTimeout);
                this.resizeTimeout = setTimeout(() => {
                    this.updateTocLayout();
                }, 150);
            }, { signal: this._signal });
            this._signal.addEventListener('abort', () => clearTimeout(this.resizeTimeout), { once: true });

            this.updateTocLayout();
        },

        /**
         * 更新目录布局
         */
        updateTocLayout() {
            const tocContainer = document.querySelector('.toc-container');
            if (!tocContainer) return;

            // 获取实际内容高度
            const tocNav = document.getElementById('toc-nav');
            if (!tocNav) return;

            const actualContentHeight = tocNav.scrollHeight;

            // 使用 CSS 的 max-height 限制，不手动设置
            // 如果内容少，容器会自动收缩

            // 检查是否需要滚动
            const maxHeight = parseFloat(getComputedStyle(tocContainer).maxHeight);
            const needsScroll = actualContentHeight > maxHeight;
            tocContainer.classList.toggle('has-scroll', needsScroll);
        },

        /**
         * 初始化阅读进度条
         */
        initReadingProgress() {
            const progressBar = document.getElementById('reading-progress');
            if (!progressBar) return;

            let isUpdatingProgress = false;

            const updateProgress = () => {
                const documentHeight = document.documentElement.scrollHeight - window.innerHeight;
                const scrollProgress = (window.scrollY / documentHeight) * 100;
                progressBar.style.width = `${Math.min(scrollProgress, 100)}%`;
                isUpdatingProgress = false;
            };

            const handleProgressScroll = () => {
                if (!isUpdatingProgress) {
                    requestAnimationFrame(updateProgress);
                    isUpdatingProgress = true;
                }
            };

            window.addEventListener('scroll', handleProgressScroll, { passive: true, signal: this._signal });
        },

        /**
         * 初始化代码复制功能
         */
        initCodeCopy() {
            const container = document.getElementById('article-content');
            if (!container) return;
            const codeBlocks = container.querySelectorAll('pre code');

            codeBlocks.forEach((codeElement) => {
                const preElement = codeElement.parentElement;
                if (!preElement || preElement.querySelector('[data-sky-code-copy]')) return;

                const copyButton = document.createElement('button');
                copyButton.type = 'button';
                copyButton.setAttribute('data-sky-code-copy', '');
                copyButton.className = 'absolute top-2 right-2 px-3 py-1 bg-base-200 hover:bg-base-300 rounded text-sm transition-colors';
                copyButton.textContent = '复制';
                copyButton.setAttribute('aria-label', '复制代码');

                preElement.style.position = 'relative';
                preElement.appendChild(copyButton);

                let resetTimer = null;
                this._signal.addEventListener('abort', () => {
                    clearTimeout(resetTimer);
                    copyButton.remove();
                }, { once: true });

                copyButton.addEventListener('click', async () => {
                    clearTimeout(resetTimer);
                    try {
                        await navigator.clipboard.writeText(codeElement.textContent);
                        if (this._signal.aborted) return;
                        copyButton.textContent = '已复制';
                        copyButton.classList.add('bg-success', 'text-success-content');

                        resetTimer = setTimeout(() => {
                            copyButton.textContent = '复制';
                            copyButton.classList.remove('bg-success', 'text-success-content');
                        }, 2000);
                    } catch {
                        if (this._signal.aborted) return;
                        copyButton.textContent = '复制失败';
                        resetTimer = setTimeout(() => {
                            copyButton.textContent = '复制';
                        }, 2000);
                    }
                }, { signal: this._signal });
            });
        },

        /**
         * 初始化字数统计和阅读时间计算
         */
        initWordCount() {
            const articleContent = document.getElementById('article-content');
            const wordCountEl = document.getElementById('word-count');
            const readingTimeEl = document.getElementById('reading-time');

            if (!articleContent || !wordCountEl || !readingTimeEl) return;

            // 克隆内容以便处理
            const clone = articleContent.cloneNode(true);

            // 移除所有代码块
            const codeBlocks = clone.querySelectorAll('pre');
            codeBlocks.forEach(block => block.remove());

            // 获取纯文本内容
            const text = clone.textContent || clone.innerText || '';

            // 统计中文字符数
            const chineseChars = text.match(/[\u4e00-\u9fa5]/g) || [];
            const chineseCount = chineseChars.length;

            // 统计英文单词数
            const englishText = text.replace(/[\u4e00-\u9fa5]/g, ' ');
            const englishWords = englishText.match(/[a-zA-Z]+/g) || [];
            const englishCount = englishWords.length;

            // 总字数（中文字符 + 英文单词）
            const totalWords = chineseCount + englishCount;

            // 计算阅读时间（中文 300 字/分钟，英文 200 词/分钟）
            const readingTimeMinutes = Math.ceil(
                (chineseCount / 300) + (englishCount / 200)
            );

            // 更新显示
            wordCountEl.textContent = totalWords.toLocaleString();
            readingTimeEl.textContent = Math.max(1, readingTimeMinutes);
        },

        /**
         * 初始化回到顶部功能
         */
        initScrollToTop() {
            const scrollTopButton = document.getElementById('scroll-to-top');
            if (!scrollTopButton) return;

            let isCheckingScroll = false;

            const toggleButtonVisibility = () => {
                if (window.scrollY > 300) {
                    scrollTopButton.classList.remove('opacity-0', 'pointer-events-none');
                    scrollTopButton.classList.add('opacity-100');
                } else {
                    scrollTopButton.classList.add('opacity-0', 'pointer-events-none');
                    scrollTopButton.classList.remove('opacity-100');
                }
                isCheckingScroll = false;
            };

            const handleScrollCheck = () => {
                if (!isCheckingScroll) {
                    requestAnimationFrame(toggleButtonVisibility);
                    isCheckingScroll = true;
                }
            };

            window.addEventListener('scroll', handleScrollCheck, { passive: true, signal: this._signal });

            scrollTopButton.addEventListener('click', () => {
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }, { signal: this._signal });
        }
    };

    const handlePageEnter = () => {
        if (!isPostPage()) return;
        pageManager.init();
        void restoreHeadingFragment(document.getElementById('article-content'), pageManager._signal);
    };

    page.onMount(() => {
        handlePageEnter();
        return cleanupPostPage;
    });

})();
