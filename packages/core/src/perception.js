/**
 * Pawge Page Perception — DOM 平台与敏感禁区感知模块
 * 从零设计：只依赖标准 DOM 与 CSS 几何信息，零引擎硬编码、零外链依赖。
 *
 * 输出两类核心空间数据（统一以文档坐标 docLeft/docTop 为基准，支持零回流视口投影）：
 * - platforms: 可站立元素集合（heading / image / button / code / quote / card / nav / table / list）
 * - restrictedZones: 敏感输入禁区（password / payment / captcha，永不落脚）
 * - inputExclusions: 所有非敏感普通输入控件外包框（永不落脚且阻止外层容器成为平台）
 */

import { pawgeI18n } from '../../i18n/src/index.js';
import { inferMaterial } from './materials.js';
import { assessVisibleSurface } from '../../puppet/src/visible-surface.js';

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'BR', 'HR', 'OPTION']);
const INPUT_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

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
  const type = (el.type || el.getAttribute('type') || '').toLowerCase();
  if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset') {
    return null;
  }
  if (type === 'password') return 'password';
  const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
  const hints = getInputHints(el);

  if (ac.includes('cc-') || PAYMENT_RE.test(hints)) return 'payment';
  if (ac.includes('password') || PASSWORD_RE.test(hints)) return 'password';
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

function isInsideFixedSidebar(el) {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 820;
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const s = window.getComputedStyle(cur);
    if (s.position === 'fixed') {
      const r = cur.getBoundingClientRect();
      return r.width >= 90 && r.width <= 360 && r.height >= vh * 0.35 && (r.left <= 60 || r.right >= vw - 60);
    }
    cur = cur.parentElement;
  }
  return false;
}

