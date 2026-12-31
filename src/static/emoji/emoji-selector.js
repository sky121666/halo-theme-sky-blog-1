export function mountEmojiSelector() {
const EMOJI_DATA = [
  '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇',
  '🙂', '🙃', '😉', '😌', '😍', '🥰', '😘', '😗', '😙', '😚',
  '😋', '😛', '😝', '😜', '🤪', '🤨', '🧐', '🤓', '😎', '🤩',
  '🥳', '😏', '😒', '😞', '😔', '😟', '😕', '🙁', '☹️', '😣',
  '😖', '😫', '😩', '🥺', '😢', '😭', '😤', '😠', '😡', '🤬',
  '🤯', '😳', '🥵', '🥶', '😱', '😨', '😰', '😥', '😓', '🤗',
  '🤔', '🤭', '🤫', '🤥', '😶', '😐', '😑', '😬', '🙄', '😯',
  '😦', '😧', '😮', '😲', '🥱', '😴', '🤤', '😪', '😵', '🤐',
  '🥴', '🤢', '🤮', '🤧', '😷', '🤒', '🤕', '🤑', '🤠', '😈',
  '👿', '👹', '👺', '🤡', '💩', '👻', '💀', '☠️', '👽', '👾',
  '🤖', '🎃', '😺', '😸', '😹', '😻', '😼', '😽', '🙀', '😿',
  '😾', '👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤏', '✌️', '🤞',
  '🤟', '🤘', '🤙', '👈', '👉', '👆', '🖕', '👇', '☝️', '👍',
  '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🤝',
  '🙏', '✍️', '💅', '🤳', '💪', '🦾', '🦿', '🦵', '🦶', '👂',
  '🦻', '👃', '🧠', '🦷', '🦴', '👀', '👁️', '👅', '👄', '💋',
  '🩸', '👶', '🧒', '👦', '👧', '🧑', '👱', '👨', '🧔', '👩',
  '🧓', '👴', '👵', '🙍', '🙎', '🙅', '🙆', '💁', '🙋', '🧏',
  '🙇', '🤦', '🤷', '👮', '🕵️', '💂', '👷', '🤴', '👸', '👳',
  '👲', '🧕', '🤵', '👰', '🤰', '🤱', '👼', '🎅', '🤶', '🦸',
];

class EmojiSelector {
  constructor() {
    this.currentTarget = null;
    this.selectorElement = null;
    this.isVisible = false;
    this.globalClickHandler = null;
    this.globalClickTimer = null;
    this.init();
  }

  init() {
    this.createSelectorElement();
    this.bindEvents();
  }

  createSelectorElement() {
    const selector = document.createElement('div');
    selector.id = 'emoji-selector';
    selector.className = 'emoji-selector';
    selector.innerHTML = `
      <div class="emoji-selector-content">
        <div class="emoji-grid">
          ${EMOJI_DATA.map(emoji => `
            <button type="button" class="emoji-item" data-emoji="${emoji}" title="${emoji}">
              ${emoji}
            </button>
          `).join('')}
        </div>
      </div>
    `;
    document.body.appendChild(selector);
    this.selectorElement = selector;
  }

  bindEvents() {
    this.selectorElement.addEventListener('click', (e) => {
      e.stopPropagation();

      if (e.target.classList.contains('emoji-item')) {
        const emoji = e.target.dataset.emoji;
        this.selectEmoji(emoji);
      }
    });
  }

  show(targetElement, triggerElement) {
    (targetElement.closest('[aria-modal="true"]') || document.body).appendChild(this.selectorElement);
    this.currentTarget = targetElement;
    this.isVisible = true;
    this.positionSelector(triggerElement);
    this.selectorElement.classList.add('show');

    // 添加全局点击监听（延迟添加，避免立即触发）
    this.clearGlobalClickTimer();
    this.globalClickTimer = window.setTimeout(() => {
      this.globalClickTimer = null;
      if (!this.isVisible || !this.selectorElement?.isConnected) return;
      this.addGlobalClickListener();
    }, 100);
  }

  hide() {
    this.isVisible = false;
    this.selectorElement.classList.remove('show');
    this.currentTarget = null;
    this.clearGlobalClickTimer();
    this.removeGlobalClickListener();
  }

  clearGlobalClickTimer() {
    if (this.globalClickTimer === null) return;
    window.clearTimeout(this.globalClickTimer);
    this.globalClickTimer = null;
  }

  addGlobalClickListener() {
    if (this.globalClickHandler) {
      this.removeGlobalClickListener();
    }

    this.globalClickHandler = (e) => {
      if (!this.isVisible) return;
      if (this.selectorElement.contains(e.target)) return;
      if (e.target.closest('[data-emoji-trigger]')) return;
      this.hide();
    };

    // 使用捕获阶段确保事件能被正确处理
    document.addEventListener('click', this.globalClickHandler, true);
  }

  removeGlobalClickListener() {
    if (this.globalClickHandler) {
      document.removeEventListener('click', this.globalClickHandler, true);
      this.globalClickHandler = null;
    }
  }

  positionSelector(triggerElement) {
    if (!triggerElement) return;

    const triggerRect = triggerElement.getBoundingClientRect();
    const selectorWidth = 320;
    const selectorHeight = 280;

    let left = triggerRect.left;
    let top = triggerRect.bottom + 8;

    if (left + selectorWidth > window.innerWidth) {
      left = window.innerWidth - selectorWidth - 16;
    }

    if (left < 16) {
      left = 16;
    }

    if (top + selectorHeight > window.innerHeight) {
      top = triggerRect.top - selectorHeight - 8;
    }

    this.selectorElement.style.left = `${left}px`;
    this.selectorElement.style.top = `${top}px`;
  }

  selectEmoji(emoji) {
    if (!this.currentTarget) return;

    const start = this.currentTarget.selectionStart || 0;
    const end = this.currentTarget.selectionEnd || 0;
    const value = this.currentTarget.value || '';

    const newValue = value.slice(0, start) + emoji + value.slice(end);
    this.currentTarget.value = newValue;

    const newCursorPos = start + emoji.length;
    this.currentTarget.setSelectionRange(newCursorPos, newCursorPos);

    const inputEvent = new Event('input', { bubbles: true });
    this.currentTarget.dispatchEvent(inputEvent);
    this.currentTarget.focus();

    const clickedItem = this.selectorElement.querySelector(`[data-emoji="${emoji}"]`);
    if (clickedItem) {
      clickedItem.classList.add('clicked');
      setTimeout(() => {
        clickedItem.classList.remove('clicked');
      }, 150);
    }

    this.hide();
  }

  destroy() {
    this.isVisible = false;
    this.clearGlobalClickTimer();
    this.removeGlobalClickListener();
    if (this.selectorElement) {
      this.selectorElement.remove();
    }
  }
}

let emojiSelectorInstance = null;

function showEmojiSelector(targetElement, triggerElement) {
  if (!emojiSelectorInstance) {
    emojiSelectorInstance = new EmojiSelector();
  }

  if (emojiSelectorInstance.isVisible && emojiSelectorInstance.currentTarget === targetElement) {
    emojiSelectorInstance.hide();
  } else {
    emojiSelectorInstance.show(targetElement, triggerElement);
  }
}

function hideEmojiSelector() {
  if (emojiSelectorInstance) {
    emojiSelectorInstance.hide();
  }
}

function cleanupEmojiSelector() {
  if (emojiSelectorInstance) {
    emojiSelectorInstance.destroy();
    emojiSelectorInstance = null;
  }

  if (window.showEmojiSelector === showEmojiSelector) window.showEmojiSelector = undefined;
  if (window.hideEmojiSelector === hideEmojiSelector) window.hideEmojiSelector = undefined;
}

window.showEmojiSelector = showEmojiSelector;
window.hideEmojiSelector = hideEmojiSelector;
return cleanupEmojiSelector;
}
