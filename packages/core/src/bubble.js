/**
 * Pawge Speech Bubble — 统一气泡浮层（SVG 与 Pixel 宠物共用，零重复样式与定位逻辑）
 */

const BUBBLE_STYLE_ID = 'pawge-speech-bubble-styles';
let _bubbleRefs = 0;

function ensureBubbleStyles() {
  if (typeof document === 'undefined' || document.getElementById(BUBBLE_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = BUBBLE_STYLE_ID;
  style.textContent = `
.pawge-shout-bubble {
  position: fixed;
  left: 0;
  top: 0;
  z-index: 1002;
  max-width: min(260px, calc(100vw - 24px));
  padding: 6px 12px 7px;
  border-radius: 0;
  background: #ffffff;
  color: #263238;
  border: 3px solid #263238;
  box-shadow: 4px 4px 0 #263238;
  font-family: ui-rounded, "SF Pro Rounded", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 13px;
  font-weight: 800;
  line-height: 1.3;
  letter-spacing: 0.02em;
  pointer-events: none;
  opacity: 0;
  transform: translate3d(0, 6px, 0) scale(0.92);
  transition: opacity 0.16s ease, transform 0.2s cubic-bezier(.2, 1.6, .4, 1);
  white-space: nowrap;
  text-align: center;
}
.pawge-shout-bubble.is-visible {
  opacity: 1;
  transform: translate3d(0, 0, 0) scale(1);
}
.pawge-shout-bubble::after {
  content: "";
  position: absolute;
  left: 50%;
  bottom: -9px;
  width: 10px;
  height: 10px;
  background: #ffffff;
  border-right: 3px solid #263238;
  border-bottom: 3px solid #263238;
  transform: translateX(-50%) rotate(45deg);
}`;
  (document.head || document.documentElement).appendChild(style);
}

export class SpeechBubble {
  constructor() {
    ensureBubbleStyles();
    _bubbleRefs += 1;
    this.el = null;
    this._hideTimer = 0;
    this._until = 0;
    this._destroyed = false;
  }

  _ensureNode() {
    if (this._destroyed || typeof document === 'undefined') return null;
    if (this.el && this.el.isConnected) return this.el;
    const node = document.createElement('div');
    node.className = 'pawge-shout-bubble';
    node.setAttribute('data-pawge-ignore', 'true');
    node.setAttribute('aria-hidden', 'true');
    (document.body || document.documentElement).appendChild(node);
    this.el = node;
    return node;
  }

  /**
   * 展示气泡。anchor 可传 { x, y, width?, topLift? } 或直接传 HTMLElement（如 slotEl）。
   */
  show(text, anchor = null, durationMs = 2000) {
    if (this._destroyed || !text) return;
    const node = this._ensureNode();
    if (!node) return;
    node.textContent = String(text);
    this._until = performance.now() + Math.max(200, durationMs);
    this.position(anchor);
    node.classList.add('is-visible');
    clearTimeout(this._hideTimer);
    this._hideTimer = setTimeout(() => this.hide(), Math.max(200, durationMs));
  }

  position(anchor) {
    if (!this.el || !anchor) return;
    const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight || 820 : 820;
    let cx = vw / 2;
    let topEdge = vh / 2;
    if (typeof anchor.getBoundingClientRect === 'function') {
      const sr = anchor.getBoundingClientRect();
      cx = sr.left + sr.width / 2;
      topEdge = sr.top;
    } else if (Number.isFinite(anchor.x) && Number.isFinite(anchor.y)) {
      cx = anchor.x;
      topEdge = anchor.y;
    }
    const bw = Math.min(260, this.el.offsetWidth || 160);
    const bh = this.el.offsetHeight || 34;
    const left = Math.max(12, Math.min(vw - bw - 12, cx - bw / 2));
    const lift = Number.isFinite(anchor.topLift) ? anchor.topLift : bh + 12;
    const top = topEdge - lift < 60
      ? Math.min(vh - bh - 12, topEdge + 12)
      : Math.max(10, topEdge - lift);
    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round(top)}px`;
  }

  isActive() {
    return Boolean(this.el && this.el.classList.contains('is-visible') && performance.now() < this._until);
  }

  hide() {
    clearTimeout(this._hideTimer);
    this._until = 0;
    if (this.el) this.el.classList.remove('is-visible');
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    clearTimeout(this._hideTimer);
    if (this.el) {
      this.el.remove();
      this.el = null;
    }
    _bubbleRefs = Math.max(0, _bubbleRefs - 1);
    if (_bubbleRefs === 0 && typeof document !== 'undefined') {
      const style = document.getElementById(BUBBLE_STYLE_ID);
      if (style) style.remove();
    }
  }
}
