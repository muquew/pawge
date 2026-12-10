/**
 * Pawge Page Perception — DOM 平台与敏感禁区感知模块
 * 从零设计：只依赖标准 DOM 与 CSS 几何信息，零引擎硬编码、零外链依赖。
 *
 * 输出两类核心空间数据（统一以文档坐标 docLeft/docTop 为基准，支持零回流视口投影）：
 * - platforms: 可站立元素集合（heading / image / button / code / quote / card）
 * - restrictedZones: 敏感输入禁区（password / payment / captcha，永不落脚）
 * - inputExclusions: 所有非敏感普通输入控件外包框（永不落脚且阻止外层容器成为平台）
 */

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'BR', 'HR', 'OPTION']);
const INPUT_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

const KIND_LABELS = {
  heading: '标题',
  image: '图片',
  button: '按钮',
  code: '代码块',
  quote: '引用',
  card: '卡片',
};

const RESTRICT_LABELS = {
  password: '禁区 · 密码',
  payment: '禁区 · 支付字段',
  captcha: '禁区 · 验证码区',
};

const PAYMENT_RE = /(card[-_\s]?num|credit|debit|payment|billing|cvv|cvc|csc|expir|卡号|有效期|安全码|支付|银行卡)/i;
const PASSWORD_RE = /(password|passwd|pwd|passcode|密码|口令)/i;
const CAPTCHA_RE = /(captcha|vcode|seccode|auth[-_\s]?code|verify[-_\s]?code|验证码|校验码|图形码)/i;

function isElementVisible(el, style) {
  if (!el || el.nodeType !== 1) return false;
  const s = style || window.getComputedStyle(el);
  if (s.display === 'none' || s.visibility === 'hidden') return false;
  if (parseFloat(s.opacity) === 0) return false;
  return true;
}

function getAssociatedLabelText(el) {
  const parts = [];
  if (el.id) {
    try {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl) parts.push(lbl.textContent || '');
    } catch (_) {}
  }
  const wrapLabel = el.closest('label');
  if (wrapLabel) parts.push(wrapLabel.textContent || '');
  const fieldWrap = el.closest('.field, fieldset, [role="group"]');
  if (fieldWrap) {
    const firstLbl = fieldWrap.querySelector('label, legend');
    if (firstLbl) parts.push(firstLbl.textContent || '');
  }
  return parts.join(' ').trim();
}

function getInputHints(el) {
  return [
    el.getAttribute('name') || '',
    el.getAttribute('id') || '',
    el.getAttribute('autocomplete') || '',
    el.getAttribute('placeholder') || '',
    el.getAttribute('aria-label') || '',
    el.getAttribute('alt') || '',
    getAssociatedLabelText(el),
  ].join(' ');
}

function classifyInputKind(el) {
  const type = (el.getAttribute('type') || '').toLowerCase();
  if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset') {
    return null;
  }
  const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
  const hints = getInputHints(el);

  if (ac.includes('cc-') || PAYMENT_RE.test(hints)) return 'payment';
  if (type === 'password' || ac.includes('password') || PASSWORD_RE.test(hints)) return 'password';
  if (CAPTCHA_RE.test(hints)) return 'captcha';
  return 'input';
}

function rectIntersects(a, b, pad = 2) {
  return (
    a.left < b.right + pad &&
    a.right > b.left - pad &&
    a.top < b.bottom + pad &&
    a.bottom > b.top - pad
  );
}

function horizontalOverlapRatio(a, b) {
  const left = Math.max(a.left, b.left);
  const right = Math.min(a.right, b.right);
  const overlap = Math.max(0, right - left);
  const minW = Math.min(a.width, b.width);
  return minW > 0 ? overlap / minW : 0;
}

function parseColorLuminance(bg) {
  if (!bg || bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)') return null;
  const m = bg.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  const alpha = m[4] !== undefined ? parseFloat(m[4]) : 1;
  if (alpha < 0.35) return null;
  const r = parseFloat(m[1]) / 255;
  const g = parseFloat(m[2]) / 255;
  const b = parseFloat(m[3]) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function detectBackdropDark(el) {
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const s = window.getComputedStyle(cur);
    const lum = parseColorLuminance(s.backgroundColor);
    if (lum !== null) return lum < 0.36;
    cur = cur.parentElement;
  }
  return false;
}

