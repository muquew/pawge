/*!
 * Pawge Core Runtime (Page Perception + Platform Walker + Overlay)
 */
(function (global) {
  'use strict';

  const pawgeI18n = (function () {
// ===== packages/i18n/src/index.js =====
/**
 * Pawge 统一国际化运行时内核（全仓库单一实现，供 puppet / core / cdn / site / studio 共用）
 * - 浏览器环境通过 globalThis.__PAWGE_I18N_STORE__ 共享单一状态与词表（各端按需注入自己的命名空间切片）
 * - 纯零第三方依赖，支持浏览器 <html lang> / navigator.language / localStorage 与 Node 无 DOM 回退
 */

function createStore() {
  return {
    locales: [],
    defaultLocale: 'en',
    nodeFallback: 'zh-CN',
    dicts: {},
    appMode: false,
    appNamespaces: new Set(),
    currentLang: '',
    storageKey: 'pawge_lang',
    legacyStorageKey: 'pawge_site_lang',
    listeners: new Set(),
  };
}

function resolveHostStore() {
  if (typeof document !== 'undefined' && typeof globalThis !== 'undefined') {
    if (!globalThis.__PAWGE_I18N_STORE__) {
      globalThis.__PAWGE_I18N_STORE__ = createStore();
    }
    return globalThis.__PAWGE_I18N_STORE__;
  }
  return createStore();
}

function matchLocaleTag(tag, supported) {
  const norm = String(tag || '').trim().toLowerCase().replace(/_/g, '-');
  if (!norm) return '';
  for (let i = 0; i < supported.length; i++) {
    if (supported[i].toLowerCase() === norm) return supported[i];
  }
  const primary = norm.split('-')[0];
  for (let i = 0; i < supported.length; i++) {
    if (supported[i].toLowerCase().split('-')[0] === primary) return supported[i];
  }
  return '';
}

function formatMessage(str, params) {
  if (!params || typeof str !== 'string') return str;
  return str.replace(/\{(\w+)\}/g, (_, k) => (k in params ? String(params[k]) : `{${k}}`));
}

function createPawgeI18n(store = resolveHostStore()) {
  function getLocale() {
    if (store.appMode && store.currentLang) {
      return store.currentLang;
    }
    if (typeof document !== 'undefined') {
      const rawDoc = (document.documentElement?.lang || '').trim();
      const matched = matchLocaleTag(rawDoc, store.locales);
      if (matched) return matched;
      if (rawDoc) return store.defaultLocale;
    }
    if (typeof navigator !== 'undefined') {
      const rawNav = (navigator.language || navigator.userLanguage || '').trim();
      const matched = matchLocaleTag(rawNav, store.locales);
      if (matched) return matched;
      if (rawNav) return store.defaultLocale;
    }
    if (typeof document === 'undefined' && typeof navigator === 'undefined') {
      return store.nodeFallback;
    }
    return store.defaultLocale;
  }

  function configure(opts = {}) {
    if (Array.isArray(opts.locales)) {
      for (const code of opts.locales) {
        if (code && !store.locales.includes(code)) store.locales.push(code);
      }
    }
    if (typeof opts.defaultLocale === 'string' && opts.defaultLocale) {
      store.defaultLocale = opts.defaultLocale;
    }
    if (typeof opts.nodeFallback === 'string' && opts.nodeFallback) {
      store.nodeFallback = opts.nodeFallback;
    }
  }

  function register(ns, dictByLocale) {
    if (!ns || !dictByLocale || typeof dictByLocale !== 'object') return;
    const nsDict = store.dicts[ns] || (store.dicts[ns] = {});
    for (const [code, entries] of Object.entries(dictByLocale)) {
      if (!store.locales.includes(code)) store.locales.push(code);
      nsDict[code] = Object.assign(nsDict[code] || {}, entries);
    }
  }

  function has(ns, key) {
    const lang = getLocale();
    const nsDict = store.dicts[ns];
    if (!nsDict) return false;
    return Boolean(
      (nsDict[lang] && Object.prototype.hasOwnProperty.call(nsDict[lang], key)) ||
      (nsDict[store.defaultLocale] && Object.prototype.hasOwnProperty.call(nsDict[store.defaultLocale], key))
    );
  }

  function t(ns, key, params) {
    const lang = getLocale();
    const nsDict = store.dicts[ns];
    if (!nsDict) return formatMessage(key, params);
    const active = nsDict[lang] || nsDict[store.defaultLocale] || {};
    const raw = Object.prototype.hasOwnProperty.call(active, key)
      ? active[key]
      : (nsDict[store.defaultLocale]?.[key] ?? key);
    return formatMessage(raw, params);
  }

  function detectAppInitialLang() {
    try {
      const saved = window.localStorage.getItem(store.storageKey) || window.localStorage.getItem(store.legacyStorageKey);
      const matchedSaved = matchLocaleTag(saved, store.locales);
      if (matchedSaved) return matchedSaved;
    } catch (_) {}
    const matchedNav = matchLocaleTag(typeof navigator !== 'undefined' ? (navigator.language || navigator.userLanguage) : '', store.locales);
    if (matchedNav) return matchedNav;
    return store.locales.includes(store.defaultLocale) ? store.defaultLocale : (store.locales[0] || store.defaultLocale);
  }

  function applyDom(ns, root = document) {
    if (typeof document === 'undefined') return;
    const lang = getLocale();
    document.documentElement.lang = lang;

    const titleKey = document.body?.dataset?.titleI18n;
    if (titleKey) document.title = t(ns, titleKey);
    const descKey = document.body?.dataset?.descI18n;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (descKey && metaDesc) metaDesc.setAttribute('content', t(ns, descKey));

    root.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(ns, el.dataset.i18n);
    });
    root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
      el.setAttribute('placeholder', t(ns, el.dataset.i18nPlaceholder));
    });
    root.querySelectorAll('[data-i18n-title]').forEach((el) => {
      el.setAttribute('title', t(ns, el.dataset.i18nTitle));
    });
    root.querySelectorAll('[data-i18n-alt]').forEach((el) => {
      el.setAttribute('alt', t(ns, el.dataset.i18nAlt));
    });
    root.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
      el.setAttribute('aria-label', t(ns, el.dataset.i18nAriaLabel));
    });
    root.querySelectorAll('[data-lang-choice]').forEach((btn) => {
      const active = btn.dataset.langChoice === lang;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    document.documentElement.classList.remove('i18n-cloak');
  }

  function setLang(nextLang) {
    const resolved = matchLocaleTag(nextLang, store.locales);
    if (!resolved) return getLocale();
    const prev = getLocale();
    store.appMode = true;
    store.currentLang = resolved;
    try {
      window.localStorage.setItem(store.storageKey, resolved);
    } catch (_) {}
    for (const ns of store.appNamespaces) {
      applyDom(ns);
    }
    if (resolved !== prev) {
      store.listeners.forEach((fn) => {
        try { fn(resolved); } catch (_) {}
      });
    }
    return resolved;
  }

  function bindSwitchers(root = document) {
    if (typeof document === 'undefined') return;
    root.querySelectorAll('[data-lang-choice]').forEach((btn) => {
      if (btn.dataset.langBound === '1') return;
      btn.dataset.langBound = '1';
      btn.addEventListener('click', () => setLang(btn.dataset.langChoice));
    });
  }

  function bindApp(ns) {
    store.appMode = true;
    store.appNamespaces.add(ns);
    if (!store.currentLang || !store.locales.includes(store.currentLang)) {
      store.currentLang = detectAppInitialLang();
    }
    applyDom(ns);
    bindSwitchers();

    return {
      supportedLangs: store.locales,
      getLang: getLocale,
      isZh: () => getLocale().toLowerCase().startsWith('zh'),
      setLang,
      t: (key, params) => t(ns, key, params),
      has: (key) => has(ns, key),
      applyDom: (root) => applyDom(ns, root),
      register: (langMap, opts) => {
        if (opts) configure(opts);
        register(ns, langMap);
        applyDom(ns);
        bindSwitchers();
      },
      registerLang: (code, table) => {
        if (!code || !table) return;
        const base = store.dicts[ns]?.[store.defaultLocale] || {};
        register(ns, { [code]: Object.assign({}, base, table) });
        applyDom(ns);
        bindSwitchers();
      },
      onChange: (fn) => {
        if (typeof fn === 'function') store.listeners.add(fn);
        return () => store.listeners.delete(fn);
      },
    };
  }

  return {
    configure,
    register,
    getLocale,
    has,
    t,
    setLang,
    bindApp,
  };
}

const pawgeI18n = createPawgeI18n();

pawgeI18n.configure({ locales: ["zh-CN","en"], defaultLocale: "en", nodeFallback: "zh-CN" });
pawgeI18n.register("core", {"zh-CN":{"kind.heading":"标题","kind.image":"图片","kind.button":"按钮","kind.code":"代码块","kind.quote":"引用","kind.card":"卡片","kind.nav":"导航","kind.table":"表头","zone.password":"禁区 · 密码","zone.payment":"禁区 · 支付字段","zone.captcha":"禁区 · 验证码区","zone.default":"禁区","overlay.platformTitle":"点击让宠物站到该「{label}」平台","cmd.stepOnto":"站上{label}","brain.idleRest":"地面小憩","brain.standBy":"静候陪伴","brain.calmIdle":"安分静待","brain.stroll":"地面漫步","brain.backToGround":"回到地面","brain.beingHeld":"响应拖拽互动","brain.wokenByTap":"被轻拍唤醒","brain.afterInteract":"互动后小憩","brain.manualDefault":"手动命令","brain.runningCmd":"执行{label}","brain.brainReady":"自主行为大脑就绪","brain.yieldPrivacy":"隐私守护：背转捂眼","brain.yieldInput":"礼貌避让输入","brain.yieldAsideCover":"退至安全可见位置捂眼","brain.yieldAside":"退至可见安全边缘","brain.yieldAwayCover":"退避敏感区域并捂眼","brain.yieldFormInput":"避让表单输入","brain.yieldPrepPrivacy":"准备隐私捂眼避让","brain.resumeNormal":"恢复正常活动","brain.returnToPlat":"返回视口「{label}」","brain.returnViewportGround":"回到视口地面","brain.yieldModal":"弹窗遮罩中静待","brain.idleStand":"地面待机","brain.idleLook":"地面张望","brain.idleSit":"地面静坐","brain.idleGroom":"理毛整理","brain.idleEat":"品尝小点心","brain.idleBounce":"开心蹦跳","brain.idlePounce":"跃起轻扑","brain.idleRead":"坐读随记","brain.idleStretch":"打哈欠伸懒腰","brain.idleWave":"挥手致意","brain.climbPlat":"沿侧边爬上「{label}」","brain.explorePlat":"探访更远处「{label}」","brain.hopPlat":"前往「{label}」","brain.patrolGround":"地面巡游","brain.actSit":"静坐晃脚","brain.actRead":"阅读页面","brain.actGroom":"整理羽毛","brain.actPeek":"趴边探头","brain.actLook":"高处张望","brain.actWave":"挥手问好","brain.actBounce":"欢快轻跳","brain.actDefault":"休憩","brain.stayFormat":"在「{label}」上{act}","brain.climbDown":"沿侧边爬下","brain.stepOffLedge":"走下平台边缘","brain.dropGround":"落回地面","brain.sleepApproachNight":"深夜困倦回地面睡眠","brain.sleepApproachNap":"安静小憩一会儿","brain.sleepNight":"深夜安稳熟睡","brain.sleepNap":"短暂打个盹"},"en":{"kind.heading":"Heading","kind.image":"Image","kind.button":"Button","kind.code":"Code","kind.quote":"Quote","kind.card":"Card","kind.nav":"Nav","kind.table":"Table","zone.password":"Zone · Password","zone.payment":"Zone · Payment","zone.captcha":"Zone · CAPTCHA","zone.default":"Restricted","overlay.platformTitle":"Click to step onto {label}","cmd.stepOnto":"Step onto {label}","brain.idleRest":"Resting on ground","brain.standBy":"Standing by","brain.calmIdle":"Calm idle","brain.stroll":"Strolling ground","brain.backToGround":"Back to ground","brain.beingHeld":"Being held","brain.wokenByTap":"Woken by tap","brain.afterInteract":"After interaction","brain.manualDefault":"Command","brain.runningCmd":"Running {label}","brain.brainReady":"Behavior brain ready","brain.yieldPrivacy":"Privacy: covering eyes","brain.yieldInput":"Yielding to input","brain.yieldAsideCover":"Stepping aside to cover eyes","brain.yieldAside":"Stepping aside","brain.yieldAwayCover":"Stepping away from sensitive field","brain.yieldFormInput":"Yielding to input","brain.yieldPrepPrivacy":"Preparing privacy yield","brain.resumeNormal":"Resuming normal activity","brain.returnToPlat":"Returning to {label}","brain.returnViewportGround":"Returning to ground","brain.yieldModal":"Quiet beneath modal","brain.idleStand":"Ground idle","brain.idleLook":"Looking around","brain.idleSit":"Sitting","brain.idleGroom":"Grooming","brain.idleEat":"Snacking","brain.idleBounce":"Bouncing","brain.idlePounce":"Pouncing","brain.idleRead":"Reading","brain.idleStretch":"Stretching","brain.idleWave":"Waving","brain.climbPlat":"Climbing {label}","brain.explorePlat":"Exploring {label}","brain.hopPlat":"Hopping to {label}","brain.patrolGround":"Patrolling ground","brain.actSit":"Sitting","brain.actRead":"Reading","brain.actGroom":"Grooming","brain.actPeek":"Peeking over","brain.actLook":"Looking out","brain.actWave":"Waving","brain.actBounce":"Bouncing","brain.actDefault":"Resting","brain.stayFormat":"{act} on {label}","brain.climbDown":"Climbing down","brain.stepOffLedge":"Stepping off ledge","brain.dropGround":"Dropping to ground","brain.sleepApproachNight":"Getting sleepy at night","brain.sleepApproachNap":"Taking a short nap","brain.sleepNight":"Fast asleep","brain.sleepNap":"Napping"}});
    return pawgeI18n;
  })();

// ===== packages/core/src/perception.js =====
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

