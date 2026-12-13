import { restoreTriggerFocus } from "../modal-focus.js";

/**
 * 通用分享弹窗组件
 * 模板使用：templates/modules/share-modal.html
 *
 * 支持的 data 属性：
 * - data-share-url: 分享链接
 * - data-share-title: 分享标题
 * - data-share-item-ids: 启用的平台ID列表（逗号分隔）
 * - data-share-item-ids-configured: 是否明确配置平台（允许空列表）
 *
 * 触发方式：$dispatch('open-share-modal')
 */
export function createShareModal() {
  // Alpine 为各事件创建不同作用域代理；所有权不能依赖 this 的对象身份。
  const scrollLockOwner = Symbol("share-modal");
  let exposedComponent;
  return {
    // 页面信息
    permalink: "",
    title: "",
    qrcodePageUrl: "",

    // 状态
    isOpen: false,
    copied: false,
    copyError: "",
    _destroyed: false,
    _openGeneration: 0,
    _copyGeneration: 0,
    _triggerElement: null,
    _scrollLockBody: null,
    _copyTimeout: null,
    _nativeSharing: false,

    // 启用的平台 ID 列表
    shareItemIds: [],
    shareItemIdsConfigured: false,

    // 预设的所有分享平台（含颜色）
    presetShareItems: [
      { id: "wechat", name: "微信", icon: "icon-[simple-icons--wechat]", color: "#07c160", type: "qrcode" },
      {
        id: "x",
        name: "X",
        icon: "icon-[simple-icons--x]",
        color: "#000000",
        type: "url",
        url: "https://twitter.com/intent/tweet?url={url}&text={title}",
      },
      {
        id: "telegram",
        name: "Telegram",
        icon: "icon-[simple-icons--telegram]",
        color: "#26a5e4",
        type: "url",
        url: "https://telegram.me/share/url?url={url}&text={title}",
      },
      {
        id: "facebook",
        name: "Facebook",
        icon: "icon-[simple-icons--facebook]",
        color: "#1877f2",
        type: "url",
        url: "https://facebook.com/sharer/sharer.php?u={url}",
      },
      {
        id: "qq",
        name: "QQ",
        icon: "icon-[simple-icons--tencentqq]",
        color: "#12b7f5",
        type: "url",
        url: "https://connect.qq.com/widget/shareqq/index.html?url={url}&title={title}",
      },
      {
        id: "qzone",
        name: "QQ空间",
        icon: "icon-[simple-icons--qzone]",
        color: "#fece00",
        type: "url",
        url: "https://sns.qzone.qq.com/cgi-bin/qzshare/cgi_qzshare_onekey?url={url}&title={title}",
      },
      {
        id: "weibo",
        name: "微博",
        icon: "icon-[simple-icons--sinaweibo]",
        color: "#e6162d",
        type: "url",
        url: "https://service.weibo.com/share/share.php?url={url}&title={title}",
      },
      {
        id: "douban",
        name: "豆瓣",
        icon: "icon-[simple-icons--douban]",
        color: "#007722",
        type: "url",
        url: "https://www.douban.com/share/service?href={url}&name={title}",
      },
      { id: "native", name: "更多", icon: "icon-[heroicons--share]", color: "#6366f1", type: "native" },
    ],

    // 初始化
    init() {
      const shareUrl = this.$el.dataset.shareUrl || this.$el.dataset.postUrl || "";
      const shareTitle = this.$el.dataset.shareTitle || this.$el.dataset.postTitle || "";
      const shareItemIdsStr = this.$el.dataset.shareItemIds || "";
      this.shareItemIdsConfigured = this.$el.dataset.shareItemIdsConfigured === "true";
      this.qrcodePageUrl = this.$el.dataset.qrcodePageUrl || "/assets/qrcode/qrcode-share.html";

      // Jackson 文本节点被 Thymeleaf 拼接时保留 JSON 引号；普通配置仍是逗号分隔字符串。
      let parsedShareItemIds;
      try {
        const parsed = JSON.parse(`[${shareItemIdsStr}]`);
        if (parsed.every((item) => typeof item === "string")) parsedShareItemIds = parsed;
      } catch {
        // 普通的逗号分隔配置不是 JSON。
      }
      this.shareItemIds = shareItemIdsStr
        ? (parsedShareItemIds || shareItemIdsStr.split(",")).map((item) => item.trim())
        : [];
      this.title = shareTitle || document.title;

      // 设置分享链接（转换为绝对 URL）
      if (shareUrl) {
        if (shareUrl.startsWith("/")) {
          this.permalink = window.location.origin + shareUrl;
        } else if (/^https?:\/\//i.test(shareUrl)) {
          this.permalink = shareUrl;
        } else {
          this.permalink = window.location.href;
        }
      } else {
        this.permalink = window.location.href;
      }

      // 暴露到全局，供原生 onclick 调用（解决 teleport 后的作用域问题）
      exposedComponent = this;
      window.__shareModal = exposedComponent;
    },

    destroy() {
      this._destroyed = true;
      this.closeModal(false);
      if (window.__shareModal === exposedComponent) delete window.__shareModal;
    },

    // 计算属性：过滤出启用的分享平台
    get activeShareItems() {
      if (!this.shareItemIds || this.shareItemIds.length === 0) {
        return this.shareItemIdsConfigured ? [] : this.presetShareItems;
      }
      return this.shareItemIds.map((id) => this.presetShareItems.find((item) => item.id === id)).filter(Boolean);
    },

    // 打开弹窗
    openModal(trigger = document.activeElement) {
      if (this._destroyed || this.isOpen) return;
      this._triggerElement = typeof trigger?.focus === "function" ? trigger : document.activeElement;
      const body = document.body;
      const previousLock = body._skyShareModalScrollLock;
      body._skyShareModalScrollLock = {
        owner: scrollLockOwner,
        // 新页面的分享接管旧组件时，沿用最初样式，避免把 hidden 当作原始值。
        overflow: previousLock && body.style.overflow === "hidden" ? previousLock.overflow : body.style.overflow,
      };
      this._scrollLockBody = body;
      body.style.overflow = "hidden";
      this.copied = false;
      this.copyError = "";
      this.isOpen = true;
      const generation = ++this._openGeneration;
      this.$nextTick(() => {
        if (!this._destroyed && this.isOpen && generation === this._openGeneration) {
          // Native modalization enters the top layer and makes all background
          // content inert, including plugin hosts added after opening.
          const { shareOverlay, shareDialog, shareBody } = this.$refs;
          if (!shareOverlay.open) shareOverlay.showModal();
          shareBody.scrollTop = 0;
          // 首次打开时 x-show 可能到下一帧才移除 display:none。
          if (shareDialog.getClientRects().length) {
            this.focusDialog();
          } else {
            requestAnimationFrame(() => {
              if (this._destroyed || !shareOverlay.open || generation !== this._openGeneration) return;
              const active = document.activeElement;
              if (active === document.body || active === shareOverlay || active === shareDialog) this.focusDialog();
            });
          }
        }
      });
    },

    focusableControls() {
      return [
        ...(this.$refs.shareDialog?.querySelectorAll(
          'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ) || []),
      ].filter((element) => element.getClientRects().length > 0 && !element.closest("[inert]"));
    },

    focusDialog() {
      (this.focusableControls()[0] || this.$refs.shareDialog)?.focus();
    },

    trapFocus(event) {
      const dialog = this.$refs.shareDialog;
      const items = this.focusableControls();
      const active = document.activeElement;
      const outsideControls = !items.includes(active);
      if (!items.length || outsideControls || (event.shiftKey ? active === items[0] : active === items.at(-1))) {
        event.preventDefault();
        (event.shiftKey ? items.at(-1) || dialog : items[0] || dialog)?.focus();
      }
    },

    // 关闭弹窗
    closeModal(restoreFocus = true) {
      const wasOpen = this.isOpen;
      this.isOpen = false;
      this._nativeSharing = false;
      this.copied = false;
      this.copyError = "";
      this.$refs.shareOverlay?.close();
      const generation = ++this._openGeneration;
      ++this._copyGeneration;
      const body = this._scrollLockBody;
      const lock = body?._skyShareModalScrollLock;
      if (lock?.owner === scrollLockOwner) {
        if (body.style.overflow === "hidden") body.style.overflow = lock.overflow;
        delete body._skyShareModalScrollLock;
      }
      this._scrollLockBody = null;
      clearTimeout(this._copyTimeout);
      this._copyTimeout = null;
      const trigger = this._triggerElement;
      this._triggerElement = null;
      if (restoreFocus && wasOpen) {
        this.$nextTick(() => {
          if (!this._destroyed && !this.isOpen && generation === this._openGeneration) {
            restoreTriggerFocus(trigger);
          }
        });
      }
    },

    // 复制链接
    async copyUrl() {
      if (this._destroyed || !this.isOpen) return;
      const generation = this._openGeneration;
      const operation = ++this._copyGeneration;
      clearTimeout(this._copyTimeout);
      this._copyTimeout = null;
      this.copied = false;
      this.copyError = "";
      try {
        await navigator.clipboard.writeText(this.permalink);
        if (this._destroyed || !this.isOpen || generation !== this._openGeneration || operation !== this._copyGeneration)
          return;
        this.copied = true;
        clearTimeout(this._copyTimeout);
        this._copyTimeout = setTimeout(() => {
          if (!this._destroyed && generation === this._openGeneration && operation === this._copyGeneration) {
            this.copied = false;
            this._copyTimeout = null;
          }
        }, 2000);
      } catch {
        if (this._destroyed || !this.isOpen || generation !== this._openGeneration || operation !== this._copyGeneration)
          return;
        this.copied = false;
        this.copyError = "复制失败，请选择链接后手动复制。";
        this.$refs.shareLink?.focus({ preventScroll: true });
        this.$refs.shareLink?.select();
        this.$nextTick(() => {
          if (this.isOpen && this.copyError && operation === this._copyGeneration) {
            const body = this.$refs.shareBody;
            body.scrollTop = body.scrollHeight;
          }
        });
      }
    },

    // 处理分享 - 直接在点击事件中处理，确保用户手势有效
    async handleShare(platformId) {
      if (this._destroyed || !this.isOpen) return;
      const platform = this.activeShareItems.find((item) => item?.id === platformId);
      if (!platform) return;

      if (platform.type === "native") {
        // 原生分享必须在用户手势中直接调用
        if (navigator.share) {
          if (this._nativeSharing) return;
          const generation = this._openGeneration;
          this._nativeSharing = true;
          try {
            await navigator.share({
              title: this.title,
              url: this.permalink,
            });
          } catch {
            // 用户取消和浏览器拒绝都由当前弹窗收尾，避免未处理的 Promise 拒绝。
          } finally {
            if (!this._destroyed && generation === this._openGeneration) this.closeModal();
          }
        } else {
          // 不支持原生分享（非 HTTPS 或浏览器不支持）
          this.copyUrl();
        }
      } else if (platform.type === "qrcode") {
        this.closeModal();
        this.shareToWeChat();
      } else {
        this.closeModal();
        this.shareToUrl(platform);
      }
    },

    // URL 分享
    shareToUrl(platform) {
      const shareUrl = platform.url
        .replace(/{url}/g, encodeURIComponent(this.permalink))
        .replace(/{title}/g, encodeURIComponent(this.title));
      const width = 600,
        height = 500;
      const left = (window.innerWidth - width) / 2;
      const top = (window.innerHeight - height) / 2;
      window.open(
        shareUrl,
        `分享到${platform.name}`,
        `width=${width},height=${height},left=${left},top=${top},menubar=no,toolbar=no,status=no,scrollbars=yes,resizable=yes,noopener,noreferrer`,
      );
    },

    // 微信二维码分享
    shareToWeChat() {
      const width = 400,
        height = 500;
      const left = (window.innerWidth - width) / 2;
      const top = (window.innerHeight - height) / 2;
      const qrcodePage = new URL(this.qrcodePageUrl, window.location.origin);
      qrcodePage.searchParams.set("url", this.permalink);
      window.open(
        qrcodePage.toString(),
        "微信扫码分享",
        `width=${width},height=${height},left=${left},top=${top},menubar=no,toolbar=no,status=no,scrollbars=no,resizable=no,noopener,noreferrer`,
      );
    },
  };
}