function isPinnedStickyHeader(el, rect) {
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const s = window.getComputedStyle(cur);
    if (s.position === 'fixed') return true;
    if (s.position === 'sticky') {
      const topVal = parseFloat(s.top);
      if (!Number.isNaN(topVal) && topVal <= 24 && rect.top <= 48) return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function getTightTextOrElementRect(el, rawRect, style) {
  const hasVisibleBox =
    parseColorLuminance(style.backgroundColor) !== null ||
    parseFloat(style.borderTopWidth) > 0;
  if (hasVisibleBox) return rawRect;

  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    const tr = range.getBoundingClientRect();
    if (tr.width >= 24 && tr.height >= 10) {
      const padX = 10;
      const left = Math.max(rawRect.left, tr.left - padX);
      const right = Math.min(rawRect.right, tr.right + padX);
      const top = Math.max(rawRect.top, tr.top - 2);
      const bottom = Math.min(rawRect.bottom, tr.bottom + 2);
      return {
        left,
        top,
        right,
        bottom,
        width: Math.max(24, right - left),
        height: Math.max(12, bottom - top),
      };
    }
  } catch (_) {}
  return rawRect;
}

export class PagePerception {
  constructor(options = {}) {
    this.root = options.root || document.body;
    this.minPlatformWidth = options.minPlatformWidth ?? 44;
    this.minHeadroomY = options.minHeadroomY ?? 48;

    this.platforms = [];
    this.restrictedZones = [];
    this.inputExclusions = [];

    this._elToPlatform = new WeakMap();
    this._nextId = 1;
    this._scanScrollX = 0;
    this._scanScrollY = 0;
    this._resizeObserver = null;
    this._mutationObserver = null;
    this._dirtyRaf = 0;
    this._listeners = new Set();
  }

  onUpdate(cb) {
    this._listeners.add(cb);
    return () => this._listeners.delete(cb);
  }

  _emit() {
    for (const cb of this._listeners) {
      try {
        cb(this);
      } catch (_) {}
    }
  }

  _shouldSkipSubtree(el) {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.hasAttribute('data-pawge-ignore')) return true;
    if (el.getAttribute('aria-hidden') === 'true') return true;
    if (el.closest('[data-pawge-ignore], [aria-hidden="true"]')) return true;
    return false;
  }

  /**
   * 判断平台或 DOM 元素是否允许攀爬（禁止任何表单控件、敏感禁区或其内部元素）
   */
  isClimbablePlatform(platOrEl) {
    if (!platOrEl) return false;
    const plat = typeof platOrEl === 'object' && platOrEl.nodeType === 1
      ? this.getPlatformByEl(platOrEl)
      : platOrEl;
    if (!plat || !plat.el || !plat.el.isConnected) return false;
    if (!this.platforms.some((p) => p.id === plat.id)) return false;

    const el = plat.el;
    if (el.matches('form, fieldset, input, textarea, select') || el.querySelector(INPUT_SELECTOR)) {
      return false;
    }
    const formAncestor = el.closest('form');
    if (formAncestor && formAncestor.querySelector(INPUT_SELECTOR)) return false;

    const r = this.getViewportRect(plat, true);
    if (!r || r.width < this.minPlatformWidth || r.height < 14) return false;
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docBox = {
      left: r.left + sx,
      top: r.top + sy,
      right: r.right + sx,
      bottom: r.bottom + sy,
    };
    for (const z of this.restrictedZones) {
      if (rectIntersects(docBox, { left: z.docLeft, top: z.docTop, right: z.docLeft + z.width, bottom: z.docTop + z.height }, 4)) {
        return false;
      }
    }
    for (const ex of this.inputExclusions) {
      if (rectIntersects(docBox, { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height }, 4)) {
        return false;
      }
    }
    return true;
  }

  /**
   * 检测垂直攀爬通道 (vpX, vpY1..vpY2) 是否穿过禁区或普通输入区域
   */
  isVerticalSegmentBlocked(vpX, vpY1, vpY2, padX = 20, padY = 12) {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docBox = {
      left: vpX + sx - padX,
      right: vpX + sx + padX,
      top: Math.min(vpY1, vpY2) + sy - padY,
      bottom: Math.max(vpY1, vpY2) + sy + padY,
    };
    for (const z of this.restrictedZones) {
      if (rectIntersects(docBox, { left: z.docLeft, top: z.docTop, right: z.docLeft + z.width, bottom: z.docTop + z.height }, 0)) {
        return true;
      }
    }
    for (const ex of this.inputExclusions) {
      if (rectIntersects(docBox, { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height }, 0)) {
        return true;
      }
    }
    return false;
  }

  /**
   * 检测地面或台沿水平走近路径 (vpX1..vpX2, vpY) 是否穿过禁区或输入区
   */
  isHorizontalSegmentBlocked(vpX1, vpX2, vpY, padX = 16, padY = 18) {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docBox = {
      left: Math.min(vpX1, vpX2) + sx - padX,
      right: Math.max(vpX1, vpX2) + sx + padX,
      top: vpY + sy - 54 - padY,
      bottom: vpY + sy + padY,
    };
    for (const z of this.restrictedZones) {
      if (rectIntersects(docBox, { left: z.docLeft, top: z.docTop, right: z.docLeft + z.width, bottom: z.docTop + z.height }, 0)) {
        return true;
      }
    }
    for (const ex of this.inputExclusions) {
      if (rectIntersects(docBox, { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height }, 0)) {
        return true;
      }
    }
    return false;
  }

  _buildZoneItem(id, kind, el, vpRect, sx, sy) {
    return {
      id,
      kind,
      label: RESTRICT_LABELS[kind] || '禁区',
      el,
      docLeft: vpRect.left + sx,
      docTop: vpRect.top + sy,
      width: vpRect.width,
      height: vpRect.height,
    };
  }

  scan() {
    if (!this.root) return this;
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const vw = window.innerWidth || 1280;
    this._scanScrollX = sx;
    this._scanScrollY = sy;

    // 1. 扫描所有输入类控件（区分敏感禁区 vs 普通输入排斥框）
    const inputNodes = Array.from(this.root.querySelectorAll(INPUT_SELECTOR));
    const claimedInputEls = new Set();
    const restrictedZones = [];
    const inputExclusions = [];
    const restrictedDocRects = [];
    const allInputDocRects = [];

    const addZone = (kind, el, vpRect) => {
      const docRect = {
        left: vpRect.left + sx,
        top: vpRect.top + sy,
        right: vpRect.right + sx,
        bottom: vpRect.bottom + sy,
        width: vpRect.width,
        height: vpRect.height,
      };
      // 检查是否已被同类更大的禁区包裹
      if (restrictedDocRects.some((r) => rectIntersects(r, docRect, -2) && r.width >= docRect.width && r.height >= docRect.height)) {
        return;
      }
      restrictedDocRects.push(docRect);
      allInputDocRects.push(docRect);
      restrictedZones.push(this._buildZoneItem(`zone-${this._nextId++}`, kind, el, vpRect, sx, sy));
    };

    for (const inp of inputNodes) {
      if (this._shouldSkipSubtree(inp)) continue;
      const st = window.getComputedStyle(inp);
      if (!isElementVisible(inp, st)) continue;
      const vpRect = inp.getBoundingClientRect();
      if (vpRect.width < 4 || vpRect.height < 4) continue;

      const kind = classifyInputKind(inp);
      if (!kind) continue;

      allInputDocRects.push({
        left: vpRect.left + sx,
        top: vpRect.top + sy,
        right: vpRect.right + sx,
        bottom: vpRect.bottom + sy,
        width: vpRect.width,
        height: vpRect.height,
      });

      if (kind === 'input') {
        const wrap = inp.closest('.field') || inp;
        const wr = wrap.getBoundingClientRect();
        inputExclusions.push({
          el: wrap,
          docLeft: wr.left + sx,
          docTop: wr.top + sy,
          width: wr.width,
          height: wr.height,
        });
        continue;
      }

      if (claimedInputEls.has(inp)) continue;

      if (kind === 'payment') {
        // 若位于支付分组 fieldset / 专属分组内且未囊括无关表单大块，以组为整体框选禁区
        const fs = inp.closest('fieldset, [class*="pay"], [data-pawge-zone="payment"]');
        let targetEl = inp.closest('.field') || inp;
        if (fs) {
          const allInFs = Array.from(fs.querySelectorAll(INPUT_SELECTOR));
          const allPayLike = allInFs.length > 0 && allInFs.every((x) => {
            const k = classifyInputKind(x);
            return k === 'payment' || k === 'password';
          });
          if (allPayLike) {
            targetEl = fs;
            allInFs.forEach((x) => claimedInputEls.add(x));
          }
        }
        claimedInputEls.add(inp);
        addZone('payment', targetEl, targetEl.getBoundingClientRect());
        continue;
      }

      if (kind === 'captcha') {
        // 验证码输入与示例图形往往并排在同一行容器内（如 .captcha-line），整体纳为验证码禁区
        let targetEl = inp.closest('[class*="captcha"], .field, label') || inp;
        const row = inp.parentElement;
        if (row && row.querySelector('img, canvas, svg') && row.querySelectorAll('input, textarea').length <= 2) {
          targetEl = row;
        }
        claimedInputEls.add(inp);
        addZone('captcha', targetEl, targetEl.getBoundingClientRect());
        continue;
      }

      if (kind === 'password') {
        const targetEl = inp.closest('.field') || inp;
        claimedInputEls.add(inp);
        addZone('password', targetEl, targetEl.getBoundingClientRect());
      }
    }

    // 2. 扫描所有可站立 DOM 候选元素
    const candidates = [];
    const seenEls = new Set();

    const pushCandidate = (el, kind, vpRect) => {
      if (!el || seenEls.has(el)) return;
      if (this._shouldSkipSubtree(el)) return;
      const st = window.getComputedStyle(el);
      if (!isElementVisible(el, st)) return;

      const rawRect = vpRect || el.getBoundingClientRect();
      if (rawRect.width < this.minPlatformWidth || rawRect.height < 14) return;
      if (isPinnedStickyHeader(el, rawRect)) return;

      // 任意含有输入类后代或位于表单敏感容器内部的元素，一律不作平台
      if (el.matches('form, fieldset, input, textarea, select') || el.querySelector(INPUT_SELECTOR)) {
        return;
      }
      const inInputForm = el.closest('form');
      if (inInputForm && inInputForm.querySelector(INPUT_SELECTOR)) {
        return;
      }

      const finalVp =
        kind === 'heading' || kind === 'quote'
          ? getTightTextOrElementRect(el, rawRect, st)
          : rawRect;
      if (finalVp.width < this.minPlatformWidth) return;

      const docTop = finalVp.top + sy;
      if (docTop < this.minHeadroomY) return;
      if (kind === 'card' && finalVp.width > vw * 0.9) return;

      const docBox = {
        left: finalVp.left + sx,
        top: docTop,
        right: finalVp.left + sx + finalVp.width,
        bottom: docTop + finalVp.height,
        width: finalVp.width,
        height: finalVp.height,
        tightDeltaX: finalVp.left - rawRect.left,
        tightDeltaY: finalVp.top - rawRect.top,
      };

      // 与任意敏感禁区或普通输入框重叠，禁止成台
      for (const rz of restrictedZones) {
        const rzBox = { left: rz.docLeft, top: rz.docTop, right: rz.docLeft + rz.width, bottom: rz.docTop + rz.height };
        if (rectIntersects(docBox, rzBox, 2)) return;
      }
      for (const ex of inputExclusions) {
        const exBox = { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height };
        if (rectIntersects(docBox, exBox, 2)) return;
      }

      seenEls.add(el);
      candidates.push({
        el,
        kind,
        docBox,
        isDark: detectBackdropDark(el),
      });
    };

    // 按明确优先级依次收集候选元素
    this.root.querySelectorAll('pre, [class*="code-box"], [class*="code-block"]').forEach((el) => {
      // 若 .code-box 已经作为容器加入，跳过其内嵌 <pre> 防止同块双台沿
      if (el.tagName === 'PRE' && el.closest('[class*="code-box"], [class*="code-block"]')) return;
      pushCandidate(el, 'code');
    });

    this.root.querySelectorAll('h1, h2, h3, h4').forEach((el) => pushCandidate(el, 'heading'));
    this.root.querySelectorAll('blockquote').forEach((el) => pushCandidate(el, 'quote'));
    this.root.querySelectorAll('img, figure').forEach((el) => {
      if (el.tagName === 'FIGURE' && el.querySelector('img')) {
        const img = el.querySelector('img');
        const fr = el.getBoundingClientRect();
        const ir = img.getBoundingClientRect();
        if (ir.width >= fr.width * 0.7 && ir.top - fr.top <= 24) return;
      }
      pushCandidate(el, 'image');
    });

    this.root.querySelectorAll('button, [role="button"], a').forEach((el) => {
      if (el.closest('[class*="code-box"], [class*="code-block"]')) return;
      if (el.tagName === 'A') {
        const s = window.getComputedStyle(el);
        const cls = el.className || '';
        const looksLikeBtn =
          /\b(btn|button|cta|pill)\b/i.test(String(cls)) ||
          parseColorLuminance(s.backgroundColor) !== null ||
          (parseFloat(s.borderTopWidth) > 0 && parseFloat(s.borderBottomWidth) > 0);
        if (!looksLikeBtn) return;
      }
      pushCandidate(el, 'button');
    });

    this.root.querySelectorAll('article, [class*="card"], [class*="plate"], [class*="callout"]').forEach((el) => {
      // 若卡片顶部几乎紧贴完整大图或代码块，让位给内部的 img / code 平台避免 14px 双描边打架
      const rect = el.getBoundingClientRect();
      const topMedia = el.querySelector('img, pre, [class*="code-box"]');
      if (topMedia) {
        const mr = topMedia.getBoundingClientRect();
        if (mr.width >= rect.width * 0.68 && mr.top - rect.top <= 24) return;
      }
      pushCandidate(el, 'card', rect);
    });

    // 3. 去重几乎重合的顶部台沿（保留更精准的媒体/代码块/按钮）
    const priority = { code: 6, image: 5, button: 4, quote: 3, heading: 2, card: 1 };
    candidates.sort((a, b) => (priority[b.kind] || 0) - (priority[a.kind] || 0));

    const kept = [];
    for (const c of candidates) {
      const dup = kept.some((k) => {
        const topDiff = Math.abs(k.docBox.top - c.docBox.top);
        const overlap = horizontalOverlapRatio(k.docBox, c.docBox);
        return topDiff <= 14 && overlap >= 0.7;
      });
      if (!dup) kept.push(c);
    }

    // 4. 产出稳定 ID 的平台数据列表（按文档自上而下、从左到右排序）
    kept.sort((a, b) => (a.docBox.top !== b.docBox.top ? a.docBox.top - b.docBox.top : a.docBox.left - b.docBox.left));

    const newWeak = new WeakMap();
    const platforms = kept.map((c) => {
      const existing = this._elToPlatform.get(c.el);
      const id = existing ? existing.id : `plat-${this._nextId++}`;
      const pad = Math.min(22, Math.max(8, c.docBox.width * 0.12));
      const plat = {
        id,
        kind: c.kind,
        kindLabel: KIND_LABELS[c.kind] || c.kind,
        el: c.el,
        docLeft: c.docBox.left,
        docTop: c.docBox.top,
        width: c.docBox.width,
        height: c.docBox.height,
        standMinOffset: pad,
        standMaxOffset: Math.max(pad, c.docBox.width - pad),
        tightDeltaX: c.docBox.tightDeltaX || 0,
        tightDeltaY: c.docBox.tightDeltaY || 0,
        isDark: c.isDark,
      };
      newWeak.set(c.el, plat);
      return plat;
    });

    this._elToPlatform = newWeak;
    this.platforms = platforms;
    this.restrictedZones = restrictedZones;
    this.inputExclusions = inputExclusions;
    this._emit();
    return this;
  }

  getPlatformByEl(el) {
    return el ? this._elToPlatform.get(el) || null : null;
  }

  /**
   * 仅用算术投影即可获得当前视口下的精确位置（零 DOM 回流）；
   * 若需要锚定元素实时动画位置，传入 liveRead=true 读取单元素 rect。
   */
  getViewportRect(item, liveRead = false) {
    if (!item) return null;
    if (liveRead && item.el && item.el.isConnected) {
      const r = item.el.getBoundingClientRect();
      const left = r.left + (item.tightDeltaX || 0);
      const top = r.top + (item.tightDeltaY || 0);
      const width = item.width > 0 ? Math.min(r.width, item.width) : r.width;
      return {
        left,
        top,
        right: left + width,
        bottom: top + r.height,
        width,
        height: r.height,
      };
    }
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const left = item.docLeft - sx;
    const top = item.docTop - sy;
    return {
      left,
      top,
      right: left + item.width,
      bottom: top + item.height,
      width: item.width,
      height: item.height,
    };
  }

  /**
   * 判断视口坐标 (vpX, vpY) 是否落入禁区或普通输入区域
   */
  isPointBlocked(vpX, vpY, padX = 10, padY = 6) {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docX = vpX + sx;
    const docY = vpY + sy;
    for (const z of this.restrictedZones) {
      if (docX >= z.docLeft - padX && docX <= z.docLeft + z.width + padX &&
          docY >= z.docTop - padY && docY <= z.docTop + z.height + padY) {
        return true;
      }
    }
    for (const ex of this.inputExclusions) {
      if (docX >= ex.docLeft - padX && docX <= ex.docLeft + ex.width + padX &&
          docY >= ex.docTop - padY && docY <= ex.docTop + ex.height + padY) {
        return true;
      }
    }
    return false;
  }

  /**
   * 判断平台或 DOM 元素是否允许攀爬（禁止任何表单控件、敏感禁区或其内部元素）
   */
  isClimbablePlatform(platOrEl) {
    if (!platOrEl) return false;
    const plat = typeof platOrEl === 'object' && platOrEl.nodeType === 1
      ? this.getPlatformByEl(platOrEl)
      : platOrEl;
    if (!plat || !plat.el || !plat.el.isConnected) return false;
    if (!this.platforms.some((p) => p.id === plat.id)) return false;

    const el = plat.el;
    if (el.matches('form, fieldset, input, textarea, select') || el.querySelector(INPUT_SELECTOR)) {
      return false;
    }
    const formAncestor = el.closest('form');
    if (formAncestor && formAncestor.querySelector(INPUT_SELECTOR)) return false;

    const r = this.getViewportRect(plat, true);
    if (!r || r.width < this.minPlatformWidth || r.height < 14) return false;
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docBox = {
      left: r.left + sx,
      top: r.top + sy,
      right: r.right + sx,
      bottom: r.bottom + sy,
    };
    for (const z of this.restrictedZones) {
      if (rectIntersects(docBox, { left: z.docLeft, top: z.docTop, right: z.docLeft + z.width, bottom: z.docTop + z.height }, 4)) {
        return false;
      }
    }
    for (const ex of this.inputExclusions) {
      if (rectIntersects(docBox, { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height }, 4)) {
        return false;
      }
    }
    return true;
  }

  /**
   * 检测垂直攀爬通道 (vpX, vpY1..vpY2) 是否穿过禁区或普通输入区域
   */
  isVerticalSegmentBlocked(vpX, vpY1, vpY2, padX = 20, padY = 12) {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docBox = {
      left: vpX + sx - padX,
      right: vpX + sx + padX,
      top: Math.min(vpY1, vpY2) + sy - padY,
      bottom: Math.max(vpY1, vpY2) + sy + padY,
    };
    for (const z of this.restrictedZones) {
      if (rectIntersects(docBox, { left: z.docLeft, top: z.docTop, right: z.docLeft + z.width, bottom: z.docTop + z.height }, 0)) {
        return true;
      }
    }
    for (const ex of this.inputExclusions) {
      if (rectIntersects(docBox, { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height }, 0)) {
        return true;
      }
    }
    return false;
  }

  /**
   * 检测地面或台沿水平走近路径 (vpX1..vpX2, vpY) 是否穿过禁区或输入区
   */
  isHorizontalSegmentBlocked(vpX1, vpX2, vpY, padX = 16, padY = 18) {
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const docBox = {
      left: Math.min(vpX1, vpX2) + sx - padX,
      right: Math.max(vpX1, vpX2) + sx + padX,
      top: vpY + sy - 54 - padY,
      bottom: vpY + sy + padY,
    };
    for (const z of this.restrictedZones) {
      if (rectIntersects(docBox, { left: z.docLeft, top: z.docTop, right: z.docLeft + z.width, bottom: z.docTop + z.height }, 0)) {
        return true;
      }
    }
    for (const ex of this.inputExclusions) {
      if (rectIntersects(docBox, { left: ex.docLeft, top: ex.docTop, right: ex.docLeft + ex.width, bottom: ex.docTop + ex.height }, 0)) {
        return true;
      }
    }
    return false;
  }

  /**
   * 自由落体时检测从 prevVpY -> nextVpY 是否穿过某个可站立平台顶部台沿
   */
  findLandingPlatform(vpX, prevVpY, nextVpY, margin = 6, excludeId = null) {
    if (nextVpY < prevVpY) return null;
    let best = null;
    let bestTop = Infinity;

    for (const p of this.platforms) {
      if (excludeId && p.id === excludeId) continue;
      const r = this.getViewportRect(p);
      if (vpX < r.left - margin || vpX > r.right + margin) continue;
      if (prevVpY <= r.top + 8 && nextVpY >= r.top - 2) {
        if (this.isPointBlocked(vpX, r.top, 6, 4)) continue;
        if (r.top < bestTop) {
          bestTop = r.top;
          best = { platform: p, rect: r };
        }
      }
    }
    return best;
  }

  /**
   * 判定聚焦输入控件是否属于敏感隐私区域（密码 / 支付 / 验证码）
   */
  classifyElement(el) {
    if (!el || el.nodeType !== 1) return { kind: null, sensitive: false, zone: null };
    const matchedZone = this.restrictedZones.find(
      (z) => z.el && (z.el === el || z.el.contains(el) || el.contains(z.el))
    );
    if (matchedZone) {
      return { kind: matchedZone.kind, sensitive: true, zone: matchedZone };
    }
    const kind = classifyInputKind(el);
    if (kind === 'password' || kind === 'payment' || kind === 'captcha') {
      return { kind, sensitive: true, zone: null };
    }
    const payGroup = el.closest('fieldset, [class*="pay"], [data-pawge-zone="payment"]');
    if (payGroup && payGroup.querySelectorAll(INPUT_SELECTOR).length > 0) {
      const allPay = Array.from(payGroup.querySelectorAll(INPUT_SELECTOR)).every((x) => {
        const k = classifyInputKind(x);
        return k === 'payment' || k === 'password';
      });
      if (allPay) return { kind: 'payment', sensitive: true, zone: null };
    }
    return { kind: kind || 'input', sensitive: false, zone: null };
  }

  scheduleScan() {
    if (this._dirtyRaf) return;
    this._dirtyRaf = requestAnimationFrame(() => {
      this._dirtyRaf = 0;
      this.scan();
    });
  }

  observe() {
    this.scan();
    if (!this._onResize) {
      this._onResize = () => this.scan();
      window.addEventListener('resize', this._onResize, { passive: true });
    }
    if (typeof ResizeObserver !== 'undefined' && !this._resizeObserver && this.root) {
      this._resizeObserver = new ResizeObserver(() => this.scheduleScan());
      this._resizeObserver.observe(this.root);
    }
    if (typeof MutationObserver !== 'undefined' && !this._mutationObserver && this.root) {
      this._mutationObserver = new MutationObserver((mutations) => {
        for (const m of mutations) {
          const target = m.target && m.target.nodeType === 1 ? m.target : null;
          if (target && target.closest('[data-pawge-ignore]')) continue;
          this.scheduleScan();
          break;
        }
      });
      this._mutationObserver.observe(this.root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden'],
      });
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => this.scheduleScan());
    }
    return this;
  }

  destroy() {
    if (this._dirtyRaf) cancelAnimationFrame(this._dirtyRaf);
    this._dirtyRaf = 0;
    if (this._onResize) {
      window.removeEventListener('resize', this._onResize);
      this._onResize = null;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._mutationObserver) {
      this._mutationObserver.disconnect();
      this._mutationObserver = null;
    }
    this._listeners.clear();
  }
}

export function scanPage(options = {}) {
  return new PagePerception(options).scan();
}