class PagePerception {
  constructor(options = {}) {
    this.root = options.root || document.body;
    this.minPlatformWidth = options.minPlatformWidth ?? 44;
    this.minHeadroomY = options.minHeadroomY ?? 36;
    this.maxPlatforms = options.maxPlatforms ?? 24;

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
  isClimbablePlatform(platOrEl) {
    if (!platOrEl) return false;
    const plat = typeof platOrEl === 'object' && platOrEl.nodeType === 1
      ? this.getPlatformByEl(platOrEl)
      : platOrEl;
    if (!plat || !plat.el || !plat.el.isConnected) return false;
    if (!this.platforms.some((p) => p.id === plat.id)) return false;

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

      // 任意含有输入类后代或位于表单/显式标注容器内部的元素，一律不作平台
      if (el.matches('form, fieldset, input, textarea, select, [data-pawge-zone]') || el.querySelector(`${INPUT_SELECTOR}, [data-pawge-zone]`)) {
        return;
      }
      if (el.closest('[data-pawge-zone]')) return;
      const inInputForm = el.closest('form');
      if (inInputForm && inInputForm.querySelector(INPUT_SELECTOR)) {
        return;
      }

      const finalVp =
        kind === 'heading' || kind === 'quote'
          ? getTightTextOrElementRect(el, rawRect, st)
          : rawRect;
      if (finalVp.width < minW) return;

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

    // 3. 去重几乎重合的顶部台沿（保留更精准的媒体/代码块/表头/按钮）
    const priority = { code: 7, table: 6, image: 5, button: 4, quote: 3, heading: 3, nav: 2, card: 1 };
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

function scanPage(options = {}) {
  return new PagePerception(options).scan();
}

// ===== packages/core/src/walker.js =====
/**
 * Pawge Page Walker — 页面平台站立 / 行走 / 跳跃 / 边缘掉落 / 滚动跟随控制器
 * 严格只通过通用木偶引擎 (PetPuppet) 公开 API 驱动，零入侵引擎内部状态。
 */

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function samplePointDark(vpX, vpY, ignoreEl) {
  let prevPtr = null;
  if (ignoreEl) {
    prevPtr = ignoreEl.style.pointerEvents;
    ignoreEl.style.pointerEvents = 'none';
  }
  const under = document.elementFromPoint(clamp(vpX, 2, window.innerWidth - 2), clamp(vpY, 2, window.innerHeight - 2));
  if (ignoreEl) {
    ignoreEl.style.pointerEvents = prevPtr;
  }
  let cur = under;
  while (cur && cur.nodeType === 1) {
    const bg = window.getComputedStyle(cur).backgroundColor;
    if (bg && bg !== 'transparent' && bg !== 'rgba(0, 0, 0, 0)') {
      const m = bg.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
      if (m) {
        const lum = (0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3]) / 255;
        return lum < 0.36;
      }
    }
    cur = cur.parentElement;
  }
  return false;
}

class PageWalker {
  constructor({
    slotEl,
    pet,
    petPack,
    perception,
    onStateChange = null,
    autoPatrol = true,
    onUserInteract = null,
    spawn = 'bottom-right',
  }) {
    this.slotEl = slotEl;
    this.pet = pet;
    this.petPack = petPack;
    this.perception = perception;
    this.onStateChange = onStateChange;
    this.autoPatrol = Boolean(autoPatrol);
    this.onUserInteract = onUserInteract;
    this.spawn = spawn ?? 'bottom-right';

    this.mode = 'ground'; // 'ground' | 'platform' | 'climb' | 'drag' | 'air' | 'jump'
    this.anchorPlatform = null;
    this.platformOffsetX = 0;
    this.platformRatio = 0.5;
    this.walkingOffEdge = false;
    this.walkOffDir = 1;

    this.feetX = 0;
    this.feetY = 0;
    this.facing = -1;

    this._vy = 0;
    this._vx = 0;
    this._ignorePlatformsDuringFall = false;
    this._ignorePlatformId = null;
    this._walkTarget = null; // { type: 'ground' | 'platform', target: number, speed: number }
    this._walkPoseOverride = null; // 持续状态（如隐私捂眼）行走期间保持的 pose，brain 设置
    this._slotW = 116;
    this._slotH = 116;
    this._motionMql = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    this._reducedMotion = Boolean(this._motionMql && this._motionMql.matches);
    this._idleMode = 'stand';
    this._modeTimer = 2.2;
    this._lastBackdrop = 'light';
    this._modalYieldActive = false;
    this._savedStageZ = '';
    this._savedSlotOpacity = '';
    this._savedSlotPointer = '';

    // 跳跃、攀爬与接近状态机
    this._approach = null; // { platform, targetOffsetX, afterWalk: 'jump' }
    this._jump = null;     // { startX, startY, targetPlatform, targetOffsetX, duration, crouchDur, elapsed, peakLift }
    this._climb = null;    // { phase, platform, side, dir, lastDir, offsetY, ... }
    this._pendingClimb = null;
    this._scrollWaitTimer = null;

    // 拖拽态
    this._dragMoved = false;
    this._downZone = 'body';
    this._dragStartMouse = { x: 0, y: 0 };
    this._dragStartFeet = { x: 0, y: 0 };
    this._lastDragMouse = { x: 0, y: 0, t: 0 };
    this._dragVx = 0;
    this._dragVy = 0;

    // 点击 / 连点 / 落地缓冲 / 边缘回收 / 急滚反馈状态
    this._clickTimes = [];
    this._clickDizzyUntil = 0;
    this._clickResetTimer = null;
    this._clickWaveTimer = null;
    this._clickHop = null;
    this._wasCoverEyesBeforeDrag = false;
    this._lastPointerClient = null;
    this._landLockUntil = 0;
    this._edgeRecoverTimer = null;
    this._scrollReactActive = false;
    this._scrollReactUntil = 0;
    this._scrollReactCooldownUntil = 0;
    this._lastScrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
    this._lastScrollAt = 0;
    this._scrollBurstSamples = [];
    this._preDragMode = 'ground';
    this._preDragPlatform = null;
    this._preDragPlatOffset = 0;
    this._dragPeakVx = 0;
    this._dragPeakVy = 0;

    this._raf = 0;
    this._lastTs = performance.now();
    this._blinkTimer = 0;
    this._unsubPerception = null;
    this._bound = [];
  }

  _refreshSlotSize() {
    this._slotW = this.slotEl.clientWidth || 116;
    this._slotH = this.slotEl.clientHeight || 116;
  }

  _getMetrics() {
    const vb = this.petPack?.viewBox || { width: 260, height: 260, originX: 130, originY: 224 };
    const slotW = this._slotW;
    const slotH = this._slotH;
    const feetXInSlot = slotW * ((vb.originX ?? vb.width * 0.5) / vb.width);
    const feetYInSlot = slotH * ((vb.originY ?? vb.height * 0.86) / vb.height);
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 820;
    const safeMarginX = Math.min(Math.max(44, Math.round(slotW * 0.38)), Math.max(24, Math.round(vw * 0.14)));
    const dragMinY = Math.max(96, Math.round(slotH * 0.84));
    const airMinY = Math.max(84, Math.round(slotH * 0.72));
    return {
      slotW,
      slotH,
      feetXInSlot,
      feetYInSlot,
      vw,
      vh,
      minGroundX: safeMarginX,
      maxGroundX: Math.max(safeMarginX + 16, vw - safeMarginX),
      dragMinX: safeMarginX,
      dragMaxX: Math.max(safeMarginX + 16, vw - safeMarginX),
      dragMinY,
      airMinY,
      groundY: vh - Math.max(2, slotH - feetYInSlot),
    };
  }

  getMetrics() {
    return this._getMetrics();
  }

  setAutoPatrol(enabled) {
    this.autoPatrol = Boolean(enabled);
  }

  // 持续状态行走 pose 覆盖：如敏感聚焦期间逃逸行走仍保持 cover_eyes，不被 stand 抢占
  setWalkPoseOverride(pose) {
    this._walkPoseOverride = pose || null;
  }

  _walkPose() {
    return this._walkPoseOverride || 'stand';
  }

  isLanding() {
    return performance.now() < this._landLockUntil;
  }

  isBusy() {
    return (
      this.mode === 'drag' ||
      this.mode === 'air' ||
      this.mode === 'jump' ||
      this.mode === 'climb' ||
      Boolean(this._approach) ||
      Boolean(this._clickHop) ||
      this.isLanding() ||
      performance.now() < this._clickDizzyUntil ||
      this.walkingOffEdge ||
      Boolean(this._scrollWaitTimer)
    );
  }

  cancelWalk(clearApproach = false) {
    this._walkTarget = null;
    if (clearApproach) {
      this._approach = null;
      if (this._scrollWaitTimer) {
        clearTimeout(this._scrollWaitTimer);
        this._scrollWaitTimer = null;
      }
      this.pet.setSpeed(0);
    }
  }

  walkToGroundX(targetX, speed = 38) {
    if (this.mode !== 'ground' || this.isBusy()) return false;
    const m = this._getMetrics();
    const goal = clamp(targetX, m.minGroundX, m.maxGroundX);
    if (Math.abs(goal - this.feetX) <= 6) {
      this._walkTarget = null;
      this.pet.setSpeed(0).setPose(this._walkPose());
      return true;
    }
    this.facing = goal >= this.feetX ? 1 : -1;
    this._walkTarget = { type: 'ground', target: goal, speed };
    this.pet.setFacing(this.facing).setPose(this._walkPose()).setSpeed(speed);
    return true;
  }

  walkOnPlatformTo(offsetX, speed = 28) {
    if (this.mode !== 'platform' || !this.anchorPlatform || this.isBusy()) return false;
    const goal = clamp(offsetX, this.anchorPlatform.standMinOffset, this.anchorPlatform.standMaxOffset);
    if (Math.abs(goal - this.platformOffsetX) <= 5) {
      this._walkTarget = null;
      this.pet.setSpeed(0).setPose(this._walkPose());
      return true;
    }
    this.facing = goal >= this.platformOffsetX ? 1 : -1;
    this._walkTarget = { type: 'platform', target: goal, speed };
    this.pet.setFacing(this.facing).setPose(this._walkPose()).setSpeed(speed);
    return true;
  }

  _notifyState() {
    if (typeof this.onStateChange === 'function') {
      try {
        this.onStateChange(this.getSnapshot());
      } catch (_) {}
    }
  }

  getSnapshot() {
    return {
      mode: this.mode,
      feetX: Math.round(this.feetX),
      feetY: Math.round(this.feetY),
      platformId: this.anchorPlatform ? this.anchorPlatform.id : (this._climb ? this._climb.platform.id : null),
      platformKind: this.anchorPlatform ? this.anchorPlatform.kind : (this._climb ? this._climb.platform.kind : null),
      platformLabel: this.anchorPlatform ? this.anchorPlatform.kindLabel : (this._climb ? this._climb.platform.kindLabel : null),
      walkingOffEdge: this.walkingOffEdge,
      climbPhase: this._climb ? this._climb.phase : null,
      climbDir: this._climb ? this._climb.dir : 0,
      climbSide: this._climb ? this._climb.side : null,
    };
  }

  _getWallGapPx() {
    return Math.max(12, Math.round(this._slotW * 0.14));
  }

  _getWallFeetX(rect, side) {
    const gap = this._getWallGapPx();
    return side === 'left' ? rect.left - gap : rect.right + gap;
  }

  _getWallFacing(side) {
    return side === 'left' ? 1 : -1;
  }

  _pickClimbSide(plat, rect, preferredSide = null, direction = 'up') {
    if (!plat || !rect || !this.perception.isClimbablePlatform(plat)) return null;
    const m = this._getMetrics();
    const midX = rect.left + rect.width * 0.5;
    const closer = this.feetX <= midX ? 'left' : 'right';
    const order = preferredSide === 'left' || preferredSide === 'right'
      ? [preferredSide, preferredSide === 'left' ? 'right' : 'left']
      : [closer, closer === 'left' ? 'right' : 'left'];

    for (const side of order) {
      const wallX = this._getWallFeetX(rect, side);
      // 墙面落脚点必须在地面可达范围内（approach_ground 的行走被钳在
      // [minGroundX, maxGroundX]，到达容差 6px）：贴视口边缘的平台外侧
      // 墙面超出可达界时永远走不到，会卡死在 approach_ground。
      if (wallX < m.minGroundX - 6 || wallX > m.maxGroundX + 6) continue;

      const bottomCap = Math.min(rect.bottom, m.groundY);
      if (this.perception.isVerticalSegmentBlocked(wallX, rect.top, bottomCap, 20, 10)) {
        continue;
      }

      if (direction === 'up') {
        if (this.mode === 'ground' && this.perception.isHorizontalSegmentBlocked(this.feetX, wallX, m.groundY, 14, 16)) {
          continue;
        }
      } else if (direction === 'down') {
        const dropCheckY = Math.min(rect.bottom + 14, m.groundY);
        if (this.perception.isPointBlocked(wallX, dropCheckY, 16, 16)) {
          continue;
        }
        // 确保沿该侧爬到末端时，底下要么有非禁区的下层平台接住，要么通往地面路径不穿禁区
        const lowerCatch = this.perception.findLandingPlatform(wallX, rect.bottom - 2, m.groundY - 4, 4, plat.id);
        const stopY = lowerCatch ? lowerCatch.rect.top : m.groundY - 6;
        if (stopY > rect.bottom && this.perception.isVerticalSegmentBlocked(wallX, rect.bottom, stopY, 16, 10)) {
          continue;
        }
      }
      return side;
    }
    return null;
  }

  canClimbToPlatform(target, preferredSide = null) {
    const plat = this._resolvePlatformArg(target);
    if (!plat || !this.perception.isClimbablePlatform(plat)) return false;
    const rect = this.perception.getViewportRect(plat, true);
    return Boolean(rect && this._pickClimbSide(plat, rect, preferredSide, 'up'));
  }

  canClimbDownFromPlatform(preferredSide = null) {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const rect = this.perception.getViewportRect(this.anchorPlatform, true);
    return Boolean(rect && this._pickClimbSide(this.anchorPlatform, rect, preferredSide, 'down'));
  }

  _syncFromClimb() {
    if (this.mode !== 'climb' || !this._climb) return false;
    const c = this._climb;
    const updated = this.perception.getPlatformByEl(c.platform.el) || c.platform;
    if (!this.perception.isClimbablePlatform(updated)) {
      this._enterAir(0, 12);
      return false;
    }
    c.platform = updated;
    const rect = this.perception.getViewportRect(updated, true);
    const m = this._getMetrics();
    if (!rect || rect.width < 28) {
      this._enterAir(0, 12);
      return false;
    }

    const wallX = this._getWallFeetX(rect, c.side);
    if (c.phase === 'climb') {
      c.offsetY = clamp(c.offsetY, 0, Math.max(8, rect.height));
      if (rect.top >= m.groundY - 18) {
        this._landOnGround(60);
        return false;
      }
      const nextY = rect.top + c.offsetY;
      if (this.perception.isPointBlocked(wallX, clamp(nextY - 24, rect.top, m.groundY), 14, 14)) {
        this._enterAir(c.side === 'left' ? -45 : 45, 16, true);
        return false;
      }
      this.feetX = wallX;
      if (nextY >= m.groundY) {
        this.feetY = m.groundY;
        if (c.dir > 0) {
          this._landOnGround(80);
          return false;
        }
        c.offsetY = m.groundY - rect.top;
      } else {
        this.feetY = nextY;
      }
    } else if (c.phase === 'step_to_edge') {
      this.feetY = rect.top;
    } else if (c.phase === 'approach_ground') {
      this.feetY = m.groundY;
    } else if (c.phase === 'latch_hop' || c.phase === 'descend_latch' || c.phase === 'crest') {
      // 位置由 _step 按实时 rect.left/top 插值更新
      this.feetY = clamp(this.feetY, -80, m.groundY);
    }
    return true;
  }

  _syncBackdrop() {
    let dark = false;
    if (this.mode === 'platform' && this.anchorPlatform) {
      dark = Boolean(this.anchorPlatform.isDark);
      if (!dark) {
        const probeY = clamp(this.feetY - 26, 4, window.innerHeight - 4);
        dark = samplePointDark(this.feetX, probeY, this.slotEl);
      }
    } else {
      dark = samplePointDark(this.feetX, this.feetY - 28, this.slotEl);
    }
    const mode = dark ? 'dark' : 'light';
    if (mode !== this._lastBackdrop) {
      this._lastBackdrop = mode;
      this.pet.setBackdropMode(mode);
    }
  }

  _renderPosition() {
    const m = this._getMetrics();
    const sx = this.feetX - m.feetXInSlot;
    const sy = this.feetY - m.feetYInSlot;
    this.slotEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
    this._syncBackdrop();
  }

  _clampDragBounds(m = this._getMetrics()) {
    const vb = this.petPack?.viewBox || { width: 260, height: 260 };
    const sx = m.slotW / (vb.width || 260);
    const sy = m.slotH / (vb.height || 260);
    const rp = this.pet.currentPose?.root || { x: 0, y: 0, rot: 0 };
    const ribbonSide = this.petPack?.rig?.ribbonSide ?? 1;
    const smoothFacing = this.pet.facingSpring?.value ?? this.facing;
    const visualFacing = ribbonSide > 0 ? -smoothFacing : smoothFacing;
    const flipSign = visualFacing < 0 ? -1 : 1;

    const rootXpx = (rp.x || 0) * sx;
    const rotRad = (((rp.rot || 0) * Math.PI) / 180) * flipSign;
    const headSinPx = 148 * Math.sin(rotRad) * sx;
    const halfBodyPx = Math.max(30, m.slotW * 0.28);

    // 悬吊摆动时 root.x 与旋转角会把身体推向摆动侧，按实际视口投影动态扩边防止头部或手臂剪出画框外
    const leftReach = Math.max(m.dragMinX, Math.max(-rootXpx, -(rootXpx + headSinPx)) + halfBodyPx);
    const rightReach = Math.max(m.dragMinX, Math.max(rootXpx, rootXpx + headSinPx) + halfBodyPx);
    const topReach = Math.max(m.dragMinY, (-(rp.y || 0) + 152 * Math.abs(Math.cos(rotRad))) * sy + 18);

    const minX = Math.min(leftReach, m.vw * 0.45);
    const maxX = Math.max(minX + 8, m.vw - Math.min(rightReach, m.vw * 0.45));
    const minY = Math.min(topReach, m.groundY - 8);

    this.feetX = clamp(this.feetX, minX, maxX);
    this.feetY = clamp(this.feetY, minY, m.groundY);
  }

  _syncFromAnchorPlatform() {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const rect = this.perception.getViewportRect(this.anchorPlatform, true);
    if (!rect || rect.width < 28) {
      this._enterAir(this.facing * 40, 10);
      return false;
    }
    if (!this.walkingOffEdge) {
      this.platformOffsetX = clamp(this.platformOffsetX, this.anchorPlatform.standMinOffset, this.anchorPlatform.standMaxOffset);
    }
    this.platformRatio = rect.width > 0 ? clamp(this.platformOffsetX / rect.width, 0, 1) : 0.5;
    this.feetX = rect.left + this.platformOffsetX;
    this.feetY = rect.top;
    return true;
  }

  _enterAir(vx = 0, vy = 0, ignorePlatforms = false, ignorePlatformId = null) {
    this.mode = 'air';
    this.anchorPlatform = null;
    this.walkingOffEdge = false;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._ignorePlatformsDuringFall = Boolean(ignorePlatforms);
    this._ignorePlatformId = ignorePlatformId || null;
    this._vx = vx;
    this._vy = vy;
    this.pet.setVelocity(0, 0).setSpeed(0).setPose('fall');
    this._notifyState();
  }

  _landOnPlatform(platform, rect, landingVpX, vy = 280) {
    const m = this._getMetrics();
    const minOff = rect.left + platform.standMinOffset;
    const maxOff = rect.left + platform.standMaxOffset;
    const clampedMin = Math.max(minOff, m.minGroundX);
    const clampedMax = Math.min(maxOff, m.maxGroundX);
    const clampedX = clampedMin <= clampedMax
      ? clamp(landingVpX, clampedMin, clampedMax)
      : clamp(clamp(landingVpX, minOff, maxOff), m.minGroundX, m.maxGroundX);

    this.mode = 'platform';
    this.anchorPlatform = platform;
    this.platformOffsetX = clamp(clampedX - rect.left, platform.standMinOffset, platform.standMaxOffset);
    this.platformRatio = rect.width > 0 ? this.platformOffsetX / rect.width : 0.5;
    this.walkingOffEdge = false;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._pendingClimb = null;
    this._clickHop = null;
    this._vx = 0;
    this._vy = 0;
    this.feetX = rect.left + this.platformOffsetX;
    this.feetY = rect.top;

    const impact = clamp(Math.round(Math.max(vy, Math.abs(this._vx) * 0.45) / 7.5), 40, 98);
    this._landLockUntil = performance.now() + Math.round(lerp(430, 680, (impact - 40) / 58));
    this.pet.setVelocity(0, 0).setSpeed(0).triggerLand(impact).setExpression('neutral');
    this._idleMode = 'stand';
    this._modeTimer = 2.2;
    this._renderPosition();
    this._notifyState();
    this._scheduleEdgeVisibilityRecovery();
  }

  _landOnGround(vy = 280) {
    const m = this._getMetrics();
    const effVx = Math.abs(this._vx);
    this.mode = 'ground';
    this.anchorPlatform = null;
    this.walkingOffEdge = false;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._clickHop = null;
    this._vx = 0;
    this._vy = 0;
    this.feetX = clamp(this.feetX, m.minGroundX, m.maxGroundX);
    this.feetY = m.groundY;

    const impact = clamp(Math.round(Math.max(vy, effVx * 0.55) / 7.5), 42, 98);
    this._landLockUntil = performance.now() + Math.round(lerp(450, 700, (impact - 42) / 56));
    this.pet.setVelocity(0, 0).setSpeed(0).triggerLand(impact).setExpression('neutral');
    this._idleMode = 'stand';
    this._modeTimer = 2.4;
    this._renderPosition();
    this._notifyState();

    if (this._pendingClimb) {
      const pending = this._pendingClimb;
      this._pendingClimb = null;
      this.climbToPlatform(pending.plat, pending.opts);
    } else {
      this._scheduleEdgeVisibilityRecovery();
    }
  }

  _scheduleEdgeVisibilityRecovery() {
    if (this._edgeRecoverTimer) {
      clearTimeout(this._edgeRecoverTimer);
      this._edgeRecoverTimer = null;
    }
    const m = this._getMetrics();
    const curMin = m.minGroundX + 8;
    const curMax = m.maxGroundX - 8;
    if (this.feetX >= curMin && this.feetX <= curMax) return;

    const waitMs = Math.max(460, this._landLockUntil - performance.now() + 40);
    this._edgeRecoverTimer = setTimeout(() => {
      this._edgeRecoverTimer = null;
      if (this.mode === 'drag' || this.isBusy()) return;
      const nm = this._getMetrics();
      if (this.mode === 'ground') {
        const target = clamp(this.feetX, nm.minGroundX + 16, nm.maxGroundX - 16);
        if (Math.abs(target - this.feetX) > 6) this.walkToGroundX(target, 42);
      } else if (this.mode === 'platform' && this.anchorPlatform) {
        const rect = this.perception.getViewportRect(this.anchorPlatform, true);
        if (rect && (this.feetX < nm.minGroundX + 4 || this.feetX > nm.maxGroundX - 4)) {
          const safeOffset = clamp(
            clamp(this.feetX, nm.minGroundX + 14, nm.maxGroundX - 14) - rect.left,
            this.anchorPlatform.standMinOffset,
            this.anchorPlatform.standMaxOffset
          );
          if (Math.abs(safeOffset - this.platformOffsetX) > 6) {
            this.walkOnPlatformTo(safeOffset, 32);
          } else {
            this.returnToGround(false);
          }
        }
      }
    }, waitMs);
  }

  _syncModalOverlay() {
    if (!this.slotEl) return;
    const ms = this.perception?.modalState;
    const stage = this.slotEl.parentElement;
    if (ms && ms.active) {
      if (!this._modalYieldActive) {
        this._modalYieldActive = true;
        this._savedStageZ = stage ? (stage.style.zIndex || '') : '';
        this._savedSlotOpacity = this.slotEl.style.opacity || '';
        this._savedSlotPointer = this.slotEl.style.pointerEvents || '';
      }
      if (stage) {
        stage.style.zIndex = ms.minZIndex !== null ? String(Math.max(0, ms.minZIndex - 1)) : '0';
      }
      this.slotEl.style.opacity = '0.28';
      this.slotEl.style.pointerEvents = 'none';
    } else if (this._modalYieldActive) {
      this._modalYieldActive = false;
      if (stage) stage.style.zIndex = this._savedStageZ;
      this.slotEl.style.opacity = this._savedSlotOpacity;
      this.slotEl.style.pointerEvents = this._savedSlotPointer;
    }
  }

  _enterReducedMotionQuiet() {
    this._walkTarget = null;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._pendingClimb = null;
    this._clickHop = null;
    this.walkingOffEdge = false;
    const m = this._getMetrics();
    this.mode = 'ground';
    this.anchorPlatform = null;
    this.feetX = clamp(this.feetX || m.maxGroundX - 20, m.minGroundX, m.maxGroundX);
    this.feetY = m.groundY;
    this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand').setExpression('neutral').setLook(0, 0);
    this._renderPosition();
    this._notifyState();
  }

  _onLayoutUpdate() {
    this._refreshSlotSize();
    this._syncModalOverlay();
    const m = this._getMetrics();
    if (this.mode === 'platform' && this.anchorPlatform) {
      const updated = this.perception.getPlatformByEl(this.anchorPlatform.el);
      if (!updated || updated.width < 28) {
        this._enterAir(0, 12);
      } else {
        this.anchorPlatform = updated;
        this.platformOffsetX = clamp(
          this.platformRatio * updated.width,
          updated.standMinOffset,
          updated.standMaxOffset
        );
        const r = this.perception.getViewportRect(updated, true);
        if (!r) {
          this._enterAir(0, 12);
          return;
        }
        this.feetX = r.left + this.platformOffsetX;
        this.feetY = r.top;
        this._renderPosition();
      }
    } else if (this.mode === 'climb' && this._climb) {
      if (this._syncFromClimb()) {
        this._renderPosition();
      }
    } else if (this.mode === 'ground') {
      this.feetX = clamp(this.feetX, m.minGroundX, m.maxGroundX);
      this.feetY = m.groundY;
      this._renderPosition();
    }
    this._notifyState();
  }

  _resolvePlatformArg(target) {
    if (!target) return null;
    if (typeof target === 'object' && target.id && target.el) {
      return this.perception.getPlatformByEl(target.el) || target;
    }
    if (typeof target === 'object' && target.nodeType === 1) {
      return this.perception.getPlatformByEl(target);
    }
    if (typeof target === 'string') {
      const list = this.perception.platforms.filter((p) => p.kind === target);
      if (!list.length) return null;
      const vh = window.innerHeight || 820;
      const inView = list.filter((p) => {
        const r = this.perception.getViewportRect(p);
        return r.top >= 96 && r.top <= vh - 36;
      });
      if (inView.length) {
        inView.sort((a, b) => {
          const ra = this.perception.getViewportRect(a);
          const rb = this.perception.getViewportRect(b);
          return Math.abs(ra.left + ra.width * 0.5 - this.feetX) - Math.abs(rb.left + rb.width * 0.5 - this.feetX);
        });
        return inView[0];
      }
      return list[0];
    }
    return null;
  }

  /**
   * 从地面/当前位置跳到指定平台（如视口外则先平滑滚动到位再起跳）
   */
  goToPlatform(target, opts = {}) {
    const plat = this._resolvePlatformArg(target);
    if (!plat) return false;

    const allowScroll = opts.allowScroll !== false;
    const allowOffscreen = Boolean(opts.allowOffscreen);
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._pendingClimb = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;
    this.pet.setVelocity(0, 0);
    if (this._scrollWaitTimer) {
      clearTimeout(this._scrollWaitTimer);
      this._scrollWaitTimer = null;
    }

    const r = this.perception.getViewportRect(plat, true);
    const vh = window.innerHeight || 820;

    // 确保落地台沿处在一个舒服、完全可见的视口窗口内（自主决策时 allowScroll=false 不强行抢滚动条）
    if (r.top < 110 || r.top > vh - 56) {
      if (!allowScroll) {
        if (!allowOffscreen && (r.top < 72 || r.top > vh - 40)) return false;
        if (allowOffscreen && (r.top < -360 || r.top > vh + 720)) return false;
      } else {
        const targetTopInVp = Math.round(vh * 0.48);
        const scrollTargetY = Math.max(0, plat.docTop - targetTopInVp);
        window.scrollTo({ top: scrollTargetY, behavior: 'smooth' });
        this._scrollWaitTimer = setTimeout(() => {
          this._scrollWaitTimer = null;
          this._startApproachOrJump(this.perception.getPlatformByEl(plat.el) || plat);
        }, 320);
        return true;
      }
    }

    this._startApproachOrJump(plat);
    return true;
  }

  /**
   * 演示从地面跳上可达的低矮平台（若当前滚动位置底部无低平台，先卷动使最近平台进入跳跃高度带）
   */
  hopNearestLowPlatform() {
    if (this.mode !== 'ground') {
      this.returnToGround();
      this._scrollWaitTimer = setTimeout(() => {
        this._scrollWaitTimer = null;
        this.hopNearestLowPlatform();
      }, 420);
      return true;
    }

    const m = this._getMetrics();
    const reachable = this.perception.platforms.filter((p) => {
      const r = this.perception.getViewportRect(p);
      const rise = m.groundY - r.top;
      return rise >= 38 && rise <= 235;
    });

    if (reachable.length) {
      reachable.sort((a, b) => {
        const ra = this.perception.getViewportRect(a);
        const rb = this.perception.getViewportRect(b);
        return Math.abs(ra.left + ra.width * 0.5 - this.feetX) - Math.abs(rb.left + rb.width * 0.5 - this.feetX);
      });
      this._startApproachOrJump(reachable[0]);
      return true;
    }

    // 仅选择可通过向下滚动带入底部跳跃高度带（docTop >= groundY - 220）的低矮可达平台
    const minScrollableDocTop = m.groundY - 220;
    const candidates = this.perception.platforms.filter((p) => p.docTop >= minScrollableDocTop);
    const fallback =
      candidates.find((p) => p.kind === 'button' || p.kind === 'code' || p.kind === 'heading' || p.kind === 'quote') ||
      candidates[0] ||
      this.perception.platforms[this.perception.platforms.length - 1];
    if (!fallback) return false;
    const desiredScrollY = Math.max(0, fallback.docTop - (m.groundY - 155));
    window.scrollTo({ top: desiredScrollY, behavior: 'smooth' });
    this._scrollWaitTimer = setTimeout(() => {
      this._scrollWaitTimer = null;
      this._startApproachOrJump(this.perception.getPlatformByEl(fallback.el) || fallback);
    }, 360);
    return true;
  }

  _startApproachOrJump(plat) {
    if (!plat) return;
    const r = this.perception.getViewportRect(plat, true);
    if (!r || r.width < 28) return;

    const targetOffsetX = clamp(r.width * 0.5, plat.standMinOffset, plat.standMaxOffset);
    const landVpX = r.left + targetOffsetX;
    const dx = Math.abs(landVpX - this.feetX);

    if (dx > 340 && (this.mode === 'ground' || this.mode === 'platform')) {
      const m = this._getMetrics();
      let desiredStandX = landVpX + (this.feetX < landVpX ? -230 : 230);
      if (this.mode === 'ground') {
        desiredStandX = clamp(desiredStandX, m.minGroundX, m.maxGroundX);
      } else if (this.anchorPlatform) {
        const curRect = this.perception.getViewportRect(this.anchorPlatform, true);
        desiredStandX = clamp(
          desiredStandX,
          curRect.left + this.anchorPlatform.standMinOffset,
          curRect.left + this.anchorPlatform.standMaxOffset
        );
      }
      if (Math.abs(desiredStandX - this.feetX) > 18) {
        this._approach = { platform: plat, targetOffsetX, takeoffX: desiredStandX };
        return;
      }
    }

    this._launchJump(plat, targetOffsetX);
  }

  _launchJump(plat, targetOffsetX) {
    const r = this.perception.getViewportRect(plat, true);
    if (!r) return;
    const landVpX = r.left + targetOffsetX;
    this.facing = landVpX >= this.feetX ? 1 : -1;
    this.pet.setFacing(this.facing).setSpeed(0).setPose('jump').setExpression('happy');

    const rise = Math.max(0, this.feetY - r.top);
    const totalDur = clamp(0.88 + (rise > 240 ? (rise - 240) / 1400 : 0), 0.88, 1.12);
    const crouchDur = 0.19;
    const peakLift = clamp(46 + rise * 0.14, 46, 108);

    this.mode = 'jump';
    this.anchorPlatform = null;
    this.walkingOffEdge = false;
    this._ignorePlatformsDuringFall = false;
    this._approach = null;
    this._jump = {
      startX: this.feetX,
      startY: this.feetY,
      targetPlatform: plat,
      targetOffsetX,
      duration: totalDur,
      crouchDur,
      elapsed: 0,
      peakLift,
    };
    this._notifyState();
  }

  /**
   * 在当前平台上主动向前走到边缘外，触发重力坠落与自然落地
   */
  walkOffEdge(preferredDir = null) {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    this._climb = null;
    this._pendingClimb = null;
    this.pet.setVelocity(0, 0);
    const r = this.perception.getViewportRect(this.anchorPlatform, true);
    const m = this._getMetrics();
    // 优先往指定方向或屏幕内部更开阔、不会贴着视口外边的一侧走下去
    const roomRight = m.vw - r.right;
    const roomLeft = r.left;
    let dir = preferredDir === 1 || preferredDir === -1 ? preferredDir : this.facing;
    if (dir > 0 && roomRight < 52 && roomLeft >= 52) dir = -1;
    if (dir < 0 && roomLeft < 52 && roomRight >= 52) dir = 1;

    this.facing = dir;
    this.walkingOffEdge = true;
    this.walkOffDir = dir;
    this._approach = null;
    this._walkTarget = null;
    this.pet.setFacing(dir).setPose('stand').setSpeed(46).setExpression('neutral');
    this._notifyState();
    return true;
  }

  returnToGround(urgentVisible = false) {
    this._pendingClimb = null;
    if (this.mode === 'ground') return true;
    const m = this._getMetrics();
    this._climb = null;
    if (urgentVisible) {
      if (this.feetY < -90) this.feetY = -90;
      else if (this.feetY > m.vh + 90) this.feetY = m.vh + 60;
    }
    this._enterAir(0, urgentVisible ? 120 : 45, true);
    return true;
  }

  /**
   * 沿可站立元素的左/右侧边从地面垂直爬到顶部并翻身上台站立
   */
  climbToPlatform(target, opts = {}) {
    const plat = this._resolvePlatformArg(target);
    if (!plat || !this.perception.isClimbablePlatform(plat)) return false;

    if (this.mode === 'platform' && this.anchorPlatform?.id === plat.id) return true;

    const allowScroll = opts.allowScroll !== false;
    this._approach = null;
    this._jump = null;
    this._climb = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;
    this.pet.setVelocity(0, 0);
    if (this._scrollWaitTimer) {
      clearTimeout(this._scrollWaitTimer);
      this._scrollWaitTimer = null;
    }

    if (this.mode === 'platform') {
      this._pendingClimb = { plat, opts };
      this._enterAir(0, 45, true);
      return true;
    }
    this._pendingClimb = null;

    const r = this.perception.getViewportRect(plat, true);
    const m = this._getMetrics();
    if (!r) return false;

    if (r.top < 84 || r.bottom > m.groundY - 12) {
      if (!allowScroll) {
        if (r.top < 64 || r.top >= m.groundY - 40) return false;
      } else {
        const minTop = r.height + 190 <= m.groundY ? 150 : 88;
        const desiredTop = r.height <= m.vh - 180
          ? clamp(Math.round((m.vh - r.height) * 0.68), minTop, Math.max(minTop, m.groundY - r.height - 48))
          : 96;
        const scrollTargetY = Math.max(0, plat.docTop - desiredTop);
        window.scrollTo({ top: scrollTargetY, behavior: 'smooth' });
        this._scrollWaitTimer = setTimeout(() => {
          this._scrollWaitTimer = null;
          this._beginClimbUp(this.perception.getPlatformByEl(plat.el) || plat, opts);
        }, 360);
        return true;
      }
    }

    return this._beginClimbUp(plat, opts);
  }

  _beginClimbUp(plat, opts = {}) {
    if (!plat) return false;
    const rect = this.perception.getViewportRect(plat, true);
    const side = this._pickClimbSide(plat, rect, opts.side || null, 'up');
    if (!side) return false;

    const m = this._getMetrics();
    const wallX = this._getWallFeetX(rect, side);
    const latchOffsetY = clamp(rect.height - 12, 16, rect.height - 4);
    const alreadyNearWall = Math.abs(wallX - this.feetX) <= 10;

    this.mode = 'climb';
    this.anchorPlatform = null;
    this._approach = null;
    this._jump = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;

    this._climb = {
      phase: alreadyNearWall ? 'latch_hop' : 'approach_ground',
      platform: plat,
      side,
      dir: -1,
      lastDir: -1,
      offsetY: latchOffsetY,
      elapsed: 0,
      duration: 0.36,
      startX: this.feetX,
      startY: this.feetY,
      latchOffsetY,
      targetOffsetX: side === 'left' ? plat.standMinOffset : plat.standMaxOffset,
      holdTimer: 0,
      nextDir: -1,
    };

    if (alreadyNearWall) {
      this._startLatchHopOrClimb(rect, m);
    } else {
      this.facing = wallX >= this.feetX ? 1 : -1;
      this.pet.setVelocity(0, 0).setFacing(this.facing).setPose('stand').setSpeed(76).setExpression('neutral');
    }
    this._notifyState();
    return true;
  }

  _startLatchHopOrClimb(rect, m) {
    const c = this._climb;
    if (!c) return;
    const wallX = this._getWallFeetX(rect, c.side);
    const wallFacing = this._getWallFacing(c.side);
    const latchY = Math.min(m.groundY, rect.top + c.latchOffsetY);
    const rise = Math.max(0, this.feetY - latchY);

    this.facing = wallFacing;
    this.feetX = wallX;

    if (rise <= 28) {
      c.phase = 'climb';
      c.dir = -1;
      c.lastDir = -1;
      c.offsetY = clamp(this.feetY - rect.top, 8, Math.max(12, rect.height - 6));
      this.feetY = rect.top + c.offsetY;
      this.pet.setFacing(wallFacing).setPose('climb_edge').setSpeed(62).setVelocity(0, -95).setExpression('neutral');
    } else {
      c.phase = 'latch_hop';
      c.elapsed = 0;
      c.duration = clamp(0.32 + rise / 650, 0.32, 0.52);
      c.startX = this.feetX;
      c.startY = this.feetY;
      this.pet.setFacing(wallFacing).setPose('jump').setSpeed(0).setVelocity(0, 0).setExpression('happy');
    }
    this._renderPosition();
  }

  /**
   * 站在台上时，主动走到安全边缘并沿垂直侧边攀爬而下（至地面或下层平台）
   */
  climbDownFromPlatform(preferredSide = null, opts = {}) {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const plat = this.anchorPlatform;
    const allowScroll = Boolean(opts.allowScroll);
    const rect = this.perception.getViewportRect(plat, true);
    const m = this._getMetrics();
    if (!rect) return false;

    if (allowScroll && (rect.top < 64 || rect.bottom > m.groundY - 10)) {
      const minTop = rect.height + 190 <= m.groundY ? 150 : 88;
      const desiredTop = rect.height <= m.vh - 180
        ? clamp(Math.round((m.vh - rect.height) * 0.68), minTop, Math.max(minTop, m.groundY - rect.height - 48))
        : 96;
      const scrollTargetY = Math.max(0, plat.docTop - desiredTop);
      if (this._scrollWaitTimer) clearTimeout(this._scrollWaitTimer);
      window.scrollTo({ top: scrollTargetY, behavior: 'smooth' });
      this._scrollWaitTimer = setTimeout(() => {
        this._scrollWaitTimer = null;
        this._beginClimbDown(preferredSide);
      }, 360);
      return true;
    }

    return this._beginClimbDown(preferredSide);
  }

  _beginClimbDown(preferredSide = null) {
    if (this.mode !== 'platform' || !this.anchorPlatform) return false;
    const plat = this.anchorPlatform;
    const rect = this.perception.getViewportRect(plat, true);
    const side = this._pickClimbSide(plat, rect, preferredSide, 'down');
    if (!side) return false;

    const topEdgeOffsetX = side === 'left'
      ? Math.max(4, plat.standMinOffset - 4)
      : Math.min(Math.max(4, rect.width - 4), plat.standMaxOffset + 4);

    this.mode = 'climb';
    this.anchorPlatform = null;
    this.walkingOffEdge = false;
    this._approach = null;
    this._jump = null;
    this._walkTarget = null;
    this._pendingClimb = null;

    this._climb = {
      phase: 'step_to_edge',
      platform: plat,
      side,
      dir: 1,
      lastDir: 1,
      offsetY: clamp(16, 4, Math.max(6, rect.height - 6)),
      elapsed: 0,
      duration: 0.26,
      startX: this.feetX,
      startY: rect.top,
      latchOffsetY: clamp(16, 4, Math.max(6, rect.height - 6)),
      targetOffsetX: topEdgeOffsetX,
      holdTimer: 0,
      nextDir: 1,
    };

    const destX = rect.left + topEdgeOffsetX;
    this.facing = destX >= this.feetX ? 1 : -1;
    this.pet.setVelocity(0, 0).setFacing(this.facing).setPose('stand').setSpeed(48).setExpression('neutral');
    this._notifyState();
    return true;
  }

  /**
   * 攀爬中途停顿（dir -> 0，抓墙呼吸观望；传 durationSec > 0 时到点自动继续）
   */
  pauseClimb(durationSec = 0) {
    if (this.mode !== 'climb' || !this._climb || this._climb.phase !== 'climb') return false;
    const c = this._climb;
    if (c.dir !== 0) c.lastDir = c.dir;
    c.dir = 0;
    c.holdTimer = durationSec > 0 ? durationSec : 0;
    c.nextDir = c.lastDir;
    this.pet.setSpeed(0).setVelocity(0, 0).setPose('climb_hold');
    this._notifyState();
    return true;
  }

  /**
   * 恢复攀爬（可指定方向 -1 上 / 1 下，或沿用暂停前方向）
   */
  resumeClimb(dir = null) {
    if (this.mode !== 'climb' || !this._climb || this._climb.phase !== 'climb') return false;
    const c = this._climb;
    const nextDir = dir === 1 || dir === -1 ? dir : (c.lastDir || -1);
    c.dir = nextDir;
    c.lastDir = nextDir;
    c.holdTimer = 0;
    const wallFacing = this._getWallFacing(c.side);
    this.facing = wallFacing;
    this.pet.setFacing(wallFacing).setPose('climb_edge').setSpeed(nextDir < 0 ? 62 : 56).setVelocity(0, nextDir < 0 ? -95 : 95);
    this._notifyState();
    return true;
  }

  /**
   * 攀爬中途上下转向反悔（上爬 ↔ 下爬）
   */
  reverseClimb() {
    if (this.mode !== 'climb' || !this._climb || this._climb.phase !== 'climb') return false;
    const prev = this._climb.dir !== 0 ? this._climb.dir : (this._climb.lastDir || -1);
    return this.resumeClimb(prev < 0 ? 1 : -1);
  }

  /**
   * 表单避让或紧急取消时安全退出地面起爬准备阶段
   */
  abortClimbApproach() {
    if (this.mode === 'climb' && this._climb && this._climb.phase === 'approach_ground') {
      const m = this._getMetrics();
      this.mode = 'ground';
      this._climb = null;
      this.feetY = m.groundY;
      this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand');
      this._renderPosition();
      this._notifyState();
      return true;
    }
    return false;
  }

  /**
   * 安全放弃一切在途移动（攀爬/跳跃走近/走下边缘/待滚动），回到可决策状态：
   * 在台上则留在台上，地面则原地站立，空中/墙面则自然落回地面。
   * 供大脑 transit 看门狗在移动长时间无进展时兜底，保证状态必终止。
   */
  abortTransit() {
    this._approach = null;
    this._pendingClimb = null;
    this._walkTarget = null;
    this.walkingOffEdge = false;
    if (this._scrollWaitTimer) {
      clearTimeout(this._scrollWaitTimer);
      this._scrollWaitTimer = null;
    }
    if (this.mode === 'platform' && this.anchorPlatform) {
      this._climb = null;
      this._jump = null;
      this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand');
      this._syncFromAnchorPlatform();
      this._renderPosition();
      this._notifyState();
      return this.mode;
    }
    if (this.mode === 'ground') {
      const m = this._getMetrics();
      this._climb = null;
      this._jump = null;
      this.feetX = clamp(this.feetX, m.minGroundX, m.maxGroundX);
      this.feetY = m.groundY;
      this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand');
      this._renderPosition();
      this._notifyState();
      return this.mode;
    }
    // climb / jump / air：清掉在途结构后自然下落（_enterAir 一并清理）
    this._enterAir(0, 45, true);
    return this.mode;
  }

  _handleScrollReaction() {
    const now = performance.now();
    const curY = window.scrollY || window.pageYOffset || 0;
    const dy = curY - this._lastScrollY;
    const dtSec = this._lastScrollAt > 0 ? Math.max(0.016, (now - this._lastScrollAt) / 1000) : 0.05;
    this._lastScrollY = curY;
    this._lastScrollAt = now;
    if (Math.abs(dy) < 2) return;

    // 统计 280ms 滚动窗内的累计位移与速率，区分慢速阅读与快速滑屏
    this._scrollBurstSamples = this._scrollBurstSamples.filter((s) => now - s.t <= 280);
    this._scrollBurstSamples.push({ t: now, dy });
    let burstSum = 0;
    let netBurst = 0;
    for (const s of this._scrollBurstSamples) {
      burstSum += Math.abs(s.dy);
      netBurst += s.dy;
    }
    const firstT = this._scrollBurstSamples[0]?.t ?? now;
    const spanSec = Math.max(0.05, (now - firstT) / 1000);
    const burstRate = burstSum / spanSec;
    const instRate = Math.abs(dy) / dtSec;

    const isRapid =
      (burstSum >= 240 && burstRate >= 1050) ||
      (Math.abs(dy) >= 180 && instRate >= 1200);
    if (!isRapid) return;

    const curState = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
    const curPose = curState?.pose;
    if (
      this._reducedMotion ||
      this._modalYieldActive ||
      this.mode === 'drag' ||
      this.mode === 'air' ||
      this.mode === 'jump' ||
      curPose === 'cover_eyes' ||
      curPose === 'sleep' ||
      curPose === 'sleep_enter' ||
      curPose === 'drag' ||
      now < this._clickDizzyUntil ||
      now < this._scrollReactCooldownUntil
    ) {
      return;
    }

    const dir = (Math.abs(netBurst) >= 10 ? netBurst : dy) >= 0 ? 1 : -1;
    this._scrollBurstSamples = [];
    this._scrollReactActive = true;
    this._scrollReactUntil = now + 950;
    this._scrollReactCooldownUntil = now + 1200;

    if (this.mode === 'climb') {
      this.pet.setExpression('surprised');
      return;
    }

    this.cancelWalk(true);
    this._clickHop = null;
    if (this._clickWaveTimer) {
      clearTimeout(this._clickWaveTimer);
      this._clickWaveTimer = null;
    }
    if (this._clickResetTimer) {
      clearTimeout(this._clickResetTimer);
      this._clickResetTimer = null;
    }
    this.pet
      .setSpeed(0)
      .setPose('startle', { immediate: true })
      .setExpression('surprised')
      .setVelocity(0, dir > 0 ? -520 : 480);
    if (typeof this.onUserInteract === 'function') {
      try { this.onUserInteract({ phase: 'scroll_react', direction: dir }); } catch (_) {}
    }
    this._notifyState();
  }

  _resolveSpawn(m) {
    let sp = typeof this.spawn === 'function' ? this.spawn(m) : this.spawn;
    const defaultX = m.maxGroundX - Math.min(28, m.maxGroundX * 0.04);
    const leftX = m.minGroundX + Math.min(28, m.maxGroundX * 0.04);
    const centerX = clamp(Math.round(m.vw * 0.5), m.minGroundX, m.maxGroundX);

    if (sp && typeof sp === 'object' && sp.platformSelector && this.perception?.platforms?.length) {
      const plat = this.perception.platforms.find(
        (p) => p.el && typeof p.el.matches === 'function' && p.el.matches(sp.platformSelector)
      );
      const rect = plat ? this.perception.getViewportRect(plat, true) : null;
      const minTop = Math.max(sp.minHeadroom ?? 68, Math.round(m.slotH * 0.72));
      if (rect && rect.width >= 40 && rect.height >= 12 && rect.top >= minTop && rect.top <= m.groundY - 36) {
        const ratio = clamp(typeof sp.align === 'number' ? sp.align : 0.72, 0.1, 0.9);
        const offsetX = clamp(
          Math.round(lerp(plat.standMinOffset, plat.standMaxOffset, ratio)),
          plat.standMinOffset,
          plat.standMaxOffset
        );
        const candX = clamp(rect.left + offsetX, m.minGroundX, m.maxGroundX);
        const adjOffset = clamp(candX - rect.left, plat.standMinOffset, plat.standMaxOffset);
        if (!this.perception.isPointBlocked(candX, rect.top - 24, 16, 16)) {
          const pf = sp.facing === 1 || sp.facing === -1 ? sp.facing : (candX < m.vw * 0.45 ? 1 : -1);
          return { x: candX, y: rect.top, facing: pf, platform: plat, platformOffsetX: adjOffset };
        }
      }
      sp = sp.fallback ?? 'bottom-center';
    }

    let x = defaultX;
    let y = m.groundY;
    let facing = -1;

    if (typeof sp === 'string') {
      if (sp === 'bottom-left' || sp === 'left') {
        x = leftX;
        facing = 1;
      } else if (sp === 'bottom-center' || sp === 'center') {
        x = centerX;
        facing = -1;
      }
    } else if (sp && typeof sp === 'object') {
      if (sp.side === 'left') {
        x = leftX;
        facing = 1;
      } else if (sp.side === 'center') {
        x = centerX;
        facing = -1;
      } else if (sp.side === 'right') {
        x = defaultX;
        facing = -1;
      }

      if (typeof sp.x === 'number' && Number.isFinite(sp.x)) {
        x = clamp(sp.x, m.minGroundX, m.maxGroundX);
        if (sp.facing !== 1 && sp.facing !== -1) {
          facing = x < m.vw * 0.4 ? 1 : -1;
        }
      }
      if (typeof sp.y === 'number' && Number.isFinite(sp.y)) {
        y = clamp(sp.y, 48, m.groundY);
      }
      if (sp.facing === 1 || sp.facing === -1) {
        facing = sp.facing;
      }
    }

    if (this.perception && this.perception.isPointBlocked(x, y - 24, 16, 16)) {
      const candidates = [defaultX, leftX, centerX];
      const safe = candidates.find((cx) => !this.perception.isPointBlocked(cx, m.groundY - 24, 16, 16));
      x = safe ?? defaultX;
      y = m.groundY;
    }
    return { x, y, facing };
  }

  start() {
    this._refreshSlotSize();
    this._lastScrollY = window.scrollY || window.pageYOffset || 0;
    this._lastScrollAt = performance.now();
    this._scrollBurstSamples = [];
    const m = this._getMetrics();
    const initPos = this._resolveSpawn(m);
    this.feetX = initPos.x;
    this.feetY = initPos.y;
    this.facing = initPos.facing;
    if (initPos.platform) {
      this.mode = 'platform';
      this.anchorPlatform = initPos.platform;
      this.platformOffsetX = initPos.platformOffsetX;
      this._syncFromAnchorPlatform();
      this.pet.setFacing(this.facing).setPose('stand', { immediate: true }).setSpeed(0).setExpression('neutral');
      if (typeof this.pet.step === 'function') {
        for (let i = 0; i < 36; i++) this.pet.step(1 / 60);
      }
      this._renderPosition();
      this._notifyState();
    } else if (initPos.y < m.groundY - 8) {
      this.pet.setFacing(this.facing);
      if (typeof this.pet.step === 'function') {
        for (let i = 0; i < 36; i++) this.pet.step(1 / 60);
      }
      this._renderPosition();
      this._enterAir(0, 12);
    } else {
      this.pet.setFacing(this.facing).setPose('stand', { immediate: true }).setSpeed(0).setExpression('neutral');
      if (typeof this.pet.step === 'function') {
        for (let i = 0; i < 36; i++) this.pet.step(1 / 60);
      }
      this._renderPosition();
      this._notifyState();
    }

    this._unsubPerception = this.perception.onUpdate(() => this._onLayoutUpdate());
    this._syncModalOverlay();

    const onMotionChange = (e) => {
      this._reducedMotion = Boolean(e.matches);
      if (this._reducedMotion) {
        this._enterReducedMotionQuiet();
      }
    };
    if (this._motionMql) {
      if (typeof this._motionMql.addEventListener === 'function') {
        this._motionMql.addEventListener('change', onMotionChange);
      } else if (typeof this._motionMql.addListener === 'function') {
        this._motionMql.addListener(onMotionChange);
      }
    }

    const onScroll = () => {
      if (this.mode === 'platform') {
        this._syncFromAnchorPlatform();
        this._renderPosition();
      } else if (this.mode === 'climb') {
        if (this._syncFromClimb()) {
          this._renderPosition();
        }
      } else {
        this._syncBackdrop();
      }
      this._handleScrollReaction();
    };
    const onResize = () => this._onLayoutUpdate();

    const onPointerMove = (e) => {
      this._lastPointerClient = { x: e.clientX, y: e.clientY };
      if (this.mode === 'drag') {
        const now = performance.now();
        const dt = Math.max(0.008, (now - this._lastDragMouse.t) / 1000);
        const rvx = (e.clientX - this._lastDragMouse.x) / dt;
        const rvy = (e.clientY - this._lastDragMouse.y) / dt;
        this._dragVx = this._dragVx * 0.6 + rvx * 0.4;
        this._dragVy = this._dragVy * 0.6 + rvy * 0.4;
        if (Math.abs(this._dragVx) >= Math.abs(this._dragPeakVx)) this._dragPeakVx = this._dragVx;
        else this._dragPeakVx *= 0.88;
        if (Math.abs(this._dragVy) >= Math.abs(this._dragPeakVy)) this._dragPeakVy = this._dragVy;
        else this._dragPeakVy *= 0.88;
        this._lastDragMouse = { x: e.clientX, y: e.clientY, t: now };
        this.pet.setVelocity(this._dragVx, this._dragVy);

        const dx = e.clientX - this._dragStartMouse.x;
        const dy = e.clientY - this._dragStartMouse.y;
        if (Math.hypot(dx, dy) > 5) {
          if (!this._dragMoved && this._wasCoverEyesBeforeDrag) {
            this.pet.setSpeed(0).setPose('drag');
          }
          this._dragMoved = true;
        }

        const curM = this._getMetrics();
        this.feetX = this._dragStartFeet.x + dx;
        this.feetY = this._dragStartFeet.y + dy;
        this._clampDragBounds(curM);
        this._renderPosition();
        return;
      }

      const rect = this.slotEl.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.48;
      const lx = clamp(((e.clientX - cx) / 260) * 100, -100, 100);
      const ly = clamp(((e.clientY - cy) / 200) * 100, -100, 100);
      if (this._reducedMotion) {
        this.pet.setLook(lx * 0.18, ly * 0.18);
      } else {
        this.pet.setLook(lx, ly);
      }
    };

    const onPointerDown = (e) => {
      e.preventDefault();
      this._lastPointerClient = { x: e.clientX, y: e.clientY };
      const curState = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
      this._wasSleepingBeforeDrag = Boolean(
        curState && (curState.pose === 'sleep' || curState.pose === 'sleep_enter')
      );
      this._wasCoverEyesBeforeDrag = Boolean(curState && curState.pose === 'cover_eyes');
      this._preDragMode = this.mode;
      this._preDragPlatform = this.anchorPlatform;
      this._preDragPlatOffset = this.platformOffsetX;
      this._clickHop = null;
      this._scrollReactActive = false;
      this._landLockUntil = 0;
      if (this._edgeRecoverTimer) {
        clearTimeout(this._edgeRecoverTimer);
        this._edgeRecoverTimer = null;
      }
      if (this._clickWaveTimer) {
        clearTimeout(this._clickWaveTimer);
        this._clickWaveTimer = null;
      }
      if (this._clickResetTimer) {
        clearTimeout(this._clickResetTimer);
        this._clickResetTimer = null;
      }

      this.mode = 'drag';
      this.anchorPlatform = null;
      this.walkingOffEdge = false;
      this._ignorePlatformsDuringFall = false;
      this._walkTarget = null;
      this._approach = null;
      this._jump = null;
      this._climb = null;
      this._pendingClimb = null;
      this._dragMoved = false;
      this._dragVx = 0;
      this._dragVy = 0;
      this._dragPeakVx = 0;
      this._dragPeakVy = 0;

      const rect = this.slotEl.getBoundingClientRect();
      this._downZone = (e.clientY - rect.top) < rect.height * 0.42 ? 'head' : 'body';
      this.slotEl.classList.add('dragging');
      this.slotEl.setPointerCapture(e.pointerId);

      this._dragStartMouse = { x: e.clientX, y: e.clientY };
      this._dragStartFeet = { x: this.feetX, y: this.feetY };
      this._lastDragMouse = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (!this._wasCoverEyesBeforeDrag) {
        this.pet.setSpeed(0).setPose('drag');
      }
      if (typeof this.onUserInteract === 'function') {
        try { this.onUserInteract({ phase: 'start', type: 'drag' }); } catch (_) {}
      }
      this._notifyState();
    };

    const finishDrag = () => {
      if (this.mode !== 'drag') return;
      this.slotEl.classList.remove('dragging');
      this.pet.setVelocity(0, 0);
      const curM = this._getMetrics();
      const now = performance.now();

      if (!this._dragMoved) {
        // 原地点击互动：先稳妥恢复点击前所在的台面或地面，绝不因点击掉下平台
        const wasSleeping = Boolean(this._wasSleepingBeforeDrag);
        const wasCoverEyes = Boolean(this._wasCoverEyesBeforeDrag);
        this._wasSleepingBeforeDrag = false;
        this._wasCoverEyesBeforeDrag = false;
        const prePlat = this._preDragMode === 'platform' && this._preDragPlatform
          ? (this.perception.getPlatformByEl(this._preDragPlatform.el) || this._preDragPlatform)
          : null;
        const preRect = prePlat ? this.perception.getViewportRect(prePlat, true) : null;
        if (prePlat && preRect && preRect.width >= 28) {
          this.mode = 'platform';
          this.anchorPlatform = prePlat;
          this.platformOffsetX = clamp(this._preDragPlatOffset, prePlat.standMinOffset, prePlat.standMaxOffset);
          this._syncFromAnchorPlatform();
        } else {
          const underPlat = this.perception.findLandingPlatform(this.feetX, this.feetY - 14, this.feetY + 18);
          if (underPlat) {
            this.mode = 'platform';
            this.anchorPlatform = underPlat.platform;
            this.platformOffsetX = clamp(this.feetX - underPlat.rect.left, underPlat.platform.standMinOffset, underPlat.platform.standMaxOffset);
            this._syncFromAnchorPlatform();
          } else {
            this.mode = 'ground';
            this.anchorPlatform = null;
            this.feetX = clamp(this.feetX, curM.minGroundX, curM.maxGroundX);
            this.feetY = curM.groundY;
          }
        }
        this._renderPosition();

        if (wasCoverEyes) {
          this._clickHop = null;
          this.pet.setSpeed(0).setPose('cover_eyes').setExpression('neutral');
        } else if (wasSleeping) {
          this._clickTimes = [];
          this._clickDizzyUntil = 0;
          this.pet.setSpeed(0).setExpression('surprised');
          if (typeof this.pet.wake === 'function') this.pet.wake();
          if (!this._reducedMotion) this.pet.triggerInteract('poke');
        } else if (this._reducedMotion) {
          // 减少动态效果模式：原地保持安静站立 + 温和微笑眨眼，绝不弹跳或剧烈晃动
          this._clickTimes = [];
          this._clickHop = null;
          this.pet.setSpeed(0).setPose('stand').setExpression('happy');
          if (typeof this.pet.triggerBlink === 'function') this.pet.triggerBlink();
          this._clickResetTimer = setTimeout(() => {
            this._clickResetTimer = null;
            if (this.mode !== 'drag') {
              this.pet.setExpression('neutral');
            }
          }, 1200);
        } else {
          this._clickTimes = this._clickTimes.filter((t) => now - t <= 2200);
          this._clickTimes.push(now);

          if (now < this._clickDizzyUntil) {
            // 已处于连点上限晕眩恢复期：仅微幅互动提示并续期恢复定时器，绝不叠加抽搐
            this.pet.setSpeed(0).setPose('sit').setExpression('dizzy');
            this._clickResetTimer = setTimeout(() => {
              this._clickResetTimer = null;
              if (this.mode !== 'drag') {
                this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
                this._notifyState();
              }
            }, Math.max(120, this._clickDizzyUntil - now + 40));
          } else if (this._clickTimes.length >= 5) {
            this._clickTimes = [];
            this._clickHop = null;
            this._clickDizzyUntil = now + 1700;
            this.pet.setSpeed(0).setPose('sit').setExpression('dizzy');
            if (!this.pet.activeInteract) this.pet.triggerInteract('poke');
            this._clickResetTimer = setTimeout(() => {
              this._clickResetTimer = null;
              if (this.mode !== 'drag') {
                this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
                this._notifyState();
              }
            }, 1720);
          } else {
            // 亲和回应：面向访客侧轻转、安全范围内微微靠近一两步，接着开心跳跃 + 持续招手致意后自然回稳
            const ptrX = this._lastPointerClient?.x ?? this._dragStartMouse.x;
            const dxPtr = ptrX - this.feetX;
            const targetFacing = Math.abs(dxPtr) > 5 ? (dxPtr >= 0 ? 1 : -1) : this.facing;
            const stepDist = Math.abs(dxPtr) > 5 ? clamp(Math.abs(dxPtr) * 0.7 + 10, 12, 26) : 16;

            let stepMode = 'ground';
            let startPos = this.feetX;
            let targetPos = this.feetX;
            if (this.mode === 'platform' && this.anchorPlatform) {
              stepMode = 'platform';
              startPos = this.platformOffsetX;
              const pRect = this.perception.getViewportRect(this.anchorPlatform, true);
              const candOffset = clamp(
                this.platformOffsetX + targetFacing * stepDist,
                this.anchorPlatform.standMinOffset,
                this.anchorPlatform.standMaxOffset
              );
              const candX = pRect ? pRect.left + candOffset : this.feetX;
              if (
                pRect &&
                candX >= curM.minGroundX &&
                candX <= curM.maxGroundX &&
                !this.perception.isPointBlocked(candX, pRect.top - 24, 16, 16)
              ) {
                targetPos = candOffset;
              } else {
                targetPos = this.platformOffsetX;
              }
            } else {
              const candX = clamp(this.feetX + targetFacing * stepDist, curM.minGroundX, curM.maxGroundX);
              if (
                !this.perception.isPointBlocked(candX, curM.groundY - 24, 16, 16) &&
                !this.perception.isHorizontalSegmentBlocked(this.feetX, candX, curM.groundY, 14, 16)
              ) {
                targetPos = candX;
              }
            }

            this.facing = targetFacing;
            this.pet
              .setFacing(this.facing)
              .setSpeed(0)
              .setPose('happy_hop', { immediate: true })
              .setExpression('happy')
              .setLook(clamp(dxPtr * 1.4, -45, 45), -24);
            if (!this.pet.activeInteract) {
              this.pet.triggerInteract(this._downZone === 'head' ? 'pet' : 'poke');
            }
            this._clickHop = {
              elapsed: 0,
              duration: 0.42,
              height: 22,
              stepMode,
              startPos,
              targetPos,
            };
            this._clickWaveTimer = setTimeout(() => {
              this._clickWaveTimer = null;
              const st = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
              if (
                this.mode !== 'drag' &&
                !this._scrollReactActive &&
                st?.pose !== 'cover_eyes' &&
                performance.now() >= this._clickDizzyUntil
              ) {
                this.pet.setSpeed(0).setPose('wave').setExpression('happy').setLook(0, -18);
                this._notifyState();
              }
            }, 520);
            this._clickResetTimer = setTimeout(() => {
              this._clickResetTimer = null;
              const st = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
              if (
                this.mode !== 'drag' &&
                !this._scrollReactActive &&
                st?.pose !== 'cover_eyes' &&
                performance.now() >= this._clickDizzyUntil
              ) {
                this.pet.setSpeed(0).setPose('stand').setExpression('neutral').setLook(0, 0);
                this._notifyState();
              }
            }, 2750);
          }
        }
        this._idleMode = 'stand';
        this._modeTimer = 2.6;
        if (typeof this.onUserInteract === 'function') {
          try { this.onUserInteract({ phase: 'end', type: 'click', wasSleeping, wasCoverEyes }); } catch (_) {}
        }
        this._notifyState();
        return;
      }
      this._wasSleepingBeforeDrag = false;
      this._wasCoverEyesBeforeDrag = false;
      this._clickTimes = [];

      const recentRelease = now - this._lastDragMouse.t < 110;
      const rawVx = Math.abs(this._dragVx) >= 40 ? this._dragVx : (recentRelease ? this._dragPeakVx * 0.72 : 0);
      const rawVy = Math.abs(this._dragVy) >= 40 ? this._dragVy : (recentRelease ? this._dragPeakVy * 0.72 : 0);
      const throwVx = clamp(rawVx * 0.36, -540, 540);
      const throwVy = clamp(rawVy * 0.32, -620, 480);

      if (this._reducedMotion) {
        this.mode = 'ground';
        this.anchorPlatform = null;
        this.feetX = clamp(this.feetX, curM.minGroundX, curM.maxGroundX);
        this.feetY = curM.groundY;
        this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand').setExpression('neutral');
        this._renderPosition();
        this._notifyState();
      } else if (this.feetY < curM.groundY - 8 || throwVy < -70) {
        this._enterAir(throwVx, throwVy);
      } else {
        this._landOnGround(Math.max(360, Math.abs(throwVx) * 0.85, throwVy));
      }
      if (typeof this.onUserInteract === 'function') {
        try { this.onUserInteract({ phase: 'end', type: 'drag' }); } catch (_) {}
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('pointermove', onPointerMove);
    this.slotEl.addEventListener('pointerdown', onPointerDown);
    this.slotEl.addEventListener('pointerup', finishDrag);
    this.slotEl.addEventListener('pointercancel', finishDrag);

    this._bound = [
      () => window.removeEventListener('scroll', onScroll),
      () => window.removeEventListener('resize', onResize),
      () => window.removeEventListener('pointermove', onPointerMove),
      () => this.slotEl.removeEventListener('pointerdown', onPointerDown),
      () => this.slotEl.removeEventListener('pointerup', finishDrag),
      () => this.slotEl.removeEventListener('pointercancel', finishDrag),
      () => {
        if (this._motionMql) {
          if (typeof this._motionMql.removeEventListener === 'function') this._motionMql.removeEventListener('change', onMotionChange);
          else if (typeof this._motionMql.removeListener === 'function') this._motionMql.removeListener(onMotionChange);
        }
      },
    ];

    const scheduleBlink = () => {
      this._blinkTimer = setTimeout(() => {
        if (this.mode !== 'drag' && this.mode !== 'air' && this.mode !== 'jump' && !this.pet.getTelemetry().eyesSuppressed) {
          if (Math.random() < 0.2) this.pet.triggerDoubleBlink();
          else this.pet.triggerBlink();
        }
        scheduleBlink();
      }, 2400 + Math.random() * 3400);
    };
    scheduleBlink();

    this._lastTs = performance.now();
    const tick = (now) => {
      const dt = Math.min((now - this._lastTs) / 1000, 0.05);
      this._lastTs = now;
      this._step(dt);
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
    return this;
  }

  _stepClimb(dt, m) {
    const c = this._climb;
    if (!c) return;
    const plat = this.perception.getPlatformByEl(c.platform.el) || c.platform;
    if (!this.perception.isClimbablePlatform(plat)) {
      this._enterAir(0, 12);
      return;
    }
    c.platform = plat;
    const rect = this.perception.getViewportRect(plat, true);
    if (!rect || rect.width < 28) {
      this._enterAir(0, 12);
      return;
    }

    const wallX = this._getWallFeetX(rect, c.side);
    const wallFacing = this._getWallFacing(c.side);

    if (c.phase === 'approach_ground') {
      // 与 _pickClimbSide 同一可达界：布局变化把墙面推出地面可达范围时
      // 立即放弃（行走钳制使目标不可达，继续走只会原地卡死）
      if (wallX < m.minGroundX - 6 || wallX > m.maxGroundX + 6 || this.perception.isHorizontalSegmentBlocked(this.feetX, wallX, m.groundY, 12, 16)) {
        this.mode = 'ground';
        this._climb = null;
        this.pet.setVelocity(0, 0).setSpeed(0).setPose('stand');
        this._notifyState();
        return;
      }
      const diff = wallX - this.feetX;
      if (Math.abs(diff) <= 6) {
        this.feetX = wallX;
        this._startLatchHopOrClimb(rect, m);
        return;
      }
      this.facing = diff >= 0 ? 1 : -1;
      this.pet.setFacing(this.facing).setPose('stand').setSpeed(76);
      const step = this.facing * 98 * dt;
      if (Math.abs(step) >= Math.abs(diff)) {
        this.feetX = wallX;
        this._startLatchHopOrClimb(rect, m);
      } else {
        this.feetX = clamp(this.feetX + step, m.minGroundX, m.maxGroundX);
        this.feetY = m.groundY;
        this._renderPosition();
      }
      return;
    }

    if (c.phase === 'latch_hop') {
      c.elapsed += dt;
      const u = clamp(c.elapsed / Math.max(0.16, c.duration), 0, 1);
      const endY = Math.min(m.groundY, rect.top + c.latchOffsetY);
      const topY = Math.min(c.startY, endY) - 24;
      const ctrlY = 2 * topY - 0.5 * (c.startY + endY);
      this.feetX = lerp(c.startX, wallX, u);
      this.feetY = (1 - u) * (1 - u) * c.startY + 2 * (1 - u) * u * ctrlY + u * u * endY;
      this._renderPosition();

      if (u >= 1) {
        c.phase = 'climb';
        c.dir = -1;
        c.lastDir = -1;
        c.offsetY = clamp(endY - rect.top, 8, Math.max(12, rect.height - 4));
        this.facing = wallFacing;
        this.feetX = wallX;
        this.feetY = endY;
        this.pet.setFacing(wallFacing).setPose('climb_edge').setSpeed(62).setVelocity(0, -95).setExpression('neutral');
        this._renderPosition();
        this._notifyState();
      }
      return;
    }

    if (c.phase === 'step_to_edge') {
      const destX = rect.left + clamp(c.targetOffsetX, 2, Math.max(2, rect.width - 2));
      const diff = destX - this.feetX;
      if (Math.abs(diff) <= 5) {
        this.feetX = destX;
        this.feetY = rect.top;
        c.phase = 'descend_latch';
        c.elapsed = 0;
        c.duration = 0.26;
        this.facing = wallFacing;
        this.pet.setFacing(wallFacing).setPose('climb_hold').setSpeed(0).setVelocity(0, 0).setExpression('neutral');
        this._renderPosition();
        this._notifyState();
        return;
      }
      this.facing = diff >= 0 ? 1 : -1;
      this.pet.setFacing(this.facing).setPose('stand').setSpeed(48);
      const step = this.facing * 62 * dt;
      this.feetX = Math.abs(step) >= Math.abs(diff) ? destX : this.feetX + step;
      this.feetY = rect.top;
      this._renderPosition();
      return;
    }

    if (c.phase === 'descend_latch') {
      c.elapsed += dt;
      const u = clamp(c.elapsed / Math.max(0.16, c.duration), 0, 1);
      const ease = 1 - Math.pow(1 - u, 2);
      const topX = rect.left + clamp(c.targetOffsetX, 2, Math.max(2, rect.width - 2));
      this.feetX = lerp(topX, wallX, ease);
      this.feetY = rect.top + lerp(0, c.latchOffsetY, ease);
      this._renderPosition();

      if (u >= 1) {
        if (this.feetY >= m.groundY) {
          this.feetX = wallX;
          this._landOnGround(80);
          return;
        }
        c.phase = 'climb';
        c.dir = 1;
        c.lastDir = 1;
        c.offsetY = c.latchOffsetY;
        this.facing = wallFacing;
        this.pet.setFacing(wallFacing).setPose('climb_edge').setSpeed(56).setVelocity(0, 95);
        this._renderPosition();
        this._notifyState();
      }
      return;
    }

    if (c.phase === 'climb') {
      if (c.dir === 0) {
        if (c.holdTimer > 0) {
          c.holdTimer -= dt;
          if (c.holdTimer <= 0) {
            this.resumeClimb(c.nextDir || c.lastDir);
          }
        }
        if (this._syncFromClimb()) this._renderPosition();
        return;
      }

      if (c.dir < 0) {
        c.offsetY -= 126 * dt;
        if (c.offsetY <= 4) {
          c.phase = 'crest';
          c.elapsed = 0;
          c.duration = 0.40;
          c.offsetY = 4;
          this.feetX = wallX;
          this.feetY = rect.top + 4;
          this.pet.setVelocity(0, 0).setSpeed(0).setFacing(wallFacing).setPose('climb_crest').setExpression('happy');
          this._renderPosition();
          this._notifyState();
          return;
        }
        if (this._syncFromClimb()) this._renderPosition();
        return;
      }

      c.offsetY += 120 * dt;
      const nextY = rect.top + c.offsetY;
      if (nextY >= m.groundY) {
        this.feetX = wallX;
        this._landOnGround(90);
        return;
      }
      if (c.offsetY >= Math.max(12, rect.height - 6)) {
        this.feetX = wallX;
        this.feetY = Math.min(m.groundY, rect.bottom);
        this._enterAir(0, 52, false, plat.id);
        return;
      }
      if (this._syncFromClimb()) this._renderPosition();
      return;
    }

    if (c.phase === 'crest') {
      c.elapsed += dt;
      const u = clamp(c.elapsed / Math.max(0.2, c.duration), 0, 1);
      const ease = 1 - Math.pow(1 - u, 2);
      const endX = rect.left + clamp(c.targetOffsetX, plat.standMinOffset, plat.standMaxOffset);
      this.feetX = lerp(wallX, endX, ease);
      this.feetY = lerp(rect.top + 4, rect.top, ease) - Math.sin(u * Math.PI) * 10;
      this._renderPosition();

      if (u >= 1) {
        this._landOnPlatform(plat, rect, endX, 80);
      }
    }
  }

  _step(dt) {
    const m = this._getMetrics();

    if (this._scrollReactActive && performance.now() >= this._scrollReactUntil) {
      this._scrollReactActive = false;
      const curState = typeof this.pet.getState === 'function' ? this.pet.getState() : null;
      const p = curState?.pose;
      if (
        this.mode !== 'drag' &&
        p !== 'cover_eyes' &&
        p !== 'sleep' &&
        p !== 'sleep_enter' &&
        performance.now() >= this._clickDizzyUntil
      ) {
        this.pet.setVelocity(0, 0).setExpression('neutral');
        if (p === 'startle' || p === 'land') {
          this.pet.setPose('stand');
        }
        this._notifyState();
      }
    }

    if (this.mode === 'jump' && this._jump) {
      const j = this._jump;
      j.elapsed += dt;
      const targetRect = this.perception.getViewportRect(j.targetPlatform, true);
      if (!targetRect) {
        this._enterAir(0, 10);
        return;
      }

      const endX = targetRect.left + clamp(j.targetOffsetX, j.targetPlatform.standMinOffset, j.targetPlatform.standMaxOffset);
      const endY = targetRect.top;

      if (j.elapsed < j.crouchDur) {
        this.pet.setVelocity(0, 0);
        this._renderPosition();
        return;
      }

      const airDur = Math.max(0.25, j.duration - j.crouchDur);
      const u = clamp((j.elapsed - j.crouchDur) / airDur, 0, 1);
      const topPointY = Math.min(j.startY, endY) - j.peakLift;
      const controlY = 2 * topPointY - 0.5 * (j.startY + endY);

      const vx = (endX - j.startX) / airDur;
      const dYdU = 2 * (1 - u) * (controlY - j.startY) + 2 * u * (endY - controlY);
      const vy = dYdU / airDur;
      this.pet.setVelocity(vx, vy);
      if (j.elapsed >= 0.72 && u < 0.94 && this.pet.getState?.().pose !== 'fall') {
        this.pet.setPose('fall');
      }

      this.feetX = lerp(j.startX, endX, u);
      this.feetY = (1 - u) * (1 - u) * j.startY + 2 * (1 - u) * u * controlY + u * u * endY;
      this._renderPosition();

      if (u >= 1) {
        this._landOnPlatform(j.targetPlatform, targetRect, endX, 240);
      }
      return;
    }

    if (this._clickHop) {
      const ch = this._clickHop;
      ch.elapsed += dt;
      const u = clamp(ch.elapsed / ch.duration, 0, 1);
      const lift = Math.sin(u * Math.PI) * ch.height;
      if (typeof ch.startPos === 'number' && typeof ch.targetPos === 'number') {
        const curPos = lerp(ch.startPos, ch.targetPos, u);
        if (ch.stepMode === 'platform' && this.mode === 'platform' && this.anchorPlatform) {
          this.platformOffsetX = curPos;
        } else {
          this.feetX = curPos;
        }
        const vx = (ch.targetPos - ch.startPos) / ch.duration;
        const vy = -Math.cos(u * Math.PI) * ch.height * (Math.PI / ch.duration);
        this.pet.setVelocity(vx * 0.45, vy * 0.35);
      }
      if (this.mode === 'platform' && this.anchorPlatform) {
        this._syncFromAnchorPlatform();
        this.feetY -= lift;
      } else {
        this.feetY = m.groundY - lift;
      }
      this._renderPosition();
      if (u >= 1) {
        this._clickHop = null;
        if (this.mode === 'platform' && this.anchorPlatform) {
          this._syncFromAnchorPlatform();
        } else {
          this.feetX = clamp(this.feetX, m.minGroundX, m.maxGroundX);
          this.feetY = m.groundY;
        }
        this._renderPosition();
        this.pet.setVelocity(0, 0).setSpeed(0).triggerLand(26);
        this._landLockUntil = performance.now() + 260;
        this._notifyState();
      }
      return;
    }

    if (this.mode === 'air') {
      const prevY = this.feetY;
      this._vy += 1550 * dt;
      let nextY = prevY + this._vy * dt;
      const nextX = clamp(this.feetX + this._vx * dt, m.minGroundX, m.maxGroundX);
      if (nextX <= m.minGroundX || nextX >= m.maxGroundX) {
        this._vx = 0;
      }
      this.feetX = nextX;
      this._vx *= Math.pow(0.28, dt);

      if (nextY < m.airMinY) {
        nextY = m.airMinY;
        if (this._vy < 0) this._vy = 0;
      }

      if (this._vy > 0 && !this._ignorePlatformsDuringFall) {
        const hit = this.perception.findLandingPlatform(this.feetX, prevY, nextY, 6, this._ignorePlatformId);
        if (hit) {
          this._ignorePlatformId = null;
          this._landOnPlatform(hit.platform, hit.rect, this.feetX, this._vy);
          return;
        }
      }

      if (nextY >= m.groundY) {
        this._ignorePlatformsDuringFall = false;
        this._ignorePlatformId = null;
        this._landOnGround(this._vy);
        return;
      }

      this.feetY = nextY;
      this.pet.setVelocity(this._vx * 0.45, Math.min(this._vy, 900));
      this._renderPosition();
      return;
    }

    if (this.mode === 'climb' && this._climb) {
      this._stepClimb(dt, m);
      return;
    }

    if (this.mode === 'drag') {
      this._clampDragBounds(m);
      this._renderPosition();
      return;
    }

    // 平台走近目标准备起跳
    if (this._approach) {
      const ap = this._approach;
      const dx = ap.takeoffX - this.feetX;
      if (Math.abs(dx) <= 10) {
        this._launchJump(ap.platform, ap.targetOffsetX);
        return;
      }
      this.facing = dx >= 0 ? 1 : -1;
      const speed = Math.abs(dx) > 160 ? 88 : 76;
      this.pet.setFacing(this.facing).setPose('stand').setSpeed(speed);
      const stepX = this.facing * (speed * 1.3) * dt;
      if (this.mode === 'platform' && this.anchorPlatform) {
        this.platformOffsetX += stepX;
        this._syncFromAnchorPlatform();
      } else {
        this.feetX = clamp(this.feetX + stepX, m.minGroundX, m.maxGroundX);
        this.feetY = m.groundY;
      }
      this._renderPosition();
      return;
    }

    if (this.mode === 'platform' && this.anchorPlatform) {
      const rect = this.perception.getViewportRect(this.anchorPlatform, true);
      if (!rect || rect.width < 28) {
        this._enterAir(0, 12);
        return;
      }

      if (this.walkingOffEdge) {
        const spd = this.pet.getState().speed || 46;
        this.platformOffsetX += this.walkOffDir * spd * 1.35 * dt;
        this.feetX = rect.left + this.platformOffsetX;
        this.feetY = rect.top;
        this._renderPosition();

        // 双脚完全走出平台左/右边缘后立即断开支撑进入自由落体（排除刚走出的同一平台防挂边）
        if (this.platformOffsetX < -8 || this.platformOffsetX > rect.width + 8) {
          const leftId = this.anchorPlatform ? this.anchorPlatform.id : null;
          this._enterAir(this.walkOffDir * 95, 22, false, leftId);
        }
        return;
      }

      if (this._walkTarget && this._walkTarget.type === 'platform') {
        const wt = this._walkTarget;
        const diff = wt.target - this.platformOffsetX;
        if (Math.abs(diff) <= 4) {
          this.platformOffsetX = wt.target;
          this._walkTarget = null;
          this.pet.setSpeed(0).setPose(this._walkPose());
        } else {
          this.facing = diff >= 0 ? 1 : -1;
          this.pet.setFacing(this.facing).setPose(this._walkPose()).setSpeed(wt.speed);
          const step = this.facing * wt.speed * 1.25 * dt;
          if (Math.abs(step) >= Math.abs(diff)) {
            this.platformOffsetX = wt.target;
            this._walkTarget = null;
            this.pet.setSpeed(0).setPose(this._walkPose());
          } else {
            this.platformOffsetX += step;
          }
        }
        this._syncFromAnchorPlatform();
        this._renderPosition();
        return;
      }

      if (!this._reducedMotion && this.autoPatrol) {
        this._modeTimer -= dt;
        if (this._modeTimer <= 0) {
          if (this._idleMode === 'walk') {
            this._idleMode = 'stand';
            this._modeTimer = 2.6 + Math.random() * 2.4;
            this.pet.setPose('stand').setSpeed(0);
          } else {
            const span = this.anchorPlatform.standMaxOffset - this.anchorPlatform.standMinOffset;
            if (span > 24) {
              this._idleMode = 'walk';
              this._modeTimer = 1.6 + Math.random() * 1.8;
              this.facing =
                this.platformOffsetX <= this.anchorPlatform.standMinOffset + 10
                  ? 1
                  : this.platformOffsetX >= this.anchorPlatform.standMaxOffset - 10
                    ? -1
                    : Math.random() < 0.5 ? -1 : 1;
              this.pet.setFacing(this.facing).setPose('stand').setSpeed(30);
            } else {
              this._modeTimer = 3.0;
            }
          }
        }

        if (this._idleMode === 'walk') {
          const spd = this.pet.getState().speed;
          this.platformOffsetX += this.facing * spd * 1.25 * dt;
          if (this.platformOffsetX >= this.anchorPlatform.standMaxOffset) {
            this.platformOffsetX = this.anchorPlatform.standMaxOffset;
            this.facing = -1;
            this.pet.setFacing(-1);
          } else if (this.platformOffsetX <= this.anchorPlatform.standMinOffset) {
            this.platformOffsetX = this.anchorPlatform.standMinOffset;
            this.facing = 1;
            this.pet.setFacing(1);
          }
        }
      }

      this._syncFromAnchorPlatform();
      this._renderPosition();
      return;
    }

    // 地面行走目标或常规地面巡逻
    this.feetY = m.groundY;
    if (this._walkTarget && this._walkTarget.type === 'ground') {
      const wt = this._walkTarget;
      const diff = wt.target - this.feetX;
      if (Math.abs(diff) <= 5) {
        this.feetX = wt.target;
        this._walkTarget = null;
        this.pet.setSpeed(0).setPose(this._walkPose());
      } else {
        this.facing = diff >= 0 ? 1 : -1;
        this.pet.setFacing(this.facing).setPose(this._walkPose()).setSpeed(wt.speed);
        const step = this.facing * wt.speed * 1.25 * dt;
        if (Math.abs(step) >= Math.abs(diff)) {
          this.feetX = wt.target;
          this._walkTarget = null;
          this.pet.setSpeed(0).setPose(this._walkPose());
        } else {
          this.feetX += step;
        }
      }
      this._renderPosition();
      return;
    }

    if (!this._reducedMotion && this.autoPatrol) {
      const rightZoneMin = Math.max(m.minGroundX, m.maxGroundX - Math.min(340, m.maxGroundX * 0.45));
      this._modeTimer -= dt;
      if (this._modeTimer <= 0) {
        if (this._idleMode === 'walk') {
          this._idleMode = 'stand';
          this._modeTimer = 3.2 + Math.random() * 2.8;
          this.pet.setPose('stand').setSpeed(0).setExpression('neutral');
        } else {
          this._idleMode = 'walk';
          this._modeTimer = 2.2 + Math.random() * 2.0;
          this.facing = this.feetX <= rightZoneMin + 24 ? 1 : this.feetX >= m.maxGroundX - 18 ? -1 : Math.random() < 0.5 ? -1 : 1;
          const speed = 34 + Math.round(Math.random() * 14);
          this.pet.setFacing(this.facing).setPose('stand').setSpeed(speed).setExpression('neutral');
        }
      }

      if (this._idleMode === 'walk') {
        const speed = this.pet.getState().speed;
        this.feetX += this.facing * speed * 1.25 * dt;
        if (this.feetX >= m.maxGroundX) {
          this.feetX = m.maxGroundX;
          this.facing = -1;
          this.pet.setFacing(-1);
        } else if (this.feetX <= rightZoneMin) {
          this.feetX = rightZoneMin;
          this.facing = 1;
          this.pet.setFacing(1);
        }
        this._renderPosition();
      }
    }
  }

  destroy() {
    if (this._modalYieldActive && this.slotEl) {
      const stage = this.slotEl.parentElement;
      if (stage) stage.style.zIndex = this._savedStageZ;
      this.slotEl.style.opacity = this._savedSlotOpacity;
      this.slotEl.style.pointerEvents = this._savedSlotPointer;
      this._modalYieldActive = false;
    }
    if (this._raf) cancelAnimationFrame(this._raf);
    if (this._blinkTimer) clearTimeout(this._blinkTimer);
    if (this._scrollWaitTimer) clearTimeout(this._scrollWaitTimer);
    if (this._clickWaveTimer) clearTimeout(this._clickWaveTimer);
    if (this._clickResetTimer) clearTimeout(this._clickResetTimer);
    if (this._edgeRecoverTimer) clearTimeout(this._edgeRecoverTimer);
    if (this._unsubPerception) this._unsubPerception();
    for (const off of this._bound) off();
    this._bound = [];
  }
}

// ===== packages/core/src/brain.js =====
/**
 * Pawge Behaviour Brain — 自主行为决策引擎
 * - 浏览范围与多样性：滑动防重复记忆（衰减最近访问平台与动作，消除 A-B-A-B 往复），
 *   以视口及近视口平台为主、偶尔短暂探索更远平台（含首屏下方）后主动回到视野，地面巡逻覆盖全宽度；
 * - 昼夜节律睡眠：结合本地时间安排作息——白天（06:00–23:00）保持清醒活力，仅极长闲置时偶发短暂小憩；
 *   深夜（23:00–06:00）进入主要睡眠周期；支持测试/调试时段覆盖钩子；
 * - 活气动作串联：按情境自然衔接动作（eat→groom、wake→yawn_stretch、平台read/peek/look_around、地面pounce/bounce等）；
 * - 隐私礼貌与可见避让：聚焦表单时确保位于用户可视边缘安全区；普通输入礼貌让开移开视线；
 *   敏感区域（密码/支付/验证码）背转过去捂住双眼（cover_eyes），失焦后快速自然恢复；
 * - 外置决策边界：内置 getDecisionContext / applyDecisionIntent 轻量纯离线接口（绝不旁路硬纪律）。
 */

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pickWeighted(entries) {
  if (!entries || !entries.length) return null;
  let total = 0;
  for (const e of entries) total += Math.max(0, e.weight || 0);
  if (total <= 0) return entries[0].item;
  let roll = Math.random() * total;
  for (const e of entries) {
    roll -= Math.max(0, e.weight || 0);
    if (roll <= 0) return e.item;
  }
  return entries[entries.length - 1].item;
}

const EDITABLE_SELECTOR = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

function isEditableElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (!el.matches(EDITABLE_SELECTOR)) return false;
  const t = (el.type || el.getAttribute('type') || '').toLowerCase();
  if (t === 'hidden' || t === 'button' || t === 'submit' || t === 'reset') return false;
  return !el.disabled;
}

function isMarkedZoneElement(el) {
  if (!el || el.nodeType !== 1 || typeof el.closest !== 'function') return false;
  const zoneEl = el.closest('[data-pawge-zone]');
  if (!zoneEl || zoneEl.closest('[data-pawge-ignore]')) return false;
  return true;
}

function isFormOrZoneTarget(el) {
  return isEditableElement(el) || isMarkedZoneElement(el);
}

const coreT = (key, params) => pawgeI18n.t('core', key, params);

const IDLE_DETAIL_KEYS = {
  stand: 'brain.idleStand',
  look_around: 'brain.idleLook',
  sit: 'brain.idleSit',
  groom: 'brain.idleGroom',
  eat: 'brain.idleEat',
  bounce: 'brain.idleBounce',
  pounce: 'brain.idlePounce',
  read: 'brain.idleRead',
  yawn_stretch: 'brain.idleStretch',
  wave: 'brain.idleWave',
};

const PLATFORM_ACT_KEYS = {
  sit: 'brain.actSit',
  read: 'brain.actRead',
  groom: 'brain.actGroom',
  peek: 'brain.actPeek',
  look_around: 'brain.actLook',
  wave: 'brain.actWave',
  bounce: 'brain.actBounce',
};

const RECENT_PLATFORM_WINDOW = 5;
const RECENT_KIND_WINDOW = 5;
const RECENT_ACTION_WINDOW = 6;
const DAYTIME_IDLE_FOR_NAP_SEC = 480; // 白天连续 8 分钟无任何用户交互才允许极低概率短暂小憩
const OFFSCREEN_WATCHDOG_SEC = 3.0;   // 离屏（含慢滚出视口）最大滞留时限，超时后自然回归视口
const OFFSCREEN_SCROLL_RETURN_SEC = 1.5; // 持续滚动中离屏超过此值提前回归，不等看门狗（长页连续滚动体感）
const SCROLL_FOLLOW_DELAY_SEC = 0.8;  // 停滚后多久开始随行回归
const TRANSIT_STILL_WATCHDOG_SEC = 4.0; // visiting_*/leaving_plat 移动无进展上限，超时放弃在途移动（状态必终止）

class BehaviourBrain {
  constructor({
    perception,
    walker,
    pet,
    onStateChange = null,
    autonomy = true,
    getLocalHour = null,
    decisionProvider = null,
  }) {
    this.perception = perception;
    this.walker = walker;
    this.pet = pet;
    this.onStateChange = onStateChange;
    this.getLocalHour = typeof getLocalHour === 'function' ? getLocalHour : null;
    this.decisionProvider = typeof decisionProvider === 'function' ? decisionProvider : null;
    this.localHourOverride = null;

    this.enabled = true;
    this.autonomy = Boolean(autonomy);
    this.state = 'ground_idle'; // 'paused' | 'ground_idle' | 'ground_walk' | 'visiting_jump' | 'visiting_climb' | 'platform_stay' | 'leaving_plat' | 'going_to_sleep' | 'sleeping' | 'yielding_form'
    this.stateDetail = coreT(this.autonomy ? 'brain.idleRest' : 'brain.standBy');

    // 隐形内在活力与作息节律 [0, 1]
    this._energy = 0.78;
    this._stateTimer = 2.8;
    this._elapsed = 0;

    // 滑动防重复与上下文记忆
    this._lastGroundPose = null;
    this._lastPlatformId = null;
    this._lastPlatformKind = null;
    this._lastActionKey = null;
    this._recentPlatformIds = [];
    this._recentPlatformKinds = [];
    this._recentActions = [];
    this._platformVisitCounts = new Map();
    this._kindVisitCounts = new Map();
    this._actionCounts = new Map();
    this._consecutiveGroundBeats = 0;
    this._returningToViewport = false;
    this._returnStartedAt = null;
    this._lastVisitAt = -6;
    this._lastExcursionAt = -30;
    this._lastDaytimeNapAt = -300;
    this._cooldownUntil = 1.2;
    this._climbPausedOnce = false;
    this._transitStillSince = null;
    this._transitLastX = null;
    this._transitLastY = null;
    this._platformPhase = 'pose';
    this._platformSubTimer = 0;
    this._sleepSubPhase = 'approach'; // 'approach' | 'yawn' | 'sleeping' | 'waking'
    this._sleepDuration = 19;
    this._sleepElapsed = 0;
    this._isAmbientDayNap = false;
    this._happyWakeTimer = 0;
    this._justWoke = false;

    // 越屏探索防丢失看门狗与滚动跟随状态
    this._excursionActive = false;
    this._offscreenSince = null;
    this._groundBandVisits = [0, 0, 0];
    this._lastScrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
    this._userScrolledAt = -999;
    this._lastPointerX = null;
    this._lastPointerY = null;

    // 用户活动与表单聚焦状态
    this._lastUserActivityAt = performance.now();
    this._userIdleTime = 0;
    this._focusedInput = null;
    this._focusedFormSensitive = false;
    this._focusedFormKind = null;
    this._focusGraceUntil = 0;

    this._log = [];
    this._modalCheckAccum = 0;
    this._motionMql = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    this._reducedMotion = Boolean(this._motionMql && this._motionMql.matches);
    if (this._reducedMotion) this.stateDetail = coreT('brain.calmIdle');
    this._raf = 0;
    this._lastTs = performance.now();
    this._bound = [];
  }

  /**
   * 调试/验证钩子：覆盖本地小时 (0-23)，传 null 恢复读取真实系统时间
   */
  setLocalHourOverride(hourOrNull) {
    if (hourOrNull === null || hourOrNull === undefined || Number.isNaN(Number(hourOrNull))) {
      this.localHourOverride = null;
    } else {
      const h = Number(hourOrNull) % 24;
      this.localHourOverride = h < 0 ? h + 24 : h;
    }
    return this;
  }

  _getCurrentHour() {
    if (typeof this.localHourOverride === 'number' && Number.isFinite(this.localHourOverride)) {
      return this.localHourOverride;
    }
    if (typeof window !== 'undefined' && typeof window.__PAWGE_LOCAL_HOUR__ === 'number' && Number.isFinite(window.__PAWGE_LOCAL_HOUR__)) {
      const h = window.__PAWGE_LOCAL_HOUR__ % 24;
      return h < 0 ? h + 24 : h;
    }
    if (this.getLocalHour) {
      const h = Number(this.getLocalHour()) % 24;
      return Number.isFinite(h) ? (h < 0 ? h + 24 : h) : new Date().getHours();
    }
    return new Date().getHours();
  }

  _getSleepProfile() {
    const hour = this._getCurrentHour();
    const isNight = hour >= 23 || hour < 6;
    if (isNight) {
      return {
        hour,
        isNight: true,
        canSleep: true,
        idleDrain: 0.022,
        activeDrain: 0.036,
        energyFloor: 0.05,
        sleepThreshold: 0.24,
        sleepDurMin: 24,
        sleepDurMax: 38,
        ambientNapOnly: false,
      };
    }

    // 白天时段 (06:00 - 23:00)：正常漫游保持清醒活力；仅极长时间无人交互才可能极小概率小憩
    const deepIdle = this._userIdleTime >= DAYTIME_IDLE_FOR_NAP_SEC && this._elapsed - this._lastDaytimeNapAt >= 240;
    return {
      hour,
      isNight: false,
      canSleep: deepIdle,
      idleDrain: deepIdle ? 0.008 : 0.003,
      activeDrain: deepIdle ? 0.011 : 0.004,
      energyFloor: deepIdle ? 0.16 : 0.54,
      sleepThreshold: deepIdle ? 0.20 : -1,
      sleepDurMin: 8,
      sleepDurMax: 12,
      ambientNapOnly: true,
    };
  }

  _record(action, detail) {
    this._log.push({
      sec: Number(this._elapsed.toFixed(1)),
      state: this.state,
      action,
      detail,
    });
    if (this._log.length > 80) this._log.shift();
  }

  _recordPlatformVisit(plat) {
    if (!plat || !plat.id) return;
    this._lastPlatformId = plat.id;
    this._lastPlatformKind = plat.kind || null;
    this._platformVisitCounts.set(plat.id, (this._platformVisitCounts.get(plat.id) || 0) + 1);
    if (plat.kind) {
      this._kindVisitCounts.set(plat.kind, (this._kindVisitCounts.get(plat.kind) || 0) + 1);
      this._recentPlatformKinds.push(plat.kind);
      while (this._recentPlatformKinds.length > RECENT_KIND_WINDOW) {
        this._recentPlatformKinds.shift();
      }
    }
    const filtered = this._recentPlatformIds.filter((id) => id !== plat.id);
    filtered.push(plat.id);
    while (filtered.length > RECENT_PLATFORM_WINDOW) filtered.shift();
    this._recentPlatformIds = filtered;
  }

  _recordAction(actionKey) {
    if (!actionKey) return;
    this._lastActionKey = actionKey;
    this._actionCounts.set(actionKey, (this._actionCounts.get(actionKey) || 0) + 1);
    this._recentActions.push(actionKey);
    while (this._recentActions.length > RECENT_ACTION_WINDOW) this._recentActions.shift();
  }

  getLog() {
    return this._log.slice();
  }

  getState() {
    return {
      state: this.state,
      detail: this.stateDetail,
      formFocused: this._isFormActive(),
      formSensitive: this._isFormActive() ? this._focusedFormSensitive : false,
      localHour: Number(this._getCurrentHour().toFixed(2)),
      visitedPlatforms: Array.from(this._platformVisitCounts.keys()),
      actionCounts: Object.fromEntries(this._actionCounts),
      elapsedSec: Number(this._elapsed.toFixed(1)),
    };
  }

  /**
   * 导出标准化外置大脑输入快照（供 docs/BRAIN_PLUGIN_SPEC.md 外部决策插件读取）
   */
  getDecisionContext() {
    const m = this.walker.getMetrics();
    const snap = this.walker.getSnapshot();
    const platforms = [];
    for (const p of this.perception.platforms) {
      const r = this.perception.getViewportRect(p, true);
      if (!r || r.width < 28) continue;
      platforms.push({
        id: p.id,
        kind: p.kind,
        kindLabel: p.kindLabel,
        docTop: p.docTop,
        rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
        inViewport: r.top >= 40 && r.top <= m.vh - 10,
        climbable: this.perception.isClimbablePlatform(p),
        recentVisits: this._platformVisitCounts.get(p.id) || 0,
      });
    }
    return {
      perception: {
        viewport: { vw: m.vw, vh: m.vh, scrollX: window.scrollX || 0, scrollY: window.scrollY || 0, minGroundX: m.minGroundX, maxGroundX: m.maxGroundX, groundY: m.groundY },
        platforms,
        restrictedZones: this.perception.restrictedZones.map((z) => ({ id: z.id, kind: z.kind, docLeft: z.docLeft, docTop: z.docTop, width: z.width, height: z.height })),
        inputExclusions: this.perception.inputExclusions.map((ex) => ({ docLeft: ex.docLeft, docTop: ex.docTop, width: ex.width, height: ex.height })),
      },
      pet: {
        mode: snap.mode,
        feetX: snap.feetX,
        feetY: snap.feetY,
        facing: this.walker.facing,
        pose: this.pet.inputs?.pose || 'stand',
        expression: this.pet.inputs?.expression || 'neutral',
        energy: Number(this._energy.toFixed(3)),
        recentPlatforms: this._recentPlatformIds.slice(),
        recentActions: this._recentActions.slice(),
      },
      userActivity: {
        idleSec: Number(this._userIdleTime.toFixed(1)),
        formActive: this._isFormActive(),
        formSensitive: this._isFormActive() ? this._focusedFormSensitive : false,
        sensitiveKind: this._isFormActive() ? this._focusedFormKind : null,
        localHour: this._getCurrentHour(),
      },
    };
  }

  /**
   * 尝试执行外置决策意图（外部接口入口；硬性学科边界仍由本脑在外层强约束，绝不突破禁区与表单避让）
   */
  applyDecisionIntent(intent) {
    if (!intent || typeof intent !== 'object') return false;
    if (this._isFormActive() || this.walker.isBusy() || !this.autonomy) return false;

    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();

    if (intent.type === 'walk_ground' && this.walker.mode === 'ground' && Number.isFinite(intent.targetX)) {
      const tx = clamp(intent.targetX, m.minGroundX, m.maxGroundX);
      if (this.perception.isPointBlocked(tx, m.groundY - 24, 16, 16)) return false;
      if (this.perception.isHorizontalSegmentBlocked(this.walker.feetX, tx, m.groundY, 14, 16)) return false;
      if (formBox && this._isXInsideBox(tx, formBox)) return false;
      const spd = clamp(Number(intent.speed) || 38, 20, 75);
      if (this.walker.walkToGroundX(tx, spd)) {
        if (intent.expression) this.pet.setExpression(intent.expression);
        this._recordAction('walk');
        this._setState('ground_walk', intent.reason || coreT('brain.stroll'), randRange(3.5, 6.5));
        return true;
      }
      return false;
    }

    if (intent.type === 'jump_platform' && intent.platformId) {
      const target = this.perception.platforms.find((p) => p.id === intent.platformId);
      if (!target) return false;
      const vr = this.perception.getViewportRect(target, true);
      if (!vr || !this.perception.isClimbablePlatform(target)) return false;
      const cx = vr.left + vr.width * 0.5;
      if (this.perception.isPointBlocked(cx, vr.top, 12, 8)) return false;
      if (formBox && (this._doesRectOverlapBox(vr, formBox) || this._isXInsideBox(cx, formBox))) return false;
      return this._beginVisitPlatform(target, vr, Boolean(intent.preferClimb));
    }

    if (intent.type === 'walk_platform' && this.walker.mode === 'platform' && this.walker.anchorPlatform && Number.isFinite(intent.offsetX)) {
      const plat = this.walker.anchorPlatform;
      const clampedOffset = clamp(intent.offsetX, plat.standMinOffset, plat.standMaxOffset);
      const spd = clamp(Number(intent.speed) || 28, 18, 48);
      if (this.walker.walkOnPlatformTo(clampedOffset, spd)) {
        if (intent.expression) this.pet.setExpression(intent.expression);
        this._recordAction('walk');
        this._platformPhase = 'stroll';
        this._platformSubTimer = randRange(2.0, 3.4);
        return true;
      }
      return false;
    }

    if (intent.type === 'leave_platform' && this.walker.mode === 'platform') {
      this._excursionActive = false;
      this.walker.returnToGround();
      this._setState('leaving_plat', intent.reason || coreT('brain.backToGround'), 0);
      return true;
    }

    if (intent.type === 'idle_action' && intent.pose) {
      const pose = intent.pose;
      if (!this.pet.poseRegistry?.has(pose) || pose === 'sleep' || pose === 'drag') return false;
      const dur = clamp(Number(intent.durationSec) || 3.4, 1.5, 7);
      if (this.walker.mode === 'ground') {
        this.pet.setSpeed(0).setPose(pose).setExpression(intent.expression || 'neutral');
        this._lastGroundPose = pose;
        this._recordAction(pose);
        this._setState('ground_idle', intent.reason || pose, dur);
        return true;
      }
      if (this.walker.mode === 'platform') {
        const platAllowed = ['sit', 'read', 'peek', 'look_around', 'groom', 'wave', 'bounce'];
        if (!platAllowed.includes(pose)) return false;
        this.pet.setSpeed(0).setPose(pose).setExpression(intent.expression || 'neutral');
        this._recordAction(pose);
        this._platformPhase = 'pose';
        this._platformSubTimer = dur;
        return true;
      }
      return false;
    }

    return false;
  }

  _emitChange() {
    if (typeof this.onStateChange === 'function') {
      try {
        this.onStateChange(this.getState());
      } catch (_) {}
    }
  }

  _setState(nextState, detail, timer = 0) {
    const changed = this.state !== nextState || this.stateDetail !== detail;
    this.state = nextState;
    this.stateDetail = detail;
    this._stateTimer = timer;
    if (changed) {
      this._record(nextState, detail);
      this._emitChange();
    }
  }

  _isFormActive() {
    if (isFormOrZoneTarget(document.activeElement)) {
      this._focusedInput = document.activeElement;
      return true;
    }
    if (this._focusedInput && this._focusedInput.isConnected && document.activeElement === this._focusedInput) {
      return true;
    }
    return performance.now() < this._focusGraceUntil;
  }

  _inspectActiveForm() {
    const el = this._focusedInput && this._focusedInput.isConnected ? this._focusedInput : null;
    const active = el || (isFormOrZoneTarget(document.activeElement) ? document.activeElement : null);
    if (!active) return null;

    const m = this.walker.getMetrics();
    const container = active.closest('form') || active.closest('[data-pawge-zone], .demo-card, fieldset, .field') || active;
    const rowEl = active.closest('[data-pawge-zone], .field, fieldset, .form-row, .form-group, .row, label') || active;
    const fr = container.getBoundingClientRect();
    const rr = rowEl.getBoundingClientRect();
    const ir = active.getBoundingClientRect();
    if (ir.width <= 0 && fr.width <= 0) return null;

    const r = fr.width > 0 ? fr : ir;
    const row = rr.width > 0 ? rr : ir;
    const cls = this.perception.classifyElement
      ? this.perception.classifyElement(active)
      : { kind: 'input', sensitive: false, zone: null };

    this._focusedFormSensitive = Boolean(cls.sensitive);
    this._focusedFormKind = cls.kind;

    const isLongOrWideForm =
      r.width >= m.vw * 0.72 ||
      r.height >= m.vh * 0.65 ||
      (r.left - 44 < 52 && m.vw - (r.right + 44) < 52);

    return {
      active,
      sensitive: Boolean(cls.sensitive),
      kind: cls.kind || 'input',
      formRect: r,
      inputRect: ir.width > 0 ? ir : r,
      isLongOrWideForm,
      box: {
        left: r.left - 44,
        top: r.top - 30,
        right: r.right + 44,
        bottom: r.bottom + 30,
      },
      rowBox: {
        left: row.left - 48,
        top: row.top - 26,
        right: row.right + 48,
        bottom: row.bottom + 26,
      },
      inputBox: {
        left: ir.left - 38,
        top: ir.top - 24,
        right: ir.right + 38,
        bottom: ir.bottom + 24,
      },
      midX: ir.width > 0 ? ir.left + ir.width * 0.5 : r.left + r.width * 0.5,
    };
  }

  _getFocusedFormBox() {
    const info = this._inspectActiveForm();
    return info ? info.box : null;
  }

  _isXInsideBox(x, box) {
    return Boolean(box && x >= box.left && x <= box.right);
  }

  _doesRectOverlapBox(r, box) {
    if (!r || !box) return false;
    return r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
  }

  _isPetInViewport(padY = 16, minFeetY = 56) {
    const m = this.walker.getMetrics();
    return (
      this.walker.feetX >= 10 &&
      this.walker.feetX <= m.vw - 10 &&
      this.walker.feetY >= minFeetY &&
      this.walker.feetY <= m.vh + padY
    );
  }

  _pickSafeGroundX(preferredMargin = 20, minDistFromCurrent = 120) {
    const m = this.walker.getMetrics();
    const minX = m.minGroundX + preferredMargin;
    const maxX = Math.max(minX + 10, m.maxGroundX - 18);
    const span = maxX - minX;
    const formBox = this._getFocusedFormBox();

    // 分成左 / 中 / 右三段均衡采样，优先大跨度散步，避免始终蜗居于屏幕一侧
    const bands = [
      [minX, minX + span * 0.34],
      [minX + span * 0.32, minX + span * 0.68],
      [minX + span * 0.66, maxX],
    ];
    // 偏好当前不在的那两个区段
    const curRatio = span > 0 ? (this.walker.feetX - minX) / span : 0.5;
    const curBand = curRatio < 0.34 ? 0 : curRatio < 0.67 ? 1 : 2;
    const bandEntries = [0, 1, 2]
      .filter((b) => b !== curBand)
      .map((b) => ({ item: b, weight: 1 / (1 + (this._groundBandVisits[b] || 0) * 1.4) }));

    for (let attempt = 0; attempt < 18; attempt++) {
      const bandIdx = attempt < 12 ? (pickWeighted(bandEntries) ?? 0) : Math.floor(Math.random() * 3);
      const [bMin, bMax] = bands[bandIdx];
      const candidate = randRange(bMin, bMax);
      if (attempt < 11 && Math.abs(candidate - this.walker.feetX) < minDistFromCurrent) continue;
      if (this.perception.isPointBlocked(candidate, m.groundY - 24, 16, 16)) continue;
      if (this.perception.isHorizontalSegmentBlocked(this.walker.feetX, candidate, m.groundY, 14, 16)) continue;
      if (formBox && m.groundY >= formBox.top && m.groundY - 110 <= formBox.bottom && this._isXInsideBox(candidate, formBox)) {
        continue;
      }
      this._groundBandVisits[bandIdx] = (this._groundBandVisits[bandIdx] || 0) + 1;
      return candidate;
    }

    if (formBox) {
      if (m.vw - formBox.right >= 60) return clamp(formBox.right + 42, minX, maxX);
      if (formBox.left >= 60) return clamp(formBox.left - 42, minX, maxX);
    }
    return clamp(this.walker.feetX < m.vw * 0.5 ? maxX - 24 : minX + 24, minX, maxX);
  }

  _collectCandidatePlatforms(includeExcursion = false) {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const inView = [];
    const excursion = [];

    for (const p of this.perception.platforms) {
      if (!this.perception.isClimbablePlatform(p)) continue;
      const r = this.perception.getViewportRect(p, true);
      if (!r || r.width < 56) continue;
      const cx = r.left + r.width * 0.5;
      if (cx < m.minGroundX || cx > m.maxGroundX) continue;
      if (this.perception.isPointBlocked(cx, r.top, 12, 8)) continue;
      if (formBox && (this._doesRectOverlapBox(r, formBox) || this._isXInsideBox(cx, formBox))) continue;

      if (r.top >= 72 && r.top <= m.vh - 42) {
        inView.push({ plat: p, rect: r, isExcursion: false });
      } else if (includeExcursion && ((r.top > m.vh - 42 && r.top <= m.vh + 680) || (r.top >= -340 && r.top < 72))) {
        excursion.push({ plat: p, rect: r, isExcursion: true });
      }
    }

    return { inView, excursion };
  }

  _pickVisitablePlatform(options = {}) {
    const { allowExcursion = false, forceInViewOnly = false } = options;
    const sleepProfile = this._getSleepProfile();

    // 若视口外（以下方为主）仍有尚未见过的台沿类型，适当提高外出探索机会以覆盖全页多样台沿
    const canExploreFar =
      !forceInViewOnly &&
      !sleepProfile.isNight &&
      !this._excursionActive &&
      this._platformVisitCounts.size >= 1 &&
      this._elapsed - this._lastExcursionAt >= 16 &&
      (allowExcursion || this._kindVisitCounts.size < 4 || Math.random() < 0.42);

    const { inView, excursion } = this._collectCandidatePlatforms(canExploreFar);

    let pool = inView.slice();
    if (canExploreFar && excursion.length) {
      const m = this.walker.getMetrics();
      const belowExcursion = excursion.filter((x) => x.rect && x.rect.top > m.vh - 42);
      const farPool = belowExcursion.length ? belowExcursion : excursion;
      const unvisitedKindFar = farPool.filter((x) => (this._kindVisitCounts.get(x.plat.kind) || 0) === 0);
      const unvisitedFar = farPool.filter((x) => (this._platformVisitCounts.get(x.plat.id) || 0) === 0);
      if (unvisitedKindFar.length) {
        pool = pool.concat(unvisitedKindFar);
      } else if (unvisitedFar.length) {
        pool = pool.concat(unvisitedFar);
      } else if (inView.length <= 4) {
        pool = pool.concat(farPool);
      }
    }

    if (!pool.length) return null;

    // 强防重复与 A-B-A-B 往复消除（同时作用于具体平台 ID 与平台类型 kind）
    const recentIds = this._recentPlatformIds;
    const recentLen = recentIds.length;
    const lastId = recentLen >= 1 ? recentIds[recentLen - 1] : null;
    const prevId = recentLen >= 2 ? recentIds[recentLen - 2] : null;

    const recentKinds = this._recentPlatformKinds;
    const kindLen = recentKinds.length;
    const lastKind = kindLen >= 1 ? recentKinds[kindLen - 1] : null;
    const prevKind = kindLen >= 2 ? recentKinds[kindLen - 2] : null;

    const nonRepeatPool = pool.length > 1 && lastId ? pool.filter((x) => x.plat.id !== lastId) : pool;
    const nonAbabIdPool = prevId ? nonRepeatPool.filter((x) => x.plat.id !== prevId) : nonRepeatPool;
    const idCandidates = nonAbabIdPool.length ? nonAbabIdPool : nonRepeatPool;

    // 当可选池中有可打破 kindA -> kindB -> kindA 或连续同类的平台时，先排除会形成类型两点往复的候选
    const kindAltCandidates = idCandidates.filter((x) => x.plat.kind !== lastKind && x.plat.kind !== prevKind);
    const kindDiffLastCandidates = idCandidates.filter((x) => x.plat.kind !== lastKind);
    const activePool =
      kindAltCandidates.length
        ? kindAltCandidates
        : kindDiffLastCandidates.length
          ? kindDiffLastCandidates
          : idCandidates;

    const totalVisits = Array.from(this._platformVisitCounts.values()).reduce((a, b) => a + b, 0);
    const hasLowShareAlt = activePool.some((x) => {
      const v = this._platformVisitCounts.get(x.plat.id) || 0;
      return totalVisits < 4 || v / totalVisits < 0.21;
    });
    const scored = [];

    for (const item of activePool) {
      const { plat, isExcursion } = item;
      const idx = recentIds.lastIndexOf(plat.id);

      let weight = 1.0;
      if (idx !== -1) {
        const distFromMostRecent = recentLen - 1 - idx;
        if (distFromMostRecent === 1) weight *= 0.02;
        else if (distFromMostRecent === 2) weight *= 0.14;
        else if (distFromMostRecent === 3) weight *= 0.36;
        else weight *= 0.65;
      }

      const visits = this._platformVisitCounts.get(plat.id) || 0;
      const share = totalVisits >= 4 ? visits / totalVisits : 0;
      weight /= 1 + visits * 2.2;
      if (visits === 0) weight *= 3.6;
      if (hasLowShareAlt && visits >= 2 && share >= 0.21) {
        weight *= 0.015;
      } else if (visits >= 2 && share >= 0.16) {
        weight *= 0.2;
      }

      // 类型维度强多样化：未去过的类型大幅加权，最近高频类型按访问数与近度衰减
      const kindVisits = this._kindVisitCounts.get(plat.kind) || 0;
      if (kindVisits === 0) {
        weight *= 6.5;
      } else {
        weight /= 1 + kindVisits * 1.4;
      }
      if (lastKind && plat.kind === lastKind) {
        weight *= 0.12;
      } else if (prevKind && plat.kind === prevKind) {
        weight *= 0.28;
      }

      // 轻量伴读好奇心：用户鼠标近期在某安全元素附近阅读停留时，微幅倾向探访该区域未访问平台
      if (
        this._lastPointerX !== null &&
        this._lastPointerY !== null &&
        this._userIdleTime >= 1.5 &&
        this._userIdleTime <= 28 &&
        !isExcursion &&
        item.rect
      ) {
        const pCx = item.rect.left + item.rect.width * 0.5;
        if (Math.abs(pCx - this._lastPointerX) <= 220 && Math.abs(item.rect.top - this._lastPointerY) <= 160 && (visits === 0 || idx === -1)) {
          weight *= 1.65;
        }
      }

      if (isExcursion && kindVisits === 0) weight *= 1.4;
      else if (isExcursion) weight *= 0.85;
      scored.push({ item, weight: Math.max(0.01, weight) });
    }

    if (!scored.length) {
      return activePool[0];
    }
    return pickWeighted(scored);
  }

  _isPlatformOverused(platId, platKind = null) {
    if (!platId) return false;
    const visits = this._platformVisitCounts.get(platId) || 0;
    const total = Array.from(this._platformVisitCounts.values()).reduce((a, b) => a + b, 0);
    const share = total >= 4 ? visits / total : 0;
    if (this._recentPlatformIds.slice(-4).includes(platId) || (visits >= 2 && share >= 0.2)) {
      return true;
    }
    if (platKind) {
      const kLen = this._recentPlatformKinds.length;
      const lastK = kLen >= 1 ? this._recentPlatformKinds[kLen - 1] : null;
      const prevK = kLen >= 2 ? this._recentPlatformKinds[kLen - 2] : null;
      if (platKind === lastK || platKind === prevK) return true;
    }
    return false;
  }

  _pickSafeClimbDownSide(plat, rect) {
    const m = this.walker.getMetrics();
    const gap = typeof this.walker._getWallGapPx === 'function' ? this.walker._getWallGapPx() : 16;
    const cleanSides = [];

    for (const side of ['left', 'right']) {
      if (!this.walker.canClimbDownFromPlatform(side)) continue;
      const wallX = side === 'left' ? rect.left - gap : rect.right + gap;
      const catchLanding = this.perception.findLandingPlatform(wallX, rect.bottom - 2, m.groundY - 4, 8, plat.id);
      const catchPlat = catchLanding?.platform || null;
      const catchId = catchPlat?.id || null;
      if (!catchId || !this._isPlatformOverused(catchId, catchPlat.kind)) {
        cleanSides.push(side);
      }
    }
    return cleanSides.length ? pickRandom(cleanSides) : null;
  }

  _pickSafeEdgeDir(plat, rect) {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const options = [];

    for (const dir of [-1, 1]) {
      const dropX = dir > 0 ? rect.right + 16 : rect.left - 16;
      if (dropX < m.minGroundX || dropX > m.maxGroundX) continue;
      if (this.perception.isPointBlocked(dropX, rect.top + 80, 14, 18)) continue;
      if (this.perception.isPointBlocked(dropX, m.groundY - 20, 14, 18)) continue;
      if (formBox && this._isXInsideBox(dropX, formBox)) continue;

      // 检查走下该侧边缘是否直接落在近期高频反复踩中的下方台面上（如 Hero 大图）
      const catchLanding = this.perception.findLandingPlatform(dropX, rect.top + 4, m.groundY - 4, 8, plat.id);
      const catchPlat = catchLanding?.platform || null;
      options.push({ dir, catchPlat, catchOverused: Boolean(catchPlat && this._isPlatformOverused(catchPlat.id, catchPlat.kind)) });
    }
    if (!options.length) return null;
    const clean = options.filter((o) => !o.catchOverused);
    if (clean.length) return pickRandom(clean);
    return pickRandom(options);
  }

  /**
   * 外部通知：用户手动触发拖拽/点击
   */
  notifyUserInteract(phase, type = 'drag', meta = null) {
    this._lastUserActivityAt = performance.now();
    this._userIdleTime = 0;
    if (phase === 'scroll_react') {
      if (this._isFormActive() || this.state === 'yielding_form' || this.state === 'yielding_modal' || this.state === 'sleeping') {
        return;
      }
      if (this.state === 'platform_stay' || this.state === 'ground_idle' || this.state === 'ground_walk') {
        this._cooldownUntil = Math.max(this._cooldownUntil, this._elapsed + 1.05);
        this._setState('paused', coreT('brain.afterInteract'), 1.05);
      }
      return;
    }
    if (phase === 'start') {
      this.walker.cancelWalk();
      if (this.state === 'sleeping') {
        this._sleepSubPhase = 'approach';
      }
      if (!this._isFormActive() && this.state !== 'yielding_form') {
        this._setState('paused', coreT('brain.beingHeld'), 0);
      }
      return;
    }
    if (this._isFormActive() || meta?.wasCoverEyes) {
      if (this.state !== 'yielding_form') {
        this._onFormFocused();
      } else {
        this._stepYieldingForm();
      }
      return;
    }
    if (meta?.wasSleeping) {
      this._sleepSubPhase = 'approach';
      this._energy = Math.max(this._energy, 0.56);
      this._happyWakeTimer = 2.0;
      this._justWoke = true;
    }
    const cool = type === 'click' ? 3.0 : 3.2;
    this._cooldownUntil = this._elapsed + cool;
    this._setState('paused', coreT(meta?.wasSleeping ? 'brain.wokenByTap' : 'brain.afterInteract'), cool);
  }

  /**
   * 外部通知：用户点击页脚指引按钮或点击绿色平台（手动命令绝对优先）
   */
  notifyManualCommand(label = coreT('brain.manualDefault'), holdSec = 4.6) {
    this._lastUserActivityAt = performance.now();
    this._userIdleTime = 0;
    this.walker.cancelWalk(true);
    this.walker.abortClimbApproach();
    this._excursionActive = false;
    this._offscreenSince = null;
    this._cooldownUntil = this._elapsed + holdSec;
    this._lastVisitAt = this._elapsed;
    this._setState('paused', coreT('brain.runningCmd', { label }), holdSec);
  }

  start() {
    this.walker.setAutoPatrol(false);

    const markUserActive = () => {
      this._lastUserActivityAt = performance.now();
      this._userIdleTime = 0;
      // 若白天仅因长时无人操作准备或正在小憩，用户一有交互即温和恢复清醒
      if (this.state === 'sleeping' && this._isAmbientDayNap && this._sleepSubPhase === 'sleeping') {
        this._sleepSubPhase = 'waking';
        this._stateTimer = 1.0;
        this.pet.wake();
      } else if (this.state === 'going_to_sleep' && !this._getSleepProfile().isNight) {
        this.walker.cancelWalk(true);
        this._sleepSubPhase = 'approach';
        this._isAmbientDayNap = false;
        this._enterGroundIdle(2.2);
      }
    };

    const onPointerMove = (e) => {
      this._lastPointerX = e.clientX;
      this._lastPointerY = e.clientY;
      markUserActive();
    };

    const onScroll = () => {
      const curSy = window.scrollY || 0;
      if (Math.abs(curSy - this._lastScrollY) >= 48) {
        this._lastScrollY = curSy;
        this._userScrolledAt = this._elapsed;
      }
      // 滚走页面时保持原有交互活跃更新，但不清零已累计的离线看门狗，避免慢速连续滚动拖延回归
      this._lastUserActivityAt = performance.now();
      this._userIdleTime = 0;
    };

    const onFocusIn = (e) => {
      markUserActive();
      if (!isFormOrZoneTarget(e.target)) return;
      this._focusedInput = e.target;
      this._focusGraceUntil = performance.now() + 260;
      this._onFormFocused();
    };

    const onFocusOut = (e) => {
      const next = e.relatedTarget;
      if (next && isFormOrZoneTarget(next)) {
        this._focusedInput = next;
        this._focusGraceUntil = performance.now() + 220;
      } else if (this._focusedInput) {
        this._focusedInput = null;
        this._focusGraceUntil = performance.now() + 180;
      }
    };

    const onMotionChange = (e) => {
      this._reducedMotion = Boolean(e.matches);
      if (this._reducedMotion) {
        this.walker.cancelWalk(true);
        this.walker.abortClimbApproach();
        this._excursionActive = false;
        this._offscreenSince = null;
        this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
        this._setState('ground_idle', coreT('brain.calmIdle'), 0);
      } else {
        this._enterGroundIdle(2.2);
      }
    };
    if (this._motionMql) {
      if (typeof this._motionMql.addEventListener === 'function') {
        this._motionMql.addEventListener('change', onMotionChange);
      } else if (typeof this._motionMql.addListener === 'function') {
        this._motionMql.addListener(onMotionChange);
      }
    }

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    window.addEventListener('pointerdown', markUserActive, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('wheel', markUserActive, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', markUserActive, { passive: true });

    this._bound = [
      () => document.removeEventListener('focusin', onFocusIn, true),
      () => document.removeEventListener('focusout', onFocusOut, true),
      () => window.removeEventListener('pointerdown', markUserActive),
      () => window.removeEventListener('pointermove', onPointerMove),
      () => window.removeEventListener('wheel', markUserActive),
      () => window.removeEventListener('scroll', onScroll),
      () => window.removeEventListener('keydown', markUserActive),
      () => {
        if (this._motionMql) {
          if (typeof this._motionMql.removeEventListener === 'function') this._motionMql.removeEventListener('change', onMotionChange);
          else if (typeof this._motionMql.removeListener === 'function') this._motionMql.removeListener(onMotionChange);
        }
      },
    ];

    this._lastTs = performance.now();
    this._record('init', coreT('brain.brainReady'));
    if (this.walker.mode === 'platform' && this.autonomy && !this._reducedMotion) {
      this._enterPlatformStay();
    }

    const tick = (now) => {
      const dt = Math.min((now - this._lastTs) / 1000, 0.05);
      this._lastTs = now;
      this.step(dt);
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
    return this;
  }

  _pickVisibleFormYieldX(info, m) {
    const box = info.isLongOrWideForm ? info.rowBox : info.box;
    const minX = m.minGroundX;
    const maxX = m.maxGroundX;
    const rightSpace = m.vw - box.right;
    const leftSpace = box.left;

    const candidates = [];
    if (rightSpace >= 52) {
      const rx = clamp(box.right + 44, minX, maxX);
      if (!this.perception.isPointBlocked(rx, m.groundY - 24, 16, 16)) candidates.push(rx);
    }
    if (leftSpace >= 52) {
      const lx = clamp(box.left - 44, minX, maxX);
      if (!this.perception.isPointBlocked(lx, m.groundY - 24, 16, 16)) candidates.push(lx);
    }

    if (candidates.length) {
      candidates.sort((a, b) => Math.abs(a - this.walker.feetX) - Math.abs(b - this.walker.feetX));
      return candidates[0];
    }

    // 若整行也几乎占满屏幕宽度，退到当前聚焦输入框之外、视口边缘清晰可见的一侧
    const ib = info.inputBox;
    const rEdge = clamp(ib.right + 44, minX, maxX);
    const lEdge = clamp(ib.left - 44, minX, maxX);
    const rOk = !this.perception.isPointBlocked(rEdge, m.groundY - 24, 14, 16);
    const lOk = !this.perception.isPointBlocked(lEdge, m.groundY - 24, 14, 16);
    if (rOk && lOk) return Math.abs(rEdge - this.walker.feetX) <= Math.abs(lEdge - this.walker.feetX) ? rEdge : lEdge;
    if (rOk) return rEdge;
    if (lOk) return lEdge;
    return this.walker.feetX <= info.midX ? minX + 12 : maxX - 12;
  }

  _isFormThreatAtGround(info, m) {
    if (this.perception.isPointBlocked(this.walker.feetX, m.groundY - 24, 16, 16)) return true;
    const avoidBox = info.isLongOrWideForm ? info.rowBox : info.box;
    const verticalClear = info.isLongOrWideForm && (m.groundY - 96 > info.inputRect.bottom);
    if (verticalClear) return false;
    return this._isXInsideBox(this.walker.feetX, avoidBox);
  }

  _applyPrivacyPose(info) {
    const awayFacing = this.walker.feetX < info.midX ? -1 : 1;
    const facingChanged = this.walker.facing !== awayFacing || this.pet.inputs.facing !== awayFacing;
    this.walker.facing = awayFacing;
    if (facingChanged) {
      this.pet.setFacing(awayFacing);
    }
    this.pet.setSpeed(0);

    const targetPose = info.sensitive ? 'cover_eyes' : 'sit';
    if (this.pet.inputs.pose !== targetPose) {
      this.pet.setPose(targetPose);
    }
    if (this.pet.inputs.expression !== 'neutral') {
      this.pet.setExpression('neutral');
    }
    if (!info.sensitive) {
      this.pet.setLook(awayFacing * 86, -18);
    }
    this._setState(
      'yielding_form',
      coreT(info.sensitive ? 'brain.yieldPrivacy' : 'brain.yieldInput'),
      1.2
    );
  }

  _onFormFocused() {
    if (this.walker.mode === 'drag') return;
    this.walker.cancelWalk(true);
    this.walker.abortClimbApproach();
    this._excursionActive = false;
    this._offscreenSince = null;

    const info = this._inspectActiveForm();
    if (!info) return;
    // 敏感聚焦全程捂眼：逃逸行走也保持 cover_eyes，不被 stand 抢占（任务 31）
    this.walker.setWalkPoseOverride(info.sensitive ? 'cover_eyes' : null);

    const m = this.walker.getMetrics();
    if (this.walker.mode === 'platform') {
      const plat = this.walker.anchorPlatform;
      const vr = plat ? this.perception.getViewportRect(plat, true) : null;
      const offscreen = !vr || vr.top < 44 || vr.top > m.vh - 10;
      const overlapsForm = vr && (this._doesRectOverlapBox(vr, info.box) || this._isXInsideBox(this.walker.feetX, info.box));

      // 若之前留在视口外或重叠表单区域，立刻回到用户可视地面侧边，绝不躲在屏外不露面
      if (offscreen || overlapsForm) {
        this.walker.returnToGround(true);
        this._setState('yielding_form', coreT(info.sensitive ? 'brain.yieldAsideCover' : 'brain.yieldAside'), 1.2);
        return;
      }

      // 留在安全可见平台上时，敏感区域同样立即背转捂眼；普通输入礼貌转头看别处
      this._applyPrivacyPose(info);
      return;
    }

    if (this.walker.mode === 'ground') {
      if (!this._reducedMotion && this._isFormThreatAtGround(info, m)) {
        const escapeX = this._pickVisibleFormYieldX(info, m);
        if (Math.abs(escapeX - this.walker.feetX) > 12) {
          this.walker.walkToGroundX(escapeX, 94);
          this._setState('yielding_form', coreT(info.sensitive ? 'brain.yieldAwayCover' : 'brain.yieldFormInput'), 1.2);
          return;
        }
      }
      this._applyPrivacyPose(info);
      return;
    }

    this._setState('yielding_form', coreT(info.sensitive ? 'brain.yieldPrepPrivacy' : 'brain.yieldFormInput'), 1.2);
  }

  _stepYieldingForm() {
    if (this.walker.mode === 'drag') return;
    if (this.walker._approach) this.walker.cancelWalk(true);
    if (
      this.walker.mode === 'air' ||
      this.walker.mode === 'jump' ||
      this.walker.mode === 'climb' ||
      Boolean(this.walker._clickHop)
    ) {
      return;
    }
    const info = this._inspectActiveForm();
    if (!info) return;
    this.walker.setWalkPoseOverride(info.sensitive ? 'cover_eyes' : null);

    const m = this.walker.getMetrics();
    if (this.walker.mode === 'platform') {
      const plat = this.walker.anchorPlatform;
      const vr = plat ? this.perception.getViewportRect(plat, true) : null;
      const offscreen = !vr || vr.top < 44 || vr.top > m.vh - 10;
      const overlaps = vr && (this._doesRectOverlapBox(vr, info.box) || this._isXInsideBox(this.walker.feetX, info.box));
      if (offscreen || overlaps) {
        this.walker.returnToGround(true);
        return;
      }
      if (!this.walker._walkTarget) {
        this._applyPrivacyPose(info);
      }
      return;
    }

    if (this.walker.mode === 'ground') {
      if (this.walker._walkTarget) return;
      if (!this._reducedMotion && this._isFormThreatAtGround(info, m)) {
        const escapeX = this._pickVisibleFormYieldX(info, m);
        if (Math.abs(escapeX - this.walker.feetX) > 14 && this.walker.walkToGroundX(escapeX, 94)) {
          return;
        }
      }
      this._applyPrivacyPose(info);
    }
  }

  _recoverFromFormYield() {
    this.walker.setWalkPoseOverride(null);
    this._focusedFormSensitive = false;
    this._focusedFormKind = null;
    this.walker.cancelWalk();
    if (!this.autonomy) {
      this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
      this._setState('ground_idle', coreT('brain.standBy'), 0);
    } else if (this.walker.mode === 'platform') {
      this._enterPlatformStay();
    } else {
      this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
      this._setState('ground_idle', coreT('brain.resumeNormal'), randRange(1.6, 2.8));
    }
  }

  _beginReturnToViewport(forceGround = false) {
    this._excursionActive = false;
    this._returningToViewport = true;
    this._returnStartedAt = this._elapsed;
    const currentlyOffscreen = !this._isPetInViewport();
    const visibleChoice = forceGround ? null : this._pickVisitablePlatform({ forceInViewOnly: true });
    if (visibleChoice && visibleChoice.rect) {
      const cx = visibleChoice.rect.left + visibleChoice.rect.width * 0.5;
      const directJumpSafe = !currentlyOffscreen || Math.abs(cx - this.walker.feetX) <= 340;
      if (
        directJumpSafe &&
        (this.walker.feetY > this.walker.getMetrics().groundY + 12 || Math.random() < 0.65) &&
        this.walker.goToPlatform(visibleChoice.plat, { allowScroll: false })
      ) {
        this._lastVisitAt = this._elapsed;
        const pLabel = this.perception.getKindLabel ? this.perception.getKindLabel(visibleChoice.plat.kind) : visibleChoice.plat.kindLabel;
        this._setState('visiting_jump', coreT('brain.returnToPlat', { label: pLabel }), 0);
        return true;
      }
    }
    this.walker.returnToGround(true);
    this._setState('leaving_plat', coreT('brain.returnViewportGround'), 0);
    return true;
  }

  step(dt) {
    if (!this.enabled || dt <= 0) return;
    this._elapsed += dt;
    this._userIdleTime = Math.max(0, (performance.now() - this._lastUserActivityAt) / 1000);

    // 定期同步页面模态遮罩层状态（兼容 CSS class / 无 mutation 的浮层切换）
    this._modalCheckAccum += dt;
    if (this._modalCheckAccum >= 0.35 && this.perception?.detectModalOverlay) {
      this._modalCheckAccum = 0;
      const ms = this.perception.detectModalOverlay();
      const prev = this.perception.modalState || { active: false, minZIndex: null };
      if (ms.active !== prev.active || ms.minZIndex !== prev.minZIndex) {
        this.perception.modalState = ms;
        if (typeof this.walker._syncModalOverlay === 'function') {
          this.walker._syncModalOverlay();
        }
      }
    }

    // 减少动态效果模式：安分停在原地/角落，不漫游不跳跃，仍响应聚焦密码框捂眼礼貌
    if (this._reducedMotion) {
      if (this._isFormActive()) {
        if (this.state !== 'yielding_form') this._onFormFocused();
        else this._stepYieldingForm();
      } else if (this.state === 'yielding_form') {
        this._recoverFromFormYield();
      }
      return;
    }

    // 模态弹窗/全屏遮罩激活时：停止漫游、安静退守遮罩之下，弹窗关闭后恢复
    if (this.perception?.modalState?.active) {
      if (this.state !== 'yielding_modal') {
        this.walker.cancelWalk(true);
        this.walker.abortClimbApproach();
        this._setState('yielding_modal', coreT('brain.yieldModal'), 0);
      }
      // 持续状态 pose 每步重应用：进入时 busy（落地缓冲等）不再导致 sit 永久缺失
      if (!this.walker.isBusy() && this.pet.inputs.pose !== 'sit') {
        this.pet.setSpeed(0).setPose('sit').setExpression('neutral');
      }
      return;
    } else if (this.state === 'yielding_modal') {
      if (!this.autonomy) {
        this.pet.setSpeed(0).setPose('stand').setExpression('neutral');
        this._setState('ground_idle', coreT('brain.standBy'), 0);
      } else if (this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else {
        this._enterGroundIdle(randRange(2.0, 3.4));
      }
      return;
    }

    // 昼夜节律动态更新内在精力
    const sleepProfile = this._getSleepProfile();
    if (this.state === 'sleeping') {
      this._energy = clamp(this._energy + (sleepProfile.isNight ? 0.032 : 0.065) * dt, 0, 1);
    } else if (this.state === 'platform_stay' || this.state === 'ground_idle' || this.state === 'yielding_form') {
      this._energy = clamp(this._energy - sleepProfile.idleDrain * dt, sleepProfile.energyFloor, 1);
    } else if (this.state !== 'paused') {
      this._energy = clamp(this._energy - sleepProfile.activeDrain * dt, sleepProfile.energyFloor, 1);
    }

    // 越屏看门狗 & 慢/快滚随行回归：无论快滚还是慢滚阅读，宠物离屏超过阈值即自然回视口，但在打字/拖拽/让位/暂停时不打断
    const scrollAge = this._elapsed - this._userScrolledAt;
    const canReturnNow =
      !this._isFormActive() &&
      this.walker.mode !== 'drag' &&
      this.state !== 'yielding_form' &&
      this.state !== 'yielding_modal' &&
      this.state !== 'paused' &&
      this.state !== 'going_to_sleep' &&
      this.state !== 'sleeping';
    const scrolledOutToFollow =
      this.walker.mode === 'platform' &&
      scrollAge >= SCROLL_FOLLOW_DELAY_SEC &&
      scrollAge <= 8.0 &&
      !this._isPetInViewport(16, 56);
    // 持续滚动中：scrollAge 被滚动事件不断刷新，停滚随行路径永远不触发，
    // 只能等看门狗——长页连续滚动时宠物被留在屏外数秒。离屏满 1.5s 且
    // 仍在滚动即提前回归（含越屏探索停留：用户已滚走，探索让位于跟随）。
    const scrollingNow = scrollAge <= 0.6;

    if (!this._isPetInViewport(16, 56) && this.walker.mode !== 'drag') {
      if (this._offscreenSince === null) this._offscreenSince = this._elapsed;
      const offscreenElapsed = this._elapsed - this._offscreenSince;
      const inActiveExcursionStay = this._excursionActive && this.state === 'platform_stay' && offscreenElapsed < OFFSCREEN_WATCHDOG_SEC;
      const scrollDrivenReturn =
        scrollingNow &&
        this.state !== 'visiting_jump' &&
        offscreenElapsed >= OFFSCREEN_SCROLL_RETURN_SEC;
      // 离屏硬期限（护栏 census）：软回归被 canReturnNow/_returningToViewport
      // 挡住的成员里，paused（快滚 startle 可被连续滚动反复刷新）、
      // leaving_plat（step_to_edge/walkOffEdge 以 ~62px/s 横穿宽平台可达
      // 十余秒，且位置在动、transit 无进展看门狗不触发——2026-12-12 soak
      // 深色页 depth-50 离屏 13s 即此）、visiting_jump 的 approach 横穿、
      // 已发起回归的 approach 横穿，时长都无上界。离屏满看门狗时限即
      // 强制回归，绕过上述软护栏；仅豁免用户正持有/交互（drag 已在外层
      // 排除、表单聚焦、模态让位）与睡眠（going_to_sleep/sleeping 本身
      // 有界，醒后软回归接管）。已在 jump/air 中回归的不重复触发（有界
      // ~1.1s）；approach 横穿超过 1.5s 仍离屏则放弃跳台、直接落回地面，
      // 避免反复重发起 approach 原地打转。
      const hardReturnExempt =
        this._isFormActive() ||
        this.state === 'yielding_form' ||
        this.state === 'yielding_modal' ||
        this.state === 'going_to_sleep' ||
        this.state === 'sleeping';
      const returnInFlight =
        this._returningToViewport &&
        (this.walker.mode === 'jump' || this.walker.mode === 'air');
      const returnApproachStale =
        this._returningToViewport &&
        !returnInFlight &&
        this._returnStartedAt !== null &&
        this._elapsed - this._returnStartedAt >= 1.5;
      if (
        offscreenElapsed >= OFFSCREEN_WATCHDOG_SEC &&
        !hardReturnExempt &&
        !returnInFlight &&
        (!this._returningToViewport || returnApproachStale)
      ) {
        this._beginReturnToViewport(returnApproachStale);
        return;
      }
      if (
        canReturnNow &&
        !this._returningToViewport &&
        (
          scrollDrivenReturn ||
          (
            !inActiveExcursionStay &&
            this.state !== 'leaving_plat' &&
            (
              (this.state !== 'visiting_jump' && scrolledOutToFollow) ||
              offscreenElapsed >= OFFSCREEN_WATCHDOG_SEC
            )
          )
        )
      ) {
        this._beginReturnToViewport();
        return;
      }
    } else if (scrolledOutToFollow && canReturnNow && !this._returningToViewport && !this.walker.isBusy()) {
      this._beginReturnToViewport();
      return;
    } else {
      this._offscreenSince = null;
      if (this.state !== 'visiting_jump' && this.state !== 'leaving_plat') {
        this._returningToViewport = false;
      }
    }

    // 0. transit 无进展看门狗：visiting_*/leaving_plat 依赖 walker 推进，
    // 目标不可达/布局变化等任何原因使位置长时间不动时，放弃在途移动回到
    // 可决策状态，保证这些状态必终止（曾因贴边平台墙面超出地面可达界，
    // approach_ground 原地卡死 visiting_climb 整轮 soak）。
    // 豁免：拖拽（用户持有）、表单聚焦（避让优先）、显式无限攀爬暂停
    // （pauseClimb(0)，dir=0 且无 holdTimer——调用方有意停住）。
    if (this.state === 'visiting_jump' || this.state === 'visiting_climb' || this.state === 'leaving_plat') {
      const c = this.walker._climb;
      const explicitClimbHold = this.walker.mode === 'climb' && c?.phase === 'climb' && c.dir === 0 && !(c.holdTimer > 0);
      if (this.walker.mode === 'drag' || explicitClimbHold || this._isFormActive()) {
        this._transitStillSince = null;
      } else if (
        this._transitLastX === null ||
        Math.abs(this.walker.feetX - this._transitLastX) >= 2 ||
        Math.abs(this.walker.feetY - this._transitLastY) >= 2
      ) {
        this._transitLastX = this.walker.feetX;
        this._transitLastY = this.walker.feetY;
        this._transitStillSince = this._elapsed;
      } else if (this._elapsed - this._transitStillSince >= TRANSIT_STILL_WATCHDOG_SEC) {
        this._transitStillSince = null;
        this._transitLastX = null;
        this._transitLastY = null;
        this._climbPausedOnce = false;
        this._excursionActive = false;
        const mode = this.walker.abortTransit();
        if (mode === 'platform') {
          this._enterPlatformStay();
        } else if (mode === 'ground') {
          this._enterGroundIdle(randRange(2.2, 3.8));
        } else {
          // 空中落回地面，借 leaving_plat 的着陆衔接进 ground_idle
          this._setState('leaving_plat', coreT('brain.backToGround'), 0);
        }
        return;
      }
    } else {
      this._transitStillSince = null;
      this._transitLastX = null;
      this._transitLastY = null;
    }

    // 1. 若用户拖拽、跳跃、攀爬或空中下落中，行为大脑保持让位；若正在表单/隐私区聚焦中且已着地，不被落地缓冲延迟避让
    const isTransitBusy =
      this.walker.mode === 'drag' ||
      this.walker.mode === 'air' ||
      this.walker.mode === 'jump' ||
      this.walker.mode === 'climb' ||
      Boolean(this.walker._approach) ||
      Boolean(this.walker._clickHop);
    if (isTransitBusy || (this.walker.isBusy() && !this._isFormActive())) {
      if ((this.state === 'visiting_jump' || this.state === 'visiting_climb') && this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else if (
        this.state === 'visiting_climb' &&
        this.walker.mode === 'climb' &&
        !this._climbPausedOnce &&
        this.walker._climb?.phase === 'climb' &&
        this.walker._climb.dir < 0 &&
        this.walker._climb.offsetY < (this.walker.perception.getViewportRect(this.walker._climb.platform, true)?.height ?? 0) * 0.62 &&
        Math.random() < 0.25
      ) {
        this._climbPausedOnce = true;
        this.walker.pauseClimb(0.85);
      }
      return;
    }

    // 2. 醒来后的开心过渡缓冲
    if (this._happyWakeTimer > 0) {
      this._happyWakeTimer -= dt;
      if (this._happyWakeTimer <= 0) {
        this.pet.setExpression('neutral');
      }
    }

    // 3. 若处于暂停 / 手动命令冷却期内，等待恢复
    if (this.state === 'paused') {
      if (this._elapsed >= this._cooldownUntil) {
        if (!this.autonomy) {
          this._setState('ground_idle', coreT('brain.standBy'), 0);
        } else if (this.walker.mode === 'platform') {
          this._enterPlatformStay();
        } else {
          this._enterGroundIdle(randRange(2.4, 4.0));
        }
      }
      return;
    }

    // 4. 用户正在表单内输入 -> 持续保持可见安全避让与隐私捂眼（硬性纪律：不随 autonomy 关闭）
    if (this._isFormActive()) {
      if (this.state !== 'yielding_form') {
        this._onFormFocused();
      } else {
        this._stepYieldingForm();
      }
      return;
    } else if (this.state === 'yielding_form') {
      this._recoverFromFormYield();
      return;
    }

    // 若站长显式关闭自主行为，仅保留上述表单避让与拖拽让位
    if (!this.autonomy) return;

    // 5. 若刚完成平台跳跃或攀爬到达，衔接进 platform_stay
    if (this.state === 'visiting_jump' || this.state === 'visiting_climb') {
      this._climbPausedOnce = false;
      if (this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else {
        this._excursionActive = false;
        this._enterGroundIdle(randRange(2.2, 3.8));
      }
      return;
    }

    // 6. 正在走下边缘结束并着陆地面/下层台
    if (this.state === 'leaving_plat') {
      this._excursionActive = false;
      if (this.walker.mode === 'platform') {
        this._enterPlatformStay();
      } else if (sleepProfile.canSleep && this._energy <= sleepProfile.sleepThreshold && this._isPetInViewport()) {
        this._beginGoingToSleep(sleepProfile);
      } else {
        this._enterGroundIdle(randRange(2.2, 3.8));
      }
      return;
    }

    // 7. 睡眠前奏（回地面 -> 找安心位置 -> 哈欠伸懒腰 -> 三段式入睡）
    if (this.state === 'going_to_sleep') {
      this._stepGoingToSleep(dt, sleepProfile);
      return;
    }

    // 8. 深度睡眠循环与定时苏醒
    if (this.state === 'sleeping') {
      this._stepSleeping(dt, sleepProfile);
      return;
    }

    // 9. 检查是否按当前昼夜作息进入休息
    if (sleepProfile.canSleep && this._energy <= sleepProfile.sleepThreshold && !this._excursionActive && this._isPetInViewport()) {
      if (!sleepProfile.ambientNapOnly || Math.random() < 0.08) {
        this._beginGoingToSleep(sleepProfile);
        return;
      }
    }

    // 10. 平台上停留序列
    if (this.state === 'platform_stay') {
      if (this.walker.mode !== 'platform') {
        this._excursionActive = false;
        this._enterGroundIdle(randRange(2.2, 3.6));
        return;
      }
      this._stepPlatformStay(dt);
      return;
    }

    // 11. 地面行走中
    if (this.state === 'ground_walk') {
      this._stateTimer -= dt;
      if (!this.walker._walkTarget || this._stateTimer <= 0) {
        this.walker.cancelWalk();
        this.pet.setSpeed(0).setPose('stand');
        this._chooseNextGroundAction();
      }
      return;
    }

    // 12. 地面待机结束 -> 自主决策下一段生活节拍
    this._stateTimer -= dt;
    if (this._stateTimer <= 0) {
      this._chooseNextGroundAction();
    }
  }

  _canPounceSafely(facing) {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const fwdX = this.walker.feetX + facing * 64;
    if (fwdX < m.minGroundX + 12 || fwdX > m.maxGroundX - 12) return false;
    if (this.perception.isPointBlocked(fwdX, m.groundY - 24, 18, 16)) return false;
    if (formBox && this._isXInsideBox(fwdX, formBox)) return false;
    return true;
  }

  _pickGroundActionPose() {
    const m = this.walker.getMetrics();
    const formBox = this._getFocusedFormBox();
    const sleepProfile = this._getSleepProfile();

    // 先考虑当前面向能否安全扑击
    let pounceFacing = this.walker.facing || 1;
    if (!this._canPounceSafely(pounceFacing)) {
      pounceFacing = -pounceFacing;
    }
    const pounceSafe =
      !formBox &&
      this._energy >= 0.45 &&
      !sleepProfile.isNight &&
      this._canPounceSafely(pounceFacing);

    const candidates = ['stand', 'look_around', 'sit', 'groom', 'eat', 'bounce', 'yawn_stretch', 'wave', 'read'];
    if (pounceSafe) candidates.push('pounce');

    const recent = this._recentActions;
    const recentLen = recent.length;
    const weighted = [];

    for (const pose of candidates) {
      if (pose === this._lastGroundPose) continue;
      let w = 1.0;

      const idx = recent.lastIndexOf(pose);
      if (idx !== -1) {
        const dist = recentLen - 1 - idx;
        if (dist === 0) w *= 0.08;
        else if (dist <= 2) w *= 0.28;
        else w *= 0.55;
      }

      const count = this._actionCounts.get(pose) || 0;
      if (count === 0) w *= 2.4;
      else w /= 1 + count * 0.35;

      // 上下文自然串联倾向
      if (this._justWoke && pose === 'yawn_stretch') w *= 5.0;
      if (this._lastActionKey === 'eat' && pose === 'groom') w *= 4.6;
      if (pose === 'yawn_stretch' && (sleepProfile.isNight || this._energy < 0.48)) w *= 2.4;
      if ((pose === 'bounce' || pose === 'pounce') && this._energy > 0.65 && !sleepProfile.isNight) w *= 1.45;
      if (pose === 'stand') w *= 0.45;

      weighted.push({ item: { pose, pounceFacing }, weight: w });
    }

    const picked = pickWeighted(weighted) || { pose: 'look_around', pounceFacing: 1 };
    this._justWoke = false;
    return picked;
  }

  _enterGroundIdle(duration = 3.2) {
    const { pose, pounceFacing } = this._pickGroundActionPose();
    this._lastGroundPose = pose;
    this._recordAction(pose);

    if (pose === 'pounce') {
      this.walker.facing = pounceFacing;
      this.pet.setFacing(pounceFacing);
    }

    const actualDur =
      pose === 'yawn_stretch'
        ? 2.15
        : pose === 'pounce'
          ? 2.65
          : pose === 'bounce'
            ? randRange(2.6, 3.4)
            : pose === 'groom' || pose === 'eat'
              ? randRange(3.2, 4.4)
              : pose === 'read'
                ? randRange(3.4, 4.8)
                : pose === 'wave'
                  ? 2.4
                  : clamp(duration, 2.2, 4.6);

    const exprMap = {
      wave: 'happy',
      yawn_stretch: 'sleepy',
      sit: 'content',
      groom: 'content',
      eat: 'happy',
      bounce: 'happy',
      pounce: 'happy',
      read: 'thinking',
      look_around: 'neutral',
      stand: 'neutral',
    };
    const expr = exprMap[pose] || 'neutral';
    this.pet.setSpeed(0).setPose(pose).setExpression(expr);
    this._setState('ground_idle', coreT(IDLE_DETAIL_KEYS[pose] || 'brain.idleRest'), actualDur);
  }

  _beginVisitPlatform(plat, vr, preferClimb = null) {
    if (!plat || !vr) return false;
    const m = this.walker.getMetrics();
    const isOffscreen = vr.top < 72 || vr.top > m.vh - 42;
    const rise = m.groundY - vr.top;
    const climbOk = !isOffscreen && this.walker.canClimbToPlatform(plat);
    const pLabel = this.perception.getKindLabel ? this.perception.getKindLabel(plat.kind) : plat.kindLabel;

    const useClimb = preferClimb !== null ? preferClimb && climbOk : climbOk && (rise > 200 || Math.random() < 0.38);
    if (useClimb) {
      this._climbPausedOnce = false;
      if (this.walker.climbToPlatform(plat, { allowScroll: false })) {
        this._lastVisitAt = this._elapsed;
        this._recordAction('climb_platform');
        this._setState('visiting_climb', coreT('brain.climbPlat', { label: pLabel }), 0);
        return true;
      }
    }

    if (this.walker.goToPlatform(plat, { allowScroll: false, allowOffscreen: isOffscreen })) {
      this._lastVisitAt = this._elapsed;
      if (isOffscreen) {
        this._excursionActive = true;
        this._lastExcursionAt = this._elapsed;
      }
      this._recordAction('jump_platform');
      this._setState('visiting_jump', coreT(isOffscreen ? 'brain.explorePlat' : 'brain.hopPlat', { label: pLabel }), 0);
      return true;
    }
    return false;
  }

  _chooseNextGroundAction() {
    const sleepProfile = this._getSleepProfile();
    if (sleepProfile.canSleep && this._energy <= sleepProfile.sleepThreshold && !this._excursionActive && this._isPetInViewport()) {
      if (!sleepProfile.ambientNapOnly || Math.random() < 0.08) {
        this._beginGoingToSleep(sleepProfile);
        return;
      }
    }

    // 若有外部可选决策插件提供合理意图，优先走纪律审查执行
    if (this.decisionProvider) {
      try {
        const intent = this.decisionProvider(this.getDecisionContext());
        if (this.applyDecisionIntent(intent)) return;
      } catch (_) {}
    }

    const visitCool = this._platformVisitCounts.size < 3 ? 4.0 : 5.5;
    const canVisit = this._elapsed - this._lastVisitAt >= visitCool;
    const pickedVisit = canVisit ? this._pickVisitablePlatform() : null;

    // 地面日常与平台遍历均衡衔接：连续地面节拍 >=2 后优先上台沿，避免长期滞留地面
    const visitChance = this._consecutiveGroundBeats >= 2 ? 0.9 : 0.72;
    if (pickedVisit && Math.random() < visitChance) {
      if (this._beginVisitPlatform(pickedVisit.plat, pickedVisit.rect)) {
        this._consecutiveGroundBeats = 0;
        return;
      }
    }

    // 与“地面散步”和“地面多动作停留”交替进行，防止连续原地发呆或只反复走步
    const walkRecentCount = this._recentActions.slice(-2).filter((a) => a === 'walk').length;
    if (this.state !== 'ground_walk' && walkRecentCount === 0 && Math.random() < 0.72) {
      const targetX = this._pickSafeGroundX(20, 120);
      const spd = Math.round(randRange(32, 48));
      if (this.walker.walkToGroundX(targetX, spd)) {
        this._consecutiveGroundBeats += 1;
        this._recordAction('walk');
        this.pet.setExpression('neutral');
        this._setState('ground_walk', coreT('brain.patrolGround'), randRange(2.8, 4.8));
        return;
      }
    }

    this._consecutiveGroundBeats += 1;
    this._enterGroundIdle(randRange(2.0, 3.2));
  }

  _pickPlatformStayPose(plat) {
    const recent = this._recentActions;
    const recentLen = recent.length;
    const candidates = ['sit', 'groom', 'peek', 'look_around', 'read', 'wave', 'bounce'];
    const weighted = [];

    for (const pose of candidates) {
      let w = 1.0;
      const idx = recent.lastIndexOf(pose);
      if (idx !== -1) {
        const dist = recentLen - 1 - idx;
        if (dist === 0) w *= 0.1;
        else if (dist <= 2) w *= 0.35;
      }
      if ((this._actionCounts.get(pose) || 0) === 0) w *= 2.2;

      if ((plat.kind === 'code' || plat.kind === 'quote' || plat.kind === 'heading' || plat.kind === 'card') && pose === 'read') {
        w *= 3.2;
      }
      if (this._lastActionKey === 'eat' && pose === 'groom') w *= 3.2;
      if (pose === 'bounce' && this._energy < 0.45) w *= 0.25;
      if (pose === 'peek' && plat.width < 110) w *= 0.45;
      weighted.push({ item: pose, weight: w });
    }
    return pickWeighted(weighted) || 'look_around';
  }

  _enterPlatformStay() {
    this._returningToViewport = false;
    this._consecutiveGroundBeats = 0;
    const plat = this.walker.anchorPlatform;
    if (!plat) {
      this._excursionActive = false;
      this._enterGroundIdle(2.8);
      return;
    }

    const m = this.walker.getMetrics();
    const vr = this.perception.getViewportRect(plat, true);
    const isOffscreen = !vr || vr.top < 56 || vr.top > m.vh - 42;
    if (isOffscreen) {
      this._excursionActive = true;
    }
    this._recordPlatformVisit(plat);

    // 若当前位于视口外（如首屏下方），仅作短暂 2.6~3.6s 好奇张望/阅读后立刻主动返回视口
    const stayTotal = isOffscreen ? randRange(2.6, 3.6) : randRange(4.8, 7.6);
    this._platformPhase = 'pose';
    this._platformSubTimer = isOffscreen ? stayTotal + 1 : Math.min(stayTotal * 0.52, randRange(3.2, 4.8));

    const pose = isOffscreen
      ? pickRandom(['peek', 'read', 'look_around'])
      : this._pickPlatformStayPose(plat);
    this._recordAction(pose);

    const exprMap = {
      read: 'thinking',
      sit: 'content',
      groom: 'content',
      peek: 'thinking',
      look_around: 'neutral',
      wave: 'happy',
      bounce: 'happy',
    };

    if (pose === 'peek' && vr) {
      const mid = plat.standMinOffset + (plat.standMaxOffset - plat.standMinOffset) * 0.5;
      const edgeFacing = this.walker.platformOffsetX >= mid ? 1 : -1;
      this.walker.facing = edgeFacing;
      this.pet.setFacing(edgeFacing);
    }

    this.pet.setSpeed(0).setPose(pose).setExpression(exprMap[pose] || 'neutral');
    const pLabel = this.perception.getKindLabel ? this.perception.getKindLabel(plat.kind) : plat.kindLabel;
    const act = coreT(PLATFORM_ACT_KEYS[pose] || 'brain.actDefault');
    this._setState('platform_stay', coreT('brain.stayFormat', { label: pLabel, act }), stayTotal);
  }

  _stepPlatformStay(dt) {
    this._stateTimer -= dt;
    this._platformSubTimer -= dt;

    if (this._stateTimer <= 0) {
      const plat = this.walker.anchorPlatform;
      const rect = plat ? this.perception.getViewportRect(plat, true) : null;
      const m = this.walker.getMetrics();
      const wasOffscreen = this._excursionActive || !rect || rect.top < 72 || rect.top > m.vh - 42;

      if (wasOffscreen) {
        this._beginReturnToViewport();
        return;
      }

      if (this.decisionProvider) {
        try {
          const intent = this.decisionProvider(this.getDecisionContext());
          if (intent && (intent.type === 'jump_platform' || intent.type === 'leave_platform') && this.applyDecisionIntent(intent)) {
            return;
          }
        } catch (_) {}
      }

      const rise = rect ? m.groundY - rect.top : 0;
      const safeClimbSide = plat && rect ? this._pickSafeClimbDownSide(plat, rect) : null;
      const safeEdge = plat && rect ? this._pickSafeEdgeDir(plat, rect) : null;

      if (safeClimbSide && (rise > 200 || Math.random() < 0.45)) {
        if (this.walker.climbDownFromPlatform(safeClimbSide)) {
          this._setState('leaving_plat', coreT('brain.climbDown'), 0);
          return;
        }
      }

      // 优先检查走下/爬下会否被正下方已经常去过的枢纽台面（如 Hero 大图）接住
      const directHopBias = (!safeEdge || safeEdge.catchOverused) ? 0.68 : 0.34;

      if (Math.random() < directHopBias) {
        const nextChoice = this._pickVisitablePlatform();
        if (nextChoice && nextChoice.plat.id !== plat?.id && this._beginVisitPlatform(nextChoice.plat, nextChoice.rect, false)) {
          return;
        }
      }

      if (safeEdge && !safeEdge.catchOverused && Math.random() < 0.68) {
        this.walker.walkOffEdge(safeEdge.dir);
        this._setState('leaving_plat', coreT('brain.stepOffLedge'), 0);
      } else {
        this.walker.returnToGround(false);
        this._setState('leaving_plat', coreT('brain.dropGround'), 0);
      }
      return;
    }

    if (this._platformSubTimer <= 0 && !this.walker._walkTarget) {
      if (this.decisionProvider) {
        try {
          const intent = this.decisionProvider(this.getDecisionContext());
          if (intent && (intent.type === 'walk_platform' || intent.type === 'idle_action') && this.applyDecisionIntent(intent)) {
            return;
          }
        } catch (_) {}
      }
      const plat = this.walker.anchorPlatform;
      const span = plat ? plat.standMaxOffset - plat.standMinOffset : 0;
      if (this._platformPhase === 'pose' && span > 46) {
        this._platformPhase = 'stroll';
        this._platformSubTimer = randRange(2.0, 3.4);
        const dest = Math.random() < 0.45
          ? (this.walker.platformOffsetX < plat.standMinOffset + span * 0.5 ? plat.standMaxOffset - 4 : plat.standMinOffset + 4)
          : randRange(plat.standMinOffset + 6, plat.standMaxOffset - 6);
        this.walker.walkOnPlatformTo(dest, 28);
        this.pet.setExpression('neutral');
      } else {
        this._platformPhase = 'pose';
        this._platformSubTimer = Math.max(2.2, this._stateTimer);
        const nextPose = plat ? this._pickPlatformStayPose(plat) : pickRandom(['sit', 'groom', 'peek', 'look_around']);
        this._recordAction(nextPose);
        const exprMap = { sit: 'happy', groom: 'content', peek: 'thinking', look_around: 'neutral', read: 'thinking', wave: 'happy', bounce: 'happy' };
        this.pet.setSpeed(0).setPose(nextPose).setExpression(exprMap[nextPose] || 'neutral');
      }
    }
  }

  _beginGoingToSleep(sleepProfile = this._getSleepProfile()) {
    if (this.walker.mode === 'platform') {
      this.walker.returnToGround();
    }
    this._isAmbientDayNap = !sleepProfile.isNight;
    this._sleepSubPhase = 'approach';
    this._setState('going_to_sleep', coreT(sleepProfile.isNight ? 'brain.sleepApproachNight' : 'brain.sleepApproachNap'), 7.5);
  }

  _stepGoingToSleep(dt, sleepProfile) {
    if (this.walker.mode !== 'ground') return;

    if (this._sleepSubPhase === 'approach') {
      this._stateTimer -= dt;
      if (!this.walker._walkTarget || this._stateTimer <= 0) {
        this.walker.cancelWalk();
        const restX = this._pickSafeGroundX(48, 30);
        if (this._stateTimer > 1.5 && Math.abs(restX - this.walker.feetX) > 28) {
          this.walker.walkToGroundX(restX, 34);
          return;
        }
        this._sleepSubPhase = 'yawn';
        this._stateTimer = 2.02;
        this._recordAction('yawn_stretch');
        this.pet.setSpeed(0).setPose('yawn_stretch').setExpression('sleepy');
        return;
      }
    }

    if (this._sleepSubPhase === 'yawn') {
      this._stateTimer -= dt;
      if (this._stateTimer <= 0) {
        this._sleepSubPhase = 'sleeping';
        this._sleepElapsed = 0;
        this._sleepDuration = randRange(sleepProfile.sleepDurMin, sleepProfile.sleepDurMax);
        if (!sleepProfile.isNight) {
          this._lastDaytimeNapAt = this._elapsed;
        }
        this._recordAction('sleep');
        this.pet.setSpeed(0).setExpression('sleepy').sleep();
        this._setState('sleeping', coreT(sleepProfile.isNight ? 'brain.sleepNight' : 'brain.sleepNap'), this._sleepDuration);
      }
    }
  }

  _stepSleeping(dt, sleepProfile) {
    if (this._sleepSubPhase === 'waking') {
      this._stateTimer -= dt;
      if (this._stateTimer <= 0) {
        this._sleepSubPhase = 'approach';
        this._isAmbientDayNap = false;
        this._justWoke = true;
        this._happyWakeTimer = 2.0;
        this.pet.setExpression('happy');
        this._enterGroundIdle(2.2);
      }
      return;
    }

    // 若调试/跨时间点切回白天且原本不是长睡模式或能量已充沛，自然醒来
    if (!sleepProfile.isNight && !this._isAmbientDayNap && this._sleepElapsed >= 3.0) {
      this._sleepSubPhase = 'waking';
      this._stateTimer = 1.2;
      this.pet.wake();
      return;
    }

    this._sleepElapsed += dt;
    if (this._sleepElapsed >= this._sleepDuration || (this._sleepElapsed >= (sleepProfile.isNight ? 20 : 8) && this._energy >= 0.94)) {
      this._sleepSubPhase = 'waking';
      this._stateTimer = 1.2;
      this.pet.wake();
    }
  }

  destroy() {
    if (this._raf) cancelAnimationFrame(this._raf);
    for (const off of this._bound) off();
    this._bound = [];
  }
}

// ===== packages/core/src/overlay.js =====
/**
 * Pawge Perception Overlay — 轻量级「感知可视化」固定浮层
 * - 绿色实顶边 + 虚线框标出全部可站立平台（标签点击可直接触发宠物走跳上去）
 * - 珊瑚红虚线框标出密码、支付、验证码敏感禁区（完全 pointer-events: none，不遮挡表单输入）
 * - 滚动同步完全走 GPU transform: translate3d，零强制重排
 */

const STYLE_ID = 'pawge-perception-overlay-styles';
let _activeOverlays = 0;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.pawge-perception-overlay {
  position: fixed;
  inset: 0;
  z-index: 15;
  pointer-events: none;
  overflow: hidden;
  display: none;
}
.pawge-perception-overlay.is-visible {
  display: block;
}
.pawge-vis-platform,
.pawge-vis-zone {
  position: fixed;
  top: 0;
  left: 0;
  box-sizing: border-box;
  will-change: transform;
}
.pawge-vis-platform {
  border: 1.5px dashed rgba(64, 196, 146, 0.78);
  border-top: 3px solid #3EC896;
  background: rgba(62, 200, 150, 0.06);
  border-radius: 6px;
  pointer-events: auto;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}
.pawge-vis-platform:hover {
  background: rgba(62, 200, 150, 0.14);
  border-color: #5FE2B3;
}
.pawge-vis-platform.is-active {
  border-color: #F4C768;
  border-top-color: #F4C768;
  background: rgba(244, 199, 104, 0.1);
}
.pawge-vis-tag {
  position: absolute;
  top: -19px;
  left: -1px;
  padding: 1px 6px;
  border-radius: 5px 5px 5px 0;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.45;
  white-space: nowrap;
  background: #132A22;
  color: #7CE8BE;
  border: 1px solid rgba(62, 200, 150, 0.5);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22);
  pointer-events: none;
}
.pawge-vis-platform.is-active .pawge-vis-tag {
  background: #332710;
  color: #F9D98A;
  border-color: #F4C768;
}
.pawge-vis-zone {
  border: 2px dashed rgba(226, 75, 56, 0.9);
  background: repeating-linear-gradient(
    -45deg,
    rgba(226, 75, 56, 0.09),
    rgba(226, 75, 56, 0.09) 6px,
    rgba(226, 75, 56, 0.03) 6px,
    rgba(226, 75, 56, 0.03) 12px
  );
  border-radius: 10px;
  pointer-events: none;
}
.pawge-vis-zone-tag {
  position: absolute;
  top: -18px;
  right: 0;
  padding: 1px 6px;
  border-radius: 5px 5px 0 5px;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.45;
  white-space: nowrap;
  background: #381512;
  color: #FFB4A9;
  border: 1px solid rgba(226, 75, 56, 0.65);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22);
  pointer-events: none;
}
`;
  document.head.appendChild(style);
}

class PerceptionOverlay {
  constructor({ perception, hostEl = document.body, onPlatformClick = null }) {
    this.perception = perception;
    this.hostEl = hostEl;
    this.onPlatformClick = onPlatformClick;

    this.visible = false;
    this.activePlatformId = null;
    this._platformItems = [];
    this._zoneItems = [];
    this._syncRaf = 0;

    ensureStyles();
    _activeOverlays += 1;
    this.root = document.createElement('div');
    this.root.className = 'pawge-perception-overlay';
    this.root.setAttribute('data-pawge-ignore', 'true');
    this.root.setAttribute('aria-hidden', 'true');
    this.hostEl.appendChild(this.root);

    this._unsub = this.perception.onUpdate(() => {
      if (this.visible) {
        this.rebuild();
        this.syncTransforms();
      }
    });

    this._onScroll = () => {
      if (!this.visible) return;
      this.syncTransforms();
    };
    window.addEventListener('scroll', this._onScroll, { passive: true });
  }

  setVisible(flag) {
    const next = Boolean(flag);
    if (this.visible === next) return this.visible;
    this.visible = next;
    this.root.classList.toggle('is-visible', next);
    if (next) {
      this.perception.scan();
      this.rebuild();
      this.syncTransforms();
    }
    return this.visible;
  }

  toggle() {
    return this.setVisible(!this.visible);
  }

  setActivePlatformId(id) {
    if (this.activePlatformId === id) return;
    this.activePlatformId = id;
    for (const item of this._platformItems) {
      item.node.classList.toggle('is-active', item.data.id === id);
    }
  }

  rebuild() {
    this.root.innerHTML = '';
    this._platformItems = [];
    this._zoneItems = [];

    for (const plat of this.perception.platforms) {
      const platLabel = this.perception.getKindLabel ? this.perception.getKindLabel(plat.kind) : plat.kindLabel;
      const box = document.createElement('div');
      box.className = 'pawge-vis-platform' + (plat.id === this.activePlatformId ? ' is-active' : '');
      box.style.width = `${Math.round(plat.width)}px`;
      box.style.height = `${Math.round(plat.height)}px`;
      box.title = pawgeI18n.t('core', 'overlay.platformTitle', { label: platLabel });
      box.dataset.platformId = plat.id;
      box.dataset.platformKind = plat.kind;

      const tag = document.createElement('span');
      tag.className = 'pawge-vis-tag';
      tag.textContent = `${platLabel} · ${Math.round(plat.width)}px`;
      box.appendChild(tag);

      box.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (typeof this.onPlatformClick === 'function') {
          this.onPlatformClick(plat);
        }
      });

      this.root.appendChild(box);
      this._platformItems.push({ data: plat, node: box });
    }

    for (const z of this.perception.restrictedZones) {
      const zLabel = this.perception.getZoneLabel ? this.perception.getZoneLabel(z.kind) : z.label;
      const box = document.createElement('div');
      box.className = 'pawge-vis-zone';
      box.style.width = `${Math.round(z.width)}px`;
      box.style.height = `${Math.round(z.height)}px`;
      box.dataset.zoneId = z.id;
      box.dataset.zoneKind = z.kind;

      const tag = document.createElement('span');
      tag.className = 'pawge-vis-zone-tag';
      tag.textContent = zLabel;
      box.appendChild(tag);

      this.root.appendChild(box);
      this._zoneItems.push({ data: z, node: box });
    }
  }

  syncTransforms() {
    if (!this.visible) return;
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;

    for (const item of this._platformItems) {
      const x = item.data.docLeft - sx;
      const y = item.data.docTop - sy;
      item.node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
    for (const item of this._zoneItems) {
      const x = item.data.docLeft - sx;
      const y = item.data.docTop - sy;
      item.node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    if (this._syncRaf) cancelAnimationFrame(this._syncRaf);
    if (this._unsub) this._unsub();
    if (this._onScroll) window.removeEventListener('scroll', this._onScroll);
    this.root.remove();
    _activeOverlays = Math.max(0, _activeOverlays - 1);
    if (_activeOverlays === 0) {
      const style = document.getElementById(STYLE_ID);
      if (style) style.remove();
    }
  }
}

// ===== packages/core/src/index.js =====
/**
 * Pawge Core 入口模块（页面感知 + 平台物理行走 + 自主行为大脑 + 可视化开关）
 */




/**
 * 一站式在宿主页面挂载「页面感知 + 平台行走 + 自主行为大脑 + 感知可视化」完整运行时
 */
function createPageWorld({
  slotEl,
  pet,
  petPack,
  root = document.body,
  overlayHost = document.body,
  autonomous = true,
  spawn = 'bottom-right',
  decisionProvider = null,
  onStateChange = null,
}) {
  const perception = new PagePerception({ root });
  let walker = null;
  let brain = null;

  const notifyMerged = () => {
    if (typeof onStateChange === 'function' && walker) {
      onStateChange({
        ...walker.getSnapshot(),
        brainState: brain ? brain.state : null,
        brainDetail: brain ? brain.stateDetail : null,
      });
    }
  };

  const overlay = new PerceptionOverlay({
    perception,
    hostEl: overlayHost,
    onPlatformClick(plat) {
      const label = perception.getKindLabel ? perception.getKindLabel(plat.kind) : plat.kindLabel;
      if (brain) brain.notifyManualCommand(pawgeI18n.t('core', 'cmd.stepOnto', { label }));
      if (walker) walker.goToPlatform(plat);
    },
  });

  walker = new PageWalker({
    slotEl,
    pet,
    petPack,
    perception,
    autoPatrol: false,
    spawn,
    onUserInteract(evt) {
      if (brain) brain.notifyUserInteract(evt.phase, evt.type, evt);
    },
    onStateChange(snap) {
      overlay.setActivePlatformId(snap.platformId);
      notifyMerged();
    },
  });

  perception.observe();
  walker.start();

  brain = new BehaviourBrain({
    perception,
    walker,
    pet,
    autonomy: Boolean(autonomous),
    decisionProvider,
    onStateChange() {
      notifyMerged();
    },
  });
  brain.start();

  return {
    perception,
    walker,
    brain,
    overlay,
    destroy() {
      if (brain) brain.destroy();
      walker.destroy();
      overlay.destroy();
      perception.destroy();
    },
  };
}


  const api = {
    PagePerception,
    scanPage,
    PageWalker,
    BehaviourBrain,
    PerceptionOverlay,
    createPageWorld,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.PawgeCore = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