function isPinnedStickyHeader(el, rect) {
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 820;
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const s = window.getComputedStyle(cur);
    if (s.position === 'fixed') {
      const r = cur.getBoundingClientRect();
      // 允许固定左侧/右侧栏导航内部成为可用台面，屏蔽固定顶栏/底栏/全屏层
      const isSidebar = r.width >= 90 && r.width <= 360 && r.height >= vh * 0.35 && (r.left <= 60 || r.right >= vw - 60);
      if (isSidebar) return false;
      return true;
    }
    if (s.position === 'sticky') {
      const topVal = parseFloat(s.top);
      if (!Number.isNaN(topVal) && topVal <= 24 && rect.top <= 48) return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

export class PagePerception {
  constructor(options = {}) {
    this.root = options.root || document.body;
    this.minPlatformWidth = options.minPlatformWidth ?? 44;
    this.minHeadroomY = options.minHeadroomY ?? 36;
    this.maxPlatforms = options.maxPlatforms ?? 24;
    this.materialBias = options.materialBias || null;
    this.platformSelector = options.platformSelector || null;
    this._guessCache = new WeakMap();

    this.platforms = [];
    this.restrictedZones = [];
    this.inputExclusions = [];
    this.modalState = { active: false, minZIndex: null, topLayer: false, blockerCount: 0 };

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
  isClimbablePlatform(platOrEl, side = null) {
    if (!platOrEl) return false;
    const plat = typeof platOrEl === 'object' && platOrEl.nodeType === 1
      ? this.getPlatformByEl(platOrEl)
      : platOrEl;
    if (!plat || !plat.el || !plat.el.isConnected) return false;
    if (!this.platforms.some((p) => p.id === plat.id)) return false;
    // Only a visibly solid side is a wall. Text tops and transparent
    // containers have no climbable side (see visible-surface.js).
    if (side === 'left' && !plat.climbLeft) return false;
    if (side === 'right' && !plat.climbRight) return false;
    if (!side && !plat.climbLeft && !plat.climbRight) return false;

    const el = plat.el;
    if (el.matches('form, fieldset, input, textarea, select, [data-pawge-zone]') || el.querySelector(`${INPUT_SELECTOR}, [data-pawge-zone]`)) {
      return false;
    }
    if (el.closest('[data-pawge-zone]')) return false;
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
      label: this.getZoneLabel(kind),
      el,
      docLeft: vpRect.left + sx,
      docTop: vpRect.top + sy,
      width: vpRect.width,
      height: vpRect.height,
    };
  }

  getKindLabel(kind) {
    const key = `kind.${kind}`;
    return pawgeI18n.has('core', key) ? pawgeI18n.t('core', key) : kind;
  }

  getZoneLabel(kind) {
    const key = `zone.${kind}`;
    return pawgeI18n.has('core', key) ? pawgeI18n.t('core', key) : pawgeI18n.t('core', 'zone.default');
  }

  scan() {
    if (!this.root) return this;
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;
    const vw = window.innerWidth || 1280;
    this._scanScrollX = sx;
    this._scanScrollY = sy;

    // 1. 先扫描显式标注的 [data-pawge-zone] 区域（即使不含任何标准输入控件也独立注册），再扫描所有输入类控件
    const SENSITIVE_ZONE_KINDS = new Set(['password', 'payment', 'captcha']);
    const explicitZoneEls = Array.from(this.root.querySelectorAll('[data-pawge-zone]'));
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
      // 检查是否已被同类或更大的禁区包裹
      if (restrictedDocRects.some((r) => rectIntersects(r, docRect, -2) && r.width >= docRect.width && r.height >= docRect.height)) {
        return;
      }
      restrictedDocRects.push(docRect);
      allInputDocRects.push(docRect);
      restrictedZones.push(this._buildZoneItem(`zone-${this._nextId++}`, kind, el, vpRect, sx, sy));
    };

    for (const zEl of explicitZoneEls) {
      if (this._shouldSkipSubtree(zEl)) continue;
      const st = window.getComputedStyle(zEl);
      if (!isElementVisible(zEl, st)) continue;
      const vpRect = zEl.getBoundingClientRect();
      if (vpRect.width < 4 || vpRect.height < 4) continue;

      const zoneKind = (zEl.getAttribute('data-pawge-zone') || '').trim().toLowerCase();
      if (SENSITIVE_ZONE_KINDS.has(zoneKind)) {
        addZone(zoneKind, zEl, vpRect);
        zEl.querySelectorAll(INPUT_SELECTOR).forEach((inp) => claimedInputEls.add(inp));
      } else {
        const docRect = {
          left: vpRect.left + sx,
          top: vpRect.top + sy,
          right: vpRect.right + sx,
          bottom: vpRect.bottom + sy,
          width: vpRect.width,
          height: vpRect.height,
        };
        allInputDocRects.push(docRect);
        inputExclusions.push({
          el: zEl,
          docLeft: docRect.left,
          docTop: docRect.top,
          width: docRect.width,
          height: docRect.height,
        });
      }
    }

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

    const pushCandidate = (el, kind, vpRect, minW = this.minPlatformWidth, minH = 14) => {
      if (!el || seenEls.has(el)) return;
      if (this._shouldSkipSubtree(el)) return;
      const st = window.getComputedStyle(el);
      if (!isElementVisible(el, st)) return;

      const rawRect = vpRect || el.getBoundingClientRect();
      if (rawRect.width < minW || rawRect.height < minH) return;
      if (isPinnedStickyHeader(el, rawRect)) return;

      // Visible-surface gate (shared with the pixel pet): a platform
      // needs a top a human can see. Glyphs may form the top for
      // text kinds but never a climbable wall; transparent wrappers
      // (article/panel/figure/table with no paint of their own) are
      // not platforms — their visible children are.
      const textStand = ['heading', 'quote', 'list', 'nav', 'button', 'code'].includes(kind);
      const surface = assessVisibleSurface(el, { textStand });
      if (!surface) return;

      // 任意含有输入类后代或位于表单/显式标注容器内部的元素，一律不作平台
      if (el.matches('form, fieldset, input, textarea, select, [data-pawge-zone]') || el.querySelector(`${INPUT_SELECTOR}, [data-pawge-zone]`)) {
        return;
      }
      if (el.closest('[data-pawge-zone]')) return;
      const inInputForm = el.closest('form');
      if (inInputForm && inInputForm.querySelector(INPUT_SELECTOR)) {
        return;
      }

      const finalVp = surface.rect;
      if (finalVp.width < minW || finalVp.height < 10) return;

      const docTop = finalVp.top + sy;
      if (docTop < this.minHeadroomY) return;
      if (kind === 'card' && (finalVp.width > vw * 0.9 || finalVp.height > 460)) return;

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
        vpRect: finalVp,
        isFixed: isInsideFixedSidebar(el),
        isDark: detectBackdropDark(el),
        climbLeft: surface.climbLeft,
        climbRight: surface.climbRight,
        surface: surface.reason,
      });
    };

    // 按明确优先级依次收集候选元素
    this.root.querySelectorAll('pre, [class*="code-box"], [class*="code-block"]').forEach((el) => {
      // 若 .code-box 已经作为容器加入，跳过其内嵌 <pre> 防止同块双台沿
      if (el.tagName === 'PRE' && el.closest('[class*="code-box"], [class*="code-block"]')) return;
      pushCandidate(el, 'code');
    });

    this.root.querySelectorAll('thead, table tr:first-child').forEach((el) => {
      if (el.tagName === 'TR' && el.closest('thead')) return;
      if (el.tagName === 'TR' && !el.querySelector('th')) return;
      pushCandidate(el, 'table', null, 64, 18);
    });

    this.root.querySelectorAll('h1, h2, h3, h4, [class*="page-title"], [class*="panel-title"]').forEach((el) => {
      if (!/^H[1-4]$/.test(el.tagName) && el.closest('header, footer')) return;
      pushCandidate(el, 'heading');
    });

    this.root.querySelectorAll('blockquote').forEach((el) => pushCandidate(el, 'quote'));
    this.root.querySelectorAll('li').forEach((el) => pushCandidate(el, 'list', null, 64, 20));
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
      if (el.getAttribute('role') === 'tab' || el.getAttribute('role') === 'menuitem') return; // nav kind below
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

    // 侧栏与常规导航项（跳过页眉、页脚与代码块选项卡，避免压碎主页回归）
    this.root.querySelectorAll('nav a, aside a, [role="navigation"] a, [role="tab"], [role="menuitem"], [class*="nav-item"], [class*="menu-item"]').forEach((el) => {
      if (el.closest('header, footer, [class*="code-box"], [class*="code-block"]')) return;
      pushCandidate(el, 'nav', null, 52, 22);
    });

    this.root.querySelectorAll('article, [class*="card"], [class*="plate"], [class*="callout"], [class*="panel"], [class*="widget"], [class*="tile"]').forEach((el) => {
      // 若卡片顶部几乎紧贴完整大图或代码块/表头，让位给内部更精准台沿
      const rect = el.getBoundingClientRect();
      const topMedia = el.querySelector('img, pre, [class*="code-box"], thead');
      if (topMedia) {
        const mr = topMedia.getBoundingClientRect();
        if (mr.width >= rect.width * 0.68 && mr.top - rect.top <= 24) return;
      }
      pushCandidate(el, 'card', rect, 56, 30);
    });

    if (this.platformSelector) {
      try {
        this.root.querySelectorAll(this.platformSelector).forEach((el) => {
          const tag = el.tagName;
          const kind = /^H[1-4]$/.test(tag) ? 'heading'
            : tag === 'PRE' ? 'code'
              : tag === 'BLOCKQUOTE' ? 'quote'
                : (tag === 'IMG' || tag === 'FIGURE') ? 'image'
                  : (tag === 'BUTTON' || el.getAttribute('role') === 'button') ? 'button'
                    : (tag === 'LI') ? 'list'
                      : (tag === 'A' || el.getAttribute('role') === 'tab') ? 'nav'
                        : 'card';
          pushCandidate(el, kind, null, 52, 18);
        });
      } catch (_) {}
    }

    // 3. 去重几乎重合的顶部台沿（保留更精准的媒体/代码块/表头/按钮）
    const priority = { code: 7, table: 6, image: 5, button: 4, quote: 3, heading: 3, nav: 2, list: 2, card: 1 };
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

    // 4. 密集网格按质量 + 可见性 + 类别多样性择优限流（普通/文章/深色/官网零损直通）
    const vh = window.innerHeight || 820;
    let curated = kept;
    if (kept.length > this.maxPlatforms) {
      const buckets = new Map();
      const cellCounts = new Map();
      for (const c of kept) {
        const vpTop = c.vpRect.top;
        const inViewScore = vpTop >= 48 && vpTop <= vh - 20 ? 3.5 : vpTop > vh - 20 && vpTop <= vh + 520 ? 1.8 : 0.4;
        const widthScore = c.docBox.width >= 90 && c.docBox.width <= 760 ? 2.0 : c.docBox.width >= 64 ? 1.1 : 0.5;
        const heightScore = c.docBox.height >= 26 ? 1.0 : 0.4;
        const kindScore = (priority[c.kind] || 1) * 0.25;
        c._quality = inViewScore + widthScore + heightScore + kindScore;
        if (!buckets.has(c.kind)) buckets.set(c.kind, []);
        buckets.get(c.kind).push(c);
      }
      for (const list of buckets.values()) {
        list.sort((a, b) => b._quality - a._quality);
      }

      const selected = [];
      const selectedSet = new Set();
      const kindOrder = Array.from(buckets.keys());
      let progress = true;
      while (selected.length < this.maxPlatforms && progress) {
        progress = false;
        for (const k of kindOrder) {
          if (selected.length >= this.maxPlatforms) break;
          const list = buckets.get(k);
          if (!list || !list.length) continue;
          // 优先挑不在同一拥挤网格带内的元素，保障空间分散
          let pickIdx = list.findIndex((item) => {
            const cell = `${Math.floor(item.docBox.top / 220)}:${Math.floor(item.docBox.left / 260)}`;
            return (cellCounts.get(cell) || 0) === 0;
          });
          if (pickIdx === -1) pickIdx = 0;
          const chosen = list.splice(pickIdx, 1)[0];
          if (chosen && !selectedSet.has(chosen)) {
            selectedSet.add(chosen);
            selected.push(chosen);
            const cell = `${Math.floor(chosen.docBox.top / 220)}:${Math.floor(chosen.docBox.left / 260)}`;
            cellCounts.set(cell, (cellCounts.get(cell) || 0) + 1);
            progress = true;
          }
        }
      }
      curated = selected;
    }

    // 5. 产出稳定 ID 的平台数据列表（按文档自上而下、从左到右排序）
    curated.sort((a, b) => (a.docBox.top !== b.docBox.top ? a.docBox.top - b.docBox.top : a.docBox.left - b.docBox.left));

    const newWeak = new WeakMap();
    const platforms = curated.map((c) => {
      const existing = this._elToPlatform.get(c.el);
      const id = existing ? existing.id : `plat-${this._nextId++}`;
      const pad = Math.min(22, Math.max(8, c.docBox.width * 0.12));
      const plat = {
        id,
        kind: c.kind,
        kindLabel: this.getKindLabel(c.kind),
        el: c.el,
        docLeft: c.docBox.left,
        docTop: c.docBox.top,
        width: c.docBox.width,
        height: c.docBox.height,
        standMinOffset: pad,
        standMaxOffset: Math.max(pad, c.docBox.width - pad),
        tightDeltaX: c.docBox.tightDeltaX || 0,
        tightDeltaY: c.docBox.tightDeltaY || 0,
        isFixed: Boolean(c.isFixed),
        isDark: c.isDark,
        climbLeft: Boolean(c.climbLeft),
        climbRight: Boolean(c.climbRight),
        surface: c.surface,
        materialGuess: this._materialGuessFor(c.el, c.kind),
      };
      newWeak.set(c.el, plat);
      return plat;
    });

    this.modalState = this.detectModalOverlay();
    this._elToPlatform = newWeak;
    this.platforms = platforms;
    this.restrictedZones = restrictedZones;
    this.inputExclusions = inputExclusions;
    this._emit();
    return this;
  }

  _materialGuessFor(el, kind) {
    const now = performance.now();
    const cached = this._guessCache.get(el);
    if (cached && now - cached.at < 20000) return cached.guess;
    let guess;
    try {
      guess = inferMaterial(el, { kind, bias: this.materialBias });
    } catch (_) {
      guess = { material: 'paper', confidence: 0.2, props: {} };
    }
    this._guessCache.set(el, { guess, at: now });
    return guess;
  }

  /**
   * 检测当前页面是否存在激活的模态弹窗或全屏遮罩层
   */
  detectModalOverlay() {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 820;
    const rootEl = this.root || document.body;
    if (!rootEl) return { active: false, minZIndex: null, topLayer: false, blockerCount: 0 };

    let active = false;
    let topLayer = false;
    let minZIndex = null;
    let blockerCount = 0;

    const considerZ = (st) => {
      const z = parseInt(st.zIndex, 10);
      if (!Number.isNaN(z) && z >= 0) {
        minZIndex = minZIndex === null ? z : Math.min(minZIndex, z);
      }
    };

    const dialogs = document.querySelectorAll('dialog[open], [aria-modal="true"], [role="dialog"]');
    for (const dlg of dialogs) {
      if (this._shouldSkipSubtree(dlg)) continue;
      const st = window.getComputedStyle(dlg);
      if (!isElementVisible(dlg, st)) continue;
      const r = dlg.getBoundingClientRect();
      if (r.width < 120 || r.height < 80) continue;
      active = true;
      blockerCount += 1;
      if (dlg.tagName === 'DIALOG' && dlg.hasAttribute('open')) topLayer = true;
      considerZ(st);
    }

    // 扫描固定定位的全屏/大面积遮罩背景层
    const candidates = rootEl.querySelectorAll('div, section, aside, [class*="modal"], [class*="backdrop"], [class*="overlay"], [class*="mask"], [class*="drawer"]');
    for (const el of candidates) {
      if (el.hasAttribute('data-pawge-ignore') || el.closest('[data-pawge-ignore]')) continue;
      const st = window.getComputedStyle(el);
      if (st.position !== 'fixed') continue;
      if (!isElementVisible(el, st)) continue;
      if (st.pointerEvents === 'none') continue;
      const r = el.getBoundingClientRect();
      if (r.width < vw * 0.65 || r.height < vh * 0.65) continue;
      const lum = parseColorLuminance(st.backgroundColor);
      const hasBg = lum !== null || (st.backgroundColor && st.backgroundColor !== 'transparent' && st.backgroundColor !== 'rgba(0, 0, 0, 0)');
      const hasBlur = Boolean(st.backdropFilter && st.backdropFilter !== 'none');
      if (!hasBg && !hasBlur) continue;
      active = true;
      blockerCount += 1;
      considerZ(st);
    }

    return { active, minZIndex, topLayer, blockerCount };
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
    if ((liveRead || item.isFixed) && item.el) {
      if (!item.el.isConnected) return null;
      const r = item.el.getBoundingClientRect();
      const left = r.left + (item.tightDeltaX || 0);
      const top = r.top + (item.tightDeltaY || 0);
      const width = item.width > 0 ? Math.min(r.width, item.width) : r.width;
      const height = item.height > 0 ? Math.min(r.height, item.height) : r.height;
      return {
        left,
        top,
        right: left + width,
        bottom: top + height,
        width,
        height,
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
  isClimbablePlatform(platOrEl, side = null) {
    if (!platOrEl) return false;
    const plat = typeof platOrEl === 'object' && platOrEl.nodeType === 1
      ? this.getPlatformByEl(platOrEl)
      : platOrEl;
    if (!plat || !plat.el || !plat.el.isConnected) return false;
    if (!this.platforms.some((p) => p.id === plat.id)) return false;
    // Only a visibly solid side is a wall. Text tops and transparent
    // containers have no climbable side (see visible-surface.js).
    if (side === 'left' && !plat.climbLeft) return false;
    if (side === 'right' && !plat.climbRight) return false;
    if (!side && !plat.climbLeft && !plat.climbRight) return false;

    const el = plat.el;
    if (el.matches('form, fieldset, input, textarea, select, [data-pawge-zone]') || el.querySelector(`${INPUT_SELECTOR}, [data-pawge-zone]`)) {
      return false;
    }
    if (el.closest('[data-pawge-zone]')) return false;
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
    const explicitZoneEl = el.closest('[data-pawge-zone]');
    if (explicitZoneEl && !explicitZoneEl.closest('[data-pawge-ignore]')) {
      const zKind = (explicitZoneEl.getAttribute('data-pawge-zone') || '').trim().toLowerCase();
      if (zKind === 'password' || zKind === 'payment' || zKind === 'captcha') {
        return { kind: zKind, sensitive: true, zone: null };
      }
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

  /**
   * 当前焦点的输入控件是否属于敏感隐私区域
   */
  isSensitiveFocused() {
    const ae = typeof document !== 'undefined' ? document.activeElement : null;
    if (!ae || ae === document.body) return false;
    return Boolean(this.classifyElement(ae).sensitive);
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
          // 技能本体效果逐帧写 transform/filter：忽略被标记目标的 style 自扰
          if (m.type === 'attributes' && m.attributeName === 'style' && target && target.dataset && target.dataset.pawgeFx) continue;
          this.scheduleScan();
          break;
        }
      });
      this._mutationObserver.observe(this.root, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-modal', 'aria-hidden', 'disabled', 'data-pawge-zone'],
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
