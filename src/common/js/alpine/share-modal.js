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

    // 预设的所有分享平台（含颜色与内联 SVG 路径）
    presetShareItems: [
      {
        id: "wechat",
        name: "微信",
        svgPath:
          "M8.691 2.188C3.891 2.188 0 5.476 0 9.53c0 2.212 1.17 4.203 3.002 5.55a.59.59 0 0 1 .213.665l-.39 1.48c-.019.07-.048.141-.048.213c0 .163.13.295.29.295a.33.33 0 0 0 .167-.054l1.903-1.114a.86.86 0 0 1 .717-.098a10.2 10.2 0 0 0 2.837.403c.276 0 .543-.027.811-.05c-.857-2.578.157-4.972 1.932-6.446c1.703-1.415 3.882-1.98 5.853-1.838c-.576-3.583-4.196-6.348-8.596-6.348M5.785 5.991c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178A1.17 1.17 0 0 1 4.623 7.17c0-.651.52-1.18 1.162-1.18zm5.813 0c.642 0 1.162.529 1.162 1.18a1.17 1.17 0 0 1-1.162 1.178a1.17 1.17 0 0 1-1.162-1.178c0-.651.52-1.18 1.162-1.18m5.34 2.867c-1.797-.052-3.746.512-5.28 1.786c-1.72 1.428-2.687 3.72-1.78 6.22c.942 2.453 3.666 4.229 6.884 4.229c.826 0 1.622-.12 2.361-.336a.72.72 0 0 1 .598.082l1.584.926a.3.3 0 0 0 .14.047c.134 0 .24-.111.24-.247c0-.06-.023-.12-.038-.177l-.327-1.233a.6.6 0 0 1-.023-.156a.49.49 0 0 1 .201-.398C23.024 18.48 24 16.82 24 14.98c0-3.21-2.931-5.837-6.656-6.088V8.89c-.135-.01-.27-.027-.407-.03zm-2.53 3.274c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983a.976.976 0 0 1-.969-.983c0-.542.434-.982.97-.982zm4.844 0c.535 0 .969.44.969.982a.976.976 0 0 1-.969.983a.976.976 0 0 1-.969-.983c0-.542.434-.982.969-.982",
        color: "#07c160",
        type: "qrcode",
      },
      {
        id: "x",
        name: "X",
        svgPath:
          "M14.234 10.162L22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299l-.929-1.329L3.076 1.56h3.182l5.965 8.532l.929 1.329l7.754 11.09h-3.182z",
        color: "#000000",
        type: "url",
        url: "https://twitter.com/intent/tweet?url={url}&text={title}",
      },
      {
        id: "telegram",
        name: "Telegram",
        svgPath:
          "M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12a12 12 0 0 0 12-12A12 12 0 0 0 12 0zm4.962 7.224c.1-.002.321.023.465.14a.5.5 0 0 1 .171.325c.016.093.036.306.02.472c-.18 1.898-.962 6.502-1.36 8.627c-.168.9-.499 1.201-.82 1.23c-.696.065-1.225-.46-1.9-.902c-1.056-.693-1.653-1.124-2.678-1.8c-1.185-.78-.417-1.21.258-1.91c.177-.184 3.247-2.977 3.307-3.23c.007-.032.014-.15-.056-.212s-.174-.041-.249-.024q-.159.037-5.061 3.345q-.72.495-1.302.48c-.428-.008-1.252-.241-1.865-.44c-.752-.245-1.349-.374-1.297-.789q.04-.324.893-.663q5.247-2.286 6.998-3.014c3.332-1.386 4.025-1.627 4.476-1.635",
        color: "#26a5e4",
        type: "url",
        url: "https://telegram.me/share/url?url={url}&text={title}",
      },
      {
        id: "facebook",
        name: "Facebook",
        svgPath:
          "M9.101 23.691v-7.98H6.627v-3.667h2.474v-1.58c0-4.085 1.848-5.978 5.858-5.978c.401 0 .955.042 1.468.103a9 9 0 0 1 1.141.195v3.325a9 9 0 0 0-.653-.036a27 27 0 0 0-.733-.009c-.707 0-1.259.096-1.675.309a1.7 1.7 0 0 0-.679.622c-.258.42-.374.995-.374 1.752v1.297h3.919l-.386 2.103l-.287 1.564h-3.246v8.245C19.396 23.238 24 18.179 24 12.044c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.628 3.874 10.35 9.101 11.647",
        color: "#1877f2",
        type: "url",
        url: "https://facebook.com/sharer/sharer.php?u={url}",
      },
      {
        id: "qq",
        name: "QQ",
        svgPath:
          "M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.69 4.643-.438 4.673c.54.065 2.103-2.472 2.103-2.472c0 1.469.756 3.387 2.394 4.771c-.612.188-1.363.479-1.845.835c-.434.32-.379.646-.301.778c.343.578 5.883.369 7.482.189c1.6.18 7.14.389 7.483-.189c.078-.132.132-.458-.301-.778c-.483-.356-1.233-.646-1.846-.836c1.637-1.384 2.393-3.302 2.393-4.771c0 0 1.563 2.537 2.103 2.472c.251-.03.581-1.39-.438-4.673",
        color: "#12b7f5",
        type: "url",
        url: "https://connect.qq.com/widget/shareqq/index.html?url={url}&title={title}",
      },
      {
        id: "qzone",
        name: "QQ空间",
        svgPath:
          "M23.987 9.201c-.032-.099-.127-.223-.334-.258S16.3 7.537 16.3 7.537s-.105-.022-.198-.07c-.092-.047-.127-.167-.127-.167S12.447.954 12.349.768C12.25.58 12.104.53 12 .53s-.25.05-.349.238C11.553.954 8.025 7.3 8.025 7.3s-.036.12-.129.167c-.092.047-.197.07-.197.07S.555 8.907.347 8.942c-.208.036-.302.16-.333.258a.48.48 0 0 0 .125.45L5.5 15.14s.072.08.12.172c.015.104.004.21.004.21s-1.189 7.243-1.22 7.451a.46.46 0 0 0 .16.43c.082.062.232.106.42.013c.19-.093 6.813-3.261 6.813-3.261s.098-.044.201-.061s.201.06.201.06s6.624 3.17 6.813 3.262c.188.094.338.05.421-.013a.46.46 0 0 0 .16-.43l-.93-5.678c.875-.54 1.424-1.039 1.848-1.747c-2.594.97-6.007 1.717-9.416 1.866c-.915.041-2.41.097-3.473-.015c-.679-.07-1.17-.144-1.244-.438c-.053-.215.054-.46.545-.83l2.862-2.156c1.285-.968 3.56-2.47 3.56-2.732c0-.285-2.145-.78-4.038-.78c-1.945 0-2.276.131-2.812.167c-.488.034-.769.005-.804-.138c-.06-.248.183-.389.588-.568c.71-.314 1.86-.594 1.985-.626c.194-.052 3.082-.805 5.618-.535c1.319.14 3.245.668 3.245 1.276c0 .342-1.721 1.495-3.226 2.598c-1.149.843-2.217 1.56-2.217 1.688c0 .342 3.534 1.241 6.69 1.01l.003-.022c.048-.092.12-.172.12-.172l5.362-5.49a.48.48 0 0 0 .127-.45",
        color: "#fece00",
        type: "url",
        url: "https://sns.qzone.qq.com/cgi-bin/qzshare/cgi_qzshare_onekey?url={url}&title={title}",
      },
      {
        id: "weibo",
        name: "微博",
        svgPath:
          "M10.098 20.323c-3.977.391-7.414-1.406-7.672-4.02c-.259-2.609 2.759-5.047 6.74-5.441c3.979-.394 7.413 1.404 7.671 4.018c.259 2.6-2.759 5.049-6.737 5.439zM9.05 17.219c-.384.616-1.208.884-1.829.602c-.612-.279-.793-.991-.406-1.593c.379-.595 1.176-.861 1.793-.601c.622.263.82.972.442 1.592m1.27-1.627c-.141.237-.449.353-.689.253c-.236-.09-.313-.361-.177-.586c.138-.227.436-.346.672-.24c.239.09.315.36.18.601zm.176-2.719c-1.893-.493-4.033.45-4.857 2.118c-.836 1.704-.026 3.591 1.886 4.21c1.983.64 4.318-.341 5.132-2.179c.8-1.793-.201-3.642-2.161-4.149m7.563-1.224c-.346-.105-.57-.18-.405-.615c.375-.977.42-1.804 0-2.404c-.781-1.112-2.915-1.053-5.364-.03c0 0-.766.331-.571-.271c.376-1.217.315-2.224-.27-2.809c-1.338-1.337-4.869.045-7.888 3.08C1.309 10.87 0 13.273 0 15.348c0 3.981 5.099 6.395 10.086 6.395c6.536 0 10.888-3.801 10.888-6.82c0-1.822-1.547-2.854-2.915-3.284zm1.908-5.092a3.1 3.1 0 0 0-2.96-.962a.786.786 0 0 0-.616.932a.79.79 0 0 0 .932.602a1.51 1.51 0 0 1 1.442.465c.376.421.466.977.316 1.473a.786.786 0 0 0 .51.992a.813.813 0 0 0 .992-.512a3.11 3.11 0 0 0-.646-3.035zm2.418-2.195c-1.576-1.757-3.905-2.419-6.054-1.968a.91.91 0 0 0-.706 1.081a.91.91 0 0 0 1.082.707a4.5 4.5 0 0 1 4.296 1.383a4.53 4.53 0 0 1 .947 4.416a.91.91 0 0 0 .586 1.157c.479.165.991-.104 1.157-.586a6.39 6.39 0 0 0-1.338-6.235z",
        color: "#e6162d",
        type: "url",
        url: "https://service.weibo.com/share/share.php?url={url}&title={title}",
      },
      {
        id: "douban",
        name: "豆瓣",
        svgPath:
          "M.51 3.06h22.98V.755H.51zm20.976 2.537v9.608h-2.137l-1.669 5.76H24v2.28H0v-2.28h6.32l-1.67-5.76H2.515V5.597h18.972Zm-5.066 9.608H7.58l1.67 5.76h5.501zM18.367 7.9H5.634v5.025h12.733z",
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
        if (
          this._destroyed ||
          !this.isOpen ||
          generation !== this._openGeneration ||
          operation !== this._copyGeneration
        )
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
        if (
          this._destroyed ||
          !this.isOpen ||
          generation !== this._openGeneration ||
          operation !== this._copyGeneration
        )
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
