/*!
 * Pet Puppet Runtime Engine (Generic, Zero Dependencies)
 * Load any *.petpack.json via PetPuppet.createPetPuppet(el, petPack)
 */
(function (global) {
  'use strict';

  const pawgeI18n = (function () {
// ===== packages/i18n/src/index.js =====
/**
 * Pawge 统一国际化运行时内核（全仓库单一实现，供 puppet / core / cdn / site 共用）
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
pawgeI18n.register("puppet", {"zh-CN":{"pose.stand":"站/走/跑","pose.sit":"坐下","pose.sleep_enter":"躺下","pose.sleep":"睡觉","pose.sleep_wake":"醒来","pose.drag":"被拎起","pose.climb":"贴边爬","pose.jump":"跳","pose.fall":"掉落","pose.land":"落地","pose.toss":"被抛飞","pose.peek":"扒边探头","pose.read":"专注阅读","pose.yawn_stretch":"打哈欠伸懒腰","pose.look_around":"四处看","pose.flutter":"微风飘舞","pose.happy_hop":"开心蹦","pose.startle":"受惊","pose.wave":"挥手打招呼","pose.groom_enter":"准备梳理","pose.groom":"梳理","pose.groom_exit":"收起梳理","pose.eat_enter":"准备吃喝","pose.eat":"吃喝","pose.eat_exit":"吃完擦嘴","pose.bounce_enter":"弹跳蓄力","pose.bounce":"韵律弹跳","pose.bounce_exit":"弹跳收势","pose.pounce_enter":"前扑蓄力","pose.pounce":"前扑","pose.pounce_exit":"前扑落地","pose.climb_edge":"侧身攀爬","pose.climb_hold":"攀爬停顿","pose.climb_crest":"翻身上台","pose.cover_eyes":"隐私捂眼","pose.cast_enter":"施法蓄力","pose.cast":"施法","pose.cast_exit":"施法收势","log.loadPet":"载入宠物包: {name}","log.setPose":"切换姿态 → {name} ({label})","log.facingRight":"朝右 (1)","log.facingLeft":"朝左 (-1)","log.triggerLand":"落地冲击力度 {impact}","log.setExpression":"切换表情 → {name}{suffix}","log.eyesSuppressedSuffix":" (触发眼睛抑制)","log.blinkSkipped":"当前处于睡眠/闭眼抑制态，忽略眨眼","log.triggerBlink":"眨眼 ({ms}ms)","log.doubleBlinkSkipped":"当前处于抑制态，忽略双眨","log.triggerDoubleBlink":"双眨序列启动","log.interact":"叠加互动反馈 ({ms}ms)","log.timeScale":"播放速度 {scale}×","log.paused":"已暂停","log.resumed":"继续播放","log.autoTransition":"动作衔接 → {next}","err.invalidPetPackArg":"[PetPuppet] createPetPuppet(container, petPack) 需要传入标准宠物包对象 (.petpack.json)"},"en":{"pose.stand":"Stand / Walk","pose.sit":"Sit","pose.sleep_enter":"Lie down","pose.sleep":"Sleep","pose.sleep_wake":"Wake up","pose.drag":"Held / Drag","pose.climb":"Climb","pose.jump":"Jump","pose.fall":"Fall","pose.land":"Land","pose.toss":"Fling","pose.peek":"Edge Peek","pose.read":"Read","pose.yawn_stretch":"Yawn & Stretch","pose.look_around":"Look Around","pose.flutter":"Flutter","pose.happy_hop":"Happy Hop","pose.startle":"Startle","pose.wave":"Wave","pose.groom_enter":"Groom Enter","pose.groom":"Groom","pose.groom_exit":"Groom Exit","pose.eat_enter":"Snack Enter","pose.eat":"Snack","pose.eat_exit":"Snack Exit","pose.bounce_enter":"Bounce Enter","pose.bounce":"Bounce","pose.bounce_exit":"Bounce Exit","pose.pounce_enter":"Pounce Enter","pose.pounce":"Pounce","pose.pounce_exit":"Pounce Exit","pose.climb_edge":"Side Climb","pose.climb_hold":"Climb Pause","pose.climb_crest":"Crest Ledge","pose.cover_eyes":"Cover Eyes","pose.cast_enter":"Cast Wind-Up","pose.cast":"Cast","pose.cast_exit":"Cast Recover","log.loadPet":"Loaded pet pack: {name}","log.setPose":"Pose -> {name} ({label})","log.facingRight":"Right (1)","log.facingLeft":"Left (-1)","log.triggerLand":"Land impact {impact}","log.setExpression":"Expression -> {name}{suffix}","log.eyesSuppressedSuffix":" (eyes suppressed)","log.blinkSkipped":"Eyes suppressed; blink skipped","log.triggerBlink":"Blink ({ms}ms)","log.doubleBlinkSkipped":"Eyes suppressed; double blink skipped","log.triggerDoubleBlink":"Double blink","log.interact":"Interact overlay ({ms}ms)","log.timeScale":"Speed {scale}x","log.paused":"Paused","log.resumed":"Resumed","log.autoTransition":"Auto transition -> {next}","err.invalidPetPackArg":"[PetPuppet] createPetPuppet(container, petPack) requires a valid pet pack object (.petpack.json)"}});
    return pawgeI18n;
  })();

// ===== packages/puppet/src/visible-surface.js =====
/**
 * Visible-surface assessment — the single mechanism deciding whether a
 * DOM element has an edge a human can actually see.
 *
 * A platform needs a visibly solid TOP to stand on. Climbing a side
 * needs that SIDE to be visibly solid too. Text glyphs make a top
 * (stand on the tight text rect) but never a wall: a transparent
 * heading/li/nav-link has no visible side edge, so nothing may climb
 * its bounding-box sides. A wrapper/container with no surface of its
 * own (transparent article/div/figure/table/panel) is not a platform
 * at all — its visible children may be. Pseudo-element-only paint is
 * not counted (its geometry is not the element box), and neither is
 * paint clipped away by an overflow ancestor, faded out by ancestor
 * opacity, or rotated so the box edge is not the painted edge.
 *
 * Shared by core perception (bookmark) and the pixel renderer
 * (chameleon): bundled into both scopes by tools/lib/pawge-bundle.mjs.
 */

function parseCssColor(css) {
  if (!css) return null;
  const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[/,]\s*([\d.]+%?))?\s*\)/i.exec(css);
  if (!m) return null;
  let a = m[4] === undefined ? 1 : parseFloat(m[4]);
  if (m[4] && m[4].endsWith('%')) a /= 100;
  return { r: +m[1], g: +m[2], b: +m[3], a };
}

function colorDistance(c1, c2) {
  if (!c1 || !c2) return 999;
  return Math.hypot(c1.r - c2.r, c1.g - c2.g, c1.b - c2.b);
}

function compositeOver(fg, bg) {
  if (!fg) return bg;
  if (!bg || fg.a >= 1) return { r: fg.r, g: fg.g, b: fg.b, a: 1 };
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}

/** Nearest ancestor paint behind el (for contrast checks), or null. */
function backdropColor(el) {
  let cur = el.parentElement;
  while (cur && cur.nodeType === 1) {
    const s = getComputedStyle(cur);
    if (s.backgroundImage && s.backgroundImage !== 'none') return { image: true, el: cur };
    const bg = parseCssColor(s.backgroundColor);
    if (bg && bg.a >= 0.92) return { ...bg, el: cur };
    if (bg && bg.a > 0.05) {
      const under = backdropColor(cur);
      if (under && !under.image) return compositeOver(bg, under);
      return under;
    }
    cur = cur.parentElement;
  }
  return null;
}

function borderSideVisible(style, side) {
  const w = parseFloat(style[`border${side}Width`]) || 0;
  const st = style[`border${side}Style`];
  if (w < 1 || !st || st === 'none' || st === 'hidden') return false;
  const c = parseCssColor(style[`border${side}Color`]);
  return Boolean(c && c.a >= 0.15);
}

function backgroundImageVisible(style) {
  const img = style.backgroundImage;
  if (!img || img === 'none') return false;
  if (/url\(/.test(img)) return true;
  // gradient: visible only if some stop actually paints
  const stops = [...img.matchAll(/rgba?\([^)]+\)/g)].map((m) => parseCssColor(m[0]));
  if (!stops.length) return true; // named-color gradient etc.
  return stops.some((c) => c && c.a >= 0.12);
}

function shadowVisible(style) {
  const sh = style.boxShadow;
  if (!sh || sh === 'none') return false;
  const colors = [...sh.matchAll(/rgba?\([^)]+\)/g)].map((m) => parseCssColor(m[0]));
  if (!colors.length) return true;
  return colors.some((c) => c && c.a >= 0.12);
}

function outlineVisible(style) {
  const w = parseFloat(style.outlineWidth) || 0;
  if (w < 1 || !style.outlineStyle || style.outlineStyle === 'none') return false;
  const c = parseCssColor(style.outlineColor);
  return !c || c.a >= 0.15;
}

function isMediaElement(el) {
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'IMG') return el.naturalWidth > 0 || Boolean(el.currentSrc || el.src);
  if (tag === 'CANVAS' || tag === 'VIDEO' || tag === 'PICTURE') return true;
  if (tag === 'SVG') return el.childElementCount > 0;
  return false;
}

/**
 * Ancestor chain must actually paint the element: no display:none,
 * visibility hidden/collapse, near-zero effective opacity (own +
 * ancestors + filter opacity), content-visibility hidden, fully
 * clipped clip-path, or rotation that moves the painted edge away
 * from the bounding box.
 */
function chainPaints(el, style) {
  let opacity = 1;
  let cur = el;
  let first = true;
  while (cur && cur.nodeType === 1) {
    const s = first ? style : getComputedStyle(cur);
    first = false;
    if (s.display === 'none') return false;
    if (cur === el && (s.visibility === 'hidden' || s.visibility === 'collapse')) return false;
    if (s.contentVisibility === 'hidden') return false;
    const o = parseFloat(s.opacity);
    if (!Number.isNaN(o)) opacity *= o;
    const fo = /opacity\(\s*([\d.]+%?)\s*\)/.exec(s.filter || '');
    if (fo) {
      let v = parseFloat(fo[1]);
      if (fo[1].endsWith('%')) v /= 100;
      opacity *= v;
    }
    if (opacity < 0.08) return false;
    const clip = s.clipPath || '';
    if (/inset\(\s*(?:100%|5[0-9]%)/.test(clip) || /circle\(\s*0/.test(clip)) return false;
    const t = s.transform;
    if (t && t !== 'none') {
      const m = /matrix\(([^)]+)\)/.exec(t);
      if (m) {
        const [a, b, c, d] = m[1].split(',').map(Number);
        // rotation/skew: painted edge is not the box edge
        if (Math.abs(b) > 0.04 || Math.abs(c) > 0.04) return false;
        if (Math.abs(a) < 0.05 || Math.abs(d) < 0.05) return false; // scaled away
      } else if (/rotate|skew/.test(t)) return false;
    }
    cur = cur.parentElement;
  }
  return true;
}

/**
 * Intersect rect with overflow-clipping ancestors. Returns the visible
 * part plus which edges survived unclipped.
 */
function clipRect(el, rect) {
  let { left, top, right, bottom } = rect;
  let cur = el.parentElement;
  while (cur && cur.nodeType === 1) {
    const s = getComputedStyle(cur);
    const clipX = /hidden|clip|scroll|auto/.test(s.overflowX || '');
    const clipY = /hidden|clip|scroll|auto/.test(s.overflowY || '');
    if (clipX || clipY) {
      const cr = cur.getBoundingClientRect();
      if (clipX) { left = Math.max(left, cr.left); right = Math.min(right, cr.right); }
      if (clipY) { top = Math.max(top, cr.top); bottom = Math.min(bottom, cr.bottom); }
    }
    cur = cur.parentElement;
  }
  return {
    left, top, right, bottom,
    width: right - left, height: bottom - top,
    topClipped: top > rect.top + 3,
    leftClipped: left > rect.left + 3,
    rightClipped: right < rect.right - 3,
  };
}

function tightTextRect(el, rawRect) {
  if (!(el.textContent || '').trim()) return null;
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    const tr = range.getBoundingClientRect();
    if (tr.width < 24 || tr.height < 10) return null;
    const left = Math.max(rawRect.left, tr.left - 4);
    const right = Math.min(rawRect.right, tr.right + 4);
    const top = Math.max(rawRect.top, tr.top - 1);
    const bottom = Math.min(rawRect.bottom, tr.bottom + 1);
    if (right - left < 24 || bottom - top < 10) return null;
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  } catch (_) {
    return null;
  }
}

function textPaints(style) {
  const fill = parseCssColor(style.webkitTextFillColor || '');
  if (fill) return fill.a >= 0.15;
  const c = parseCssColor(style.color);
  if (c && c.a >= 0.15) return true;
  // gradient-clipped text paints even with transparent color
  return /text/.test(style.webkitBackgroundClip || '') && backgroundImageVisible(style);
}

/**
 * Table head/row: the cells paint the surface. Rect is the row; sides
 * are climbable only where the end cells paint to the edge (bg or
 * side border).
 */
function tableRowSurface(el) {
  let row = null;
  if (el.tagName === 'TR') row = el;
  else if (el.tagName === 'THEAD') row = el.querySelector('tr');
  else if (el.tagName === 'TABLE') row = el.querySelector('thead tr, tr');
  if (!row) return null;
  const cells = [...row.children].filter((c) => c.tagName === 'TH' || c.tagName === 'TD');
  if (!cells.length) return null;
  const cellPaints = (cell) => {
    const s = getComputedStyle(cell);
    const bg = parseCssColor(s.backgroundColor);
    return Boolean(
      (bg && bg.a >= 0.25) || backgroundImageVisible(s) ||
      borderSideVisible(s, 'Top') || borderSideVisible(s, 'Bottom')
    );
  };
  if (!cells.some(cellPaints)) return null;
  const rr = row.getBoundingClientRect();
  const sidePaints = (cell, side) => {
    const s = getComputedStyle(cell);
    const bg = parseCssColor(s.backgroundColor);
    return Boolean((bg && bg.a >= 0.25) || backgroundImageVisible(s) || borderSideVisible(s, side));
  };
  return {
    rect: { left: rr.left, top: rr.top, right: rr.right, bottom: rr.bottom, width: rr.width, height: rr.height },
    climbLeft: sidePaints(cells[0], 'Left'),
    climbRight: sidePaints(cells[cells.length - 1], 'Right'),
    reason: 'table-cells',
  };
}

/**
 * Assess whether el has a visibly solid top (stand) and sides (climb).
 * options.textStand: glyphs may form the top (heading/list/nav/button/
 * quote/code). Containers pass false — children do not lend edges.
 * Returns { rect, climbLeft, climbRight, reason } or null.
 */
function assessVisibleSurface(el, options = {}) {
  if (!el || el.nodeType !== 1 || !el.isConnected) return null;
  const style = getComputedStyle(el);
  if (!chainPaints(el, style)) return null;
  const raw = el.getBoundingClientRect();
  if (raw.width < 24 || raw.height < 8) return null;

  let surface = null;

  if (el.tagName === 'TABLE' || el.tagName === 'THEAD' || el.tagName === 'TR') {
    surface = tableRowSurface(el);
    if (!surface) return null;
  } else if (isMediaElement(el)) {
    surface = {
      rect: { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom, width: raw.width, height: raw.height },
      climbLeft: true, climbRight: true, reason: 'media',
    };
  } else {
    // figure/wrapper whose top is a media child: the media is the surface
    const mediaChild = el.querySelector(':scope > img, :scope > canvas, :scope > video, :scope > picture img, :scope > svg');
    let mediaSurface = null;
    if (mediaChild && isMediaElement(mediaChild)) {
      const mr = mediaChild.getBoundingClientRect();
      if (mr.width >= raw.width * 0.7 && mr.top - raw.top <= 24 && mr.height >= 18) {
        mediaSurface = {
          rect: { left: mr.left, top: mr.top, right: mr.right, bottom: mr.bottom, width: mr.width, height: mr.height },
          climbLeft: true, climbRight: true, reason: 'media-child',
        };
      }
    }

    const bg = parseCssColor(style.backgroundColor);
    const bgImg = backgroundImageVisible(style);
    const borders = {
      top: borderSideVisible(style, 'Top'),
      left: borderSideVisible(style, 'Left'),
      right: borderSideVisible(style, 'Right'),
      bottom: borderSideVisible(style, 'Bottom'),
    };
    const anyBorder = borders.top || borders.left || borders.right || borders.bottom;
    const shadow = shadowVisible(style);
    const outline = outlineVisible(style);

    // Own painted box: bg/image that actually contrasts with what is
    // behind it, or a border/outline tracing the box. A bg identical
    // to the backdrop with no border/shadow has no visible edge.
    let boxPaints = false;
    if (bgImg) boxPaints = true;
    else if (bg && bg.a >= 0.25) {
      const behind = backdropColor(el);
      if (!behind || behind.image) boxPaints = bg.a >= 0.92 || anyBorder || shadow;
      else {
        const composited = compositeOver(bg, behind);
        boxPaints = colorDistance(composited, behind) >= 18 || anyBorder || shadow || outline;
      }
    }
    if (outline) boxPaints = true;

    // Same paint as the backdrop: this element's own edge is
    // invisible, but the backdrop box may be the visible surface
    // (e.g. a dark <pre> inside a bordered dark code card — stand
    // and climb on the card, not on the pre's phantom sides).
    if (!boxPaints && bg && bg.a >= 0.25 && !anyBorder && !outline) {
      const behind = backdropColor(el);
      if (behind && behind.el && !behind.image
        && colorDistance(compositeOver(bg, behind), behind) < 18) {
        const bs = getComputedStyle(behind.el);
        const bb = {
          left: borderSideVisible(bs, 'Left'), right: borderSideVisible(bs, 'Right'),
          top: borderSideVisible(bs, 'Top'),
        };
        if (bb.top || shadowVisible(bs)) {
          const br = behind.el.getBoundingClientRect();
          if (br.width >= raw.width && br.height >= raw.height) {
            surface = {
              rect: { left: br.left, top: br.top, right: br.right, bottom: br.bottom, width: br.width, height: br.height },
              climbLeft: bb.left, climbRight: bb.right, reason: 'backdrop-box',
            };
          }
        }
      }
    }

    if (surface) {
      // backdrop-box surface already decided
    } else if (boxPaints) {
      surface = {
        rect: { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom, width: raw.width, height: raw.height },
        // A painted box face is a wall on both sides; a lone top
        // border is only a ledge line, sides need their own border.
        climbLeft: bgImg || (bg && bg.a >= 0.25) || outline || borders.left,
        climbRight: bgImg || (bg && bg.a >= 0.25) || outline || borders.right,
        reason: bgImg ? 'background-image' : 'painted-box',
      };
    } else if (mediaSurface) {
      surface = mediaSurface;
    } else if (borders.top) {
      // ledge line across the top; sides only where bordered
      surface = {
        rect: { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom, width: raw.width, height: raw.height },
        climbLeft: borders.left, climbRight: borders.right, reason: 'top-border',
      };
    } else if (options.textStand && textPaints(style)) {
      const tr = tightTextRect(el, raw);
      if (!tr) return null;
      // Glyphs are a perch, never a wall.
      surface = { rect: tr, climbLeft: false, climbRight: false, reason: 'text' };
    } else {
      return null;
    }
  }

  // Overflow ancestors may clip the painted edge away.
  const clipped = clipRect(el, surface.rect);
  if (clipped.width < 24 || clipped.height < 10 || clipped.topClipped) return null;
  return {
    rect: {
      left: clipped.left, top: clipped.top, right: clipped.right, bottom: clipped.bottom,
      width: clipped.width, height: clipped.height,
    },
    climbLeft: surface.climbLeft && !clipped.leftClipped,
    climbRight: surface.climbRight && !clipped.rightClipped,
    reason: surface.reason,
  };
}

// ===== packages/puppet/src/physics.js =====
/**
 * 通用木偶引擎 - 弹簧/Verlet 物理链系统
 * 适用于丝带、尾巴、耳朵、披风、呆毛等柔性挂件。
 */

class SpringValue {
  constructor(initial = 0, stiffness = 180, damping = 18) {
    this.value = initial;
    this.target = initial;
    this.velocity = 0;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  step(dt) {
    const clampedDt = Math.min(dt, 0.05);
    const force = (this.target - this.value) * this.stiffness;
    const damp = -this.velocity * this.damping;
    this.velocity += (force + damp) * clampedDt;
    this.value += this.velocity * clampedDt;
    return this.value;
  }

  impulse(dv) {
    this.velocity += dv;
  }

  snap(val) {
    this.value = val;
    this.target = val;
    this.velocity = 0;
  }
}

class PhysicsChain {
  /**
   * @param {object} config
   * @param {number} config.segments      节点段数（4 节丝带 = 5 个点：1 个锚点 + 4 个物理点）
   * @param {number} config.segmentLength 每节长度
   * @param {number} config.gravity       重力加速度
   * @param {number} config.damping       阻尼 (0.8 ~ 0.98)
   * @param {number} config.windScale     风阻/运动反作用力系数
   * @param {number} config.waveAmp       待机微风摆动幅度
   * @param {number} config.waveFreq      待机微风频率
   * @param {number} config.restAngle     静止下垂偏角（弧度）
   */
  constructor(config = {}) {
    this.segments = config.segments ?? 4;
    this.segmentLength = config.segmentLength ?? 22;
    this.gravity = config.gravity ?? 420;
    this.damping = config.damping ?? 0.9;
    this.windScale = config.windScale ?? 0.75;
    this.waveAmp = config.waveAmp ?? 38;
    this.waveFreq = config.waveFreq ?? 2.4;
    this.restAngle = config.restAngle ?? 0.25;
    this.restOffsets = config.restOffsets ?? null; // 可选：每节相对锚点的自然 S 弯静止目标偏移 [{x, y}, ...]
    this.restStiffness = config.restStiffness ?? 18; // 回弹到自然 S 弯的柔和刚度

    this.points = [];
    this.reset(0, 0);
  }

  reset(anchorX, anchorY) {
    this.points = [];
    for (let i = 0; i <= this.segments; i++) {
      let x, y;
      if (this.restOffsets && i > 0 && this.restOffsets[i - 1]) {
        x = anchorX + this.restOffsets[i - 1].x;
        y = anchorY + this.restOffsets[i - 1].y;
      } else {
        x = anchorX + Math.sin(this.restAngle) * i * this.segmentLength;
        y = anchorY + Math.cos(this.restAngle) * i * this.segmentLength;
      }
      this.points.push({ x, y, prevX: x, prevY: y });
    }
  }

  /**
   * 更新物理链
   * @param {number} dt      帧时间（秒）
   * @param {number} anchorX 锚点 X（角色局部坐标系）
   * @param {number} anchorY 锚点 Y（角色局部坐标系）
   * @param {object} forces  { windX, windY, time, stiffness }
   */
  update(dt, anchorX, anchorY, forces = {}) {
    const clampedDt = Math.min(dt, 0.033);
    const dt2 = clampedDt * clampedDt;
    const windX = (forces.windX ?? 0) * this.windScale;
    const windY = (forces.windY ?? 0) * this.windScale;
    const time = forces.time ?? 0;
    const gravityScale = forces.gravityScale ?? 1;
    const restScale = forces.restStiffnessScale ?? 1;
    const rotRad = ((forces.rootRot ?? 0) * Math.PI) / 180;
    const cosR = Math.cos(rotRad);
    const sinR = Math.sin(rotRad);
    // 世界重力 (0, g) 投影到 root 局部坐标系：(sin(rot)*g, cos(rot)*g)
    const gravDirX = sinR;
    const gravDirY = cosR;
    const rootY = forces.rootY ?? 0;
    const floorWorldY = forces.floorWorldY ?? -4;

    // 锚点固定
    this.points[0].x = anchorX;
    this.points[0].y = anchorY;
    this.points[0].prevX = anchorX;
    this.points[0].prevY = anchorY;

    // Verlet 积分
    for (let i = 1; i < this.points.length; i++) {
      const p = this.points[i];
      const vx = (p.x - p.prevX) * this.damping;
      const vy = (p.y - p.prevY) * this.damping;
      p.prevX = p.x;
      p.prevY = p.y;

      // 沿链条传播的柔和正弦微风
      const phase = time * this.waveFreq - i * 0.9;
      const segNorm = i / this.segments;
      const breezeX = Math.sin(phase) * this.waveAmp * segNorm;
      const breezeY = Math.cos(phase * 0.85) * (this.waveAmp * 0.25) * segNorm;

      let ax = windX + breezeX;
      let ay = windY + breezeY;

      if (this.restOffsets && this.restOffsets[i - 1]) {
        // 站立时柔和弹簧牵引向 S 弯自然形态；侧躺睡觉时释放 S 弯拉力，随真实世界重力自然垂落贴地
        const targetX = anchorX + this.restOffsets[i - 1].x;
        const targetY = anchorY + this.restOffsets[i - 1].y;
        const effStiff = this.restStiffness * restScale;
        const gravWeight = 0.12 + (1 - restScale) * 0.88;
        ax += (targetX - p.x) * effStiff + gravDirX * this.gravity * gravWeight * gravityScale;
        ay += (targetY - p.y) * effStiff + gravDirY * this.gravity * gravWeight * gravityScale;
      } else {
        const curlX = Math.sin(this.restAngle + i * 0.12) * 55;
        ax += curlX * restScale + gravDirX * this.gravity * gravityScale;
        ay += gravDirY * this.gravity * gravityScale;
      }

      p.x += vx + ax * dt2;
      p.y += vy + ay * dt2;
    }

    // 距离约束迭代（保持丝带不拉长）
    const iterations = 6;
    for (let iter = 0; iter < iterations; iter++) {
      this.points[0].x = anchorX;
      this.points[0].y = anchorY;
      for (let i = 1; i < this.points.length; i++) {
        const prev = this.points[i - 1];
        const curr = this.points[i];
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const dist = Math.hypot(dx, dy) || 0.0001;
        const diff = (dist - this.segmentLength) / dist;

        if (i === 1) {
          curr.x -= dx * diff;
          curr.y -= dy * diff;
        } else {
          prev.x += dx * diff * 0.25;
          prev.y += dy * diff * 0.25;
          curr.x -= dx * diff * 0.75;
          curr.y -= dy * diff * 0.75;
        }
        // 世界空间地面碰撞约束：无论站立还是侧躺，丝带都轻轻搭在地面上并向外侧自然铺开，防止向回折死角
        const outDir = forces.ribbonSide ?? (this.restOffsets?.[0]?.x >= 0 ? 1 : -1);
        const worldY = rootY + curr.x * sinR + curr.y * cosR;
        if (worldY > floorWorldY) {
          const pen = worldY - floorWorldY;
          curr.x -= pen * sinR;
          curr.y -= pen * cosR;
          if (Math.abs(rotRad) < 0.35) {
            curr.x += outDir * Math.min(pen * 0.4, 2.2);
          }
        }
        // 兼容直立局部平面安全约束
        if (Math.abs(rotRad) < 0.05 && forces.floorY !== undefined && curr.y > forces.floorY) {
          curr.y = forces.floorY;
          if (curr.x * outDir < prev.x * outDir + 6) {
            curr.x += outDir * 1.4;
          }
        }
      }
    }

    return this.points;
  }
}

// ===== packages/puppet/src/poses.js =====
/**
 * 通用木偶引擎 - 全套内置动作库（Body Layer Poses & Additive Interacts）
 * 包含：
 * - 基础姿态：stand (0~100 1D混合)、sit、sleep、drag
 * - 睡眠三段：sleep_enter（躺下）→ sleep（睡眠循环）→ sleep_wake（醒来）
 * - 物理/平台动作：climb（爬）、jump（跳）、fall（掉落）、land（落地冲击）、toss（被抛飞）、peek（扒边缘探头）
 * - 活气日常动作：groom（理毛）、yawn_stretch（打哈欠+伸懒腰）、look_around（四处看）、eat（吃东西）、happy_hop（开心蹦）、startle（受惊）、pounce（扑）
 * 所有动作均可通过 pet.registerPose() 覆盖或无限扩展。
 */

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}


/**
 * 施法姿态变体（数据驱动，作者在 SkillDef.castPose 里选 variant 并调 amplitude/wind）。
 * 三段时序不变：cast_enter 蓄力 0.5s → cast 释放 0.55s（投射在释放帧射出）→ cast_exit 收势 0.5s；
 * 变体只在基础 cast 姿态上叠加各自的身体语言，不 warp 已绘制部件，scale 保持适度。
 * variant: spin 旋身 / reach 踮脚伸手（折页角）/ sweep 丝带横扫（划重点/划线）/ fling 后仰甩出 /
 *          magnet 被吸向前（摘字）/ hop 小跳（盖章/书签定位）/ tap 轻敲 / orbit 双臂画圈（放大镜）/ breeze 迎风。
 */
function applyCastVariant(phase, p, ctx, out) {
  const cp = ctx.castPose;
  if (!cp || !cp.variant) return;
  // 保持期（释放后陪播）动作降幅：是“还在做这件事”，不是反复重放释放
  const holding = phase === 'cast' && cp.holdMs > 550 && ctx.poseTime > 0.55;
  const A = clamp(cp.amplitude ?? 1, 0, 1.5) * (holding ? 0.55 : 1);
  if (A <= 0) return;
  const W = clamp(cp.wind ?? 1, -2, 2);
  const ribbonSide = ctx.ribbonSide ?? 1;
  const fwd = ribbonSide > 0 ? -1 : 1;
  const worldFwd = ctx.facing < 0 ? -1 : 1;
  const ns = ribbonSide >= 0 ? 1 : -1; // 近侧臂向前转的符号
  const near = ribbonSide >= 0 ? out.armL : out.armR;
  const far = ribbonSide >= 0 ? out.armR : out.armL;
  const e = phase === 'enter' ? 1 - Math.pow(1 - p, 2) : phase === 'exit' ? Math.pow(1 - p, 2) : 1;
  const t = clamp(e * A, 0, 1);
  const PI = Math.PI;
  const sin = Math.sin;

  switch (cp.variant) {
    case 'spin': // 旋身：转身旋起、双臂风车、丝带盘旋
      if (phase === 'cast') {
        const sw = sin(p * PI * 2);
        out.turn = clamp(out.turn + sin(p * PI) * 0.52 * A, 0, 1);
        out.root.rot += fwd * sw * 16 * A;
        out.root.y -= sin(p * PI) * 12 * A;
        out.body.rot += fwd * sw * 10 * A;
        out.armL.rot += sw * 85 * A;
        out.armR.rot -= sw * 85 * A;
        out.legL.rot += sw * 18 * A;
        out.legR.rot -= sw * 18 * A;
        out.windX = ribbonSide * (700 + 500 * sin(p * PI)) * W;
        out.windY = -650 * W * sin(p * PI);
      } else {
        out.root.y += 4 * e * A;
        out.armL.rot += 55 * e * A;
        out.armR.rot -= 55 * e * A;
        out.turn = clamp(out.turn + 0.18 * e * A, 0, 1);
        out.windX += ribbonSide * 260 * e * W;
        out.windY -= 260 * e * W;
      }
      break;
    case 'reach': // 踮脚伸手向上（折页角/折角）、回形针微光
      out.root.y -= 13 * e * A + (phase === 'cast' ? sin(p * PI * 2) * 2 * A : 0);
      out.root.scaleY += 0.045 * e * A;
      out.root.scaleX -= 0.02 * e * A;
      out.armL.rot = lerp(out.armL.rot, 168, t);
      out.armR.rot = lerp(out.armR.rot, -168, t);
      out.armL.y -= 6 * e * A;
      out.armR.y -= 6 * e * A;
      out.legL.rot *= 1 - 0.7 * e;
      out.legR.rot *= 1 - 0.7 * e;
      out.legL.y += 5 * e * A;
      out.legR.y += 5 * e * A;
      out.face.y -= 4 * e * A;
      out.clipGlow = e * A;
      out.clip.y -= 3 * e * A;
      out.shadow.scaleX -= 0.08 * e;
      out.windY -= 120 * e * W;
      out.gazeOverrideY = -42;
      break;
    case 'sweep': // 丝带横扫（划重点/划线）：横臂大扫、丝带水平横摆
      if (phase === 'cast') {
        const arc = sin((p * 2 - 0.5) * PI);
        out.root.x += worldFwd * sin(p * PI) * 14 * A;
        out.root.rot += fwd * arc * 11 * A;
        out.body.rot += fwd * arc * 7 * A;
        near.rot = lerp(near.rot, ns * (95 + 55 * arc), clamp(A, 0, 1));
        far.rot = lerp(far.rot, ns * 42, clamp(A, 0, 1));
        out.turn = clamp(lerp(out.turn, 0.58 + 0.18 * sin(p * PI), clamp(A, 0, 1)), 0, 1);
        out.windX = Math.cos(p * PI * 2) * 880 * W;
        out.windY = -40 * W;
      } else {
        near.rot = lerp(near.rot, ns * 100, t);
        out.root.rot += fwd * 6 * e * A;
        out.windX = lerp(out.windX, ribbonSide * 520 * W, e);
        out.windY = lerp(out.windY, -30 * W, e);
      }
      break;
    case 'fling': // 折纸飞镖：蓄力后仰、释放猛地向前甩出
      if (phase === 'enter') {
        out.root.x -= worldFwd * 9 * e * A;
        out.root.rot -= fwd * 11 * e * A;
        out.body.rot -= fwd * 6 * e * A;
        near.rot = lerp(near.rot, -ns * 135, t);
        far.rot += ns * 30 * e * A;
        out.windX -= ribbonSide * 180 * e * W;
      } else if (phase === 'cast') {
        const fling = 1 - Math.pow(1 - clamp(p / 0.38, 0, 1), 3);
        out.root.x += worldFwd * lerp(-9, 17, fling) * A;
        out.root.rot += fwd * lerp(-11, 15, fling) * A;
        out.body.rot += fwd * 10 * fling * A;
        near.rot = lerp(near.rot, lerp(-ns * 135, ns * 150, fling), clamp(A, 0, 1));
        out.windX = ribbonSide * lerp(-200, 920, fling) * W;
        out.windY = lerp(-160, -420, fling) * W;
      } else {
        out.root.x += worldFwd * 10 * e * A;
        near.rot = lerp(near.rot, ns * 120, e * 0.6);
      }
      break;
    case 'magnet': // 被吸向前（摘字）：身体被吸向前、回形针颤动
      out.root.x += worldFwd * 15 * e * A + (phase === 'cast' ? sin(ctx.time * 40) * 0.8 * A : 0);
      out.root.rot += fwd * 10 * e * A;
      out.body.rot += fwd * 6 * e * A;
      near.rot = lerp(near.rot, ns * 118, t);
      far.rot = lerp(far.rot, ns * 96, t);
      out.legL.rot -= fwd * 12 * e * A;
      out.legR.rot -= fwd * 8 * e * A;
      out.clip.x += worldFwd * 3.5 * e * A;
      out.clip.rot += sin(ctx.time * 52) * 4.5 * e * A;
      out.clipGlow = 0.55 * e * A;
      out.windX += ribbonSide * 300 * e * W;
      break;
    case 'hop': // 小跳翻页摇摆（盖章/书签定位）：小跳起、左右翻页式摇摆
      if (phase === 'cast') {
        const hop = sin(p * PI);
        out.root.y -= 27 * hop * A;
        out.shadow.scaleX -= 0.22 * hop;
        out.shadow.opacity = Math.max(0.05, out.shadow.opacity - 0.07 * hop);
        out.body.rot += sin(p * PI * 2) * 9 * A;
        out.root.rot += sin(p * PI * 2 + 0.6) * 5 * A;
        out.armL.rot += sin(p * PI * 2) * 48 * A;
        out.armR.rot -= sin(p * PI * 2) * 48 * A;
        out.legL.y -= 10 * hop * A;
        out.legR.y -= 12 * hop * A;
        out.windY = -520 * hop * W;
        out.windX += ribbonSide * 220 * sin(p * PI * 2) * W;
      } else if (phase === 'enter') {
        out.root.y += 6 * e * A;
        out.root.scaleY -= 0.05 * e * A;
        out.armL.rot -= 34 * e * A;
        out.armR.rot += 34 * e * A;
      } else {
        out.root.y += 3 * e * A;
        out.root.scaleY -= 0.04 * e * A;
      }
      break;
    case 'tap': // 通用·轻敲：近臂两下轻敲、身体小点头
      if (phase === 'cast') {
        const tap = sin(p * PI * 4);
        out.body.rot += tap * 4 * A;
        out.face.y += tap * 1.5 * A;
        near.rot += ns * (35 + 30 * tap) * A;
        out.root.y += Math.abs(sin(p * PI * 2)) * 2.5 * A;
      } else {
        near.rot += ns * 40 * e * A;
      }
      break;
    case 'orbit': // 双臂画圈（放大镜）：双臂画圈、回形针微光
      if (phase === 'cast') {
        const o = p * PI * 2;
        out.armL.rot += sin(o) * 65 * A;
        out.armR.rot += sin(o + PI) * 65 * A;
        out.root.x += Math.cos(o) * 5 * A;
        out.root.y -= (0.5 + 0.5 * sin(o)) * 6 * A;
        out.body.rot += Math.cos(o) * 6 * A;
        out.clipGlow = 0.6 * A * (0.6 + 0.4 * sin(o));
        out.windX = ribbonSide * 450 * W * sin(o);
        out.windY = -350 * W;
      } else {
        out.armL.rot += 45 * e * A;
        out.armR.rot -= 45 * e * A;
        out.clipGlow = 0.5 * e * A;
      }
      break;
    case 'breeze': // 迎风前倾：迎风前倾、双臂后拖、丝带扬起
      out.root.rot += fwd * 7 * e * A;
      out.root.x += worldFwd * 6 * e * A;
      out.armL.rot -= 38 * e * A;
      out.armR.rot += 38 * e * A;
      out.windX = lerp(out.windX, ribbonSide * 780 * W, e);
      out.windY = lerp(out.windY, -160 * W, e);
      if (phase === 'cast') {
        out.body.rot += sin(p * PI * 2) * 4 * A;
        out.root.y -= sin(p * PI) * 4 * A;
      }
      break;
    default:
      break;
  }
}

const BUILTIN_POSES = {
  // 0: 站 / 走 / 跑（1D 速度连续混合；走路为真侧面 turn≈0.92~1.0）
  stand(ctx, out) {
    const t = ctx.time;
    const moveWeight = clamp(ctx.speed / 25, 0, 1);
    const runWeight = clamp((ctx.speed - 50) / 50, 0, 1);
    const breath = Math.sin(t * 2.1);
    const breathLag = Math.sin(t * 2.1 - 0.55);
    const idleSway = Math.sin(t * 1.15);

    const stride = ctx.walkPhase;
    const stepSin = Math.sin(stride);
    const stepCos = Math.cos(stride);
    const bounce = Math.abs(stepSin);

    out.turn = lerp(0, lerp(0.92, 1.0, runWeight), moveWeight);

    const hopAmp = lerp(4.0, 9.5, runWeight) * moveWeight;
    out.root.y = -bounce * hopAmp;
    const squash = lerp(0.014 * breath, (bounce - 0.5) * lerp(0.045, 0.085, runWeight), moveWeight);
    out.root.scaleX = 1 - squash;
    out.root.scaleY = 1 + squash;
    out.shadow.scaleX = 1 - bounce * 0.18 * moveWeight;
    out.shadow.opacity = lerp(0.2, 0.12, bounce * moveWeight);

    const ribbonSide = ctx.ribbonSide ?? 1;
    const forwardSign = ribbonSide > 0 ? -1 : 1;
    out.body.y = lerp(breath * 1.1, 0, moveWeight);
    out.body.rot = lerp(
      idleSway * 1.8 + breathLag * 1.0,
      forwardSign * lerp(5.5, 10.5, runWeight) + stepCos * 2.0,
      moveWeight
    );
    out.body.scaleY = 1 + breath * 0.014 * (1 - moveWeight);
    out.face.y = lerp(breathLag * 0.8, 0, moveWeight);

    // 腿部：侧身行走前后步态分明
    const legSwing = lerp(20, 30, runWeight) * moveWeight;
    const legLift = lerp(7, 13, runWeight) * moveWeight;
    out.legL.rot = stepSin * legSwing;
    out.legL.y = Math.min(0, stepCos) * legLift;
    out.legR.rot = -stepSin * legSwing;
    out.legR.y = Math.min(0, -stepCos) * legLift;

    const armSwing = lerp(24, 38, runWeight) * moveWeight;
    if (forwardSign < 0) {
      out.armL.rot = lerp(-16 + breathLag * 3.5, -18 + stepSin * armSwing, moveWeight);
      out.armR.rot = lerp(16 - breathLag * 3.5, 18 - stepSin * armSwing, moveWeight);
    } else {
      out.armR.rot = lerp(16 - breathLag * 3.5, 18 - stepSin * armSwing, moveWeight);
      out.armL.rot = lerp(-16 + breathLag * 3.5, -18 + stepSin * armSwing, moveWeight);
    }

    out.windX = ribbonSide * lerp(0, lerp(380, 760, runWeight), moveWeight);
    out.windY = -lerp(0, lerp(30, 120, runWeight), moveWeight);

    if (ctx.speed > 8) {
      out.gazeOverrideX = ctx.facing * lerp(36, 62, clamp(ctx.speed / 100, 0, 1));
      out.gazeOverrideY = 4;
      out.gazeReason = 'forward';
    }
  },

  // 1: 坐姿（对照 04 设计稿：整片稳落地面，双腿向左右前方对称舒展贴地，双臂自然垂撑身侧）
  sit(ctx, out) {
    const t = ctx.time;
    const breath = Math.sin(t * 2.1);
    const sway = Math.sin(t * 1.3);
    const ribbonSide = ctx.ribbonSide ?? 1;

    out.turn = 0.06;
    out.root.y = 14;
    out.root.scaleX = 1.03;
    out.root.scaleY = 0.96 + breath * 0.014;
    out.shadow.scaleX = 1.24;
    out.shadow.opacity = 0.25;

    out.body.rot = sway * 1.4;
    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = false;

    const wiggle = Math.sin(t * 2.4) * 3.2;
    out.legL.x = -2;
    out.legL.y = -5;
    out.legL.rot = 62 + wiggle;
    out.legR.x = 2;
    out.legR.y = -5;
    out.legR.rot = -62 - wiggle * 0.9;

    out.armL.x = -1;
    out.armL.y = 1;
    out.armL.rot = 4 + breath * 2.0;
    out.armR.x = 1;
    out.armR.y = 1;
    out.armR.rot = -4 - breath * 2.0;
    out.windX = ribbonSide * 42;
    out.windY = -12;
    out.chainRestScale = 0.35;
  },

  // 2a: 睡眠三段 - 自然侧躺倒下（对照 04 设计稿：丝带侧贴枕地铺开，一手枕脸一手搭身）
  sleep_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 1.05, 0, 1);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const lieSign = ribbonSide > 0 ? 1 : -1;

    const crouch = Math.sin(clamp(p / 0.36, 0, 1) * Math.PI);
    const rollRaw = clamp((p - 0.14) / 0.86, 0, 1);
    const roll = 1 - Math.pow(1 - rollRaw, 3);
    const settle = rollRaw > 0.72 ? Math.sin(((rollRaw - 0.72) / 0.28) * Math.PI) * 1.6 : 0;

    out.turn = lerp(0, 0.14, roll);
    out.suppressEyes = p > 0.24;
    out.armLInFront = roll > 0.3;
    out.armRInFront = roll > 0.3;

    out.root.x = lerp(0, -lieSign * 72, roll);
    out.root.y = lerp(0, -55, roll) + crouch * 6 - settle;
    out.root.rot = lerp(0, lieSign * 88, roll) + lieSign * settle * 0.4;
    out.shadow.scaleX = lerp(1, 1.92, roll);
    out.shadow.opacity = lerp(0.2, 0.26, roll);

    out.body.rot = lerp(0, lieSign * 2.5, roll);
    out.face.y = lerp(0, 1.5, roll);

    out.legL.rot = lerp(0, 8, roll) - crouch * 5;
    out.legL.x = lerp(0, -5, roll);
    out.legL.y = lerp(0, 2, roll) - crouch * 2;
    out.legR.rot = lerp(0, -6, roll) + crouch * 5;
    out.legR.x = lerp(0, -3, roll);
    out.legR.y = lerp(0, -3, roll) - crouch * 2;

    out.armL.rot = lerp(0, -66, roll);
    out.armL.x = lerp(0, 8, roll);
    out.armL.y = lerp(0, 4, roll);
    out.armR.rot = lerp(0, -108, roll);
    out.armR.x = lerp(0, -6, roll);
    out.armR.y = lerp(0, -4, roll);

    out.windX = lerp(0, 160, roll);
    out.windY = lerp(0, 300, roll);
    out.chainRestScale = lerp(1, 0.3, roll);
    out.gravityScale = lerp(1, 1.35, roll);
    if (p >= 1) out.nextPose = 'sleep';
  },

  // 2b: 睡眠循环（对照 04 设计稿：整片水平侧躺，丝带沿地板下缘向左侧长铺展开，呼吸轻微起伏）
  sleep(ctx, out) {
    const t = ctx.time;
    const slowBreath = Math.sin(t * 1.25);
    const breathLag = Math.sin(t * 1.25 - 0.65);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const lieSign = ribbonSide > 0 ? 1 : -1;

    out.turn = 0.14;
    out.suppressEyes = true;
    out.armLInFront = true;
    out.armRInFront = true;

    out.root.x = -lieSign * 72;
    out.root.y = -55;
    out.root.rot = lieSign * 88 + slowBreath * 0.8;
    out.shadow.scaleX = 1.92 + slowBreath * 0.04;
    out.shadow.opacity = 0.26;

    out.body.y = slowBreath * 1.0;
    out.body.rot = lieSign * 2.5 + slowBreath * 1.4;
    out.body.scaleY = 1 + slowBreath * 0.015;
    out.face.y = 1.5 + breathLag * 0.8;

    out.legL.rot = 8 + breathLag * 1.6;
    out.legL.x = -5;
    out.legL.y = 2;
    out.legR.rot = -6 + breathLag * 2.0;
    out.legR.x = -3;
    out.legR.y = -3;

    out.armL.rot = -66 + breathLag * 2.2;
    out.armL.x = 8;
    out.armL.y = 4 - breathLag * 0.6;
    out.armR.rot = -108 + slowBreath * 1.2;
    out.armR.x = -6;
    out.armR.y = -4;

    out.windX = 160;
    out.windY = 300;
    out.chainRestScale = 0.3;
    out.gravityScale = 1.35;
  },

  // 2c: 醒来
  sleep_wake(ctx, out) {
    const p = clamp(ctx.poseTime / 1.0, 0, 1);
    const rise = clamp(p / 0.68, 0, 1);
    const ease = 1 - Math.pow(1 - rise, 3);
    const stretch = Math.sin(clamp((p - 0.36) / 0.56, 0, 1) * Math.PI);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const lieSign = ribbonSide > 0 ? 1 : -1;

    out.turn = lerp(0.14, 0, ease);
    out.suppressEyes = p < 0.28;
    if (p < 0.45) {
      out.armLInFront = true;
      out.armRInFront = true;
    }

    out.root.x = lerp(-lieSign * 72, 0, ease);
    out.root.y = lerp(-55, 0, ease) - stretch * 5;
    out.root.rot = lerp(lieSign * 88, 0, ease);
    out.shadow.scaleX = lerp(1.92, 1, ease);
    out.shadow.opacity = lerp(0.26, 0.2, ease);

    out.body.rot = lerp(lieSign * 2.5, 0, ease) - stretch * 5;
    out.body.scaleY = 1 + stretch * 0.03;
    out.face.y = lerp(1.5, 0, ease) - stretch * 1.5;

    out.legL.rot = lerp(8, 0, ease);
    out.legL.x = lerp(-5, 0, ease);
    out.legL.y = lerp(2, 0, ease);
    out.legR.rot = lerp(-6, 0, ease);
    out.legR.x = lerp(-3, 0, ease);
    out.legR.y = lerp(-3, 0, ease);

    out.armL.rot = lerp(-66, 0, ease) + stretch * 68;
    out.armL.x = lerp(8, 0, ease);
    out.armL.y = lerp(4, 0, ease);
    out.armR.rot = lerp(-108, 0, ease) - stretch * 68;
    out.armR.x = lerp(-6, 0, ease);
    out.armR.y = lerp(-4, 0, ease);

    out.windX = lerp(160, ribbonSide * 80, ease);
    out.windY = lerp(220 * (1 - rise), 0, rise);
    out.chainRestScale = lerp(0.02, 1, ease);
    out.gravityScale = lerp(1.35, 1, ease);
    if (p >= 1) out.nextPose = 'stand';
  },

  // 3: 被拎起（通用顶部挂点单摆悬吊：根据不同宠物 rig 自动计算吊点高度）
  drag(ctx, out) {
    const t = ctx.time;
    const dangle = Math.sin(t * 5.2);
    const kick = Math.sin(t * 10.5);
    const vx = clamp(ctx.externalVx, -650, 650);
    const vy = clamp(ctx.externalVy, -650, 650);

    const swingDeg = clamp(-vx * 0.055 * ctx.facing, -26, 26) + dangle * 5.5;
    const rad = (swingDeg * Math.PI) / 180;
    const hangH = ctx.hangHeight ?? 155;

    out.turn = 0.06;
    out.root.x = hangH * Math.sin(rad);
    out.root.y = -24 + hangH * (1 - Math.cos(rad)) * 0.45;
    out.root.rot = swingDeg;
    out.root.scaleX = 0.94;
    out.root.scaleY = 1.09;
    out.shadow.scaleX = 0.46;
    out.shadow.opacity = 0.07;

    out.body.y = 2.0;
    out.body.rot = clamp(-vx * 0.025 * ctx.facing, -12, 12) - swingDeg * 0.18;

    out.legL.y = 2;
    out.legL.rot = -10 + kick * 16;
    out.legR.y = 2;
    out.legR.rot = 10 - kick * 16;

    out.armL.rot = -14 + Math.sin(t * 8.5) * 12;
    out.armR.rot = 14 - Math.sin(t * 8.5) * 12;

    out.gravityScale = 1.55;
    out.windX = -vx * ctx.facing * 1.35;
    out.windY = -vy * 1.05;
  },

  // 4: 贴边爬（双手交替前抓高边 + 抬膝踩踏墙缘）
  climb(ctx, out) {
    const t = ctx.time * 6.2;
    const s = Math.sin(t);
    const c = Math.cos(t);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.8;
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.y = -8 + Math.abs(s) * -5;
    out.root.rot = fwd * 6 + s * 3.5;
    out.shadow.scaleX = 0.65;
    out.shadow.opacity = 0.1;

    out.body.rot = -s * 4.5;
    if (ribbonSide >= 0) {
      out.armL.rot = 88 + s * 22;
      out.armL.x = -5;
      out.armL.y = -4 - Math.max(0, s) * 8;
      out.armR.rot = 138 - s * 18;
      out.armR.x = -24;
      out.armR.y = -15 - Math.max(0, -s) * 8;
    } else {
      out.armR.rot = -88 - s * 22;
      out.armR.x = 5;
      out.armR.y = -4 - Math.max(0, s) * 8;
      out.armL.rot = -138 + s * 18;
      out.armL.x = 24;
      out.armL.y = -15 - Math.max(0, -s) * 8;
    }
    const liftL = Math.max(0, -c);
    const liftR = Math.max(0, c);
    out.legL.rot = -fwd * (28 + liftL * 24);
    out.legL.y = -6 - liftL * 8;
    out.legR.rot = -fwd * (28 + liftR * 24);
    out.legR.y = -6 - liftR * 8;
    out.windX = ribbonSide * 30;
    out.windY = 160;
    out.gazeOverrideX = ctx.facing * 32;
    out.gazeOverrideY = -48;
    out.gazeReason = 'pose';
  },

  // 5: 跳（蓄力→腾空→自动衔接落地缓冲→站立，控制在画框安全高度内）
  jump(ctx, out) {
    const p = clamp(ctx.poseTime / 0.88, 0, 1);
    if (p < 0.22) {
      const c = Math.sin((p / 0.22) * Math.PI * 0.5);
      out.root.y = c * 11;
      out.root.scaleX = 1 + c * 0.14;
      out.root.scaleY = 1 - c * 0.16;
      out.shadow.scaleX = 1 + c * 0.16;
      out.armL.rot = -22 * c;
      out.armR.rot = 22 * c;
    } else {
      const air = (p - 0.22) / 0.78;
      const h = Math.sin(air * Math.PI);
      const vel = Math.cos(air * Math.PI);
      out.root.y = -h * 42;
      out.root.scaleX = 1 - Math.abs(vel) * 0.09;
      out.root.scaleY = 1 + Math.abs(vel) * 0.11;
      out.shadow.scaleX = 1 - h * 0.48;
      out.shadow.opacity = 0.2 * (1 - h * 0.6);
      out.armL.rot = 54 * h;
      out.armR.rot = -54 * h;
      out.legL.rot = -14 + air * 26;
      out.legR.rot = 14 - air * 26;
      out.windY = vel * 340;
    }
    if (p >= 1) out.nextPose = 'land';
  },

  // 6: 掉落（高空自由落体，四肢惊慌乱挥、丝带朝上猛吹）
  fall(ctx, out) {
    const t = ctx.time;
    const flail = Math.sin(t * 16);
    out.turn = 0.12;
    out.root.y = Math.sin(t * 6) * 3;
    out.root.rot = flail * 7;
    out.root.scaleX = 0.92;
    out.root.scaleY = 1.09;
    out.shadow.scaleX = 0.48;
    out.shadow.opacity = 0.07;

    out.body.rot = -flail * 4;
    out.armL.rot = 68 + flail * 18;
    out.armR.rot = -68 + flail * 18;
    out.legL.rot = flail * 24;
    out.legR.rot = -flail * 24;
    out.windY = -580;
    out.windX = 80;
    out.gazeOverrideX = 0;
    out.gazeOverrideY = 58;
    out.gazeReason = 'pose';
  },

  // 7: 落地（受 landingImpact 0~100 控制冲击力度，播完回 stand）
  land(ctx, out) {
    const impact = clamp((ctx.landingImpact ?? 50) / 100, 0.1, 1);
    const dur = lerp(0.35, 0.72, impact);
    const p = clamp(ctx.poseTime / dur, 0, 1);
    const env = Math.exp(-5.2 * p) * Math.sin(p * Math.PI * 2.6);
    const squash = Math.sin(clamp(p / 0.38, 0, 1) * Math.PI) * impact;

    out.root.y = squash * 20;
    out.root.scaleX = 1 + squash * 0.34 - env * 0.08 * impact;
    out.root.scaleY = 1 - squash * 0.32 + env * 0.08 * impact;
    out.shadow.scaleX = 1 + squash * 0.42;
    out.shadow.opacity = 0.22 + squash * 0.12;

    out.body.rot = squash * 8;
    out.armL.rot = -squash * 45;
    out.armR.rot = squash * 45;
    out.legL.y = -squash * 8;
    out.legR.y = -squash * 8;
    out.windY = squash * 380;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 8: 被抛飞（围绕身体中心在空中翻滚旋转，倒立时也保持离地安全高度不穿地）
  toss(ctx, out) {
    const t = ctx.time;
    const rad = t * 6.5;
    const deg = (rad * 180) / Math.PI;
    const pivotHeight = 96;
    out.turn = 0.15;
    out.root.y = -28 - pivotHeight * (1 - Math.cos(rad)) + Math.sin(t * 4.5) * 6;
    out.root.x = -pivotHeight * Math.sin(rad);
    out.root.rot = deg;
    out.root.scaleX = 0.96;
    out.root.scaleY = 1.04;
    out.shadow.scaleX = 0.42;
    out.shadow.opacity = 0.07;

    out.armL.rot = 55;
    out.armR.rot = -55;
    out.legL.rot = 22;
    out.legR.rot = -22;
    out.windX = Math.cos(rad) * 420;
    out.windY = -Math.sin(rad) * 420 - 180;
  },

  // 9: 扒边探头（侧身紧靠边缘扒手稳住，倾斜身体往下探出半个身子好奇张望）
  peek(ctx, out) {
    const t = ctx.time;
    const bob = Math.sin(t * 2.3);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    out.turn = 0.48;
    out.farLegFaceFwd = true;
    out.root.y = 12 + bob * 2.5;
    out.root.rot = fwd * (20 + Math.sin(t * 1.4) * 3);
    out.shadow.scaleX = 0.72;
    out.shadow.opacity = 0.14;

    out.body.rot = fwd * 5 + bob * 1.8;
    if (ribbonSide >= 0) {
      out.armLInFront = true;
      out.armL.x = -6;
      out.armL.y = 2;
      out.armL.rot = 28 + bob * 4;
    } else {
      out.armRInFront = true;
      out.armR.x = 6;
      out.armR.y = 2;
      out.armR.rot = -28 - bob * 4;
    }
    out.legL.rot = -fwd * 24;
    out.legL.y = -8;
    out.legR.rot = -fwd * 6;
    out.legR.y = -4;
    out.gazeOverrideX = ctx.facing * 72;
    out.gazeOverrideY = 18 + Math.sin(t * 1.8) * 14;
    out.gazeReason = 'pose';
  },

  // 10: 专注阅读（舒适坐稳或微屈前倾，双手从两侧向胸前抱弯捧住虚空书本，眼神左右均匀扫读）
  read(ctx, out) {
    const t = ctx.time;
    const scan = ((t * 0.65) % 1) * 2 - 1;
    const nod = Math.sin(t * 2.4);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    out.turn = 0.12;
    out.root.y = 14;
    out.root.scaleX = 1.03;
    out.root.scaleY = 0.96;
    out.body.rot = fwd * 3 + nod * 1.8;
    out.face.y = 3.0;
    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;
    out.legL.x = -3;
    out.legL.y = -8;
    out.legL.rot = -fwd * 78;
    out.legR.x = -12;
    out.legR.y = -6;
    out.legR.rot = -fwd * 56;
    // 双臂向内环抱捧书于胸前
    out.armL.rot = -104 + nod * 3;
    out.armL.x = 2;
    out.armL.y = 4;
    out.armR.rot = 104 - nod * 3;
    out.armR.x = -2;
    out.armR.y = 4;
    out.windX = ribbonSide * 58;
    out.windY = -12;
    out.gazeOverrideX = scan * 70;
    out.gazeOverrideY = 48;
    out.gazeReason = 'pose';
    out.chainRestScale = 0.35;
  },

  // 11: 打哈欠 + 伸懒腰（双臂高举舒展过肩 + 惊呼张嘴联动）
  yawn_stretch(ctx, out) {
    const p = clamp(ctx.poseTime / 2.1, 0, 1);
    const stretch = Math.sin(clamp((p - 0.08) / 0.74, 0, 1) * Math.PI);
    out.suppressEyes = stretch > 0.28;
    if (stretch > 0.35) out.mouthOverride = 'surprised';
    out.root.y = -stretch * 8;
    out.root.scaleX = 1 - stretch * 0.08;
    out.root.scaleY = 1 + stretch * 0.14;
    out.body.rot = -stretch * 8;
    out.armL.rot = stretch * 124;
    out.armL.y = -stretch * 6;
    out.armR.rot = -stretch * 124;
    out.armR.y = -stretch * 6;
    out.legL.rot = stretch * 8;
    out.legR.rot = -stretch * 8;
    out.shadow.scaleX = 1 - stretch * 0.12;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 12: 四处看（大幅左右转身张望）
  look_around(ctx, out) {
    const t = ctx.time;
    const scan = Math.sin(t * 1.7);
    out.turn = Math.abs(scan) * 0.44;
    out.body.rot = scan * 9;
    out.face.x = scan * 6;
    out.face.y = Math.cos(t * 3.4) * 2.0;
    out.gazeOverrideX = scan * 88;
    out.gazeOverrideY = -10;
    out.gazeReason = 'pose';
    out.armL.rot = 18 + scan * 18;
    out.armR.rot = -18 + scan * 18;
  },

  // 13: 微风飘舞（书签精灵专属：纸片轻盈被风托起摇曳）
  flutter(ctx, out) {
    const t = ctx.time;
    const floatY = Math.sin(t * 2.8);
    const sway = Math.sin(t * 1.9);
    out.turn = Math.abs(sway) * 0.28;
    out.root.y = -18 + floatY * 7;
    out.root.rot = sway * 14;
    out.shadow.scaleX = 0.65 - floatY * 0.08;
    out.shadow.opacity = 0.1;
    out.body.rot = -sway * 8;
    out.armL.rot = 54 + sway * 18;
    out.armR.rot = -54 + sway * 18;
    out.legL.rot = sway * 14;
    out.legR.rot = -sway * 10;
    out.windX = sway * 260;
    out.windY = -130;
  },

  // 14: 开心蹦（对照 04 设计稿：欢呼雀跃大字张臂跃起 + 曲腿俏皮踢蹬）
  happy_hop(ctx, out) {
    const t = ctx.time * 7.2;
    const hop = Math.abs(Math.sin(t));
    const sway = Math.sin(t * 0.5);
    out.turn = 0.08;
    out.root.y = -8 - hop * 24;
    out.root.rot = sway * 6.5;
    out.root.scaleX = 1 - (hop - 0.5) * 0.1;
    out.root.scaleY = 1 + (hop - 0.5) * 0.12;
    out.shadow.scaleX = 0.92 - hop * 0.34;
    out.shadow.opacity = 0.18 * (1 - hop * 0.5);
    out.armL.rot = 104 + hop * 18;
    out.armR.rot = -104 - hop * 18;
    out.legL.rot = -22 - hop * 20 + sway * 10;
    out.legL.y = -5 - hop * 6;
    out.legR.rot = 22 + hop * 20 - sway * 10;
    out.legR.y = -5 - hop * 6;
    out.windY = -hop * 200;
  },

  // 15: 受惊（瞬间弹起微颤，播完顺滑回正）
  startle(ctx, out) {
    const p = clamp(ctx.poseTime / 0.85, 0, 1);
    const jump = Math.sin(clamp(p / 0.45, 0, 1) * Math.PI);
    const shiver = Math.sin(ctx.time * 48) * (1 - p);

    if (jump > 0.28) out.mouthOverride = 'surprised';
    out.root.y = -jump * 24;
    out.root.x = shiver * 4;
    out.root.scaleX = 1 - jump * 0.13;
    out.root.scaleY = 1 + jump * 0.16;
    out.shadow.scaleX = 1 - jump * 0.36;
    out.body.rot = shiver * 6;
    out.armL.rot = 78 * Math.max(jump, 0.45 * (1 - p));
    out.armR.rot = -78 * Math.max(jump, 0.45 * (1 - p));
    out.legL.rot = -16 * jump;
    out.legR.rot = 16 * jump;
    out.windY = -jump * 280;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 16: 挥手打招呼（高举小手欢快招手）
  wave(ctx, out) {
    const t = ctx.time;
    const wave = Math.sin(t * 11);
    const bob = Math.sin(t * 5.5);
    out.turn = 0.08;
    out.root.y = -Math.abs(bob) * 5;
    out.body.rot = -5 + wave * 3;
    out.armL.rot = 114 + wave * 24;
    out.armL.y = -4;
    out.armR.rot = -6 + bob * 4;
  },

  // 17a: 梳理进入（对照 04 设计稿：坐地前伸双腿、一臂曲起至嘴边微笑准备舔毛）
  groom_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.48, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0, 0.16, ease);
    out.root.y = lerp(0, 14, ease);
    out.root.scaleX = lerp(1, 1.03, ease);
    out.root.scaleY = lerp(1, 0.96, ease);
    out.shadow.scaleX = lerp(1, 1.24, ease);
    out.shadow.opacity = lerp(0.2, 0.25, ease);

    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;
    out.suppressedEyeStyle = 'closed_happy';

    out.legL.x = lerp(0, -5, ease);
    out.legL.y = lerp(0, -9, ease);
    out.legL.rot = lerp(0, -fwd * 82, ease);
    out.legR.x = lerp(0, 6, ease);
    out.legR.y = lerp(0, -7, ease);
    out.legR.rot = lerp(0, -fwd * 75, ease);

    out.body.rot = lerp(0, fwd * 4, ease);
    out.face.y = lerp(0, 2.0, ease);

    if (ribbonSide >= 0) {
      out.armL.x = lerp(0, 4, ease);
      out.armL.y = lerp(0, -6, ease);
      out.armL.rot = lerp(0, -134, ease);
      out.armR.x = lerp(0, 1, ease);
      out.armR.y = lerp(0, 1, ease);
      out.armR.rot = lerp(0, 6, ease);
    } else {
      out.armR.x = lerp(0, -4, ease);
      out.armR.y = lerp(0, -6, ease);
      out.armR.rot = lerp(0, 134, ease);
      out.armL.x = lerp(0, -1, ease);
      out.armL.y = lerp(0, 1, ease);
      out.armL.rot = lerp(0, -6, ease);
    }
    out.gazeOverrideX = ribbonSide * 26 * ease;
    out.gazeOverrideY = 30 * ease;
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'groom';
  },

  // 17b: 梳理循环（对照 04 设计稿：笑弯弯眼 ^ ^、一臂自然撑地、一臂抬向嘴边舔爪）
  groom(ctx, out) {
    const t = ctx.time;
    const slow = t * 2.2;
    const lick = Math.sin(slow) * 0.5 + 0.5;
    const dip = Math.pow(Math.max(0, Math.sin(slow)), 1.4);
    const breath = Math.sin(t * 1.6);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.16 + lick * 0.03;
    out.root.y = 14;
    out.root.scaleX = 1.03 + breath * 0.01;
    out.root.scaleY = 0.96 - breath * 0.01;
    out.shadow.scaleX = 1.24;
    out.shadow.opacity = 0.25;

    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;
    out.suppressEyes = true;
    out.suppressedEyeStyle = 'closed_happy';

    out.legL.x = -5;
    out.legL.y = -9;
    out.legL.rot = -fwd * (82 + breath * 2.0);
    out.legR.x = 6;
    out.legR.y = -7;
    out.legR.rot = -fwd * (75 - breath * 2.0);

    out.body.rot = fwd * (5.5 + dip * 3.0);
    out.face.y = 3.0 + dip * 2.0;

    if (ribbonSide >= 0) {
      out.armL.x = 4 + lick * 3;
      out.armL.y = -6 - lick * 4;
      out.armL.rot = -134 - lick * 8;
      out.armR.x = 1;
      out.armR.y = 1;
      out.armR.rot = 6 - breath * 2.0;
    } else {
      out.armR.x = -4 - lick * 3;
      out.armR.y = -6 - lick * 4;
      out.armR.rot = 134 + lick * 8;
      out.armL.x = -1;
      out.armL.y = 1;
      out.armL.rot = -6 + breath * 2.0;
    }

    out.windX = ribbonSide * (48 + lick * 32);
    out.windY = -12;
    out.chainRestScale = 0.35;
    out.gazeOverrideX = ribbonSide * 30;
    out.gazeOverrideY = 34;
    out.gazeReason = 'pose';
  },

  // 17c: 梳理退出
  groom_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.42, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0.16, 0, ease);
    out.root.y = lerp(14, 0, ease);
    out.root.scaleX = lerp(1.03, 1, ease);
    out.root.scaleY = lerp(0.96, 1, ease);
    out.armLInFront = p < 0.7;
    out.armRInFront = p < 0.7;
    out.farLegFaceFwd = p < 0.5;
    out.suppressedEyeStyle = 'closed_happy';

    out.legL.x = lerp(-5, 0, ease);
    out.legL.y = lerp(-9, 0, ease);
    out.legL.rot = lerp(-fwd * 82, 0, ease);
    out.legR.x = lerp(6, 0, ease);
    out.legR.y = lerp(-7, 0, ease);
    out.legR.rot = lerp(-fwd * 75, 0, ease);

    out.body.rot = lerp(fwd * 4, 0, ease);
    out.face.y = lerp(2.0, 0, ease);

    if (ribbonSide >= 0) {
      out.armL.x = lerp(4, 0, ease);
      out.armL.y = lerp(-6, 0, ease);
      out.armL.rot = lerp(-134, 0, ease);
      out.armR.x = lerp(1, 0, ease);
      out.armR.y = lerp(1, 0, ease);
      out.armR.rot = lerp(6, 0, ease);
    } else {
      out.armR.x = lerp(-4, 0, ease);
      out.armR.y = lerp(-6, 0, ease);
      out.armR.rot = lerp(134, 0, ease);
      out.armL.x = lerp(-1, 0, ease);
      out.armL.y = lerp(1, 0, ease);
      out.armL.rot = lerp(-6, 0, ease);
    }
    if (p >= 1) out.nextPose = 'stand';
  },

  // 18a: 吃喝进入
  eat_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.45, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0, 0.34, ease);
    out.root.y = lerp(0, 15, ease);
    out.root.scaleX = lerp(1, 1.03, ease);
    out.root.scaleY = lerp(1, 0.96, ease);
    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;

    out.legL.x = lerp(0, -5, ease);
    out.legL.y = lerp(0, -9, ease);
    out.legL.rot = lerp(0, -fwd * 80, ease);
    out.legR.x = lerp(0, 6, ease);
    out.legR.y = lerp(0, -7, ease);
    out.legR.rot = lerp(0, -fwd * 74, ease);

    out.body.rot = lerp(0, fwd * 6, ease);
    out.face.y = lerp(0, 3.0, ease);
    out.face.x = lerp(0, fwd * 3, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(0, -92, ease);
      out.armL.x = lerp(0, 6, ease);
      out.armL.y = lerp(0, 14, ease);
      out.armR.rot = lerp(0, 6, ease);
      out.armR.x = lerp(0, 2, ease);
      out.armR.y = lerp(0, -2, ease);
    } else {
      out.armR.rot = lerp(0, 92, ease);
      out.armR.x = lerp(0, -6, ease);
      out.armR.y = lerp(0, 14, ease);
      out.armL.rot = lerp(0, -6, ease);
      out.armL.x = lerp(0, -2, ease);
      out.armL.y = lerp(0, -2, ease);
    }

    out.gazeOverrideX = ctx.facing * 42 * ease;
    out.gazeOverrideY = 46 * ease;
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'eat';
  },

  // 18b: 吃喝循环（小爪在嘴下方送食不挡眼，满足咀嚼）
  eat(ctx, out) {
    const t = ctx.time;
    const feed = Math.sin(t * 2.6) * 0.5 + 0.5;
    const chew = Math.abs(Math.sin(t * 7.8)) * (1 - feed * 0.6);
    const bitePeak = Math.pow(feed, 2.2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.34;
    out.root.y = 15;
    out.root.scaleX = 1.03 + chew * 0.025;
    out.root.scaleY = 0.96 - chew * 0.025;
    out.armLInFront = true;
    out.armRInFront = true;
    out.farLegFaceFwd = true;

    out.legL.x = -5;
    out.legL.y = -9;
    out.legL.rot = -fwd * 80;
    out.legR.x = 6;
    out.legR.y = -7;
    out.legR.rot = -fwd * 74;

    out.body.rot = fwd * (6 + bitePeak * 5 + chew * 2.5);
    out.face.y = 3.0 + bitePeak * 3.0 + chew * 2.0;
    out.face.x = fwd * 3;

    if (ribbonSide >= 0) {
      out.armL.rot = -92 - feed * 10;
      out.armL.x = 6 + feed * 2;
      out.armL.y = 14 - feed * 4;
      out.armR.rot = 6 + bitePeak * 8;
      out.armR.x = 2;
      out.armR.y = -2;
    } else {
      out.armR.rot = 92 + feed * 10;
      out.armR.x = -6 - feed * 2;
      out.armR.y = 14 - feed * 4;
      out.armL.rot = -6 - bitePeak * 8;
      out.armL.x = -2;
      out.armL.y = -2;
    }

    if (bitePeak > 0.65) out.mouthOverride = 'surprised';
    else if (chew > 0.45) out.mouthOverride = 'happy';

    out.windX = ribbonSide * (68 + chew * 18);
    out.windY = -12;
    out.chainRestScale = 0.35;
    out.gazeOverrideX = ctx.facing * 45;
    out.gazeOverrideY = 48;
    out.gazeReason = 'pose';
  },

  // 18c: 吃喝退出
  eat_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.44, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0.34, 0, ease);
    out.root.y = lerp(15, 0, ease);
    out.root.scaleX = lerp(1.03, 1, ease);
    out.root.scaleY = lerp(0.96, 1, ease);
    out.armLInFront = p < 0.7;
    out.armRInFront = p < 0.7;
    out.farLegFaceFwd = p < 0.5;

    out.legL.x = lerp(-5, 0, ease);
    out.legL.y = lerp(-9, 0, ease);
    out.legL.rot = lerp(-fwd * 80, 0, ease);
    out.legR.x = lerp(6, 0, ease);
    out.legR.y = lerp(-7, 0, ease);
    out.legR.rot = lerp(-fwd * 74, 0, ease);

    out.body.rot = lerp(fwd * 6, 0, ease);
    out.face.y = lerp(3.0, 0, ease);
    out.face.x = lerp(fwd * 3, 0, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(-92, 0, ease);
      out.armL.x = lerp(6, 0, ease);
      out.armL.y = lerp(14, 0, ease);
      out.armR.rot = lerp(6, 0, ease);
      out.armR.x = lerp(2, 0, ease);
      out.armR.y = lerp(-2, 0, ease);
    } else {
      out.armR.rot = lerp(92, 0, ease);
      out.armR.x = lerp(-6, 0, ease);
      out.armR.y = lerp(14, 0, ease);
      out.armL.rot = lerp(-6, 0, ease);
      out.armL.x = lerp(-2, 0, ease);
      out.armL.y = lerp(-2, 0, ease);
    }
    if (p >= 1) out.nextPose = 'stand';
  },

  // 19a: 韵律弹跳进入（微屈蓄节拍，准备开心大字蹦跳）
  bounce_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.28, 0, 1);
    const c = Math.sin(p * Math.PI * 0.5);

    out.root.y = 8 * c;
    out.root.scaleX = 1 + 0.08 * c;
    out.root.scaleY = 1 - 0.1 * c;
    out.legL.y = -5 * c;
    out.legR.y = -5 * c;
    out.armL.rot = -16 * c;
    out.armR.rot = 16 * c;
    if (p >= 1) out.nextPose = 'bounce';
  },

  // 19b: 韵律弹跳循环（对照 04 设计稿：张臂上举 45~60° 轻快跳跃 + 双脚凌空俏皮曲踢）
  bounce(ctx, out) {
    const phase = ctx.time * 6.8;
    const hop = Math.abs(Math.sin(phase));
    const sway = Math.sin(phase * 0.5);

    out.turn = Math.abs(sway) * 0.1;
    out.root.y = -8 - hop * 24;
    out.root.rot = sway * 5.0;
    out.root.scaleX = 1 - (hop - 0.35) * 0.08;
    out.root.scaleY = 1 + (hop - 0.35) * 0.1;
    out.shadow.scaleX = 0.92 - hop * 0.34;
    out.shadow.opacity = 0.2 * (1 - hop * 0.48);

    out.body.rot = -sway * 4;
    out.armL.rot = 102 + hop * 18;
    out.armR.rot = -102 - hop * 18;
    out.legL.rot = -20 - hop * 20 + sway * 7;
    out.legL.y = -5 - hop * 6;
    out.legR.rot = 20 + hop * 20 - sway * 7;
    out.legR.y = -5 - hop * 6;
    out.windY = (0.25 - hop) * 240;
  },

  // 19c: 韵律弹跳退出
  bounce_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.34, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const hop = (1 - ease) * Math.sin(p * Math.PI) * 8;

    out.root.y = -hop;
    out.root.scaleX = lerp(1.04, 1, ease);
    out.root.scaleY = lerp(0.96, 1, ease);
    out.armL.rot = lerp(64, 0, ease);
    out.armR.rot = lerp(-64, 0, ease);
    out.legL.rot = lerp(-14, 0, ease);
    out.legR.rot = lerp(14, 0, ease);
    if (p >= 1) out.nextPose = 'stand';
  },

  // 20a: 扑进入（对照 04 设计稿：3/4 清晰瞪眼压低前倾蓄力、远手前探、近手收腰准备）
  pounce_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.56, 0, 1);
    const c = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;
    const wiggle = Math.sin(p * Math.PI * 5) * clamp((p - 0.16) / 0.84, 0, 1);

    out.turn = lerp(0, 0.48, c);
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.x = -worldFwd * 14 * c;
    out.root.y = 14 * c;
    out.root.rot = fwd * (18 * c);
    out.root.scaleX = 1 + 0.06 * c;
    out.root.scaleY = 1 - 0.1 * c;
    out.shadow.scaleX = 1 + 0.24 * c;

    out.legL.y = -12 * c;
    out.legR.y = -10 * c;
    out.legL.rot = -fwd * 38 * c;
    out.legR.rot = -fwd * 28 * c;

    out.body.rot = fwd * 6 * c + wiggle * 4;
    out.face.y = 3 * c;
    out.face.x = fwd * 3 * c;

    if (ribbonSide >= 0) {
      out.armLInFront = true;
      out.armL.rot = 68 * c;
      out.armL.x = -6 * c;
      out.armL.y = 2 * c;
      out.armRInFront = false;
      out.armR.rot = 152 * c;
      out.armR.x = -16 * c;
      out.armR.y = -2 * c;
    } else {
      out.armRInFront = true;
      out.armR.rot = -68 * c;
      out.armR.x = 6 * c;
      out.armR.y = 2 * c;
      out.armLInFront = false;
      out.armL.rot = -152 * c;
      out.armL.x = 16 * c;
      out.armL.y = -2 * c;
    }

    out.mouthOverride = 'angry';
    out.windX = ribbonSide * 110 * c;
    out.gazeOverrideX = worldFwd * 88;
    out.gazeOverrideY = 26;
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'pounce';
  },

  // 20b: 扑中段（清晰真侧面腾空前扑，零重影）
  pounce(ctx, out) {
    const p = clamp(ctx.poseTime / 0.52, 0, 1);
    const air = Math.sin(p * Math.PI);
    const fwdEase = Math.sin(p * Math.PI * 0.5);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;

    out.turn = 0.88;
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.x = lerp(-worldFwd * 12, worldFwd * 34, fwdEase);
    out.root.y = lerp(14, 0, clamp(p / 0.16, 0, 1)) - air * 44;
    out.root.rot = fwd * lerp(18, 30, p);
    out.root.scaleX = 1 - air * 0.06;
    out.root.scaleY = 1 + air * 0.12;
    out.shadow.scaleX = 1 - air * 0.48;
    out.shadow.opacity = 0.2 * (1 - air * 0.6);

    out.body.rot = fwd * lerp(6, 10, p);
    out.face.x = fwd * 3;

    if (ribbonSide >= 0) {
      out.armLInFront = true;
      out.armL.rot = 64 + 18 * air;
      out.armL.x = -6;
      out.armL.y = -4;
      out.armR.rot = 176 + 12 * air;
      out.armR.x = -14;
    } else {
      out.armRInFront = true;
      out.armR.rot = -64 - 18 * air;
      out.armR.x = 6;
      out.armR.y = -4;
      out.armL.rot = -176 - 12 * air;
      out.armL.x = 14;
    }

    out.legL.y = -10 * air;
    out.legR.y = -10 * air;
    out.legL.rot = -fwd * 38 * air;
    out.legR.rot = -fwd * 24 * air;

    out.mouthOverride = 'happy';
    out.windX = ribbonSide * 860;
    out.windY = Math.cos(p * Math.PI) * 320;
    out.gazeOverrideX = worldFwd * 90;
    out.gazeOverrideY = lerp(-6, 36, p);
    out.gazeReason = 'pose';
    if (p >= 1) out.nextPose = 'pounce_exit';
  },

  // 20c: 扑退出（清晰 3/4 趴地按爪，不沉穿地面线，再轻快起立回站立）
  pounce_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 1.38, 0, 1);
    const landCurve = clamp(p / 0.16, 0, 1);
    const pressPulse = Math.sin(clamp((p - 0.04) / 0.2, 0, 1) * Math.PI);
    const returnPhase = clamp((p - 0.72) / 0.28, 0, 1);
    const easeBack = 1 - Math.pow(1 - returnPhase, 2);
    const holdWeight = Math.sin(landCurve * Math.PI * 0.5) * (1 - easeBack);
    const pat = Math.sin(clamp((p - 0.2) / 0.5, 0, 1) * Math.PI * 2) * (1 - returnPhase);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;
    const hopLift = Math.sin(returnPhase * Math.PI) * 4;

    out.turn = lerp(0.46, 0, easeBack);
    out.showFarArm = p < 0.72;
    out.farLegFaceFwd = p < 0.72;
    out.root.x = lerp(worldFwd * 34, 0, easeBack);
    out.root.y = lerp(0, 8, Math.sin(landCurve * Math.PI * 0.5)) * (1 - easeBack) + pressPulse * 2 - hopLift;
    out.root.rot = lerp(lerp(28, 16, landCurve) * fwd, 0, easeBack) + fwd * pat * 1.6;
    out.root.scaleX = (1 + holdWeight * 0.08) * (1 - easeBack * 0.02);
    out.root.scaleY = (1 - holdWeight * 0.1) * (1 + easeBack * 0.02);
    out.shadow.scaleX = 1 + holdWeight * 0.28;

    out.legL.y = -14 * holdWeight - hopLift * 0.25;
    out.legR.y = -12 * holdWeight - hopLift * 0.25;
    out.legL.rot = -fwd * 28 * holdWeight;
    out.legR.rot = -fwd * 18 * holdWeight;

    out.body.rot = lerp(fwd * 8, 0, easeBack) + fwd * pat * 3.0;
    out.face.y = 3.0 * holdWeight;
    out.face.x = fwd * 3 * holdWeight;

    if (ribbonSide >= 0) {
      out.armLInFront = p < 0.75;
      out.armL.rot = lerp(48, 0, easeBack) + pat * 9;
      out.armL.x = lerp(2, 0, easeBack);
      out.armR.rot = lerp(168, 0, easeBack);
      out.armR.x = lerp(-14, 0, easeBack);
    } else {
      out.armRInFront = p < 0.75;
      out.armR.rot = lerp(-48, 0, easeBack) - pat * 9;
      out.armR.x = lerp(-2, 0, easeBack);
      out.armL.rot = lerp(-168, 0, easeBack);
      out.armL.x = lerp(14, 0, easeBack);
    }

    if (p < 0.82) out.mouthOverride = 'cat';
    if (p < 0.76) {
      out.gazeOverrideX = worldFwd * 78;
      out.gazeOverrideY = 38;
      out.gazeReason = 'pose';
    }
    out.windX = ribbonSide * (pressPulse * 240 + pat * 160);
    out.windY = pressPulse * 210 - pat * 60;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 21a: 侧身贴边攀爬（双手交替向前探抓墙边 + 双膝蹬墙上爬）
  climb_edge(ctx, out) {
    const phase = ctx.climbPhase ?? ctx.time * 6.4;
    const s = Math.sin(phase);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const isDown = ctx.externalVy > 10;

    out.turn = 0.8;
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.y = -4 - Math.abs(s) * 4;
    out.root.rot = fwd * 6 + s * 2.8;
    out.shadow.scaleX = 0.56;
    out.shadow.opacity = 0.08;

    out.body.rot = fwd * 4 - s * 4;
    out.face.x = fwd * 3;

    if (ribbonSide >= 0) {
      out.armL.rot = 90 + s * 22;
      out.armL.x = -5;
      out.armL.y = -4 - Math.max(0, s) * 8;
      out.armR.rot = 140 - s * 18;
      out.armR.x = -24;
      out.armR.y = -16 - Math.max(0, -s) * 8;
    } else {
      out.armR.rot = -90 - s * 22;
      out.armR.x = 5;
      out.armR.y = -4 - Math.max(0, s) * 8;
      out.armL.rot = -140 + s * 18;
      out.armL.x = 24;
      out.armL.y = -16 - Math.max(0, -s) * 8;
    }

    const liftL = Math.max(0, -s);
    const liftR = Math.max(0, s);
    out.legL.rot = -fwd * (32 + liftL * 24);
    out.legL.y = -6 - liftL * 8;
    out.legR.rot = -fwd * (32 + liftR * 24);
    out.legR.y = -6 - liftR * 8;

    out.windX = ribbonSide * 30;
    out.windY = isDown ? -110 : 170;
    out.gazeOverrideX = ctx.facing * 36;
    out.gazeOverrideY = isDown ? 58 : -58;
    out.gazeReason = 'pose';
  },

  // 21b: 攀爬停顿/挂壁观望（双手一上一下稳抓墙边观望）
  climb_hold(ctx, out) {
    const breath = Math.sin(ctx.time * 2.2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = 0.8;
    out.showFarArm = true;
    out.farLegFaceFwd = true;
    out.root.y = -4 + breath * 1.5;
    out.root.rot = fwd * 6;
    out.shadow.scaleX = 0.54;
    out.shadow.opacity = 0.08;

    out.body.rot = fwd * 4 - breath * 1.2;
    out.face.x = fwd * 3;

    if (ribbonSide >= 0) {
      out.armL.rot = 88 + breath * 3;
      out.armL.x = -5;
      out.armL.y = -3;
      out.armR.rot = 138;
      out.armR.x = -24;
      out.armR.y = -16;
    } else {
      out.armR.rot = -88 - breath * 3;
      out.armR.x = 5;
      out.armR.y = -3;
      out.armL.rot = -138;
      out.armL.x = 24;
      out.armL.y = -16;
    }

    out.legL.rot = -fwd * 34;
    out.legL.y = -8;
    out.legR.rot = -fwd * 42;
    out.legR.y = -11;

    out.windX = ribbonSide * 24;
    out.windY = 30;
    out.gazeOverrideX = ctx.facing * 30;
    out.gazeOverrideY = -12 + Math.sin(ctx.time * 1.2) * 20;
    out.gazeReason = 'pose';
  },

  // 21c: 翻身上台（撑手提膝干净利落落台上立）
  climb_crest(ctx, out) {
    const p = clamp(ctx.poseTime / 0.4, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const lift = Math.sin(p * Math.PI);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0.86, 0.08, ease);
    out.root.y = lerp(-5, 0, ease) - lift * 12;
    out.root.rot = lerp(fwd * 14, 0, ease);
    out.root.scaleX = 1 + lift * 0.06;
    out.root.scaleY = 1 - lift * 0.05;
    out.shadow.scaleX = lerp(0.56, 1, ease);
    out.shadow.opacity = lerp(0.09, 0.2, ease);

    out.body.rot = lerp(fwd * 8, 0, ease);
    out.legL.y = lerp(-16, 0, ease);
    out.legR.y = lerp(-16, 0, ease);
    out.legL.rot = lerp(-fwd * 20, 0, ease);
    out.legR.rot = lerp(-fwd * 14, 0, ease);

    if (ribbonSide >= 0) {
      out.armL.rot = lerp(-18, 0, ease);
      out.armR.rot = lerp(18, 0, ease);
    } else {
      out.armR.rot = lerp(18, 0, ease);
      out.armL.rot = lerp(-18, 0, ease);
    }

    out.windY = lift * 180;
    if (p >= 1) out.nextPose = 'stand';
  },

  // 22: 隐私捂眼（侧转背对敏感区 + 平静闭眼 + 双手对称抬起挡住视线）
  cover_eyes(ctx, out) {
    const t = ctx.time;
    const p = clamp(ctx.poseTime / 0.26, 0, 1);
    const raise = 1 - Math.pow(1 - p, 2);
    const breath = Math.sin(t * 2.2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;

    out.turn = lerp(0, 0.28, raise);
    out.root.y = 3 * raise + breath * 0.9;
    out.root.scaleX = 1 + 0.015 * raise;
    out.root.scaleY = 1 - 0.025 * raise + breath * 0.006;
    out.shadow.scaleX = 0.96;
    out.shadow.opacity = 0.22;

    out.armLInFront = true;
    out.armRInFront = true;
    out.showFarArm = true;
    out.suppressEyes = true;
    out.suppressedEyeStyle = 'closed_sleepy';
    out.mouthOverride = 'thinking';

    out.body.rot = -fwd * (3.2 * raise);
    out.face.x = fwd * 1.5 * raise;
    out.face.y = 1.5 * raise;

    out.armL.rot = lerp(0, 152, raise) + breath * 1.0;
    out.armL.x = lerp(0, 10 + fwd * 2, raise);
    out.armL.y = lerp(0, 1, raise) + breath * 0.5;

    out.armR.rot = lerp(0, -152, raise) - breath * 1.0;
    out.armR.x = lerp(0, -10 + fwd * 2, raise);
    out.armR.y = lerp(0, 1, raise) + breath * 0.5;

    out.legL.rot = lerp(0, 3, raise);
    out.legR.rot = lerp(0, -3, raise);
    out.windX = ribbonSide * 20;
    out.windY = -6;
  },
  // 22a: 施法蓄力（动作解读：聚力——身体微后仰、双臂回收、丝带被气流扬起，约 0.5s）
  cast_enter(ctx, out) {
    const p = clamp(ctx.poseTime / 0.5, 0, 1);
    const c = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;
    const tremble = Math.sin(p * Math.PI * 6) * c * (1 - p) * 1.6;

    out.turn = lerp(0, 0.34, c);
    out.showFarArm = true;
    out.root.x = -worldFwd * 7 * c;
    out.root.y = 5 * c;
    out.root.rot = -fwd * 7 * c + tremble;
    out.root.scaleX = 1 + 0.03 * c;
    out.root.scaleY = 1 - 0.045 * c;
    out.shadow.scaleX = 1 + 0.12 * c;
    out.body.rot = -fwd * 4 * c;
    out.face.y = -2 * c;
    out.legL.rot = -fwd * 14 * c;
    out.legR.rot = -fwd * 9 * c;
    out.legL.y = -4 * c;
    out.legR.y = -3 * c;
    out.armLInFront = true;
    out.armRInFront = true;
    out.armL.rot = lerp(0, -58, c);
    out.armL.x = -5 * c;
    out.armL.y = 3 * c;
    out.armR.rot = lerp(0, 58, c);
    out.armR.x = 5 * c;
    out.armR.y = 3 * c;
    out.windX = ribbonSide * 160 * c;
    out.windY = -520 * c;
    out.gazeOverrideX = worldFwd * 84;
    out.gazeOverrideY = -6;
    out.gazeReason = 'pose';
    applyCastVariant('enter', p, ctx, out);
    if (p >= 1) out.nextPose = 'cast';
  },

  // 22b: 施法释放（动作解读：放出——前倾推出、双臂向前送出；带 holdMs 时
  // 停留在释放姿态陪互动主体播完，变体动作以约 1.1s 周期轻轻循环）
  cast(ctx, out) {
    const holdSec = clamp(((ctx.castPose && ctx.castPose.holdMs) || 0) / 1000, 0, 6);
    const dur = Math.max(0.55, holdSec);
    const p = clamp(ctx.poseTime / 0.55, 0, 1);
    const variantP = holdSec > 0.55 ? (ctx.poseTime % 1.15) / 1.15 : p;
    const push = Math.sin(clamp(p / 0.42, 0, 1) * Math.PI * 0.5);
    const hold = 1 - clamp((p - 0.55) / 0.45, 0, 1) * 0.35;
    const k = push * hold;
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;

    out.turn = lerp(0.34, 0.5, k);
    out.showFarArm = true;
    out.root.x = lerp(-worldFwd * 7, worldFwd * 12, k);
    out.root.y = lerp(5, -3, k);
    out.root.rot = fwd * lerp(-7, 11, k);
    out.root.scaleX = 1 - 0.025 * k;
    out.root.scaleY = 1 + 0.04 * k;
    out.shadow.scaleX = 1.12 - 0.14 * k;
    out.body.rot = fwd * lerp(-4, 6, k);
    out.face.x = fwd * 2.5 * k;
    out.legL.rot = fwd * 16 * k;
    out.legR.rot = fwd * 8 * k;
    out.armLInFront = true;
    out.armRInFront = true;
    if (ribbonSide >= 0) {
      out.armL.rot = lerp(-58, 96, k);
      out.armL.x = lerp(-5, -9, k);
      out.armL.y = lerp(3, -6, k);
      out.armR.rot = lerp(58, 74, k);
      out.armR.x = lerp(5, -4, k);
      out.armR.y = lerp(3, -3, k);
    } else {
      out.armR.rot = lerp(58, -96, k);
      out.armR.x = lerp(5, 9, k);
      out.armR.y = lerp(3, -6, k);
      out.armL.rot = lerp(-58, -74, k);
      out.armL.x = lerp(-5, 4, k);
      out.armL.y = lerp(3, -3, k);
    }
    out.windX = ribbonSide * lerp(160, 620, k);
    out.windY = lerp(-520, -140, k);
    out.gazeOverrideX = worldFwd * 90;
    out.gazeOverrideY = 2;
    out.gazeReason = 'pose';
    applyCastVariant('cast', variantP, ctx, out);
    if (ctx.poseTime >= dur) out.nextPose = 'cast_exit';
  },

  // 22c: 施法收势（动作解读：收势——缓缓收回双臂、丝带落回，回到站立）
  cast_exit(ctx, out) {
    const p = clamp(ctx.poseTime / 0.5, 0, 1);
    const ease = 1 - Math.pow(1 - p, 2);
    const ribbonSide = ctx.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const worldFwd = ctx.facing < 0 ? -1 : 1;
    const settle = Math.sin(p * Math.PI) * 2.2;

    out.turn = lerp(0.5, 0, ease);
    out.root.x = lerp(worldFwd * 12, 0, ease);
    out.root.y = lerp(-3, 0, ease) + settle * 0.4;
    out.root.rot = fwd * lerp(11, 0, ease);
    out.root.scaleX = lerp(0.975, 1, ease);
    out.root.scaleY = lerp(1.04, 1, ease);
    out.body.rot = fwd * lerp(6, 0, ease);
    out.armLInFront = p < 0.7;
    out.armRInFront = p < 0.7;
    out.armL.rot = lerp(ribbonSide >= 0 ? 96 : -74, 0, ease);
    out.armR.rot = lerp(ribbonSide >= 0 ? 74 : -96, 0, ease);
    out.legL.rot = fwd * lerp(16, 0, ease);
    out.legR.rot = fwd * lerp(8, 0, ease);
    out.windX = ribbonSide * lerp(620, 60, ease);
    out.windY = lerp(-140, -20, ease);
    applyCastVariant('exit', p, ctx, out);
    if (p >= 1) out.nextPose = 'stand';
  },

};

const BUILTIN_INTERACTS = {
  // 戳身：Q 弹缩身回弹
  poke(progress, out) {
    const env = Math.sin(progress * Math.PI);
    const bounce = Math.sin(progress * Math.PI * 2.5) * (1 - progress);
    out.root.scaleX += bounce * 0.16;
    out.root.scaleY -= bounce * 0.16;
    out.root.y -= env * 6;
    out.body.rot += bounce * 9;
    out.armL.rot -= env * 28;
    out.armR.rot += env * 28;
  },
  // 摸头：温顺微压头 + 满足轻晃
  pet(progress, out) {
    const press = Math.sin(progress * Math.PI);
    const wiggle = Math.sin(progress * Math.PI * 4) * (1 - progress * 0.45);
    out.root.y += press * 5;
    out.root.scaleX += press * 0.08;
    out.root.scaleY -= press * 0.09;
    out.body.rot += wiggle * 7;
    out.armL.rot += press * 18;
    out.armR.rot -= press * 18;
  },
};

// ===== packages/puppet/src/core.js =====
/**
 * 通用木偶引擎核心（Core）
 * - 动作库（姿态 + 睡眠三段自动衔接 + 落地冲击力度）
 * - 播放速度倍率与暂停控制
 * - 手动 turn 覆盖、腮红覆盖、眨眼速度切换、丝带物理热调
 * - 事件监听与实时状态遥测
 */



function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function createEmptyPose() {
  return {
    root: { x: 0, y: 0, rot: 0, scaleX: 1, scaleY: 1 },
    shadow: { scaleX: 1, opacity: 0.2 },
    body: { x: 0, y: 0, rot: 0, scaleX: 1, scaleY: 1 },
    legL: { x: 0, y: 0, rot: 0, scaleY: 1 },
    legR: { x: 0, y: 0, rot: 0, scaleY: 1 },
    armL: { x: 0, y: 0, rot: 0 },
    armR: { x: 0, y: 0, rot: 0 },
    face: { x: 0, y: 0, rot: 0 },
    clip: { x: 0, y: 0, rot: 0 },
    turn: 0,
    clipGlow: 0,
    armLInFront: null,
    armRInFront: null,
    showFarArm: false,
    farLegFaceFwd: false,
    windX: 0,
    windY: 0,
    gravityScale: 1,
    chainRestScale: 1,
    suppressEyes: false,
    suppressedEyeStyle: 'closed_sleepy',
    nextPose: null,
    mouthOverride: null,
    gazeOverrideX: null,
    gazeOverrideY: null,
    gazeReason: null,
  };
}

const THREE_STAGE_POSES = {
  sleep: { enter: 'sleep_enter', exit: 'sleep_wake' },
  groom: { enter: 'groom_enter', exit: 'groom_exit' },
  eat: { enter: 'eat_enter', exit: 'eat_exit' },
  bounce: { enter: 'bounce_enter', exit: 'bounce_exit' },
  pounce: { enter: 'pounce_enter', exit: 'pounce_exit' },
  cast: { enter: 'cast_enter', exit: 'cast_exit' },
};

class PetPuppetEngine {
  constructor(container, renderer, petPack) {
    this.container = container;
    this.renderer = renderer;

    // 可扩展注册表
    this.poseRegistry = new Map();
    this.poseIndexMap = [];
    this.poseMeta = new Map();
    this.expressionRegistry = new Map();
    this.expressionIndexMap = [];
    this.interactRegistry = new Map();

    // 注册全套内置姿态
    Object.entries(BUILTIN_POSES).forEach(([name, fn], idx) => {
      const k = `pose.${name}`;
      this.registerPose(name, fn, idx, pawgeI18n.has('puppet', k) ? pawgeI18n.t('puppet', k) : name);
    });
    this.registerInteract('poke', BUILTIN_INTERACTS.poke, 0.42);
    this.registerInteract('pet', BUILTIN_INTERACTS.pet, 0.65);

    // 状态机输入
    this.inputs = {
      pose: 'stand',
      speed: 0,
      facing: 1,
      expression: 'neutral',
      lookX: 0,
      lookY: 0,
      externalVx: 0,
      externalVy: 0,
      manualTurn: null,       // null=自动跟随姿态；0~1=手动锁定 2.5D 角度
      blushOverride: null,    // null=跟随表情；0~1=手动独立覆盖腮红浓度
      landingImpact: 55,      // 0~100 落地冲击力度
      ambientWindX: 0,        // 外部环境风力（-600 ~ +600）
      debugOverlay: false,    // 骨骼/枢轴/边界调试模式
      backdropMode: 'light',  // 'light' | 'dark'（深色网页自动开启柔和微光轮廓）
      gazeMode: 'auto',
      castPose: null,       // SkillDef.castPose 变体（{variant, amplitude, wind}），施法三段叠加       // 'auto'（动作优先：走路看前/阅读扫行，空闲再跟鼠标）| 'manual'（强制使用外部视线）
    };

    // 播放控制
    this.timeScale = 1;
    this.paused = false;

    // 内部计时与弹簧
    this.time = 0;
    this.poseTime = 0;
    this.walkPhase = 0;
    this.climbPhase = 0;
    this.facingSpring = new SpringValue(1, 220, 20);
    this.lookXSpring = new SpringValue(0, 140, 18);
    this.lookYSpring = new SpringValue(0, 140, 18);
    this.gazeOutX = new SpringValue(0, 160, 20);
    this.gazeOutY = new SpringValue(0, 160, 20);
    this.clipRotSpring = new SpringValue(0, 160, 10);
    this.mouthPopSpring = new SpringValue(1, 320, 18);
    this._lastMouth = 'smile';
    this.prevRootY = 0;

    this.currentPose = createEmptyPose();
    // 表情平滑插值缓冲（消除切表情时的生硬跳变）
    this.currentExpr = {
      upperLid: 0,
      lowerLid: 0,
      browY: 0,
      browRot: 0,
      eyeScale: 1,
      pupilScale: 1,
      blush: 0,
      pupilOffsetX: 0,
      pupilOffsetY: 0,
    };

    // 眨眼状态（支持快/慢眨与双眨队列）
    this.blinkTimer = 0;
    this.blinkDuration = 0.15;
    this.pendingBlinks = 0;
    this.pendingBlinkGap = 0;

    this.activeInteract = null;
    this.chains = new Map();
    this.eventListeners = new Set();

    // 实时遥测快照（供状态栏读数）
    this.telemetry = {
      pose: 'stand',
      speed: 0,
      facing: 1,
      expression: 'neutral',
      turn: 0,
      eyesSuppressed: false,
      gazeSource: 'mouse',
      fps: 60,
    };
    this._fpsFrames = 0;
    this._fpsAccum = 0;

    this.petPack = null;
    if (petPack) {
      this.loadPet(petPack);
    }

    this._rafId = null;
    this._lastTs = 0;
    this._running = false;
  }

  /* ==================== 事件日志订阅 ==================== */

  onEvent(callback) {
    this.eventListeners.add(callback);
    return () => this.eventListeners.delete(callback);
  }

  _emit(layer, action, detail = '') {
    const evt = { ts: new Date(), layer, action, detail };
    for (const cb of this.eventListeners) {
      try { cb(evt); } catch (_) {}
    }
  }

  /* ==================== 可扩展注册 API ==================== */

  registerPose(name, updaterFn, index, label) {
    this.poseRegistry.set(name, updaterFn);
    if (label || !this.poseMeta.has(name)) {
      this.poseMeta.set(name, { label: label ?? name });
    }
    if (typeof index === 'number') {
      this.poseIndexMap[index] = name;
    } else if (!this.poseIndexMap.includes(name)) {
      this.poseIndexMap.push(name);
    }
    return this;
  }

  registerExpression(name, config, index) {
    this.expressionRegistry.set(name, {
      suppressEyes: false,
      upperLid: 0,
      lowerLid: 0,
      browY: 0,
      browRot: 0,
      eyeScale: 1,
      pupilScale: 1,
      blush: 0,
      mouth: 'smile',
      eyeStyle: 'open',
      ...config,
    });
    if (typeof index === 'number') {
      this.expressionIndexMap[index] = name;
    } else if (!this.expressionIndexMap.includes(name)) {
      this.expressionIndexMap.push(name);
    }
    return this;
  }

  registerInteract(name, updaterFn, duration = 0.5) {
    this.interactRegistry.set(name, { updaterFn, duration });
    return this;
  }

  loadPet(petPack) {
    this.petPack = petPack;

    if (petPack.expressions) {
      if (Array.isArray(petPack.expressions)) {
        petPack.expressions.forEach((expr, idx) => {
          this.registerExpression(expr.name, expr, idx);
        });
      } else {
        Object.entries(petPack.expressions).forEach(([name, cfg]) => {
          this.registerExpression(name, cfg, cfg.index);
        });
      }
    }
    if (petPack.poses) {
      Object.entries(petPack.poses).forEach(([name, fn]) => this.registerPose(name, fn));
    }
    if (petPack.interacts) {
      Object.entries(petPack.interacts).forEach(([name, def]) => {
        this.registerInteract(name, def.updaterFn ?? def, def.duration ?? 0.5);
      });
    }

    this.chains.clear();
    if (petPack.chains) {
      const initPose = createEmptyPose();
      for (const [chainId, chainCfg] of Object.entries(petPack.chains)) {
        const chain = new PhysicsChain(chainCfg);
        const anchor = this._computeChainAnchor(chainCfg, initPose);
        chain.reset(anchor.x, anchor.y);
        this.chains.set(chainId, { chain, config: { ...chainCfg } });
      }
    }

    this.renderer.mount(this.container, petPack);
    // 首帧立即同步求解并渲染，杜绝挂载瞬间未定位闪烁
    this.step(0);
    const packName = pawgeI18n.getLocale().startsWith('zh') ? (petPack.name ?? petPack.id) : petPack.id;
    this._emit('System', 'loadPet', pawgeI18n.t('puppet', 'log.loadPet', { name: packName }));
    return this;
  }

  /* ==================== 大脑控制与调试接口 ==================== */

  setPose(poseOrIndex, opts = {}) {
    let name = typeof poseOrIndex === 'number' ? this.poseIndexMap[poseOrIndex] : poseOrIndex;
    if (!name || !this.poseRegistry.has(name)) return this;

    // 三段式动作（进入 → 循环 → 退出）自动衔接：除非传 immediate，否则自动经 enter/exit 过渡
    if (!opts.immediate) {
      const enterRule = THREE_STAGE_POSES[name];
      if (enterRule && this.inputs.pose !== name && this.inputs.pose !== enterRule.enter) {
        if (this.poseRegistry.has(enterRule.enter)) {
          name = enterRule.enter;
        }
      } else if (name === 'stand') {
        for (const [mainName, rule] of Object.entries(THREE_STAGE_POSES)) {
          if (this.inputs.pose === mainName || this.inputs.pose === rule.enter) {
            if (this.poseRegistry.has(rule.exit)) {
              name = rule.exit;
            }
            break;
          }
        }
      }
    }

    const changed = this.inputs.pose !== name;
    this.inputs.pose = name;
    this.poseTime = 0;
    if (changed) {
      const k = `pose.${name}`;
      const metaLabel = pawgeI18n.has('puppet', k) ? pawgeI18n.t('puppet', k) : (this.poseMeta.get(name)?.label ?? name);
      this._emit('Body', 'setPose', pawgeI18n.t('puppet', 'log.setPose', { name, label: metaLabel }));
    }
    if (this.paused) this.step(0);
    return this;
  }

  /** 设置施法姿态变体（SkillDef.castPose）；传 null 清除，回到基础 cast 姿态 */
  setCastPose(castPose) {
    this.inputs.castPose = castPose && castPose.variant
      ? {
        variant: String(castPose.variant),
        amplitude: clamp(Number(castPose.amplitude ?? 1) || 0, 0, 1.5),
        wind: clamp(Number(castPose.wind ?? 1) || 0, -2, 2),
        // 保持时长：页面互动播数秒时 cast 段停留到主体完成再收势
        holdMs: clamp(Number(castPose.holdMs) || 0, 0, 6000),
      }
      : null;
    return this;
  }

  /** 语义化快捷接口：平滑躺下进入睡眠 */
  sleep() {
    return this.setPose('sleep');
  }

  /** 语义化快捷接口：从睡眠平滑伸懒腰醒来 */
  wake() {
    if (this.inputs.pose === 'sleep' || this.inputs.pose === 'sleep_enter') {
      return this.setPose('stand');
    }
    return this.setPose('sleep_wake');
  }

  /** 获取当前完整输入与运行状态快照（供外部主程序读取） */
  getState() {
    return {
      petId: this.petPack?.id ?? null,
      pose: this.inputs.pose,
      speed: this.inputs.speed,
      facing: this.inputs.facing,
      expression: this.inputs.expression,
      lookX: this.inputs.lookX,
      lookY: this.inputs.lookY,
      gazeMode: this.inputs.gazeMode,
      backdropMode: this.inputs.backdropMode,
      castPose: this.inputs.castPose ? this.inputs.castPose.variant : null,
      paused: this.paused,
      timeScale: this.timeScale,
    };
  }

  setSpeed(speed) {
    this.inputs.speed = clamp(Number(speed) || 0, 0, 100);
    return this;
  }

  setFacing(facing) {
    const dir = facing < 0 ? -1 : 1;
    if (dir !== this.inputs.facing) {
      this.inputs.facing = dir;
      this.facingSpring.target = dir;
      this._emit('Body', 'setFacing', pawgeI18n.t('puppet', dir > 0 ? 'log.facingRight' : 'log.facingLeft'));
    }
    return this;
  }

  setManualTurn(turnOrNull) {
    this.inputs.manualTurn = turnOrNull === null || turnOrNull === undefined ? null : clamp(Number(turnOrNull), 0, 1);
    return this;
  }

  setLandingImpact(impact) {
    this.inputs.landingImpact = clamp(Number(impact) || 0, 0, 100);
    return this;
  }

  triggerLand(impact) {
    if (impact !== undefined) this.setLandingImpact(impact);
    this.setPose('land');
    this._emit('Body', 'triggerLand', pawgeI18n.t('puppet', 'log.triggerLand', { impact: Math.round(this.inputs.landingImpact) }));
    return this;
  }

  setExpression(exprOrIndex) {
    const name = typeof exprOrIndex === 'number' ? this.expressionIndexMap[exprOrIndex] : exprOrIndex;
    if (name && this.expressionRegistry.has(name)) {
      const changed = this.inputs.expression !== name;
      this.inputs.expression = name;
      if (changed) {
        const cfg = this.expressionRegistry.get(name);
        const exprLabel = pawgeI18n.getLocale().startsWith('zh') ? (cfg?.label ?? name) : name;
        const suffix = cfg?.suppressEyes ? pawgeI18n.t('puppet', 'log.eyesSuppressedSuffix') : '';
        this._emit('Expression', 'setExpression', pawgeI18n.t('puppet', 'log.setExpression', { name: exprLabel, suffix }));
      }
      if (this.paused) this.step(0);
    }
    return this;
  }

  setBlushOverride(valOrNull) {
    this.inputs.blushOverride = valOrNull === null || valOrNull === undefined ? null : clamp(Number(valOrNull), 0, 1);
    return this;
  }

  setLook(x, y) {
    this.inputs.lookX = clamp(Number(x) || 0, -100, 100);
    this.inputs.lookY = clamp(Number(y) || 0, -100, 100);
    this.lookXSpring.target = this.inputs.lookX;
    this.lookYSpring.target = this.inputs.lookY;
    return this;
  }

  setBlinkSpeed(modeOrSeconds) {
    if (modeOrSeconds === 'fast') this.blinkDuration = 0.11;
    else if (modeOrSeconds === 'slow') this.blinkDuration = 0.28;
    else if (modeOrSeconds === 'normal') this.blinkDuration = 0.16;
    else if (typeof modeOrSeconds === 'number') this.blinkDuration = clamp(modeOrSeconds, 0.06, 0.5);
    return this;
  }

  triggerBlink() {
    const exprCfg = this.getExpressionConfig();
    if (this.currentPose.suppressEyes || exprCfg.suppressEyes) {
      this._emit('Eyes', 'blinkIgnored', pawgeI18n.t('puppet', 'log.blinkSkipped'));
      return this;
    }
    this.blinkTimer = this.blinkDuration;
    this._emit('Eyes', 'triggerBlink', pawgeI18n.t('puppet', 'log.triggerBlink', { ms: Math.round(this.blinkDuration * 1000) }));
    return this;
  }

  triggerDoubleBlink() {
    const exprCfg = this.getExpressionConfig();
    if (this.currentPose.suppressEyes || exprCfg.suppressEyes) {
      this._emit('Eyes', 'blinkIgnored', pawgeI18n.t('puppet', 'log.doubleBlinkSkipped'));
      return this;
    }
    this.blinkTimer = this.blinkDuration;
    this.pendingBlinks = 1;
    this.pendingBlinkGap = 0.08;
    this._emit('Eyes', 'triggerDoubleBlink', pawgeI18n.t('puppet', 'log.triggerDoubleBlink'));
    return this;
  }

  triggerInteract(type = 'poke') {
    const def = this.interactRegistry.get(type);
    if (!def) return this;
    this.activeInteract = {
      name: type,
      timer: 0,
      duration: def.duration,
      updaterFn: def.updaterFn,
    };
    this.clipRotSpring.impulse((Math.random() - 0.5) * 180);
    this._emit('Interact', type, pawgeI18n.t('puppet', 'log.interact', { ms: Math.round(def.duration * 1000) }));
    return this;
  }

  setVelocity(vx, vy) {
    this.inputs.externalVx = Number(vx) || 0;
    this.inputs.externalVy = Number(vy) || 0;
    return this;
  }

  setAmbientWind(wind) {
    this.inputs.ambientWindX = clamp(Number(wind) || 0, -900, 900);
    return this;
  }

  setPhysicsConfig(chainId, patch = {}) {
    const entry = this.chains.get(chainId);
    if (!entry) return this;
    if (patch.restStiffness !== undefined) entry.chain.restStiffness = Number(patch.restStiffness);
    if (patch.damping !== undefined) entry.chain.damping = clamp(Number(patch.damping), 0.7, 0.98);
    if (patch.gravity !== undefined) entry.chain.gravity = Number(patch.gravity);
    if (patch.waveAmp !== undefined) entry.chain.waveAmp = Number(patch.waveAmp);
    return this;
  }

  setTimeScale(scale) {
    this.timeScale = clamp(Number(scale) || 1, 0.1, 4);
    this._emit('Playback', 'setTimeScale', pawgeI18n.t('puppet', 'log.timeScale', { scale: this.timeScale }));
    return this;
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    this._emit('Playback', this.paused ? 'pause' : 'resume', pawgeI18n.t('puppet', this.paused ? 'log.paused' : 'log.resumed'));
    return this;
  }

  setDebugOverlay(enabled) {
    this.inputs.debugOverlay = Boolean(enabled);
    if (this.paused) this.step(0);
    return this;
  }

  setBackdropMode(mode) {
    this.inputs.backdropMode = mode === 'dark' ? 'dark' : 'light';
    if (this.paused) this.step(0);
    return this;
  }

  setGazeMode(mode) {
    this.inputs.gazeMode = mode === 'manual' ? 'manual' : 'auto';
    return this;
  }

  getRegisteredPoses() {
    const supported = Array.isArray(this.petPack?.supportedPoses) ? new Set(this.petPack.supportedPoses) : null;
    return this.poseIndexMap
      .map((name, index) => {
        const k = `pose.${name}`;
        return {
          index,
          name,
          label: pawgeI18n.has('puppet', k) ? pawgeI18n.t('puppet', k) : (this.poseMeta.get(name)?.label ?? name),
        };
      })
      .filter((item) => !supported || supported.has(item.name));
  }

  getChainIds() {
    return Array.from(this.chains.keys());
  }

  getRegisteredExpressions() {
    return this.expressionIndexMap.map((name, index) => ({
      index,
      name,
      label: this.expressionRegistry.get(name)?.label ?? name,
    }));
  }

  getRegisteredInteracts() {
    return Array.from(this.interactRegistry.keys());
  }

  getTelemetry() {
    return { ...this.telemetry };
  }

  getExpressionConfig() {
    return (
      this.expressionRegistry.get(this.inputs.expression) ?? {
        suppressEyes: false,
        upperLid: 0,
        lowerLid: 0,
        browY: 0,
        browRot: 0,
        eyeScale: 1,
        pupilScale: 1,
        blush: 0,
        mouth: 'smile',
        eyeStyle: 'open',
      }
    );
  }

  /* ==================== 主循环与三层状态机求解 ==================== */

  start() {
    if (this._running) return this;
    this._running = true;
    this._lastTs = performance.now();
    const tick = (now) => {
      if (!this._running) return;
      const realDt = Math.min((now - this._lastTs) / 1000, 0.05);
      this._lastTs = now;

      // 实时 FPS 统计
      this._fpsFrames += 1;
      this._fpsAccum += realDt;
      if (this._fpsAccum >= 0.4) {
        this.telemetry.fps = Math.round(this._fpsFrames / this._fpsAccum);
        this._fpsFrames = 0;
        this._fpsAccum = 0;
      }

      if (!this.paused) {
        this.step(realDt * this.timeScale);
      }
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
    return this;
  }

  stop() {
    this._running = false;
    if (this._rafId != null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    return this;
  }

  destroy() {
    this.stop();
    this.renderer.destroy();
  }

  step(dt) {
    this.time += dt;
    this.poseTime += dt;

    const speedNorm = this.inputs.speed / 100;
    const walkFreq = lerp(0, lerp(7.5, 13.5, Math.max(0, (speedNorm - 0.5) * 2)), Math.min(1, speedNorm * 2));
    this.walkPhase += dt * walkFreq;

    const climbDir = this.inputs.externalVy > 10 ? -1 : 1;
    const climbNorm = this.inputs.speed > 0 ? speedNorm : 0.42;
    const climbFreq = lerp(4.4, 9.2, climbNorm);
    this.climbPhase += dt * climbFreq * climbDir;

    const smoothFacing = this.facingSpring.step(dt);
    const lookX = this.lookXSpring.step(dt);
    const lookY = this.lookYSpring.step(dt);

    // Layer 1: 身体层求解（按当前宠物 rig 动态计算悬挂高度，脱离具体宠物硬编码）
    const targetPose = createEmptyPose();
    const poseUpdater = this.poseRegistry.get(this.inputs.pose) ?? BUILTIN_POSES.stand;
    const bodyY = this.petPack?.rig?.bodyPivot?.y ?? -32;
    const clipY = this.petPack?.rig?.clipPivot?.y ?? -120;
    const hangHeight = Math.abs(bodyY + clipY);

    poseUpdater(
      {
        time: this.time,
        poseTime: this.poseTime,
        dt,
        speed: this.inputs.speed,
        walkPhase: this.walkPhase,
        climbPhase: this.climbPhase,
        facing: this.inputs.facing,
        ribbonSide: this.petPack?.rig?.ribbonSide ?? 1,
        hangHeight,
        landingImpact: this.inputs.landingImpact,
        externalVx: this.inputs.externalVx,
        externalVy: this.inputs.externalVy,
        castPose: this.inputs.castPose,
      },
      targetPose
    );

    // 支持单次动作（躺下/醒来/落地）播完自动无缝衔接下一姿态
    if (targetPose.nextPose && this.poseRegistry.has(targetPose.nextPose)) {
      const next = targetPose.nextPose;
      this.inputs.pose = next;
      this.poseTime = 0;
      this._emit('Body', 'autoTransition', pawgeI18n.t('puppet', 'log.autoTransition', { next }));
    }

    // 手动 turn 滑杆覆盖
    if (this.inputs.manualTurn !== null) {
      targetPose.turn = this.inputs.manualTurn;
      if (this.inputs.pose === 'stand' && this.inputs.speed <= 5) {
        const ribbonSide = this.petPack?.rig?.ribbonSide ?? 1;
        const fwd = ribbonSide > 0 ? -1 : 1;
        targetPose.armL.rot = lerp(targetPose.armL.rot, fwd < 0 ? -24 : 10, targetPose.turn);
        targetPose.armR.rot = lerp(targetPose.armR.rot, fwd > 0 ? 24 : -10, targetPose.turn);
      }
    }

    const blend = dt <= 0 ? 1 : 1 - Math.exp(-11 * dt);
    this._lerpPose(this.currentPose, targetPose, blend);
    this.currentPose.suppressEyes = targetPose.suppressEyes;
    this.currentPose.suppressedEyeStyle = targetPose.suppressedEyeStyle ?? 'closed_sleepy';
    this.currentPose.mouthOverride = targetPose.mouthOverride ?? null;
    this.currentPose.armLInFront = targetPose.armLInFront ?? null;
    this.currentPose.armRInFront = targetPose.armRInFront ?? null;
    this.currentPose.showFarArm = Boolean(targetPose.showFarArm);
    this.currentPose.farLegFaceFwd = Boolean(targetPose.farLegFaceFwd);
    this.currentPose.windX = lerp(this.currentPose.windX, targetPose.windX, blend);
    this.currentPose.windY = lerp(this.currentPose.windY, targetPose.windY, blend);
    this.currentPose.gravityScale = lerp(this.currentPose.gravityScale, targetPose.gravityScale, blend);
    this.currentPose.chainRestScale = lerp(this.currentPose.chainRestScale ?? 1, targetPose.chainRestScale ?? 1, blend);

    // 叠加即时互动
    const finalPose = this._clonePose(this.currentPose);
    if (this.activeInteract) {
      this.activeInteract.timer += dt;
      const progress = clamp(this.activeInteract.timer / this.activeInteract.duration, 0, 1);
      this.activeInteract.updaterFn(progress, finalPose);
      if (progress >= 1) this.activeInteract = null;
    }

    // 回形针二级弹性（被拎起时回形针尽量保持竖直捏持感，反方向补偿身体摆角）
    const rootVy = dt > 0 ? (finalPose.root.y - this.prevRootY) / Math.max(dt, 0.008) : 0;
    this.prevRootY = finalPose.root.y;
    const isDragging = this.inputs.pose === 'drag';
    this.clipRotSpring.target = isDragging
      ? clamp(-finalPose.root.rot * 0.72, -22, 22)
      : clamp(finalPose.body.rot * 0.35 - rootVy * 0.05, -18, 18);
    finalPose.clip.rot = this.clipRotSpring.step(dt) + (this.currentPose.clip.rot || 0);

    // Layer 2: 表情层（带 130ms 平滑插值 + 嘴型切换 Q 弹微缩放，告别生硬跳帧）
    const targetExpr = { ...this.getExpressionConfig() };
    if (this.inputs.blushOverride !== null) {
      targetExpr.blush = this.inputs.blushOverride;
      targetExpr._blushForced = true;
    }
    const exprBlend = dt <= 0 ? 1 : 1 - Math.exp(-15 * dt);
    for (const k of ['upperLid', 'lowerLid', 'browY', 'browRot', 'eyeScale', 'pupilScale', 'blush', 'pupilOffsetX', 'pupilOffsetY']) {
      this.currentExpr[k] = lerp(this.currentExpr[k], targetExpr[k] ?? (k.includes('Scale') ? 1 : 0), exprBlend);
    }
    const exprCfg = { ...targetExpr, ...this.currentExpr };

    const activeMouthKey = finalPose.suppressEyes
      ? (finalPose.mouthOverride ?? 'smile')
      : (finalPose.mouthOverride ?? exprCfg.mouth ?? 'smile');
    if (activeMouthKey !== this._lastMouth) {
      this._lastMouth = activeMouthKey;
      this.mouthPopSpring.impulse(2.8);
    }
    const mouthPop = clamp(this.mouthPopSpring.step(dt), 0.86, 1.18);

    // Layer 3: 眼睛层（防冲突抑制 + 双眨调度 + 动作眼神联动）
    const eyesSuppressed = Boolean(finalPose.suppressEyes || exprCfg.suppressEyes);
    let blinkScaleY = 1;
    if (!eyesSuppressed) {
      if (this.blinkTimer > 0) {
        this.blinkTimer = Math.max(0, this.blinkTimer - dt);
        const p = 1 - this.blinkTimer / this.blinkDuration;
        blinkScaleY = Math.max(0.06, 1 - Math.sin(p * Math.PI) * 0.94);
      } else if (this.pendingBlinks > 0) {
        this.pendingBlinkGap -= dt;
        if (this.pendingBlinkGap <= 0) {
          this.pendingBlinks -= 1;
          this.blinkTimer = this.blinkDuration;
        }
      }
    } else {
      this.blinkTimer = 0;
      this.pendingBlinks = 0;
    }

    const ribbonSide = this.petPack?.rig?.ribbonSide ?? 1;
    const visualFacing = ribbonSide > 0 ? -smoothFacing : smoothFacing;
    const flipSign = visualFacing < 0 ? -1 : 1;

    // 视线优先级仲裁：抑制态 > 动作内生视线（走路看前/阅读扫行/攀爬抬头）> 外部鼠标视线；manual 模式除外
    let effLookX = lookX;
    let effLookY = lookY;
    let gazeSource = 'mouse';
    if (eyesSuppressed) {
      effLookX = 0;
      effLookY = 0;
      gazeSource = 'suppressed';
    } else if (this.inputs.gazeMode !== 'manual' && (targetPose.gazeOverrideX !== null || targetPose.gazeOverrideY !== null)) {
      effLookX = targetPose.gazeOverrideX ?? 0;
      effLookY = targetPose.gazeOverrideY ?? 0;
      gazeSource = targetPose.gazeReason === 'forward' ? 'forward' : 'pose';
    } else if (this.inputs.gazeMode === 'manual') {
      gazeSource = 'manual';
    }

    this.gazeOutX.target = effLookX;
    this.gazeOutY.target = effLookY;
    const smoothLookX = dt <= 0 ? effLookX : this.gazeOutX.step(dt);
    const smoothLookY = dt <= 0 ? effLookY : this.gazeOutY.step(dt);

    const localLookX = (smoothLookX / 100) * flipSign;
    const localLookY = smoothLookY / 100;

    // 眼神微转头联动（2.5D turn 脸部透视平移已由 renderer-svg 按纸面真实宽度连续投影）
    const headLookFactor = gazeSource === 'forward' ? 0.35 : 1;
    finalPose.face.x += eyesSuppressed ? 0 : localLookX * 4.0 * headLookFactor;
    finalPose.face.y += eyesSuppressed ? 0 : localLookY * 2.8 * headLookFactor;
    finalPose.body.rot += eyesSuppressed ? 0 : localLookX * 2.2 * headLookFactor;

    // 物理链更新（融合动作风阻 + 外部环境风力滑杆 + 拖拽速度）
    const chainStates = {};
    for (const [chainId, entry] of this.chains.entries()) {
      const cfg = entry.config;
      const anchor = this._computeChainAnchor(cfg, finalPose);
      const localAmbientWind = this.inputs.ambientWindX * flipSign;
      const points = entry.chain.update(dt, anchor.x, anchor.y, {
        windX: finalPose.windX + localAmbientWind - this.inputs.externalVx * this.inputs.facing * 0.5,
        windY: finalPose.windY - this.inputs.externalVy * 0.4,
        time: this.time,
        gravityScale: finalPose.gravityScale,
        restStiffnessScale: finalPose.chainRestScale ?? 1,
        ribbonSide,
        rootRot: finalPose.root.rot,
        rootY: finalPose.root.y,
        floorY: -finalPose.root.y - 10,
        floorWorldY: Math.abs(finalPose.root.rot) > 45 ? -3 : -10,
      });
      chainStates[chainId] = points;
    }

    // 更新状态读数快照
    this.telemetry.pose = this.inputs.pose;
    this.telemetry.speed = this.inputs.speed;
    this.telemetry.facing = this.inputs.facing;
    this.telemetry.expression = this.inputs.expression;
    this.telemetry.turn = finalPose.turn;
    this.telemetry.eyesSuppressed = eyesSuppressed;
    this.telemetry.gazeSource = gazeSource;

    this.renderer.render({
      time: this.time,
      pose: finalPose,
      facing: this.inputs.facing,
      smoothFacing: Math.abs(visualFacing) < 0.08 ? (visualFacing < 0 ? -0.08 : 0.08) : visualFacing,
      expression: exprCfg,
      expressionName: this.inputs.expression,
      eyes: {
        suppressed: eyesSuppressed,
        blinkScaleY,
        lookX: eyesSuppressed ? 0 : localLookX,
        lookY: eyesSuppressed ? 0 : localLookY,
      },
      chains: chainStates,
      debugOverlay: this.inputs.debugOverlay,
      backdropMode: this.inputs.backdropMode,
      mouthPop,
    });
  }

  _computeChainAnchor(cfg, pose) {
    const pivotBody = this.petPack?.rig?.bodyPivot ?? { x: 0, y: -32 };
    const ribbonSide = this.petPack?.rig?.ribbonSide ?? 1;
    const turn = clamp(pose.turn ?? 0, 0, 1);
    const bodyWidthScale = 1 - 0.32 * Math.pow(turn, 0.92);
    const ax = (cfg.anchorX ?? 0) * (pose.body.scaleX * bodyWidthScale) + ribbonSide * turn * 1.5;
    const ay = (cfg.anchorY ?? 0) * pose.body.scaleY;

    const rad = (pose.body.rot * Math.PI) / 180;
    const cosB = Math.cos(rad);
    const sinB = Math.sin(rad);
    return {
      x: ax * cosB - ay * sinB + pivotBody.x + pose.body.x,
      y: ax * sinB + ay * cosB + pivotBody.y + pose.body.y,
    };
  }

  _lerpPose(curr, target, t) {
    const lerpObj = (a, b) => {
      for (const k of Object.keys(b)) {
        if (typeof b[k] === 'number' && typeof a[k] === 'number') {
          a[k] = lerp(a[k], b[k], t);
        }
      }
    };
    lerpObj(curr.root, target.root);
    lerpObj(curr.shadow, target.shadow);
    lerpObj(curr.body, target.body);
    lerpObj(curr.legL, target.legL);
    lerpObj(curr.legR, target.legR);
    lerpObj(curr.armL, target.armL);
    lerpObj(curr.armR, target.armR);
    lerpObj(curr.face, target.face);
    lerpObj(curr.clip, target.clip);
    curr.turn = lerp(curr.turn, target.turn, t);
    curr.clipGlow = lerp(curr.clipGlow || 0, target.clipGlow || 0, t);
  }

  _clonePose(p) {
    return {
      root: { ...p.root },
      shadow: { ...p.shadow },
      body: { ...p.body },
      legL: { ...p.legL },
      legR: { ...p.legR },
      armL: { ...p.armL },
      armR: { ...p.armR },
      face: { ...p.face },
      clip: { ...p.clip },
      turn: p.turn,
      clipGlow: p.clipGlow || 0,
      armLInFront: p.armLInFront,
      armRInFront: p.armRInFront,
      showFarArm: p.showFarArm,
      farLegFaceFwd: p.farLegFaceFwd,
      windX: p.windX,
      windY: p.windY,
      gravityScale: p.gravityScale,
      chainRestScale: p.chainRestScale,
      suppressEyes: p.suppressEyes,
      suppressedEyeStyle: p.suppressedEyeStyle,
      mouthOverride: p.mouthOverride,
    };
  }
}

// ===== packages/puppet/src/renderer-svg.js =====
/**
 * 通用木偶引擎 - 高清 SVG 矢量渲染器
 * - 支持纸张渐变质感、柔光腮红、深邃渐变高光瞳孔、金属回形针高光、顺滑曲线双面丝带
 * - 精准分层遮挡：待机时双臂永远在身体下层无穿帮，2.5D 侧身走路时近侧臂平滑切至前景
 * - 支持矢量部件 + 透明切件贴图混合渲染
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) {
      node.setAttribute(k, String(v));
    }
  }
  if (parent) parent.appendChild(node);
  return node;
}

/**
 * 使用 Catmull-Rom 转三次贝塞尔算法生成极其顺滑、无折角的手绘感燕尾丝带
 */
function buildSmoothCurve(pts) {
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function buildRibbonPath(points, widths) {
  if (!points || points.length < 2) return { body: '', shade: '', highlight: '' };
  const n = points.length;
  const leftEdge = [];
  const rightEdge = [];

  for (let i = 0; i < n; i++) {
    const p = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    const nx = -ty;
    const ny = tx;
    const w = (widths?.[i] ?? 14) * 0.5;
    leftEdge.push({ x: p.x + nx * w, y: p.y + ny * w });
    rightEdge.push({ x: p.x - nx * w, y: p.y - ny * w });
  }

  // 燕尾尖端与深凹口
  const last = points[n - 1];
  const prevLast = points[n - 2];
  let endTx = last.x - prevLast.x;
  let endTy = last.y - prevLast.y;
  const endLen = Math.hypot(endTx, endTy) || 1;
  endTx /= endLen;
  endTy /= endLen;

  const notch = {
    x: last.x - endTx * 9.5 + endTy * 1.5,
    y: last.y - endTy * 9.5 - endTx * 1.5,
  };
  const tipL = {
    x: leftEdge[n - 1].x + endTx * 7.5,
    y: leftEdge[n - 1].y + endTy * 7.5,
  };
  const tipR = {
    x: rightEdge[n - 1].x + endTx * 2.5,
    y: rightEdge[n - 1].y + endTy * 2.5,
  };

  // 左边缘平滑 Catmull-Rom 曲线
  const leftCurvePts = [...leftEdge.slice(0, -1), tipL];
  const rightCurvePts = [tipR, ...rightEdge.slice(0, -1).reverse()];

  let body = buildSmoothCurve(leftCurvePts);
  body += ` L ${notch.x.toFixed(1)} ${notch.y.toFixed(1)}`;
  body += ` L ${tipR.x.toFixed(1)} ${tipR.y.toFixed(1)}`;
  // 拼接右边缘反向曲线（去掉开头 M）
  const rightCurve = buildSmoothCurve(rightCurvePts).replace(/^M\s+[-.\d]+\s+[-.\d]+/, '');
  body += rightCurve + ' Z';

  const shadePts = points.slice(0, -1).map((p, i) => ({
    x: p.x * 0.45 + rightEdge[i].x * 0.55,
    y: p.y * 0.45 + rightEdge[i].y * 0.55,
  }));
  // 用丝带右外边界扩边闭合构造干净的双色明暗分割区块（配合 clipPath 裁剪后完美贴合外轮廓）
  const outerShadePts = rightEdge.slice(0, -1).map((re, i) => ({
    x: points[i].x + (re.x - points[i].x) * 1.45,
    y: points[i].y + (re.y - points[i].y) * 1.45,
  }));
  const shadeArea =
    shadePts.length >= 2
      ? buildSmoothCurve(shadePts) +
        buildSmoothCurve([...outerShadePts].reverse()).replace(/^M\s+/, ' L ') +
        ' Z'
      : '';
  // 亮面高光丝带（沿左侧受光边缘）
  const hiPts = points.slice(0, -1).map((p, i) => ({
    x: p.x * 0.42 + leftEdge[i].x * 0.58,
    y: p.y * 0.42 + leftEdge[i].y * 0.58,
  }));

  return {
    body,
    shade: shadeArea,
    highlight: buildSmoothCurve(hiPts),
  };
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

class SvgPuppetRenderer {
  constructor() {
    this.container = null;
    this.petPack = null;
    this.svg = null;
    this.nodes = {};
    this._armDepth = { nearInFront: false, farInFront: false };
    this._uid = Math.random().toString(36).slice(2, 7);
  }

  mount(container, petPack) {
    this.destroy();
    this.container = container;
    this.petPack = petPack;
    this._armDepth = { nearInFront: false, farInFront: false };

    const vb = petPack.viewBox ?? { width: 260, height: 260, originX: 130, originY: 224 };
    const palette = petPack.palette;
    const rig = petPack.rig;
    const parts = petPack.parts;
    const ribbonSide = rig.ribbonSide ?? 1;
    const fwd = ribbonSide > 0 ? -1 : 1;
    const nearSide = fwd < 0 ? 'L' : 'R';

    this.svg = el('svg', {
      viewBox: `0 0 ${vb.width} ${vb.height}`,
      width: '100%',
      height: '100%',
      style: 'overflow: visible; user-select: none; display: block;',
    });

    // 定义全局渐变、物理链裁剪路径与柔光
    const defs = this._buildDefs(palette);

    const stage = el('g', { transform: `translate(${vb.originX}, ${vb.originY})` }, this.svg);

    // 0. 地面柔影（pose.shadow 数据此前从未渲染，宠物像贴纸浮着）
    this.nodes.groundShadow = el('ellipse', {
      cx: 0, cy: 5, rx: 46, ry: 8.5,
      fill: `url(#shadow-grad-${this._uid})`, opacity: 0.2,
    }, stage);

    // 1. 根节点
    this.nodes.root = el('g', {}, stage);

    // 2. 纸后层：回形针后片（同步 bodyFrame 刚体位移与旋转，但始终渲染在最底层纸后）
    this.nodes.backGroup = el('g', {}, this.nodes.root);
    this.nodes.clipBack = el('g', {}, this.nodes.backGroup);
    this._appendPart(this.nodes.clipBack, parts.clipBack, palette);

    // 3. 物理挂件链层（位于身体/双腿/手臂之后，永不遮挡脸部、躯干与同侧手臂）
    this.nodes.chainsBack = el('g', {}, this.nodes.root);
    this.nodes.chainPaths = {};
    if (petPack.chains) {
      for (const [chainId, cfg] of Object.entries(petPack.chains)) {
        const clipId = `ribbon-clip-${chainId}-${this._uid}`;
        const clipNode = el('clipPath', { id: clipId }, defs);
        const clipPathShape = el('path', {}, clipNode);

        const g = el('g', {}, this.nodes.chainsBack);
        const innerClipped = el('g', { 'clip-path': `url(#${clipId})` }, g);
        const fillPath = el('path', { fill: `url(#ribbon-grad-${this._uid})`, stroke: 'none' }, innerClipped);
        const shadePath = el('path', { fill: cfg.shade ?? palette.accentDark, stroke: 'none', opacity: 0.72 }, innerClipped);
        const hiPath = el(
          'path',
          {
            fill: 'none',
            stroke: '#FFA796',
            'stroke-width': 2.6,
            'stroke-linecap': 'round',
            opacity: 0.45,
          },
          innerClipped
        );
        const strokePath = el(
          'path',
          {
            fill: 'none',
            stroke: palette.stroke,
            'stroke-width': palette.strokeWidth,
            'stroke-linejoin': 'round',
            'stroke-linecap': 'round',
          },
          g
        );
        this.nodes.chainPaths[chainId] = { clipPathShape, fillPath, shadePath, hiPath, strokePath, config: cfg };
      }
    }

    // 4. 双腿（位于身体下缘之后、物理链之前，按远近腿分层防止交叉透底）
    this.nodes.legFarSlot = el('g', {}, this.nodes.root);
    this.nodes.legNearSlot = el('g', {}, this.nodes.root);
    this.nodes.legL = el('g', {}, nearSide === 'L' ? this.nodes.legNearSlot : this.nodes.legFarSlot);
    this._appendPart(this.nodes.legL, parts.legL, palette);
    this.nodes.legR = el('g', {}, nearSide === 'R' ? this.nodes.legNearSlot : this.nodes.legFarSlot);
    this._appendPart(this.nodes.legR, parts.legR, palette);

    // 5. 后景手臂容器（待机/跃起手臂贴在纸缘后方，且稳稳压在丝带链前面）
    this.nodes.armBackGroup = el('g', {}, this.nodes.root);
    this.nodes.armBackSlot = el('g', {}, this.nodes.armBackGroup);
    this.nodes.armL = el('g', {}, this.nodes.armBackSlot);
    this._appendPart(this.nodes.armL, parts.armL, palette);
    this.nodes.armR = el('g', {}, this.nodes.armBackSlot);
    this._appendPart(this.nodes.armR, parts.armR, palette);

    // 6. 一体化身体前景框架（平移 + 旋转；内部 bodyWidthWrap 单独承载 2.5D 纸宽缩放，确保手脚/回形针/结不被压扁）
    this.nodes.bodyFrame = el('g', {}, this.nodes.root);
    this.nodes.bodyWidthWrap = el('g', {}, this.nodes.bodyFrame);
    this._appendPart(this.nodes.bodyWidthWrap, parts.body, palette);

    // 丝带绳结（紧扣纸角随纸宽同步追踪）
    if (parts.ribbonKnot) {
      this.nodes.ribbonKnot = el('g', {}, this.nodes.bodyFrame);
      this._appendPart(this.nodes.ribbonKnot, parts.ribbonKnot, palette);
    }

    // 回形针前景段（压在书签正面）
    this.nodes.clipFront = el('g', {}, this.nodes.bodyFrame);
    this._appendPart(this.nodes.clipFront, parts.clipFront, palette);

    // 7. 脸部骨（独立 2.5D 透视挤压与远眼隐藏）
    this.nodes.face = el('g', {}, this.nodes.bodyFrame);
    this._buildFace(this.nodes.face, rig, palette, parts);

    // 8. 前景手臂槽（侧身或伸手/理毛/坐姿撑地等物理前景手臂）
    this.nodes.armFrontSlot = el('g', {}, this.nodes.bodyFrame);

    // 9. 骨骼/枢轴/部件调试叠加层
    this.nodes.debugLayer = el('g', { display: 'none', 'pointer-events': 'none' }, this.nodes.root);
    this._buildDebugLayer(this.nodes.debugLayer, vb);

    container.innerHTML = '';
    container.appendChild(this.svg);
  }

  _buildDebugLayer(layer, vb) {
    const bw = Math.round((vb?.width ?? 240) * 0.44);
    const bh = Math.round((vb?.height ?? 240) * 0.72);
    this.nodes.dbgBox = el('rect', {
      x: -bw / 2, y: -bh, width: bw, height: bh,
      fill: 'none', stroke: '#00a8e8', 'stroke-width': 1.2, 'stroke-dasharray': '4 3', opacity: 0.75,
    }, layer);
    this.nodes.dbgBones = el('path', {
      d: '', fill: 'none', stroke: '#00a8e8', 'stroke-width': 2.0, opacity: 0.9,
    }, layer);
    this.nodes.dbgChainLine = el('path', {
      d: '', fill: 'none', stroke: '#ff6b00', 'stroke-width': 2.0, 'stroke-dasharray': '3 2',
    }, layer);
    this.nodes.dbgDots = el('g', {}, layer);
  }

  _buildDefs(palette) {
    const defs = el('defs', {}, this.svg);
    const id = this._uid;

    // 暖色绵纸渐变（左上受光更亮，右下温润柔和）
    const paperGrad = el('linearGradient', { id: `paper-grad-${id}`, x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#FFFBF7' }, paperGrad);
    el('stop', { offset: '60%', 'stop-color': palette.body }, paperGrad);
    el('stop', { offset: '100%', 'stop-color': '#F9E6D8' }, paperGrad);

    // 折痕下方柔影渐变
    const foldGrad = el('linearGradient', { id: `fold-grad-${id}`, x1: '0%', y1: '0%', x2: '0%', y2: '100%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#DFC4B2', 'stop-opacity': '0.52' }, foldGrad);
    el('stop', { offset: '100%', 'stop-color': '#DFC4B2', 'stop-opacity': '0' }, foldGrad);

    // 珊瑚丝带立体渐变
    const ribGrad = el('linearGradient', { id: `ribbon-grad-${id}`, x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#F47C68' }, ribGrad);
    el('stop', { offset: '55%', 'stop-color': palette.accent }, ribGrad);
    el('stop', { offset: '100%', 'stop-color': '#DC5644' }, ribGrad);

    // 深邃温暖瞳孔渐变（顶部深咖，底部暖棕微光，告别死黑）
    const irisGrad = el('radialGradient', { id: `iris-grad-${id}`, cx: '42%', cy: '35%', r: '65%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#2B2421' }, irisGrad);
    el('stop', { offset: '70%', 'stop-color': '#3C332F' }, irisGrad);
    el('stop', { offset: '100%', 'stop-color': '#5E4B42' }, irisGrad);

    const shadowGrad = el('radialGradient', { id: `shadow-grad-${id}`, cx: '50%', cy: '50%', r: '50%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#4A3A32', 'stop-opacity': '0.55' }, shadowGrad);
    el('stop', { offset: '70%', 'stop-color': '#4A3A32', 'stop-opacity': '0.28' }, shadowGrad);
    el('stop', { offset: '100%', 'stop-color': '#4A3A32', 'stop-opacity': '0' }, shadowGrad);

    // 柔焦腮红渐变
    const blushGrad = el('radialGradient', { id: `blush-grad-${id}`, cx: '50%', cy: '50%', r: '50%' }, defs);
    el('stop', { offset: '0%', 'stop-color': palette.blush, 'stop-opacity': '0.95' }, blushGrad);
    el('stop', { offset: '100%', 'stop-color': palette.blush, 'stop-opacity': '0' }, blushGrad);
    return defs;
  }

  _appendPart(parent, partDef, palette) {
    if (!partDef) return;
    const shapes = Array.isArray(partDef) ? partDef : [partDef];
    for (const s of shapes) {
      if (s.tag === 'image' || s.type === 'image') {
        const attrs = {
          x: s.x ?? s.attrs?.x ?? 0,
          y: s.y ?? s.attrs?.y ?? 0,
          width: s.width ?? s.attrs?.width ?? 100,
          height: s.height ?? s.attrs?.height ?? 100,
          href: s.src ?? s.href ?? s.attrs?.href ?? '',
          preserveAspectRatio: s.preserveAspectRatio ?? 'xMidYMid meet',
          ...(s.attrs ?? {}),
        };
        if (s.src) attrs.href = s.src;
        el('image', attrs, parent);
        continue;
      }
      const attrs = { ...s.attrs };
      if (attrs.stroke === '$stroke') attrs.stroke = palette.stroke;
      if (attrs.fill === '$body') attrs.fill = `url(#paper-grad-${this._uid})`;
      if (attrs.fill === '$bodyFlat') attrs.fill = palette.body;
      if (attrs.fill === '$bodyShade') attrs.fill = palette.bodyShade;
      if (attrs.fill === '$foldShade') attrs.fill = `url(#fold-grad-${this._uid})`;
      if (attrs.fill === '$accent') attrs.fill = `url(#ribbon-grad-${this._uid})`;
      if (attrs.fill === '$stroke') attrs.fill = palette.stroke;
      if (attrs['stroke-width'] === '$sw') attrs['stroke-width'] = palette.strokeWidth;
      if (attrs.stroke && !attrs['stroke-linecap']) attrs['stroke-linecap'] = 'round';
      if (attrs.stroke && !attrs['stroke-linejoin']) attrs['stroke-linejoin'] = 'round';
      el(s.tag ?? 'path', attrs, parent);
    }
  }

  _buildFace(faceGroup, rig, palette, parts) {
    const eyeSpan = rig.eyeSpan ?? 19;
    const eyeY = rig.eyeY ?? 0;

    // 柔焦腮红（支持独立滑杆覆盖 0~100%；默认留一丝元气淡粉 0.24）
    this.nodes.blushL = el(
      'ellipse',
      { cx: -eyeSpan - 7.5, cy: eyeY + 13.5, rx: 11.5, ry: 6.2, fill: `url(#blush-grad-${this._uid})`, opacity: 0.36 },
      faceGroup
    );
    this.nodes.blushR = el(
      'ellipse',
      { cx: eyeSpan + 7.5, cy: eyeY + 13.5, rx: 11.5, ry: 6.2, fill: `url(#blush-grad-${this._uid})`, opacity: 0.36 },
      faceGroup
    );

    // 左/右眼（防冲突嵌套：eyeRoot -> blinkWrap -> openGroup / closed / dizzy）
    this.nodes.eyes = { L: null, R: null };
    for (const side of ['L', 'R']) {
      const sign = side === 'L' ? -1 : 1;
      const eyeRoot = el('g', { transform: `translate(${sign * eyeSpan}, ${eyeY})` }, faceGroup);
      const blinkWrap = el('g', {}, eyeRoot);

      // 睁眼组
      const openGroup = el('g', {}, blinkWrap);
      const clipId = `eye-clip-${side}-${this._uid}`;
      const defs = el('defs', {}, this.svg);
      const clipPath = el('clipPath', { id: clipId }, defs);
      el('circle', { cx: 0, cy: 0, r: 12.3 }, clipPath);

      // 眼白底
      el(
        'circle',
        { cx: 0, cy: 0, r: 12.3, fill: '#FFFFFF', stroke: palette.stroke, 'stroke-width': 3.5 },
        openGroup
      );

      // 剪裁内部：深邃暖咖瞳孔 + 双高光 + 上下眼皮
      const inner = el('g', { 'clip-path': `url(#${clipId})` }, openGroup);
      const pupilGroup = el('g', {}, inner);
      el('circle', { cx: 0, cy: 0.6, r: 9.0, fill: `url(#iris-grad-${this._uid})` }, pupilGroup);
      el('path', { d: 'M -4.6 5.4 Q 0 8.6 4.6 5.4', fill: 'none', stroke: '#8A6F60', 'stroke-width': 1.6, 'stroke-linecap': 'round', opacity: 0.65 }, pupilGroup);
      el('circle', { cx: -2.8, cy: -2.7, r: 3.0, fill: '#FFFFFF' }, pupilGroup);
      el('circle', { cx: 3.0, cy: 2.9, r: 1.15, fill: '#FFFFFF', opacity: 0.9 }, pupilGroup);

      // 上眼皮（无缝纸色遮罩 + 仅下沿柔弧细描边，彻底告别方框黑条切眼）
      const upperLid = el('g', {}, inner);
      el('path', { d: 'M -20 -32 L 20 -32 L 20 -13.2 Q 0 -11.4 -20 -13.2 Z', fill: palette.body, stroke: 'none' }, upperLid);
      el('path', { d: 'M -15 -13.2 Q 0 -11.4 15 -13.2', fill: 'none', stroke: palette.stroke, 'stroke-width': 2.5, 'stroke-linecap': 'round' }, upperLid);

      // 下眼皮（无缝纸色遮罩 + 仅上沿笑眼轻弧）
      const lowerLid = el('g', {}, inner);
      el('path', { d: 'M -20 28 L 20 28 L 20 14.0 Q 0 11.2 -20 14.0 Z', fill: palette.body, stroke: 'none' }, lowerLid);
      el('path', { d: 'M -15 14.0 Q 0 11.2 15 14.0', fill: 'none', stroke: palette.stroke, 'stroke-width': 2.2, 'stroke-linecap': 'round' }, lowerLid);

      // 外眼眶粗描边
      el(
        'circle',
        { cx: 0, cy: 0, r: 12.3, fill: 'none', stroke: palette.stroke, 'stroke-width': 3.5 },
        openGroup
      );

      // 闭眼-困/惬意（柔美弯月 + 外侧两根小睫毛）
      const closedSleepy = el('g', { display: 'none' }, eyeRoot);
      el(
        'path',
        {
          d: 'M -8.0 -0.8 Q 0 6.2 8.0 -0.8',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 2.8,
          'stroke-linecap': 'round',
        },
        closedSleepy
      );
      el(
        'path',
        {
          d: sign < 0 ? 'M -8.0 -0.8 L -11.2 -3.2 M -5.2 2.0 L -7.8 4.8' : 'M 8.0 -0.8 L 11.2 -3.2 M 5.2 2.0 L 7.8 4.8',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 2.1,
          'stroke-linecap': 'round',
        },
        closedSleepy
      );

      // 闭眼-害羞/开心弯笑眼
      const closedHappy = el('g', { display: 'none' }, eyeRoot);
      el(
        'path',
        {
          d: 'M -7.6 1.8 Q 0 -6.2 7.6 1.8',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 3.1,
          'stroke-linecap': 'round',
        },
        closedHappy
      );

      // 晕眩眼（对照设计稿：左眼清晰螺旋 + 右眼斜叉 X）
      const dizzyEye = el('g', { display: 'none' }, eyeRoot);
      if (side === 'L') {
        el(
          'path',
          {
            d: 'M 0 0 C 0 -2.8 3.5 -2.8 3.5 0 C 3.5 4.4 -4.4 4.4 -4.4 0 C -4.4 -6.0 6.4 -6.0 6.4 0 C 6.4 7.4 -7.4 7.4 -7.4 0.8',
            fill: 'none',
            stroke: palette.stroke,
            'stroke-width': 2.8,
            'stroke-linecap': 'round',
          },
          dizzyEye
        );
      } else {
        el(
          'path',
          {
            d: 'M -6.4 -6.4 L 6.4 6.4 M 6.4 -6.4 L -6.4 6.4',
            fill: 'none',
            stroke: palette.stroke,
            'stroke-width': 3.0,
            'stroke-linecap': 'round',
          },
          dizzyEye
        );
      }

      // 眉毛（难过八字眉 / 生气倒八字眉）
      const brow = el(
        'path',
        {
          d: 'M -6.4 0 Q 0 -1.8 6.4 0',
          fill: 'none',
          stroke: palette.stroke,
          'stroke-width': 2.8,
          'stroke-linecap': 'round',
          opacity: 0,
        },
        eyeRoot
      );

      this.nodes.eyes[side] = {
        eyeRoot,
        blinkWrap,
        openGroup,
        pupilGroup,
        upperLid,
        lowerLid,
        closedSleepy,
        closedHappy,
        dizzyEye,
        brow,
        sign,
      };
    }

    // 嘴巴容器（带纸边轮廓裁剪，侧面时紧贴前轮廓收口而不浮于脸中或穿边）
    const mouthDefsEl = el('defs', {}, this.svg);
    const mouthClipId = `mouth-clip-${this._uid}`;
    const mouthClip = el('clipPath', { id: mouthClipId }, mouthDefsEl);
    this.nodes.mouthClipRect = el('rect', { x: -42.4, y: -18, width: 84.8, height: 64 }, mouthClip);
    const mouthWrap = el('g', { 'clip-path': `url(#${mouthClipId})` }, faceGroup);
    this.nodes.mouthGroup = el('g', { transform: `translate(0, ${rig.mouthY ?? 15.5})` }, mouthWrap);
    this.nodes.mouths = {};
    const mouthDefs = {
      smile: [{ tag: 'path', attrs: { d: 'M -7.0 -1.4 Q 0 6.0 7.0 -1.4', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      happy: [
        { tag: 'path', attrs: { d: 'M -8.4 -2.0 Q 0 -0.2 8.4 -2.0 C 8.0 8.2 -8.0 8.2 -8.4 -2.0 Z', fill: '#E56D60', stroke: '$stroke', 'stroke-width': 2.8 } },
        { tag: 'path', attrs: { d: 'M -4.8 3.4 Q 0 1.0 4.8 3.4 C 3.4 7.0 -3.4 7.0 -4.8 3.4 Z', fill: '#F8A99F', stroke: 'none' } },
      ],
      sad: [{ tag: 'path', attrs: { d: 'M -6.8 4.2 Q 0 -2.8 6.8 4.2', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      surprised: [{ tag: 'ellipse', attrs: { cx: 0, cy: 1.6, rx: 3.6, ry: 4.6, fill: '#E56D60', stroke: '$stroke', 'stroke-width': 2.7 } }],
      angry: [{ tag: 'path', attrs: { d: 'M -6.4 3.4 Q 0 -2.6 6.4 3.4', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      cat: [{ tag: 'path', attrs: { d: 'M -7.2 0 Q -3.6 4.8 0 0.6 Q 3.6 4.8 7.2 0', fill: 'none', stroke: '$stroke', 'stroke-width': 2.9 } }],
      wavy: [{ tag: 'path', attrs: { d: 'M -7.6 1 Q -3.8 -2.6 0 1 Q 3.8 4.6 7.6 1', fill: 'none', stroke: '$stroke', 'stroke-width': 2.9 } }],
      smug: [{ tag: 'path', attrs: { d: 'M -6.8 1.4 Q 1.0 4.6 7.6 -2.0', fill: 'none', stroke: '$stroke', 'stroke-width': 3.0 } }],
      thinking: [{ tag: 'path', attrs: { d: 'M -4.5 2.0 Q -0.5 0.5 3.5 2.2 Q 5.8 2.8 7.0 0.8', fill: 'none', stroke: '$stroke', 'stroke-width': 2.8 } }],
      ...(parts.customMouths ?? {}),
    };

    for (const [name, shapes] of Object.entries(mouthDefs)) {
      const g = el('g', { display: name === 'smile' ? '' : 'none' }, this.nodes.mouthGroup);
      this._appendPart(g, shapes, palette);
      this.nodes.mouths[name] = g;
    }
  }

  render(frame) {
    if (!this.svg || !this.petPack) return;
    const { pose, smoothFacing, expression, eyes, chains } = frame;
    const rig = this.petPack.rig;
    const ribbonSide = rig.ribbonSide ?? 1;

    // 0. 暗色背景自适应柔和外微光（保证深色网页上深炭灰轮廓与回形针同样清晰）
    const darkMode = frame.backdropMode === 'dark';
    this.nodes.root.style.filter = darkMode
      ? 'drop-shadow(0 0 1.6px rgba(255, 246, 236, 0.45))'
      : '';

    // 1. 根节点
    const rootScaleX = pose.root.scaleX * smoothFacing;
    this.nodes.root.setAttribute(
      'transform',
      `translate(${pose.root.x.toFixed(2)}, ${pose.root.y.toFixed(2)}) scale(${rootScaleX.toFixed(3)}, ${pose.root.scaleY.toFixed(3)}) rotate(${pose.root.rot.toFixed(2)})`
    );

    if (this.nodes.groundShadow) {
      const sh = pose.shadow ?? { scaleX: 1, opacity: 0.2 };
      const lift = clamp(-pose.root.y, 0, 90);
      this.nodes.groundShadow.setAttribute('cx', (pose.root.x * smoothFacing).toFixed(2));
      this.nodes.groundShadow.setAttribute('rx', (46 * (sh.scaleX ?? 1) * (1 - lift / 260)).toFixed(2));
      this.nodes.groundShadow.setAttribute('opacity', ((sh.opacity ?? 0.2) * (1 - lift / 160)).toFixed(3));
    }

    // 2.5D 透视与物理方向参数
    const turn = clamp(pose.turn ?? 0, 0, 1);
    const bodyWidthScale = 1 - 0.24 * Math.pow(turn, 0.92);
    const fwd = ribbonSide > 0 ? -1 : 1; // 局部面对方向 (-1 = 向左，+1 = 向右)
    const nearSide = fwd < 0 ? 'L' : 'R';
    const farSide = fwd < 0 ? 'R' : 'L';
    const pBody = rig.bodyPivot;

    // 2. 身体骨刚体框架 + 纸片独立宽度缩放
    const bodyFrameTf = `translate(${(pBody.x + pose.body.x).toFixed(2)}, ${(pBody.y + pose.body.y).toFixed(2)}) rotate(${pose.body.rot.toFixed(2)})`;
    this.nodes.backGroup.setAttribute('transform', bodyFrameTf);
    this.nodes.armBackGroup.setAttribute('transform', bodyFrameTf);
    this.nodes.bodyFrame.setAttribute('transform', bodyFrameTf);
    this.nodes.bodyWidthWrap.setAttribute(
      'transform',
      `scale(${(pose.body.scaleX * bodyWidthScale).toFixed(3)}, ${pose.body.scaleY.toFixed(3)})`
    );

    // 3. 腿部（接地不随微倾悬浮；turn 越大两腿向中轴收拢，turn=1 静态时远侧腿完全隐藏，步态大步时自动显露）
    const legSpread = 1 - 0.92 * Math.pow(turn, 0.85);
    const legLPivot = rig.legLPivot;
    const legRPivot = rig.legRPivot;
    const strideSep = Math.max(
      Math.abs(pose.legL.rot - pose.legR.rot),
      Math.abs(pose.legL.y - pose.legR.y) * 1.5,
      Math.abs(pose.legL.x - pose.legR.x)
    );
    const hideWeight = turn > 0.7 ? clamp((turn - 0.7) / 0.2, 0, 1) * (1 - clamp(strideSep / 6, 0, 1)) : 0;
    const farLegAlpha = pose.farLegFaceFwd ? 1 : 1 - hideWeight;
    const flipFarFoot = Boolean(pose.farLegFaceFwd) || turn >= 0.34;

    for (const side of ['L', 'R']) {
      const isFar = side === farSide;
      const node = side === 'L' ? this.nodes.legL : this.nodes.legR;
      const piv = side === 'L' ? legLPivot : legRPivot;
      const pLeg = side === 'L' ? pose.legL : pose.legR;
      const lx = pBody.x + pose.body.x + piv.x * legSpread + pLeg.x;
      const ly = pBody.y + pose.body.y + piv.y + pLeg.y;
      const sx = isFar && flipFarFoot ? -1 : 1;
      node.setAttribute('transform', `translate(${lx.toFixed(2)}, ${ly.toFixed(2)}) rotate(${pLeg.rot.toFixed(2)}) scale(${sx}, 1)`);
      if (isFar) {
        node.setAttribute('display', farLegAlpha <= 0.02 ? 'none' : '');
        node.setAttribute('opacity', farLegAlpha.toFixed(2));
      } else {
        node.setAttribute('display', '');
        node.setAttribute('opacity', '1');
      }
    }

    // 4. 手臂物理分层：正面/垂臂默认走纸后；转侧近臂与前伸/舔毛/坐姿撑地切到前景；半转至全侧面时远臂隐藏
    const nearInFront = (nearSide === 'L' ? pose.armLInFront : pose.armRInFront) ?? (turn > 0.22);
    const farInFront = (farSide === 'L' ? pose.armLInFront : pose.armRInFront) ?? false;
    const nearArmNode = nearSide === 'L' ? this.nodes.armL : this.nodes.armR;
    const farArmNode = farSide === 'L' ? this.nodes.armL : this.nodes.armR;
    if (nearInFront !== this._armDepth.nearInFront || farInFront !== this._armDepth.farInFront) {
      this._armDepth = { nearInFront, farInFront };
      (nearInFront ? this.nodes.armFrontSlot : this.nodes.armBackSlot).appendChild(nearArmNode);
      (farInFront ? this.nodes.armFrontSlot : this.nodes.armBackSlot).appendChild(farArmNode);
    }

    const farArmFade = (farInFront || pose.showFarArm) ? 1 : 1 - clamp((turn - 0.34) / 0.16, 0, 1);
    const armTurnRatio = Math.pow(turn, 0.85);
    for (const side of ['L', 'R']) {
      const isNear = side === nearSide;
      const node = side === 'L' ? this.nodes.armL : this.nodes.armR;
      const piv = side === 'L' ? rig.armLPivot : rig.armRPivot;
      const pArm = side === 'L' ? pose.armL : pose.armR;
      const ax = (isNear ? lerp(piv.x, fwd * 2, armTurnRatio) : lerp(piv.x, -fwd * 6, turn)) + pArm.x;
      const ay = piv.y * pose.body.scaleY + pArm.y;
      node.setAttribute('transform', `translate(${ax.toFixed(2)}, ${ay.toFixed(2)}) rotate(${pArm.rot.toFixed(2)})`);
      if (!isNear) {
        node.setAttribute('display', farArmFade <= 0.02 ? 'none' : '');
        node.setAttribute('opacity', farArmFade.toFixed(2));
      } else {
        node.setAttribute('display', '');
        node.setAttribute('opacity', '1');
      }
    }

    // 丝带绳结与挂件链锚点严格保持一致（紧抱缩窄后的背面纸角）
    if (this.nodes.ribbonKnot) {
      const firstChain = this.petPack.chains ? Object.values(this.petPack.chains)[0] : null;
      const rawAx = firstChain?.anchorX ?? ribbonSide * 47.5;
      const rawAy = firstChain?.anchorY ?? -117;
      const dxKnot = rawAx * (pose.body.scaleX * bodyWidthScale) + ribbonSide * turn * 1.5 - rawAx;
      const dyKnot = rawAy * pose.body.scaleY - rawAy;
      this.nodes.ribbonKnot.setAttribute('transform', `translate(${dxKnot.toFixed(2)}, ${dyKnot.toFixed(2)})`);
    }

    const clipPivot = rig.clipPivot;
    const clipX = clipPivot.x * (1 - turn * 0.78) - ribbonSide * turn * 1.5 + (pose.clip.x || 0);
    const clipY = clipPivot.y * pose.body.scaleY + (pose.clip.y || 0);
    const clipTf = `translate(${clipX.toFixed(2)}, ${clipY.toFixed(2)}) rotate(${pose.clip.rot.toFixed(2)})`;
    this.nodes.clipBack.setAttribute('transform', clipTf);
    this.nodes.clipFront.setAttribute('transform', clipTf);
    // 施法变体回形针发光（墨迹点亮/磁吸/环绕光点）：柔和金色 drop-shadow，随 clipGlow 渐入渐出
    const clipGlow = clamp(pose.clipGlow ?? 0, 0, 1.5);
    const clipFilter = clipGlow > 0.02
      ? `drop-shadow(0 0 ${(3 + 5 * clipGlow).toFixed(1)}px rgba(224, 192, 120, ${(0.55 + 0.3 * Math.min(1, clipGlow)).toFixed(2)}))`
      : '';
    if (this.nodes.clipBack.style.filter !== clipFilter) this.nodes.clipBack.style.filter = clipFilter;
    if (this.nodes.clipFront.style.filter !== clipFilter) this.nodes.clipFront.style.filter = clipFilter;

    // 5. 顺滑 S 弯双色矢量裁剪丝带渲染
    for (const [chainId, points] of Object.entries(chains)) {
      const entry = this.nodes.chainPaths[chainId];
      if (!entry) continue;
      const { body, shade, highlight } = buildRibbonPath(points, entry.config.widths);
      entry.clipPathShape.setAttribute('d', body);
      entry.fillPath.setAttribute('d', body);
      entry.shadePath.setAttribute('d', shade);
      entry.hiPath.setAttribute('d', highlight);
      entry.strokePath.setAttribute('d', body);
    }

    // 6. 脸部 2.5D 透视投影（半转时远眼缩小并向近眼收拢不出脸；全侧面只留单眼贴前缘）
    const facePivot = rig.facePivot;
    this.nodes.face.setAttribute(
      'transform',
      `translate(${(facePivot.x + pose.face.x).toFixed(2)}, ${((facePivot.y + pose.face.y) * pose.body.scaleY).toFixed(2)})`
    );

    const halfW = (rig.bodyHalfWidth ?? 46) * bodyWidthScale;
    const eyeSpan = rig.eyeSpan ?? 19.5;
    // 真实 3D 转头透视：朝左看时，右脸颊眼（camSide）面向镜头保持更大并在侧面保留；左轮廓外侧眼（outerSide）透视缩窄并先转至脑后
    const camSide = fwd < 0 ? 'R' : 'L';
    const outerSide = fwd < 0 ? 'L' : 'R';
    const tFirst = clamp(turn / 0.5, 0, 1);
    const tSecond = clamp((turn - 0.5) / 0.5, 0, 1);

    const outerStartX = fwd * eyeSpan;
    const outerMidX = fwd * Math.max(8, halfW - 12.0);
    const outerEndX = fwd * Math.max(7, halfW - 9.0);
    const outerEyeX = turn <= 0.5
      ? lerp(outerStartX, outerMidX, tFirst)
      : lerp(outerMidX, outerEndX, clamp((turn - 0.5) / 0.14, 0, 1));
    const outerEyeFade = 1 - clamp((turn - 0.48) / 0.06, 0, 1);
    const outerScaleX = lerp(1, 0.56, tFirst) * lerp(1, 0.25, clamp((turn - 0.48) / 0.06, 0, 1));
    const outerScaleY = lerp(1, 0.9, tFirst);

    const camStartX = -fwd * eyeSpan;
    const camMidX = -fwd * 2.0;
    const camEndX = fwd * Math.max(8, halfW - 11.2);
    const camEyeX = turn <= 0.5
      ? lerp(camStartX, camMidX, tFirst)
      : lerp(camMidX, camEndX, Math.pow(tSecond, 0.9));
    const camScaleX = lerp(1, 0.88, tFirst) * lerp(1, 0.77, tSecond);
    const camScaleY = lerp(1, 0.98, tFirst) * lerp(1, 0.96, tSecond);

    const eyeY = rig.eyeY ?? 0;
    const eyePos = {
      [camSide]: { x: camEyeX, sx: camScaleX, sy: camScaleY, fade: 1 },
      [outerSide]: { x: outerEyeX, sx: outerScaleX, sy: outerScaleY, fade: outerEyeFade },
    };

    // 柔焦腮红跟随眼睛立体位置与显隐
    const blushOpacity = expression._blushForced ? expression.blush : Math.max(0.36, expression.blush ?? 0);
    this.nodes.blushL.setAttribute('cx', (eyePos.L.x - 6.5 * eyePos.L.sx).toFixed(2));
    this.nodes.blushL.setAttribute('cy', (eyeY + 13.5).toFixed(2));
    this.nodes.blushL.setAttribute('opacity', (blushOpacity * eyePos.L.fade).toFixed(2));
    this.nodes.blushR.setAttribute('cx', (eyePos.R.x + 6.5 * eyePos.R.sx).toFixed(2));
    this.nodes.blushR.setAttribute('cy', (eyeY + 13.5).toFixed(2));
    this.nodes.blushR.setAttribute('opacity', (blushOpacity * eyePos.R.fade).toFixed(2));

    const effectiveEyeStyle = pose.suppressEyes ? (pose.suppressedEyeStyle || 'closed_sleepy') : (expression.eyeStyle ?? 'open');
    let gx = eyes.lookX;
    let gy = eyes.lookY;
    const gMag = Math.hypot(gx, gy);
    if (gMag > 1) {
      gx /= gMag;
      gy /= gMag;
    }
    // 转侧时抑制反向后瞥（防止侧面时眼珠反贴耳后），并略向前缘引导聚焦
    const gxAdj = gx * fwd < 0 ? gx * lerp(1, 0.2, clamp((turn - 0.35) / 0.5, 0, 1)) : gx;
    const turnLookBias = fwd * 2.0 * Math.pow(turn, 0.9);
    const pupilDx = gxAdj * 3.0 + turnLookBias + (expression.pupilOffsetX ?? 0);
    const pupilDy = gy * 2.4 + (expression.pupilOffsetY ?? 0);

    for (const side of ['L', 'R']) {
      const eye = this.nodes.eyes[side];
      const ep = eyePos[side];
      eye.eyeRoot.setAttribute('display', ep.fade <= 0.02 ? 'none' : '');
      eye.eyeRoot.setAttribute('opacity', ep.fade.toFixed(2));
      eye.eyeRoot.setAttribute('transform', `translate(${ep.x.toFixed(2)}, ${eyeY.toFixed(2)}) scale(${ep.sx.toFixed(3)}, ${ep.sy.toFixed(3)})`);

      const eScale = expression.eyeScale ?? 1;
      eye.openGroup.setAttribute('display', effectiveEyeStyle === 'open' ? '' : 'none');
      eye.closedSleepy.setAttribute('display', effectiveEyeStyle === 'closed_sleepy' ? '' : 'none');
      eye.closedHappy.setAttribute('display', effectiveEyeStyle === 'closed_happy' ? '' : 'none');
      eye.dizzyEye.setAttribute('display', effectiveEyeStyle === 'dizzy' ? '' : 'none');

      if (effectiveEyeStyle === 'open') {
        eye.blinkWrap.setAttribute('transform', `scale(${eScale.toFixed(3)}, ${(eScale * eyes.blinkScaleY).toFixed(3)})`);
        const pScale = expression.pupilScale ?? 1;
        eye.pupilGroup.setAttribute('transform', `translate(${pupilDx.toFixed(2)}, ${pupilDy.toFixed(2)}) scale(${pScale.toFixed(3)})`);

        const upperDrop = (expression.upperLid ?? 0) * 14.0;
        const lidTilt = expression.lidFlat ? 0 : -(expression.browRot ?? 0) * eye.sign * 0.72;
        eye.upperLid.setAttribute('transform', `translate(0, ${upperDrop.toFixed(2)}) rotate(${lidTilt.toFixed(2)})`);
        const lowerRise = -(expression.lowerLid ?? 0) * 14.0;
        eye.lowerLid.setAttribute('transform', `translate(0, ${lowerRise.toFixed(2)})`);
      } else if (effectiveEyeStyle === 'dizzy' && side === 'L') {
        eye.dizzyEye.setAttribute('transform', `rotate(${((frame.time * 240) % 360).toFixed(1)})`);
      }

      const showBrow = Boolean(expression.showBrow) && !pose.suppressEyes;
      eye.brow.setAttribute('opacity', showBrow ? '1' : '0');
      if (showBrow) {
        const asymY = expression.asymBrow ? (side === 'R' ? -4.0 : 1.2) : 0;
        const asymRot = expression.asymBrow ? (side === 'R' ? -18 : 6) : 0;
        const by = -13.4 + (expression.browY ?? 0) + asymY;
        const brot = -(expression.browRot ?? 0) * eye.sign + asymRot;
        eye.brow.setAttribute('transform', `translate(0, ${by.toFixed(2)}) rotate(${brot.toFixed(2)})`);
      }
    }

    // 嘴巴随 3D 转头连续跟进到前轮廓边沿（前半段跟随鼻梁中线，后半段直抵侧面轮廓线）
    const activeMouth = pose.suppressEyes
      ? (pose.mouthOverride ?? 'smile')
      : (pose.mouthOverride ?? expression.mouth ?? 'smile');
    const mouthPop = frame.mouthPop ?? 1;
    const bodyHalfRef = (rig.bodyHalfWidth ?? 45) * 0.942;
    const bodyInnerHalfW = bodyHalfRef * bodyWidthScale;
    const faceBaseX = facePivot.x + pose.face.x;
    if (this.nodes.mouthClipRect) {
      this.nodes.mouthClipRect.setAttribute('x', (-bodyInnerHalfW - faceBaseX).toFixed(2));
      this.nodes.mouthClipRect.setAttribute('width', Math.max(4, bodyInnerHalfW * 2).toFixed(2));
    }
    const mouthMidX = fwd * Math.min(11.4, bodyInnerHalfW * 0.36);
    const mouthEndX = fwd * Math.max(6.5, bodyInnerHalfW - 2.1);
    const mouthX = turn <= 0.5 ? lerp(0, mouthMidX, tFirst) : lerp(mouthMidX, mouthEndX, tSecond);
    const mouthScaleX = mouthPop * lerp(1, 0.68, turn);
    this.nodes.mouthGroup.setAttribute(
      'transform',
      `translate(${mouthX.toFixed(2)}, ${(rig.mouthY ?? 14.5).toFixed(1)}) scale(${mouthScaleX.toFixed(3)}, ${(2 - mouthPop).toFixed(3)})`
    );
    for (const [mName, mNode] of Object.entries(this.nodes.mouths)) {
      mNode.setAttribute('display', mName === activeMouth ? '' : 'none');
    }

    // 7. 骨骼/枢轴/物理节点调试叠加层
    if (this.nodes.debugLayer) {
      const showDbg = Boolean(frame.debugOverlay);
      this.nodes.debugLayer.setAttribute('display', showDbg ? '' : 'none');
      if (showDbg) {
        this._renderDebugOverlay(rig, pose, chains, bodyWidthScale);
      }
    }
  }

  _renderDebugOverlay(rig, pose, chains, bodyWidthScale = 1) {
    const pBody = { x: rig.bodyPivot.x + pose.body.x, y: rig.bodyPivot.y + pose.body.y };
    const legSpread = 1 - 0.92 * Math.pow(clamp(pose.turn ?? 0, 0, 1), 0.85);
    const pLegL = { x: pBody.x + rig.legLPivot.x * legSpread + pose.legL.x, y: pBody.y + rig.legLPivot.y + pose.legL.y };
    const pLegR = { x: pBody.x + rig.legRPivot.x * legSpread + pose.legR.x, y: pBody.y + rig.legRPivot.y + pose.legR.y };
    const pArmL = { x: pBody.x + rig.armLPivot.x * bodyWidthScale + pose.armL.x, y: pBody.y + rig.armLPivot.y + pose.armL.y };
    const pArmR = { x: pBody.x + rig.armRPivot.x * bodyWidthScale + pose.armR.x, y: pBody.y + rig.armRPivot.y + pose.armR.y };
    const pFace = { x: pBody.x + rig.facePivot.x + pose.face.x, y: pBody.y + rig.facePivot.y + pose.face.y };
    const pClip = { x: pBody.x + rig.clipPivot.x * bodyWidthScale, y: pBody.y + rig.clipPivot.y };

    const seg = (a, b) => `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    const bonePath = [
      seg({ x: 0, y: 0 }, pBody),
      seg(pBody, pLegL),
      seg(pBody, pLegR),
      seg(pBody, pArmL),
      seg(pBody, pArmR),
      seg(pBody, pFace),
      seg(pBody, pClip),
    ].join(' ');
    this.nodes.dbgBones.setAttribute('d', bonePath);

    const chainSegs = [];
    const chainNodes = [];
    if (chains) {
      for (const [cid, pts] of Object.entries(chains)) {
        if (pts && pts.length > 1) {
          chainSegs.push(
            `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} ` +
            pts.slice(1).map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
          );
          pts.forEach((p, i) => chainNodes.push([`${cid[0]}${i}`, p.x, p.y, '#ff6b00']));
        }
      }
    }
    this.nodes.dbgChainLine.setAttribute('d', chainSegs.join(' '));

    const dots = this.nodes.dbgDots;
    dots.innerHTML = '';
    const pivots = [
      ['root', 0, 0, '#00a8e8'],
      ['body', pBody.x, pBody.y, '#00a8e8'],
      ['legL', pLegL.x, pLegL.y, '#00a8e8'],
      ['legR', pLegR.x, pLegR.y, '#00a8e8'],
      ['armL', pArmL.x, pArmL.y, '#00a8e8'],
      ['armR', pArmR.x, pArmR.y, '#00a8e8'],
      ['face', pFace.x, pFace.y, '#10b981'],
      ['clip', pClip.x, pClip.y, '#8b5cf6'],
      ...chainNodes,
    ];
    for (const [name, x, y, color] of pivots) {
      el('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 3.4, fill: color, stroke: '#fff', 'stroke-width': 1.2 }, dots);
      const txt = el('text', {
        x: (x + 5).toFixed(1), y: (y + 3).toFixed(1),
        'font-size': 8, 'font-family': 'monospace', 'font-weight': 'bold',
        fill: color,
      }, dots);
      txt.textContent = name;
    }
  }

  destroy() {
    if (this.svg && this.svg.parentNode) {
      this.svg.parentNode.removeChild(this.svg);
    }
    this.svg = null;
    this.nodes = {};
  }
}

// ===== packages/puppet/src/renderer-pixel.js =====
/**
 * Pawge pixel renderer — a chameleon, drawn entirely in code.
 * First-class alongside the SVG puppet renderer: a pet pack declares
 * `renderer: 'pixel'` (see pets/chameleon/petpack.json) and mount()
 * routes it here instead of the SVG puppet + page-world stack. The
 * pixel pet carries its own perception, gait, camouflage, brain and
 * skills because its body is procedural pixels, not authored parts;
 * the public handle shape (castSkill / getState / destroy) matches.
 * No image assets. Signature spiral tail, casque crest, independently
 * rotating turret eyes, zygodactyl gripping feet, dorsal spines.
 * Identity color is green. Camouflage is a cast skill: casting it
 * takes the color of the current surroundings and that color stays
 * resident until the next cast (or resetColor) — walking around
 * never recolors it on its own.
 * Six skills, six verbs, only one tongue: tongue grab, camouflage show,
 * tail-wrap hang, turret-eye search, leaf shade, skin shed.
 * Full state set wired into the brain: idle acts (look / yawn / throat
 * display / stretch / scratch), sit-rest, curled sleep (23:00-06:00
 * local + nap after long idle), startle, poke/drag reactions, land,
 * and drawn expressions (happy / surprised / sleepy / focused /
 * display, blush, mouth shapes, color emotion, throat fan).
 * Locomotion is honest everywhere: it walks/climbs to wherever it
 * goes; jumps only cross short gaps after walking to the takeoff.
 */

function createPixelPet(pack, options = {}) {
  const reduced = options.reducedMotion != null
    ? Boolean(options.reducedMotion)
    : matchMedia('(prefers-reduced-motion: reduce)').matches;
  const autonomy = options.autonomy !== false;
  const skillsOn = options.skills !== false;
  const speechOn = options.speech !== false;
  const fxMode = ['real', 'visual', 'off'].includes(options.skillEffects) ? options.skillEffects : 'real';
  const freqFactor = { low: 0.5, normal: 1, high: 2.5 }[options.skillFrequency] || 1;
  const onSkill = typeof options.onSkill === 'function' ? options.onSkill : null;
  const onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : null;
  const onCastChange = typeof options.onCastChange === 'function' ? options.onCastChange : null;
  const world = options.world || null;
  const abort = new AbortController();
  const signal = abort.signal;
  let destroyed = false;
  let rafId = 0;
  let nightOverride = null;

  /* ---------- color math ---------- */
  const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const rgbCss = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
  const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  function rgbHsl(c) {
    let [r, g, b] = c.map((v) => v / 255);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0;
    const l = (mx + mn) / 2, d = mx - mn;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (d) {
      if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return [h, s, l];
  }
  function hslRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    const f = (p, q, t) => { if (t < 0) t += 1; if (t > 1) t -= 1;
      return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    if (!s) return [l * 255, l * 255, l * 255];
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255];
  }
  // derive a full skin palette from one base color.
  // Barring/stripe stay in-hue so camouflage actually matches the element;
  // a threat flash (flashK 0..1) only ignites the bars toward the
  // complementary hue, the way a real panther chameleon displays.
  function palette(base, flashK) {
    let [h, s, l] = rgbHsl(base);
    // Camouflage must be able to go pale (white card), dark (code block)
    // or near-neutral (ink heading) — only clamp enough to stay readable.
    // Pattern contrast flips direction with lightness so barring/stripe
    // survive on pale and dark skins alike.
    s = Math.max(0.14, Math.min(0.8, s));
    l = Math.max(0.2, Math.min(0.68, l));
    const dir = l > 0.55 ? -1 : 1; // pattern steps away from the base tone
    const fk = flashK || 0;
    const barHue = h + 150 * fk;
    const tones = [
      rgbCss(hslRgb(h - 10, s * 0.9, Math.min(0.8, l + 0.24))),   // hi rim
      rgbCss(hslRgb(h - 6, s * 0.95, l + 0.12)),                  // light
      rgbCss(hslRgb(h, s, l)),                                    // body
      rgbCss(hslRgb(h + 4, s, l - 0.08)),                         // mid
      rgbCss(hslRgb(h + 7, s * 1.02, l - 0.16)),                  // deep
      rgbCss(hslRgb(h + 10, Math.min(0.7, s), Math.max(0.14, l - 0.27))), // shadow
    ];
    return {
      tones,
      outline: rgbCss(hslRgb(h, Math.min(0.65, Math.max(0.18, s * 0.85)), Math.min(0.3, Math.max(0.1, l - 0.34)))),
      deep: tones[4], body: tones[2], light: tones[1],
      belly: rgbCss(hslRgb(h - 14, s * 0.38, Math.min(0.8, l + 0.26))),
      bellyShade: rgbCss(hslRgb(h - 8, s * 0.5, Math.min(0.62, l + 0.1))),
      bar: rgbCss(hslRgb(barHue, Math.min(0.88, s + 0.1 + 0.22 * fk), l + dir * 0.13 + 0.24 * fk)),
      barDeep: rgbCss(hslRgb(barHue, Math.min(0.9, s + 0.14 + 0.18 * fk), l + dir * 0.22 + 0.2 * fk)),
      stripe: rgbCss(hslRgb(h - 16, Math.max(0.1, s * 0.5), l - dir * 0.14 + 0.08 * fk)),
      spot: rgbCss(hslRgb(h - 20, Math.max(0.08, s * 0.42), l - dir * 0.2 + 0.06 * fk)),
      crest: rgbCss(hslRgb(h + 10 * fk, s, l - 0.09)),
    };
  }
  const NATURAL = hexRgb((pack && pack.palette && pack.palette.body) || '#3f9e57');
  const INK = '#263238', CORAL = '#ff6b5e', TONGUE = '#e2547a', TONGUE_D = '#b93a5c';

  /* ---------- sprite ---------- */
  // 88x56 authored grid at 2x: long low torso (length ~1.5x depth),
  // modest casque, tapered hip and an open spiral tail under the body.
  const GW = 88, GH = 56, SCALE = 2;
  const W = GW * SCALE, H = GH * SCALE; // 176 x 112 px pet
  /* ---------- gait: distance-driven, feet plant ----------
   * One gait cycle covers STRIDE world px; phase advances only from
   * actual body travel, so a planted foot's world position is constant
   * (no skating). Duty factor 0.62: deliberate chameleon walk, three
   * feet down most of the time. Swing foot lifts, holds, places ahead;
   * stance foot travels backward relative to the body at ground speed. */
  const STRIDE = 36, DUTY = 0.62;
  const REACH = STRIDE * DUTY / 2 / SCALE; // foot travel ±, grid units
  function gaitStep(u) {
    u = ((u % 1) + 1) % 1;
    if (u < DUTY) return { rel: REACH * (1 - 2 * u / DUTY), lift: 0, planted: true };
    const v = (u - DUTY) / (1 - DUTY);
    const e = v * v * (3 - 2 * v);                       // ease out, hold, place
    const lift = Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.06)), 0.72) * 3.4;
    return { rel: -REACH + 2 * REACH * e, lift, planted: false };
  }
  const sprite = document.createElement('canvas'); sprite.width = GW; sprite.height = GH;
  const sg = sprite.getContext('2d');
  const hash2 = (x, y) => { let n = (x * 73856093) ^ (y * 19349663); n = (n ^ (n >> 13)) * 1274126177; return ((n ^ (n >> 16)) >>> 0) % 100; };

  /* Anatomy notes (veiled/panther chameleon proportions, side view):
   * laterally compressed body, long and low — torso length ~1.5x its
   * depth, gentle back arch; triangular CASQUE rising modestly above
   * the back line behind the eye; SHORT blunt snout (eye-to-tip shorter
   * than casque-to-eye); conical eye TURRETS with a small central
   * aperture; serrated dorsal crest + gular (throat) crest over an
   * inflatable throat fan; slender limbs, elbow/knee bowed, feet are
   * two fused opposing toe pads (zygodactyl grip); long prehensile tail
   * tapering into an OPEN spiral with a visible hole. */
  function drawCham(g, P, pose) {
    const px = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    const disc = (cx, cy, r, c) => { for (let y = -Math.ceil(r); y <= r; y++) { const w = Math.sqrt(Math.max(0, r * r - y * y)); px(cx - w, cy + y, w * 2 + 1, 1, c); } };
    const seg = (x1, y1, x2, y2, w, c) => {
      const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1)));
      for (let i = 0; i <= n; i++) px(x1 + (x2 - x1) * i / n - w / 2, y1 + (y2 - y1) * i / n - w / 2, w, w, c);
    };
    const bob = pose.bob || 0, rock = pose.rock || 0;
    const sitK = pose.sit === true ? 1 : (pose.sit || 0);   // continuous: smooth sit/stand
    const sleepK = pose.sleep || 0;                          // curled-up amount
    const startleK = pose.startle || 0;                      // inflate + crest flare
    const airK = pose.air || 0;                              // jump/fall leg tuck
    const landK = pose.landK || 0;                           // landing recovery splay
    // Short-legged stance: the whole body/head drops DROP grid units
    // toward the feet, so belly clearance is ~1/4 of body depth (real
    // chameleon proportions) and both leg segments shorten. The tail
    // coil already rests near the ground, so it drops far less and
    // keeps its spiral clear of the sprite edge.
    const DROP = 6;
    const by = bob + DROP;
    const tailBy = bob + 1.5;
    const lean = rock * 0.5 + (pose.headX || 0);
    const tones = P.tones;
    const ripplePal = pose.ripplePal || null;
    const waveX = pose.ripple == null ? -999 : 96 - pose.ripple * 116; // tail -> head
    const toneAt = (x, ti) => {
      ti = Math.max(0, Math.min(5, ti));
      if (ripplePal) {
        const d = x - waveX;
        if (d > -6 && d < 30 && (d < 22 || ((x | 0) + (ti & 1)) % 2 === 0)) return ripplePal.tones[ti];
      }
      return tones[ti];
    };
    const patK = pose.pattern == null ? 0 : pose.pattern;

    /* ----- prehensile tail: thick muscular base at the hip tapering
     * continuously to a fine tip; the distal half rests in an open
     * spiral under/behind the body (visible hole), ringed segments,
     * and the whole tail lags/sways with phase delay along its length
     * so it trails movement instead of moving as a stiff hook. ----- */
    if (!pose.tailHide) {
      const curl = pose.tailCurl == null ? 0.75 : pose.tailCurl;
      const sway = pose.tailSway || 0;
      const tailPts = [];
      // proximal sweep: hip -> back and down in a smooth drooping curve
      for (let i = 0; i <= 22; i++) {
        const k = i / 22, e = k * k * (3 - 2 * k);
        const lag = Math.sin(pose.t / 780 - k * 2.6) * 0.9 * k + sway * k * k;
        tailPts.push([21.5 - e * 13.5 + lag * 0.4,
                      33.8 + tailBy + Math.sin(k * Math.PI * 0.62) * 5.2 + k * 1.6 + lag * 0.55]);
      }
      // distal spiral: open coil tucked under the hip, tip fine inside.
      // curl opens/closes the coil (sleep tight, jump loose).
      const tcx = 11.6 + sway * 0.35, tcy = 45.4 + tailBy;
      const turns = 0.85 + curl * 0.85, r0 = 8.6 - curl * 1.1;
      for (let i = 1; i <= 64; i++) {
        const k = i / 64, a = -Math.PI * 0.78 - k * turns * Math.PI * 2;
        const r = r0 * (1 - k * 0.74);
        const lag = Math.sin(pose.t / 780 - 2.6 - k * 3.4) * (0.5 + k * 1.1) + sway * (0.5 + k * 0.8);
        tailPts.push([tcx + Math.cos(a) * r + lag * 0.45,
                      tcy + Math.sin(a) * r * 0.92 + lag * 0.4]);
      }
      const tailW = (i) => { const k = i / (tailPts.length - 1); return 1.15 + 5.3 * Math.pow(1 - k, 0.78); };
      // outline pass (slightly wider, dropped for a soft underside edge)
      tailPts.forEach((pt, i) => { const w = tailW(i) + 1.5; px(pt[0] - w / 2, pt[1] - w / 2 + 0.55, w, w, P.outline); });
      tailPts.forEach((pt, i) => {
        const k = i / (tailPts.length - 1), w = tailW(i);
        const band = (i % 9 === 4 || i % 9 === 5);
        px(pt[0] - w / 2, pt[1] - w / 2, w, w, band ? P.bar : toneAt(pt[0], 2));
        if (w > 2.6) { // lit top ridge + shaded underside, tapering with the tail
          px(pt[0] - w / 2, pt[1] - w / 2, w, Math.max(1, w * 0.3), toneAt(pt[0], 1));
          px(pt[0] - w / 2, pt[1] + w / 2 - Math.max(1, w * 0.28), w, Math.max(1, w * 0.28), toneAt(pt[0], 4));
        }
        // segmented rings: dark tick across the tail every few segments
        if (i % 6 === 3 && w > 1.9) {
          const q = tailPts[Math.min(tailPts.length - 1, i + 1)];
          const dx = q[0] - pt[0], dy = q[1] - pt[1], m = Math.hypot(dx, dy) || 1;
          seg(pt[0] - dy / m * w * 0.42, pt[1] + dx / m * w * 0.42,
              pt[0] + dy / m * w * 0.42, pt[1] - dx / m * w * 0.42, 1.15, band ? P.barDeep : toneAt(pt[0], 5));
        }
        if (i % 5 === 2 && w > 3.2) px(pt[0] - 0.6, pt[1] - 0.6, 1.3, 1.3, band ? P.barDeep : toneAt(pt[0], 3));
      });
    }

    /* ----- legs UNDER the body: distance-driven gait, feet plant -----
     * Slender upper/lower segments, knee/elbow bowed out; the foot is two
     * fused toe pads opposed like a mitten grip — pads splay flat when
     * planted and curl under in swing. Diagonal pairs, duty 0.62. */
    const gait = pose.gait || 0;
    const blend = pose.gaitBlend == null ? (pose.walking ? 1 : 0) : pose.gaitBlend;
    const foot = (hipX, hipY, phaseOff, far, front) => {
      const step = gaitStep(gait + phaseOff);
      const idleStep = (!pose.dangle && sitK < 0.5 && !pose.hang && sleepK < 0.5)
        ? Math.pow(Math.max(0, Math.sin(pose.t / 1050 + phaseOff * 6.1 + (far ? 1.7 : 0))), 10) : 0;
      const hangSway = pose.hang ? Math.sin(pose.t / 340 + phaseOff * 6.28) * 3.2 : 0;
      const rel = step.rel * (pose.climb ? 0.92 : 1);
      const lift = step.lift * (pose.climb ? 0.8 : 1);
      const gaitFx = hipX + rel + (far ? -1.6 : 0.8);
      const gaitFy = (far ? 51.1 : 52.4) - lift;
      const idleFx = hipX + idleStep * 1.8 + hangSway + (pose.climb ? (far ? -2.4 : 2.4) : 0)
        + sitK * 2.5
        + (front ? 1 : -1) * (landK * 2.4 + startleK * 1.7 + airK * 2.6)  // splay / tuck
        - sleepK * (front ? 2.4 : -1.2);                                  // feet folded in sleep
      const idleFy = 52.4 - idleStep * 2.6
        + (pose.dangle || pose.hang ? 2.6 + Math.sin(pose.t / 300 + phaseOff * 6.28) * 1.9 : 0)
        - sitK * 1.2 - airK * 3.4 - sleepK * 2.5;
      const fx = idleFx + (gaitFx - idleFx) * blend;
      const fy = idleFy + (gaitFy - idleFy) * blend;
      const hy = hipY + by + sitK * 2.4 + sleepK * 3.4;
      const bow = (2.7 + lift * blend * 0.7) * (front ? 1 : -1);
      const kx = (hipX + fx) / 2 + bow;
      const ky = hy + (fy - hy) * 0.44 - lift * blend * 0.42;
      const ti = far ? 4 : 2, tiD = far ? 5 : 4;
      seg(hipX, hy + 0.8, kx, ky + 0.8, 6.0, P.outline); seg(kx, ky + 0.8, fx, fy - 0.2, 4.3, P.outline);
      seg(hipX, hy, kx, ky, 4.6, toneAt(hipX, ti)); disc(hipX, hy + 0.4, 2.5, toneAt(hipX, ti));
      seg(hipX - 0.6, hy - 1.7, kx - 0.6, ky - 1.7, 2.0, toneAt(hipX, ti - 1));
      seg(hipX + 0.8, hy + 2.2, kx + 0.8, ky + 2.2, 1.8, toneAt(hipX, tiD));
      for (let i = 1; i <= 3; i++) {
        const tx = hipX + (kx - hipX) * i / 4, ty = hy + (ky - hy) * i / 4;
        px(tx - 1.6, ty - 0.5, 3.2, 1.1, toneAt(tx, tiD));
      }
      seg(kx, ky, fx, fy - 1.0, 3.4, toneAt(kx, ti)); disc(kx, ky, 1.9, toneAt(kx, ti));
      seg(kx - 0.8, ky, fx - 0.8, fy - 1.4, 1.4, toneAt(kx, ti - 1));
      // fused toe pads: rear bundle (2 toes) vs front bundle (3 toes),
      // groove between them, tiny claw nubs at the outer tips
      const cd = toneAt(fx, tiD);
      const curl = step.planted ? 0 : Math.min(1, lift / 3.2) * blend;
      const toeY = fy + curl * 1.1, toeIn = curl * 1.6;
      px(fx - 4.9 + toeIn, toeY, 4.3 - toeIn, 2.7, cd);
      px(fx + 0.7, toeY, 4.6 - toeIn, 2.7, cd);
      px(fx - 5.6 + toeIn, toeY + 1.9 - curl, 2.6, 2.0, cd);
      px(fx + 4.5 - toeIn, toeY + 1.9 - curl, 2.6, 2.0, cd);
      px(fx - 1.2 + toeIn * 0.4, toeY + 0.6, 1.1, 2.4, P.outline);       // pad groove
      px(fx - 3.4 + toeIn, toeY + 2.6 - curl * 0.8, 1.0, 1.4, P.outline); // toe split
      px(fx + 2.8 - toeIn, toeY + 2.6 - curl * 0.8, 1.0, 1.4, P.outline);
      px(fx - 6.3 + toeIn * 1.4, toeY + 3.4 - curl * 1.6, 1.4, 1.4, P.outline);
      px(fx + 6.0 - toeIn * 1.4, toeY + 3.4 - curl * 1.6, 1.4, 1.4, P.outline);
      px(fx - 4.5 + toeIn, toeY, 3.7 - toeIn, 1.1, toneAt(fx, ti - 1));
      px(fx + 1.1, toeY, 4.0 - toeIn, 1.1, toneAt(fx, ti - 1));
    };
    foot(52, 35, 0.50, true, true);        // far front  (diagonal B)
    foot(23, 34.5, 0.10, true, false);     // far hind   (diagonal A, offset)

    /* ----- body + head silhouette ----- */
    const aimDip = pose.aim ? 1.0 : 0;
    const sitDrop = 2.6 * sitK + 4.4 * sleepK;
    const headDx = -sleepK * 2.6 + startleK * 0.9;   // head tuck (sleep) / throw-up (startle)
    const headDy = sleepK * 3.4 - startleK * 1.7;
    const puff = (pose.puff || 0) + startleK * 0.55;  // display/startle: throat fan + inflate
    const gulp = pose.gulp || 0;            // swallow bulge travelling down throat
    const outline = [
      [18, 35], [15.5, 29], [17.5, 23],              // tapered hip, diagonal rump
      [23, 18.5], [32, 15.8], [42, 15.2],            // long low back, gentle arch
      [50, 16.4], [54, 19],                          // shoulder -> neck notch
      [55, 13.5], [57.5, 8], [61, 5.8],              // casque rear rise to modest peak
      [64.5, 7.8], [66.5, 12],                       // casque front slope
      [70, 15.5], [74, 18],                          // forehead plane
      [77.5, 20], [80, 22], [79.6, 24.8],            // SHORT blunt snout, nose, mouth
      [76.5, 27], [71.5, 28],                        // recessed chin
      [68, 32], [62, 36],                            // throat fan pouch -> chest
      [53, 38.6], [43, 39.4],                        // belly, shallow sag mid-body
      [34, 38.4], [24, 36.8],                        // belly tucks to hip
    ].map(([x, y]) => {
      const headK = x > 54 ? 1 : x > 44 ? 0.5 : 0.2;
      const fanK = (x > 58 && x < 76 && y > 24) ? 1 : 0;
      const puffY = puff * (y > 25 ? 2.6 : -1.5) * (x > 26 && x < 72 ? 1 : 0.3) + puff * fanK * 2.2;
      const gulpY = gulp * fanK * 2.4;
      // sleep curls the head back/down toward the tail; startle throws it up
      const curlX = -sleepK * (x > 54 ? 2.6 : x > 40 ? 0.8 : 0) + startleK * (x > 54 ? 0.9 : 0);
      const curlY = sleepK * (x > 54 ? 3.4 : x > 40 ? 1.4 : -0.8) - startleK * (x > 54 ? 1.7 : 0.4);
      return [x + lean * headK + puff * fanK * 1.2 + curlX,
              y + by + sitDrop + puffY + gulpY + curlY + (x > 68 ? aimDip : 0)];
    });
    const rowSpan = (y) => {
      let lo = 1e9, hi = -1e9;
      for (let i = 0; i < outline.length; i++) {
        const [x1, y1] = outline[i], [x2, y2] = outline[(i + 1) % outline.length];
        if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
          const x = x1 + (y - y1) / (y2 - y1) * (x2 - x1);
          lo = Math.min(lo, x); hi = Math.max(hi, x);
        }
      }
      return hi > lo ? [lo, hi] : null;
    };
    const spans = [], colTop = {}, colBot = {};
    for (let y = 1; y <= 54; y++) {
      const s = rowSpan(y + 0.5); spans[y] = s;
      if (s) for (let x = Math.ceil(s[0]); x <= s[1]; x++) {
        if (colTop[x] == null) colTop[x] = y;
        colBot[x] = y;
      }
    }
    const bars = [25, 35, 45];
    for (let y = 1; y <= 54; y++) {
      const span = spans[y]; if (!span) continue;
      const [x0, x1] = span;
      for (let x = Math.floor(x0); x <= x1; x++) {
        const top = colTop[x] == null ? y : colTop[x], bot = colBot[x] == null ? y : colBot[x];
        const yy = y - DROP; // body-relative row: pattern/texture follow the drop
        if (x <= x0 + 0.7 || x >= x1 - 1.3 || y <= top + 0.4 || y >= bot - 0.4) { px(x, y, 1, 1, P.outline); continue; }
        const depth = Math.max(1, bot - top);
        const t = (y - top) / depth;
        let ti = Math.round(t * 4.4 + (((x + y) % 2) ? 0.2 : -0.2));
        if (y === top + 1 && x < 55) ti = Math.min(ti, 1);
        if (y >= bot - 2) ti = Math.max(ti, 4);
        // head planes: casque rear facet dark, front facet lit, snout lit
        if (x >= 55 && yy <= 16) ti += (x < 62 - (yy - 6) * 0.3) ? 1 : -1;
        if (x >= 70 && yy <= 21 && y < top + 4) ti -= 1;
        if (x >= 63 && x < 74 && yy >= 24) ti += 1;  // jaw shade plane
        // overlapping scale rows: crescent shadow at each row's lower edge
        if (yy >= 17 && yy <= 37 && x < 56) {
          const row = (yy / 3.5) | 0, u = (x + (row % 2) * 2.2) % 4.4, v = yy % 3.5;
          if (v > 2.4 && u > 0.3 && u < 4.1) ti += 1;
          else if (v < 0.6 && u > 1.4 && u < 3.0 && hash2(x, yy) < 60) ti -= 1;
        }
        if (x >= 55 && yy <= 17 && ((x + yy * 2) % 6 === 0)) ti += 1;
        if (x >= 55 && yy <= 12 && hash2(x, yy) < 24) ti -= 1;
        const hs = hash2(x * 3, y * 3);
        if (hs < 3) ti -= 1; else if (hs > 97) ti += 1;
        let c = toneAt(x, ti);
        // flank barring (slanted) / spots when pattern flips
        if (yy >= 18 && yy <= 37 && x < 56) {
          for (const bx of bars) {
            const slant = (yy - 27) * 0.15;
            const half = 1.9 - Math.abs(yy - 27) * 0.04;
            const d = Math.abs(x - (bx + slant));
            if (patK > 0.5) {
              const sd = ((x - bx) / 3.3) ** 2 + ((yy - 23) / 3.1) ** 2;
              const sd2 = ((x - bx - 2) / 2.5) ** 2 + ((yy - 31) / 2.5) ** 2;
              if (sd < 1 || sd2 < 1) c = P.bar;
            } else if (d < half && hash2(bx | 0, yy) > 14) c = d > half - 1.0 ? P.barDeep : P.bar;
            const sd = ((x - bx - slant) / 1.7) ** 2 + ((yy - 27) / 2.7) ** 2;
            if (sd < 1) c = P.spot;
          }
        }
        // pale lateral stripe + dot row
        if (x >= 18 && x <= 54) {
          const sy = 28 + Math.round(Math.sin((x - 18) / 36 * Math.PI) * 1.5);
          if (yy === sy && x % 10 !== 9) c = P.stripe;
          if (yy === sy + 2 && x % 6 === 2) c = P.stripe;
        }
        // belly plates
        if (x < 58 && y >= bot - 5 && yy > 32 && !(y === bot - 5 && (x % 2 === 0))) {
          c = (yy % 3 === 0 || x % 5 === 0) ? P.bellyShade : P.belly;
          if (y >= bot - 2) c = P.bellyShade;
        }
        // throat fan pleats
        if (x >= 60 && x <= 71 && yy >= 28 && yy <= 36 && ((x - yy) % 4 === 0)) c = P.bar;
        px(x, y, 1, 1, c);
      }
    }
    // dorsal crest: distinct serrated triangles swept back along the spine
    for (let i = 0; i < 11; i++) {
      const x = 18.5 + i * 3.35, topY = (colTop[Math.round(x)] == null ? 17 : colTop[Math.round(x)]);
      const hgt = (2.2 + Math.sin(i / 10 * Math.PI) * 1.8 + (pose.flash ? 1.2 : 0)
        + Math.sin(pose.t / 720 + i * 0.9) * 0.25) * (1 - sleepK * 0.45) + startleK * 1.7;
      for (let r = 0; r < hgt; r++) {
        const w = Math.max(1.0, 3.4 - r * 1.05);
        px(x + (3.4 - w) / 2 - r * 0.45, topY - 1 - r, w, 1, r > hgt - 1.4 ? P.outline : P.crest);
      }
      px(x + 0.3, topY - 1, 1, Math.max(1, hgt - 1.2), toneAt(x, 1));
    }
    // casque ridge: lit crest line peak -> forehead, dark rear edge
    for (let i = 0; i <= 8; i++) {
      const k = i / 8;
      px(61.5 + k * 9 + lean + headDx, 7.2 + k * k * 9.5 + by + sitDrop + headDy, 1.6, 1.3, toneAt(66, 0));
      px(60.6 - k * 4.6 + lean * 0.8 + headDx, 7.6 + k * 7.5 + by + sitDrop + headDy, 1.4, 1.3, P.outline);
    }
    // throat fan membrane: a pleated dewlap drops under the chin on display
    if (puff > 0.12) {
      for (let x = 59; x <= 72; x++) {
        const botY = colBot[Math.round(x + lean + headDx)] == null ? 35 + by + sitDrop : colBot[Math.round(x + lean + headDx)];
        const depth = puff * Math.max(0, 6.2 - Math.abs(x - 65.5) * 0.62);
        if (depth < 0.8) continue;
        px(x + lean + headDx, botY - 0.5, 1.7, depth, (x % 3 === 0) ? P.barDeep : toneAt(x, 1));
        px(x + lean + headDx, botY + depth - 1.2, 1.7, 1.2, P.outline);
      }
    }
    // gular crest: serrated throat fan edge, flares with puff
    const fan = (pose.flash ? 4.8 : 3.0) + puff * 2.4;
    for (let i = 0; i < 8; i++) {
      const x = 59.5 + i * 1.75 + lean + headDx, botY = (colBot[Math.round(x)] == null ? 35 : colBot[Math.round(x)]);
      const hgt = fan - Math.abs(i - 3.5) * 0.5;
      px(x, botY, 1.5, hgt, P.crest); px(x, botY + hgt - 1, 1.5, 1, P.outline);
    }
    // mouth line (long, chameleon grin), jaw shade, nostril, canthal ridge
    const mx = 79.6 + lean + headDx, my = 24.8 + by + sitDrop + headDy + aimDip;
    for (let i = 0; i < 10; i++) px(mx - i, my - Math.sin(i / 10 * Math.PI) * 1.1, 1.2, 1.2, P.outline);
    px(mx - 9.5, my + 1.7, 8.5, 1, toneAt(mx - 4, 4));
    if (pose.mouthOpen) { px(mx - 7.2, my + 1, 7.4, 3.4, '#7c2d3e'); px(mx - 2.0, my + 2.4, 2.6, 2.0, TONGUE); px(mx - 7.2, my + 3.9, 7.4, 1, P.outline); }
    else if (pose.mouth === 'smile') {
      // open grin + upturned corner: happy
      px(mx - 6.4, my + 0.9, 6.2, 2.2, '#7c2d3e'); px(mx - 4.6, my + 2.2, 3.4, 1.4, TONGUE);
      px(mx - 6.4, my + 3.0, 6.2, 1, P.outline); px(mx - 10.6, my - 1.9, 1.7, 1.7, P.outline); px(mx - 9.6, my - 1.0, 1.5, 1.5, P.outline);
    } else if (pose.mouth === 'o') {
      disc(mx - 3.4, my + 1.7, 2.1, P.outline); disc(mx - 3.4, my + 1.7, 1.45, '#7c2d3e'); px(mx - 4.1, my + 2.2, 1.6, 1.2, TONGUE);
    } else if (pose.mouth === 'yawn') {
      disc(mx - 4.4, my + 2.4, 3.2, P.outline); disc(mx - 4.4, my + 2.4, 2.5, '#7c2d3e');
      px(mx - 6.2, my + 3.8, 3.8, 1.7, TONGUE); px(mx - 7.2, my + 5.6, 6.4, 1.1, P.outline);
    } else if (pose.mouth === 'flat') {
      px(mx - 9.5, my + 0.3, 9.5, 1.4, P.outline);   // focused: set jaw, no grin curve
    }
    // blush: dithered coral cheek patch (happy / poked / shade-napping)
    if (pose.blush) {
      for (let bx2 = 61; bx2 <= 67; bx2++) for (let by2 = 26; by2 <= 28; by2++) {
        if (hash2(bx2 * 3, by2 * 7) < 44) px(bx2 + lean + headDx, by2 + by + sitDrop + headDy, 1.5, 1.3, '#ff9d8a');
      }
    }
    px(mx - 2.4, my - 3.6, 1.6, 1.6, P.outline);
    for (let i = 0; i < 6; i++) px(mx - 3 - i * 1.5, my - 5.2 - i * 0.9, 1.5, 1.2, toneAt(mx, 0));
    // neck crease + jaw plane line
    for (let i = 0; i < 12; i++) px(54.6 + Math.sin(i / 11 * Math.PI) * 1.5 + lean * 0.5 + headDx * 0.5, 18 + i * 1.4 + by + sitDrop + headDy * 0.6, 1.3, 1.5, toneAt(55, 5));
    for (let i = 0; i < 8; i++) px(63 + i * 1.5 + lean + headDx, 25.8 - Math.sin(i / 7 * Math.PI) * 1.2 + by + sitDrop + headDy + aimDip * 0.5, 1.5, 1.2, toneAt(67, 4));

    /* ----- turret eyes, the real anatomy -----
     * Side view shows ONE near turret: a conical, scale-covered dome
     * fused to the head, with only a SMALL central aperture — a dark
     * pupil hole ringed by a scaly eyelid. There is no eyeball: no
     * white, no big amber iris. The turret "rotates" by the aperture
     * travelling within the cone while the concentric scale rings and
     * apex shading follow it. The far turret is mostly occluded by the
     * casque — just a small shadowed cone tip peeking behind it, never
     * a paired second eyeball. Blink/sleep = the aperture closes;
     * surprised = it widens; focused = it constricts under a brow lid. */
    const eye = (ex, ey, r, look, lid, far) => {
      const base = far ? 4 : 3, lit = far ? 2 : 1, hi = far ? 1 : 0, deep = far ? 5 : 4;
      // cone body: outline dropped for a soft underside, then scaled dome
      disc(ex, ey + 0.9, r + 1.1, P.outline);
      disc(ex, ey, r + 0.7, toneAt(ex, base));
      // apex: where the aperture sits; travels inside the cone with gaze
      const ax = ex + look.x * r * 0.36, ay = ey + look.y * r * 0.36;
      // directional shading: lit cap toward the apex, shadow opposite
      disc(ex - r * 0.18 + look.x * r * 0.14, ey - r * 0.3 + look.y * r * 0.14, r * 0.74, toneAt(ex, lit));
      disc(ex - r * 0.34 + look.x * r * 0.1, ey - r * 0.46 + look.y * r * 0.1, r * 0.4, toneAt(ex, hi));
      // scale texture over the whole cone (deterministic granules),
      // denser/darker toward the rim — camouflage tones throughout
      for (let gy = -r; gy <= r; gy += 1.7) {
        for (let gx = -r; gx <= r; gx += 1.7) {
          const d = Math.hypot(gx, gy);
          if (d > r - 0.4 || d < r * 0.34) continue;
          const hsh = hash2(Math.round(ex + gx) * 3, Math.round(ey + gy) * 5);
          if (hsh < 34) px(ex + gx, ey + gy, 1.5, 1.5, toneAt(ex, d > r * 0.72 ? deep : base));
          else if (hsh > 88) px(ex + gx, ey + gy, 1.4, 1.4, toneAt(ex, lit));
        }
      }
      // concentric scale rings around the apex — they move with gaze,
      // which is what makes the turret read as rotating
      for (const rr of [0.58, 0.82]) {
        for (let a = 0; a < Math.PI * 2; a += 0.3) {
          const rx = ax + Math.cos(a) * r * rr, ry = ay + Math.sin(a) * r * rr;
          if (Math.hypot(rx - ex, ry - ey) > r - 0.3) continue;
          if (hash2(Math.round(rx * 2), Math.round(ry * 2)) < 62)
            px(rx, ry, 1.4, 1.4, toneAt(ex, Math.sin(a) > 0.25 ? deep : base));
        }
      }
      // rim scales: bumpy outline of the cone
      for (let a = 0; a < Math.PI * 2; a += 0.26) {
        const rx = ex + Math.cos(a) * (r - 0.2), ry = ey + Math.sin(a) * (r - 0.2);
        px(rx, ry, 1.6, 1.6, ((a * 3) | 0) % 2 ? toneAt(ex, base) : toneAt(ex, deep));
      }
      const pupilK = pose.pupilK || 1;
      if (lid > 0.8) {
        // closed: aperture shut, curved lid seam over the cone apex
        for (let a = Math.PI * 0.1; a <= Math.PI * 0.9; a += 0.14)
          px(ax + Math.cos(a) * r * 0.44, ay + Math.sin(a) * r * 0.3 - r * 0.05, 1.8, 1.8, P.outline);
        px(ax - r * 0.42, ay - r * 0.3, r * 0.84, 1.3, toneAt(ex, base));
      } else {
        // eyelid ring: a circlet of lid scales around the opening.
        // It shrinks as the lid closes (blink = aperture closes).
        const open = Math.max(0.12, 1 - lid * 0.88);
        const ringR = Math.max(far ? 1.05 : 1.5, r * (far ? 0.33 : 0.4) * Math.min(1.18, pupilK) * (0.55 + 0.45 * open));
        for (let a = 0; a < Math.PI * 2; a += 0.24) {
          const rx = ax + Math.cos(a) * ringR, ry = ay + Math.sin(a) * ringR * (0.45 + 0.55 * open);
          px(rx, ry, 1.7, 1.7, ((a * 4) | 0) % 2 ? toneAt(ex, deep) : toneAt(ex, base));
        }
        // the aperture itself: small dark hole, thin amber rim inside
        // the lid ring, black pupil at the centre. Surprised widens it
        // (pupilK), focused constricts it — never a cartoon eyeball.
        const apR = Math.max(far ? 0.5 : 0.9, r * (far ? 0.17 : 0.26) * pupilK * open);
        disc(ax, ay, apR + (far ? 0.35 : 0.7), P.outline);
        if (!far) disc(ax, ay, apR, '#b97e26');            // thin iris rim, near eye only
        disc(ax, ay, Math.max(0.55, apR * 0.68), far ? P.outline : '#160f06'); // pupil hole
        if (!far && r > 4) px(ax - apR * 0.55, ay - apR * 0.7, 1.1, 1.1, '#fff3d6'); // pin glint
        if (lid > 0.08) {
          // droop: lid scales creep down over the top of the aperture
          const droopH = lid * ringR * 1.15;
          for (let gx = -ringR; gx <= ringR; gx += 1.5) {
            const edge = Math.sqrt(Math.max(0, ringR * ringR - gx * gx));
            px(ax + gx, ay - edge - 0.6, 1.6, Math.min(droopH, edge + droopH * 0.4), toneAt(ex, base));
          }
        }
        if (r > 4 && pose.expr === 'focused') {
          // determined slanted brow-lid over the turret
          for (let i = -r; i <= r; i += 1.4) {
            const edgeY = ey - r * 0.98 + ((i + r) / (2 * r)) * r * 0.3;
            px(ex + i, ey - r - 0.6, 1.7, Math.max(1, edgeY - (ey - r - 0.6)), toneAt(ex, base));
            px(ex + i, edgeY, 1.7, 1.2, P.outline);
          }
        }
        if (r > 4 && pose.expr === 'happy') {
          // happy squint: lower lid rises in a ∩ arc under the aperture
          for (let a = Math.PI * 1.08; a <= Math.PI * 1.92; a += 0.13)
            px(ax + Math.cos(a) * ringR * 1.25, ay + Math.sin(a) * ringR * 0.72 + ringR * 0.85, 1.6, 1.6, P.outline);
          px(ax - ringR * 1.1, ay + ringR * 0.95, ringR * 2.2, r * 0.3, toneAt(ex, lit));
        }
      }
    };
    // far turret: small, shadowed, mostly behind the casque slope —
    // only its cone tip peeks out; drawn first so the casque ridge
    // line (below) overlaps its front edge
    eye(54.6 + lean * 0.6 + headDx * 0.8, 11.6 + by + sitDrop + headDy * 0.9, 2.5, pose.eyeB, pose.lidB, true);
    // near turret: the one eye of the side view
    eye(67 + lean + headDx, 18.2 + by + sitDrop + headDy + aimDip * 0.6, 6.6, pose.eyeA, pose.lidA, false);
    for (let i = 0; i < 7; i++) px(62 + i * 1.6 + lean + headDx, 12 - Math.sin(i / 6 * Math.PI) * 1.3 + by + sitDrop + headDy, 1.7, 1.3, toneAt(66, 0));

    /* ----- near legs over body (front leg raises to hold the leaf) ----- */
    if (pose.armUp) {
      const k = pose.armK == null ? 1 : pose.armK;
      const sx2 = 55 + lean, sy2 = 35 + by + sitDrop;
      // one front foot, three verbs: hold the leaf / scratch the casque / stretch forward
      let tx2 = 64 + lean, ty2 = 17 + by;
      if (pose.armMode === 'scratch') { tx2 = 58.5 + lean + Math.sin(pose.t / 52) * 1.7; ty2 = 10.5 + by + sitDrop + Math.cos(pose.t / 52) * 1.3; }
      else if (pose.armMode === 'stretch') { tx2 = 75 + lean; ty2 = 49.5; }
      const hx = sx2 + (tx2 - sx2) * k, hy2 = sy2 + (ty2 - sy2) * k + Math.sin(pose.t / 520) * 0.7 * k;
      const ex2 = (sx2 + hx) / 2 + 4.5 * k, ey2 = (sy2 + hy2) / 2 + 2;
      seg(sx2, sy2 + 0.8, ex2, ey2 + 0.8, 6.2, P.outline); seg(ex2, ey2 + 0.8, hx, hy2 + 0.8, 4.6, P.outline);
      seg(sx2, sy2, ex2, ey2, 4.8, toneAt(sx2, 2)); seg(ex2, ey2, hx, hy2, 3.5, toneAt(sx2, 2));
      seg(sx2 - 1, sy2 - 1, ex2 - 1, ey2 - 1, 1.7, toneAt(sx2, 1));
      px(hx - 3.6, hy2 - 1.8, 3.6, 2.8, toneAt(hx, 4));   // toe pads gripping the stem
      px(hx + 0.8, hy2 - 1.8, 3.6, 2.8, toneAt(hx, 4));
      px(hx - 0.9, hy2 - 3.2, 2.2, 1.9, toneAt(hx, 3));
    } else foot(55, 36, 0, false, true);          // near front (diagonal A)
    foot(26, 35.5, 0.60, false, false);    // near hind  (diagonal B, offset)
  }

  /* ---------- canvas & matter ---------- */
  const canvas = document.createElement('canvas');
  canvas.className = 'pawge-pixel-canvas';
  canvas.setAttribute('data-pawge-ignore', 'true');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;z-index:998;pointer-events:none;image-rendering:pixelated';
  document.body.appendChild(canvas);
  if (!document.getElementById('pawge-pixel-styles')) {
    const style = document.createElement('style');
    style.id = 'pawge-pixel-styles';
    style.textContent = '.pawge-pixel-bubble{position:fixed;z-index:1000;pointer-events:none;font-weight:800;letter-spacing:.02em;font-size:13.5px;line-height:1.25;background:#fff;color:#263238;border:3px solid #263238;padding:6px 12px 7px;box-shadow:4px 4px 0 #263238;opacity:0;transition:opacity .14s ease,transform .18s cubic-bezier(.2,1.6,.4,1);transform:translateY(4px) scale(.92);white-space:nowrap;max-width:calc(100vw - 16px);text-align:center}.pawge-pixel-bubble::after{content:"";position:absolute;left:50%;bottom:-9px;width:10px;height:10px;background:#fff;border-right:3px solid #263238;border-bottom:3px solid #263238;transform:translateX(-50%) rotate(45deg)}';
    (document.head || document.documentElement).appendChild(style);
  }
  const ctx = canvas.getContext('2d');
  function resize() { canvas.width = innerWidth; canvas.height = innerHeight; }
  addEventListener('resize', resize, { signal }); resize();

  const particles = [], stains = [];
  const STAMPS = {
    leaf: ['00011', '00111', '01110', '11100', '11000'],
    leafB: ['010', '111', '010'],
    bit: ['11', '11'], speck: ['1'],
    drop: ['010', '111', '111', '010'],
    star: ['00100', '01110', '11111', '01010', '10001'],
    chip: ['0110', '1111', '1110', '0110'],
  };
  let hitStop = 0;
  function spawn(x, y, kind, n, power, colors, up) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (0.6 + Math.random() * 2.2) * power;
      particles.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (up == null ? 1.6 : up),
        stamp: STAMPS[kind], color: colors[i % colors.length],
        size: kind === 'leaf' ? 3 : 3 + (Math.random() * 3 | 0),
        rot: (Math.random() - 0.5) * 1.2, vr: (Math.random() - 0.5) * 0.22,
        life: 1, decay: 0.009 + Math.random() * 0.012, grav: kind === 'leaf' ? 0.045 : 0.13,
        flutter: kind === 'leaf' || kind === 'leafB',
      });
    }
  }
  function drawStamp(p) {
    const s = p.size, rows = p.stamp;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot || 0);
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    ctx.fillStyle = p.color;
    const ox = -rows[0].length * s / 2, oy = -rows.length * s / 2;
    rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1') ctx.fillRect(ox + i * s, oy + j * s, s, s); });
    ctx.restore(); ctx.globalAlpha = 1;
  }
  function addStain(x, y, r, color, alpha) {
    const blobs = [];
    for (let i = 0; i < 10; i++) blobs.push({
      dx: (Math.random() - 0.5) * r * 1.7, dy: (Math.random() - 0.5) * r * 0.5,
      w: r * (0.35 + Math.random() * 0.6), h: r * (0.15 + Math.random() * 0.28),
    });
    stains.push({ x, y, blobs, color, alpha, life: 1, bloom: 0.3 });
  }

  /* ---------- perception + color sampling ---------- */
  const platformSelector = options.platformSelector
    || (pack && pack.platformSelector)
    || '[data-platform], h1, h2, h3, h4, pre, blockquote, article, figure, img, table, button, [role="tab"], nav a, li';
  function platforms() {
    if (world && typeof world.getPlatforms === 'function') {
      return world.getPlatforms();
    }
    const list = [];
    const seen = new Set();
    document.querySelectorAll(platformSelector).forEach((el) => {
      if (seen.has(el) || el.closest('[data-pawge-ignore]')) return;
      if (el.closest('form, [data-pawge-zone]')) return; // never perch on form/privacy areas
      seen.add(el);
      // Visible-surface gate (shared with core perception): stand only
      // on a top a human can see; climb only a visibly solid side.
      // Text glyphs are a perch, never a wall; transparent wrappers
      // are not platforms at all.
      const textStand = /^(H1|H2|H3|H4|PRE|BLOCKQUOTE|LI|BUTTON|A)$/.test(el.tagName)
        || el.getAttribute('role') === 'tab';
      const surface = assessVisibleSurface(el, { textStand });
      if (!surface) return;
      const r = surface.rect;
      if (r.width < 60 || r.height < 18) return;
      list.push({
        el, x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height,
        climbLeft: surface.climbLeft, climbRight: surface.climbRight,
        surface: surface.reason,
      });
    });
    // Dedupe coincident tops (figure wrapping its img): keep the
    // tighter surface.
    return list.filter((q, i) => !list.some((o, j) => j !== i
      && Math.abs(o.y - q.y) <= 4 && Math.abs(o.x - q.x) <= 8
      && (o.h < q.h || (o.h === q.h && j < i))));
  }
  function visibleWalls(dest) {
    const walls = [];
    if (dest.climbLeft) walls.push(dest.x - 16);
    if (dest.climbRight) walls.push(dest.x + dest.w + 16);
    return walls;
  }
  function parseColor(css) {
    const m = /rgba?\(([^)]+)\)/.exec(css || ''); if (!m) return null;
    const p = m[1].replace(/\//g, ' ').split(/[\s,]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.some(Number.isNaN)) return null;
    return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 };
  }
  const over = (fg, bg) => fg.a >= 1 ? fg.rgb : mix(bg, fg.rgb, Math.max(0, Math.min(1, fg.a)));
  // every color stop of a gradient (computed style normalizes to rgb/rgba)
  function gradientColor(bgImage) {
    if (!bgImage || !/gradient\(/.test(bgImage)) return null;
    const stops = [...bgImage.matchAll(/rgba?\([^)]+\)/g)]
      .map((m) => parseColor(m[0])).filter((c) => c && c.a > 0.05);
    if (!stops.length) return null;
    const w = stops.reduce((n, c) => n + c.a, 0);
    return stops.reduce((acc, c) => acc.map((v, i) => v + c.rgb[i] * c.a / w), [0, 0, 0]);
  }
  // dominant color of an image/canvas/video/svg: small offscreen draw,
  // saturation-weighted bucket vote so a colorful subject beats backdrop.
  const imgColorCache = new WeakMap();
  function imageColor(el) {
    const src = el.currentSrc || el.src || '';
    const hit = imgColorCache.get(el);
    if (hit && hit.src === src) return hit.rgb;
    let rgb = null;
    try {
      const c = document.createElement('canvas'); c.width = 24; c.height = 24;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(el, 0, 0, 24, 24);
      const d = g.getImageData(0, 0, 24, 24).data;
      const buckets = new Map(); let tr = 0, tg = 0, tb = 0, tn = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 128) continue;
        const px = [d[i], d[i + 1], d[i + 2]];
        tr += px[0]; tg += px[1]; tb += px[2]; tn++;
        const key = px.map((v) => v >> 5).join(',');
        const sat = rgbHsl(px)[1];
        const b = buckets.get(key) || { w: 0, r: 0, g: 0, b: 0 };
        const wgt = 0.35 + sat; b.w += wgt; b.r += px[0] * wgt; b.g += px[1] * wgt; b.b += px[2] * wgt;
        buckets.set(key, b);
      }
      if (tn) {
        let best = null;
        for (const b of buckets.values()) if (!best || b.w > best.w) best = b;
        const dom = [best.r / best.w, best.g / best.w, best.b / best.w];
        rgb = mix(dom, [tr / tn, tg / tn, tb / tn], 0.35); // dominant, averaged
      }
    } catch (_) { rgb = null; } // tainted / not loaded yet: caller falls back
    if (rgb) imgColorCache.set(el, { src, rgb });
    return rgb;
  }
  // background-image: url(...) loads async; re-adopt once it lands.
  const bgImgCache = new Map();
  function bgImageColor(bgImage) {
    const m = /url\(["']?([^"')]+)["']?\)/.exec(bgImage || '');
    if (!m) return null;
    if (bgImgCache.has(m[1])) return bgImgCache.get(m[1]);
    bgImgCache.set(m[1], null);
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => { bgImgCache.set(m[1], imageColor(im)); };
    im.src = m[1];
    return null;
  }
  /**
   * Dominant color of ANY element it stands on. Candidates compete by
   * coverage x saturation: the element's own surface (bg composited over
   * ancestors, gradient stops, bg image), its border and text, a media
   * child (image average), and saturated descendant accents (a coral
   * button inside a white card tints, never replaces, the card color).
   */
  function sampleElementColor(el) {
    if (!el) return NATURAL.slice();
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const area = Math.max(1, rect.width * rect.height);
    const cands = []; // {rgb, w}
    const add = (rgb, w, src) => { if (rgb && w > 0) cands.push({ rgb, w, src }); };
    // media: the picture IS the surface
    const media = /^(IMG|CANVAS|VIDEO)$/.test(el.tagName) ? el
      : el.querySelector(':scope > img, :scope > canvas, :scope > video, :scope > picture img');
    if (media) {
      const mr = media.getBoundingClientRect();
      add(imageColor(media), 0.25 + 2.2 * Math.min(1, (mr.width * mr.height) / area));
    }
    // own surface: gradient / bg-image over bg color over ancestor chain
    let surface = null;
    const grad = gradientColor(cs.backgroundImage);
    const bgImg = grad ? null : bgImageColor(cs.backgroundImage);
    const ownBg = parseColor(cs.backgroundColor);
    if (grad || bgImg) surface = grad || bgImg;
    if (ownBg && ownBg.a > 0.03) surface = surface ? over({ rgb: surface, a: 0.85 }, ownBg.rgb) : null;
    if (!surface || (ownBg && ownBg.a < 1)) {
      let anc = el.parentElement, under = null;
      while (anc && !under) {
        const acs = getComputedStyle(anc);
        under = gradientColor(acs.backgroundImage) || bgImageColor(acs.backgroundImage);
        const abg = parseColor(acs.backgroundColor);
        if (!under && abg && abg.a > 0.03) under = abg.rgb;
        anc = anc.parentElement;
      }
      under = under || [255, 255, 255];
      surface = surface ? surface : (ownBg && ownBg.a > 0.03 ? over(ownBg, under) : under);
    }
    const surfaceSat = rgbHsl(surface)[1] * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, rgbHsl(surface)[2])));
    const ownSurface = Boolean(grad || bgImg || (ownBg && ownBg.a > 0.5));
    // an inherited backdrop (transparent heading/li) is not the element's
    // own color — its text is. Only an owned surface dominates.
    add(surface, media ? 0.35 : ownSurface ? 1.6 : 0.35, 'surface');
    // border + text: what a heading/button actually shows
    for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
      const bw = parseFloat(cs[`border${side}Width`]) || 0;
      const bc = parseColor(cs[`border${side}Color`]);
      if (bw > 0 && bc && bc.a > 0.1) add(over(bc, surface), 0.22 + Math.min(0.5, bw / 6), 'accent');
    }
    const fg = parseColor(cs.color);
    const isTexty = /^(H1|H2|H3|H4|H5|H6|A|BUTTON|LI|BLOCKQUOTE|PRE|TD|TH)$/.test(el.tagName)
      || (el.textContent || '').trim().length > 0;
    if (fg && fg.a > 0.1) add(over(fg, surface), isTexty ? 0.85 : 0.25, 'text');
    // descendant accents, area-weighted (bounded scan)
    let accentW = 0;
    const kids = el.querySelectorAll('*');
    for (let i = 0; i < Math.min(kids.length, 48); i++) {
      const k = kids[i];
      if (k.closest('[data-pawge-ignore]')) continue;
      const kcs = getComputedStyle(k);
      const kr = k.getBoundingClientRect();
      const frac = Math.min(1, (kr.width * kr.height) / area);
      if (frac < 0.01) continue;
      const kGrad = gradientColor(kcs.backgroundImage);
      const kBg = parseColor(kcs.backgroundColor);
      const kCol = kGrad || (kBg && kBg.a > 0.5 ? kBg.rgb : null);
      if (kCol && rgbHsl(kCol)[1] * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, rgbHsl(kCol)[2]))) > 0.18) { add(kCol, 1.6 * Math.sqrt(frac), 'accent'); accentW += frac; }
    }
    // box-shadow color is part of how the element reads (coral quote shadow)
    const shadow = parseColor((cs.boxShadow || '').match(/rgba?\([^)]+\)/)?.[0]);
    if (shadow && shadow.a > 0.1) add(over(shadow, surface), 0.55, 'accent');
    // score: coverage, boosted when saturated and the surface is neutral.
    // Effective saturation fades near white/black, where hue is meaningless
    // (cream paper must not read as saturated amber).
    const effSat = (rgb) => { const [, ss, ll] = rgbHsl(rgb); return ss * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, ll))); };
    let best = null, bestScore = -1;
    for (const c of cands) {
      const sat = effSat(c.rgb);
      const score = c.w * (0.55 + sat) * (surfaceSat < 0.18 && sat > 0.18 ? 1.5 : 1);
      if (score > bestScore) { bestScore = score; best = c; }
    }
    let pick = best ? best.rgb : surface;
    // an accent winner on a neutral surface reads as a tint of that surface
    if (best && best.src === 'accent' && surfaceSat < 0.18 && !media) pick = mix(surface, pick, 0.62);
    const [h, s, l] = rgbHsl(pick);
    const sOut = s < 0.06 ? s : Math.max(0.16, Math.min(0.8, s * (0.15 + 0.85 * Math.sin(Math.PI * Math.min(0.98, Math.max(0.02, l))))));
    return hslRgb(h, sOut, Math.max(0.24, Math.min(0.66, l)));
  }

  /* ---------- pet & brain ---------- */
  const pet = {
    x: innerWidth - 190, y: 320, vx: 0, vy: 0, dir: -1, state: 'idle', plat: null,
    targetX: 0, t: 0, nextThink: 0, castAt: performance.now() + 18000, lastSkill: null,
    gait: 0, gaitBlend: 0, walkV: 0, turnT: 0, turnTo: null,
    fromX: 0, fromY: 0, toX: 0, toY: 0, dur: 0, climbPlat: null,
    mood: 'normal', moodUntil: 0, idleSince: performance.now(),
    eyeA: { x: 0.4, y: 0 }, eyeB: { x: -0.5, y: -0.2 },
    eyeBT: 0, lidA: 0, lidB: 0, blinkAt: performance.now() + 2200,
    color: NATURAL.slice(), colorTarget: NATURAL.slice(),
    flashUntil: 0, flashStrength: 1, startleUntil: 0, groundY: 320, drag: null, pendingJump: null,
    sleepAt: 0, route: null, routeAt: 0, legAfter: null, squash: 0,
    act: null, actT: 0, actDur: 0, actAt: performance.now() + 5000, lastAct: null,
    sitUntil: 0, sitK: 0, sleepK: 0, sleepKind: null, sleepUntil: 0, zzzAt: 0,
    pokeT: 0, pokeCount: 0, pokeAt: 0, landT: 0, gazeUntil: 0, gazeDir: 0,
  };
  const bubble = document.createElement('div');
  bubble.className = 'pawge-pixel-bubble'; bubble.setAttribute('data-pawge-ignore', 'true'); document.body.appendChild(bubble);
  let bubbleUntil = 0;
  function say(text, ms) { if (!speechOn) return; bubble.textContent = text; bubble.style.opacity = 1; bubble.style.transform = 'translateY(0) scale(1)'; bubbleUntil = performance.now() + (ms || 1500); }
  function setMood(m, ms) { pet.mood = m; pet.moodUntil = performance.now() + ms; }
  // Camouflage is cast, not ambient: only the camo skill changes the
  // resident color (to the current surroundings); it then persists
  // until the next cast or an explicit reset. Default is green.
  function castCamoColor() { pet.colorTarget = sampleElementColor(pet.plat && pet.plat.el); }
  function resetColor() { pet.colorTarget = NATURAL.slice(); }

  /* ---------- rest / sleep / idle acts ----------
   * Sit-rest between routes; curled sleep at night (23:00-06:00 local,
   * after 12s without interaction) and a nap after 75s untouched.
   * Poke, drag, fast scroll, a cast, or the cursor coming close all
   * wake it (groggy stretch first). Idle acts fill the pauses between
   * routes so standing still still reads alive. */
  let lastInteractT = performance.now();
  const isNight = () => nightOverride != null ? nightOverride : (() => { const h = new Date().getHours(); return h >= 23 || h < 6; })();
  const ACT_DUR = { look: 95, yawn: 105, puff: 120, stretch: 115, scratch: 95 };
  function startAct(name) {
    if (!ACT_DUR[name]) return;
    pet.act = name; pet.actT = 0; pet.actDur = ACT_DUR[name]; pet.lastAct = name;
    if (name === 'puff') setMood('display', 2000);
    if (name === 'yawn') setMood('sleepy', 1750);
  }
  function enterSit(ms) {
    if (pet.state !== 'idle' && pet.state !== 'sit') return;
    pet.state = 'sit'; pet.act = null; pet.route = null;
    pet.sitUntil = performance.now() + (ms || 5200 + Math.random() * 4200);
  }
  function enterSleep(kind, ms) {
    if (pet.state !== 'idle' && pet.state !== 'sit') return;
    pet.state = 'sleep'; pet.act = null; pet.route = null; pet.sleepKind = kind;
    pet.sleepUntil = performance.now() + (ms || (kind === 'night' ? 1e12 : 45000 + Math.random() * 30000));
    pet.zzzAt = 0; setMood('sleepy', 1e9); say('z z', 2000);
  }
  function wake() {
    if (pet.state !== 'sleep' && pet.state !== 'sit') return false;
    const wasSleep = pet.state === 'sleep';
    pet.state = 'idle'; pet.idleSince = performance.now();
    pet.nextThink = performance.now() + 2800;
    pet.actAt = performance.now() + 1000;
    if (wasSleep) { pet.sleepKind = null; setMood('sleepy', 1900); startAct('stretch'); }
    return wasSleep;
  }
  function pokeReact() {
    const now = performance.now();
    if (now - pet.pokeAt > 4200) pet.pokeCount = 0;
    pet.pokeAt = now; pet.pokeCount++; pet.pokeT = 26; pet.act = null;
    pet.eyeA = { x: 0, y: -0.4 }; pet.eyeB = { x: 0, y: -0.4 };
    pet.flashUntil = now + 650; pet.flashStrength = 0.35; pet.squash = Math.max(pet.squash, 0.7);
    pet.state = 'idle'; pet.idleSince = now;
    if (pet.pokeCount >= 3) {
      // poked once too often: throat-fan display, then it walks off
      pet.pokeCount = 0; setMood('display', 2400); say('…！', 1100);
      const plats = visiblePlats().filter((q) => !pet.plat || q.el !== pet.plat.el);
      if (plats.length) {
        plats.sort((a, b) => Math.hypot(b.x + b.w / 2 - pet.x, b.y - pet.y) - Math.hypot(a.x + a.w / 2 - pet.x, a.y - pet.y));
        const dest = plats[0];
        pet.route = { dest, destX: clamp(pet.x, dest.x + 56, dest.x + dest.w - 56) };
        pet.nextThink = now + 1e9; pet.routeAt = now + 650;
      } else pet.nextThink = now + 2400;
    } else {
      setMood('happy', 1500); say(['♪', '!', '…♪'][Math.random() * 3 | 0], 900);
      spawn(pet.x, pet.y - 56, 'leafB', 9, 1.7, ['#58b368', CORAL], 2.2);
      pet.nextThink = Math.max(pet.nextThink, now + 1900);
    }
  }

  /* ---------- skills: six distinct verbs, only ONE tongue ----------
   * 舌弹抓取 Tongue Grab   — tongue fires, grabs a prize off an element
   * 变色伪装秀 Camo Show   — hue wave + pattern flip across the skin,
   *                          tint ripple into the element, ends recolored
   * 尾巴卷握 Tail Wrap     — tail coils around an element corner, the
   *                          whole body hangs and swings from it
   * 眼塔搜索 Turret Search — turret eyes scan opposite ways, spotlight
   *                          cone sweeps the page and locks onto a spot
   * 叶伞遮阳 Leaf Shade    — front foot holds a leaf overhead, shade
   *                          pool spreads on the element below
   * 蜕皮闪鳞 Skin Shed     — a shimmering shed skin peels off, drifts
   *                          away and dissolves into scale flakes     */
  const getLocale = () => options.locale
    || (document.documentElement.lang && document.documentElement.lang.startsWith('zh') ? 'zh-CN' : 'en');
  const SKILLS = {};
  const SKILL_ALIAS = {};
  for (const s of (pack && Array.isArray(pack.skills) ? pack.skills : [])) {
    const verb = s.verb || s.id;
    SKILLS[verb] = {
      id: s.id,
      verb,
      raw: s,
      getName: () => {
        const loc = getLocale();
        return (s.line && (s.line[loc] || s.line.en))
          || ((s.name && (s.name[loc] || s.name.en)) || verb) + (loc === 'zh-CN' ? '！' : '!');
      },
    };
    SKILL_ALIAS[s.id] = verb;
    SKILL_ALIAS[verb] = verb;
  }

  /* ---------- host DOM touch safety + privacy / modal guards ---------- */
  const activeHostTouches = new Set();
  function canTouchHostEl(el) {
    if (fxMode !== 'real' || reduced || !el || !el.isConnected) return false;
    const ae = document.activeElement;
    if (ae && ae !== document.body && (ae === el || el.contains(ae))) return false;
    try { if (el.matches(':hover, :active')) return false; } catch (_) {}
    if (el.closest('form, [data-pawge-zone], [data-pawge-ignore]')) return false;
    if (el.querySelector && el.querySelector('input, textarea, select, [data-pawge-zone]')) return false;
    return true;
  }
  function touchHostStyle(el, prop, value, transitionCss, restoreDelayMs = 0) {
    if (!canTouchHostEl(el)) return null;
    const origProp = el.style[prop] || '';
    const origTrans = el.style.transition || '';
    let restored = false;
    let timer = 0;
    let transTimer = 0;
    const restore = () => {
      if (restored) return;
      restored = true;
      clearTimeout(timer);
      clearTimeout(transTimer);
      activeHostTouches.delete(entry);
      if (!el.isConnected) return;
      el.style[prop] = origProp;
      transTimer = setTimeout(() => {
        if (!el.isConnected) return;
        el.style.transition = origTrans;
        if (el.style.length === 0) el.removeAttribute('style');
      }, 260);
    };
    const entry = { restore };
    activeHostTouches.add(entry);
    if (transitionCss) el.style.transition = transitionCss;
    el.style[prop] = value;
    if (restoreDelayMs > 0) timer = setTimeout(restore, restoreDelayMs);
    return entry;
  }
  function restoreAllHostTouches() {
    for (const t of [...activeHostTouches]) t.restore();
  }
  function isSensitiveFocused() {
    if (world && typeof world.isSensitiveFocused === 'function') {
      return Boolean(world.isSensitiveFocused());
    }
    const ae = document.activeElement;
    if (!ae || ae === document.body) return false;
    if (ae.matches && ae.matches('input[type="password"], [autocomplete^="cc-"], [data-pawge-zone], [data-pawge-zone] *')) return true;
    const cls = `${ae.name || ''} ${ae.id || ''} ${ae.placeholder || ''}`.toLowerCase();
    return /password|passwd|passcode|cvc|cvv|card|captcha/.test(cls);
  }
  function detectModalOverlay() {
    if (world && typeof world.detectModalOverlay === 'function') {
      return world.detectModalOverlay();
    }
    const dlg = document.querySelector('dialog[open], [aria-modal="true"], [role="dialog"]:not([hidden])');
    if (dlg) {
      const r = dlg.getBoundingClientRect();
      if (r.width >= 120 && r.height >= 80) {
        const z = parseInt(getComputedStyle(dlg).zIndex, 10);
        return { active: true, minZ: Number.isFinite(z) ? z : 1000 };
      }
    }
    return { active: false, minZ: null };
  }
  let privacyYield = false;
  let modalYield = false;
  let lastStateKey = '';
  let lastPlatId = null;

  let casting = null; // {id, target, tx, ty, phase, t, grabbed, anchor, ...}
  let pendingCast = null; // skill waiting for honest approach travel
  function mouthPos() { return { x: pet.x + pet.dir * 71, y: pet.y - 50 }; }
  function eyePos() { return { x: pet.x + pet.dir * 46, y: pet.y - 64 }; }
  function rearPos() { return { x: pet.x - pet.dir * 50, y: pet.y - 40 }; }
  function visiblePlats() {
    return platforms().filter((p) => p.y + p.h > scrollY && p.y < scrollY + innerHeight);
  }
  function emitSkillDone(id, targetPlat = null) {
    const meta = SKILLS[id];
    const targetMaterial = (targetPlat && targetPlat.materialGuess && targetPlat.materialGuess.material)
      || (world && typeof world.getMaterial === 'function' ? world.getMaterial(targetPlat ? targetPlat.el : null) : null)
      || null;
    if (onSkill && meta) {
      try {
        onSkill({
          skillId: meta.id,
          element: meta.raw?.element || meta.verb,
          interaction: meta.verb,
          targetMaterial,
          confidence: 1,
          chained: false,
        });
      } catch (_) {}
    }
  }
  function castSkill(id, autonomous) {
    id = SKILL_ALIAS[id] || id;
    if (!skillsOn || !SKILLS[id] || pet.drag) return false;
    if (isSensitiveFocused() || detectModalOverlay().active) return false;
    if (reduced && autonomous) return false;
    if (autonomous) {
      if (casting || pendingCast) return false;
      if (['climb', 'jump', 'crouch', 'fall', 'turn'].includes(pet.state)) return false;
    } else {
      lastInteractT = performance.now();
      if (casting || pendingCast) {
        casting = null; pendingCast = null; markActiveBtn(null); restoreAllHostTouches();
        if (pet.state === 'cast') pet.state = 'idle';
      }
      if (['climb', 'jump', 'fall'].includes(pet.state)) {
        pendingCast = id;
        markActiveBtn(id);
        return true;
      }
      if (['turn', 'crouch', 'walk'].includes(pet.state)) {
        pet.turnTo = null; pet.pendingJump = null; pet.route = null; pet.legAfter = null;
        pet.state = 'idle';
      }
    }
    if (pet.state === 'sleep' || pet.state === 'sit') wake();  // an explicit cast wakes it
    pet.act = null;
    if (fxMode === 'off') {
      say(SKILLS[id].getName(), 1550);
      emitSkillDone(id, pet.plat);
      return true;
    }
    if (reduced) {
      // reduced motion: manual camo/say runs gently without DOM/ballistic travel
      if (id === 'camo') { castCamoColor(); pet.color = pet.colorTarget.slice(); }
      say(SKILLS[id].getName(), 1550);
      emitSkillDone(id, pet.plat);
      return true;
    }
    // Ranged where nature is ranged: the tongue is a ballistic snipe and
    // turret eyes search at distance, so grab/search cast from wherever
    // the pet stands — no approach walk. Contact skills (tail wrap here;
    // camo/shade/shed are on its own body/element) still travel honestly
    // to their target first, then cast.
    if (id === 'tailwrap') {
      const dest = pickApproachDest(id);
      if (dest) {
        pendingCast = id;
        markActiveBtn(id);
        pet.route = { dest: dest.plat, destX: dest.x };
        pet.nextThink = performance.now() + 1e9;
        planLeg();
        return true;
      }
    }
    beginCast(id);
    return Boolean(casting);
  }
  function pickApproachDest(id) {
    const plats = visiblePlats();
    if (!plats.length || !pet.plat) return null;
    const cur = freshPlat(pet.plat) || pet.plat;
    // prefer a neighbouring element at a similar height, close by
    const cands = plats.filter((q) => q.el !== cur.el)
      .map((q) => ({ q, d: Math.hypot(q.x + q.w / 2 - pet.x, (q.y - pet.y) * 1.6) }))
      .filter((c) => c.d < 760)
      .sort((a, b) => a.d - b.d);
    if (!cands.length) return null;
    const pick = cands[Math.random() < 0.7 ? 0 : Math.min(1, cands.length - 1)].q;
    // stand on the near edge of the destination, facing back at the page;
    // if already close (same/adjacent perch), no travel needed
    const nearX = clamp(pet.x, pick.x + 56, pick.x + pick.w - 56);
    const dist = Math.hypot(nearX - pet.x, pick.y - pet.y);
    if (dist < 120 && Math.abs(pick.y - pet.y) < 90) return null;
    return { plat: pick, x: nearX };
  }
  function markActiveBtn(id) {
    if (onCastChange) onCastChange(id);
  }
  function beginCast(id) {
    pet.route = null; pet.legAfter = null;
    markActiveBtn(id);
    pet.state = 'cast'; pet.t = 0;
    say(SKILLS[id].getName(), 1650);

    if (id === 'camo') {
      castCamoColor();
      casting = { id, phase: 'camo', t: 0 };
      pet.flashUntil = performance.now() + 2600; pet.flashStrength = 0.12;
      setMood('display', 2600);
      return;
    }
    if (id === 'shed') {
      casting = { id, phase: 'shed', t: 0, shedCanvas: null };
      setMood('happy', 2400);
      return;
    }
    if (id === 'shade') {
      // no tongue: it sits up and holds a leaf overhead with its front foot
      casting = { id, phase: 'shade', t: 0 };
      setMood('happy', 3400);
      
      return;
    }
    if (id === 'tailwrap') {
      // coil the tail around the nearest element corner and hang from it
      const plats = visiblePlats().length ? visiblePlats() : platforms();
      const corners = [];
      for (const q of plats) {
        const cornerXs = [];
        if (q.climbLeft) cornerXs.push(q.x + 10);
        if (q.climbRight) cornerXs.push(q.x + q.w - 10);
        for (const cx of cornerXs) {
          const d = Math.hypot(cx - pet.x, q.y - (pet.y - 78));
          if (d > 80 && d < 340 && q.y < pet.y + 60
            && cx > scrollX + 110 && cx < scrollX + innerWidth - 110
            && q.y > scrollY + 64 && q.y < scrollY + innerHeight - 60) corners.push({ q, cx, cy: q.y + 8, d });
        }
      }
      corners.sort((a, b) => (a.d + Math.abs(a.cx - (scrollX + innerWidth / 2)) * 0.55) - (b.d + Math.abs(b.cx - (scrollX + innerWidth / 2)) * 0.55));
      const pick = corners[0];
      if (!pick) { pet.state = 'idle'; markActiveBtn(null); say('…', 700); return; }
      pet.dir = pick.cx > pet.x ? 1 : -1;
      setMood('aim', 1600);
      casting = {
        id, phase: 'reach', t: 0, target: pick.q,
        anchor: { x: pick.cx, y: pick.cy },
        fromX: pet.x, fromY: pet.y,
      };
      return;
    }
    if (id === 'search') {
      // turret eyes work at range: lock onto a spot a few hundred px
      // away (prefer ~400px, on another element), never the perch underfoot
      const basePlats = visiblePlats().length ? visiblePlats() : platforms();
      const plats = basePlats.filter((p) => p.el.tagName !== 'BUTTON');
      if (!plats.length) { pet.state = 'idle'; markActiveBtn(null); return; }
      const cands = plats.map((q) => {
        const side = (q.x + q.w / 2) >= pet.x ? 1 : -1;
        const tx = clamp(pet.x + side * 400, q.x + 40, q.x + q.w - 40);
        const ty = q.y + Math.min(40, q.h / 2);
        return { q, tx, ty, d: Math.hypot(tx - (pet.x + side * 46), ty - (pet.y - 64)) };
      }).filter((c) => c.tx > scrollX + 44 && c.tx < scrollX + innerWidth - 44);
      const far = cands.filter((c) => c.d > 240 && c.d < 680)
        .sort((a, b) => (Math.abs(a.d - 410) + (pet.plat && a.q.el === pet.plat.el ? 160 : 0))
          - (Math.abs(b.d - 410) + (pet.plat && b.q.el === pet.plat.el ? 160 : 0)));
      const pick = far[0] || cands.sort((a, b) => b.d - a.d)[0];
      if (!pick) { pet.state = 'idle'; markActiveBtn(null); return; }
      pet.dir = pick.tx > pet.x ? 1 : -1;
      setMood('aim', 2600);
      casting = { id, phase: 'search', t: 0, target: pick.q, tx: pick.tx, ty: pick.ty };
      return;
    }
    // grab — the one tongue skill, and it snipes: a real chameleon
    // tongue shoots ~1.5-2x body length, so the prize is picked a few
    // hundred px away (prefer ~460px from the mouth) on another element
    // and taken from a standstill, no approach walk.
    const allPlats = visiblePlats().length ? visiblePlats() : platforms();
    const plats = allPlats.filter((p) => !pet.plat || p.el !== pet.plat.el);
    if (!plats.length) { pet.state = 'idle'; markActiveBtn(null); return; }
    const cands = plats.map((q) => {
      const side = (q.x + q.w / 2) >= pet.x ? 1 : -1;
      const tx = clamp(pet.x + side * 460, q.x + 26, q.x + q.w - 26);
      const ty = q.y + Math.min(30, q.h / 2);
      return { q, tx, ty, d: Math.hypot(tx - (pet.x + side * 71), ty - (pet.y - 50)) };
    }).filter((c) => c.tx > scrollX + 36 && c.tx < scrollX + innerWidth - 36);
    const far = cands.filter((c) => c.d > 280 && c.d < 700)
      .sort((a, b) => Math.abs(a.d - 470) - Math.abs(b.d - 470));
    const pick = far[0] || cands.sort((a, b) => b.d - a.d)[0];
    if (!pick) { pet.state = 'idle'; markActiveBtn(null); return; }
    pet.dir = pick.tx > pet.x ? 1 : -1;
    setMood('aim', 1400);
    casting = { id, target: pick.q, phase: 'aim', t: 0, tx: pick.tx, ty: pick.ty };
  }
  function tongueHit() {
    const c = casting;
    hitStop = 4;
    const cols = ['#58b368', '#8fd07a', '#3e8e4f', rgbCss(pet.color)];
    spawn(c.tx, c.ty, 'leaf', 4, 1.7, cols, 2.0);
    spawn(c.tx, c.ty, 'chip', 4, 1.9, cols);
    const pull = Math.max(-26, Math.min(26, (pet.x - c.tx) * 0.12));
    touchHostStyle(c.target.el, 'transform', `translate(${pull}px, 3px) scale(0.994)`,
      'transform .14s cubic-bezier(.2,2.2,.4,1)', 190);
    c.grabbed = { x: c.tx, y: c.ty, kind: 'chip', color: rgbCss(sampleElementColor(c.target.el)) };
    setMood('happy', 1100);
  }
  function endCast() {
    const doneId = casting ? casting.id : null;
    const donePlat = casting ? casting.target : null;
    casting = null; pet.state = 'idle'; pet.idleSince = performance.now();
    markActiveBtn(null);
    pet.nextThink = performance.now() + 2400;
    pet.actAt = performance.now() + 1600 + Math.random() * 2200;
    if (doneId) emitSkillDone(doneId, donePlat);
  }

  /* ---------- locomotion: honest travel, no long hops ----------
   * Wherever it goes, it walks/climbs there. A route to a destination
   * element is planned leg by leg from the current perch:
   *   same element  -> walk along it
   *   dest below    -> walk to the drop point, drop (gravity), replan
   *   dest above    -> walk to its wall, climb the wall, walk on top
   *                    (short jump to the wall only if the wall is just
   *                    past the current edge)
   *   same level    -> walk to the edge, short gap jump (<=165px only),
   *                    otherwise drop down and come up the other side
   * Jumps are capped short-gap legs inside a walked route, with crouch
   * anticipation, an arc, and a landing. Nothing teleports. */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const insetOf = (w, maxPad = 44) => Math.min(maxPad, Math.max(8, w * 0.28));
  function freshPlat(plat) {
    if (!plat) return null;
    return platforms().find((q) => q.el === plat.el) || null;
  }
  function think(now) {
    const plats = platforms(); if (!plats.length) return;
    const visible = plats.filter((q) => q.y + q.h > scrollY && q.y < scrollY + innerHeight);
    const cur = freshPlat(pet.plat);
    const reachable = (visible.length ? visible : plats)
      .filter((q) => !cur || q.el === cur.el || nextPerch(cur, q));
    const pool = reachable.length ? reachable : (cur ? [cur] : plats);
    let dest = pool[Math.random() * pool.length | 0];
    if (pool.length > 1 && pet.plat && dest.el === pet.plat.el && Math.random() < 0.7) {
      dest = pool[Math.random() * pool.length | 0];
    }
    const tPad = insetOf(dest.w, 64);
    const destX = dest.x + tPad + Math.random() * Math.max(4, dest.w - tPad * 2);
    pet.route = { dest, destX };
    pet.nextThink = now + 4000 + Math.random() * 4000;
    planLeg();
  }
  function legDone() {
    pet.state = 'idle'; pet.idleSince = performance.now();
    pet.legAfter = null;
    if (pet.route) pet.routeAt = performance.now() + 240; // brief pause, then next leg
    else {
      pet.nextThink = performance.now() + 3400 + Math.random() * 3800;
      pet.actAt = performance.now() + 2000 + Math.random() * 2600; // idle act in the pause
    }
  }
  function walkLeg(tx, after) {
    const wantDir = tx >= pet.x ? 1 : -1;
    if (Math.abs(tx - pet.x) >= 7 && wantDir !== pet.dir && pet.state !== 'turn') {
      // turn around on the spot first (feet shuffle, body swings) —
      // never an instant mirror flip
      pet.state = 'turn'; pet.t = 0; pet.turnT = 0;
      pet.turnTo = { tx, after: after || null, dir: wantDir };
      return;
    }
    pet.state = 'walk'; pet.t = 0;
    pet.targetX = tx; pet.legAfter = after || null;
    pet.dir = wantDir;
    if (Math.abs(tx - pet.x) < 7) finishWalkLeg();
  }
  function finishWalkLeg() {
    const after = pet.legAfter; pet.legAfter = null;
    if (!after) { legDone(); return; }
    if (after.kind === 'drop') doDrop(after.vx);
    else if (after.kind === 'climb') startClimb(after.dest);
    else if (after.kind === 'jump') startCrouch(after);
    else legDone();
  }
  function doDrop(vx) {
    pet.state = 'fall'; pet.t = 0; pet.plat = null;
    pet.vx = vx || 0; pet.vy = 0.6;
    pet.fallFromY = pet.y;
    pet.groundY = pet.y + 320;
  }
  function startCrouch(j) {
    pet.state = 'crouch'; pet.t = 0;
    pet.pendingJump = j;
    pet.dir = j.tx >= pet.x ? 1 : -1;
  }
  function startJump() {
    const j = pet.pendingJump; pet.pendingJump = null;
    pet.state = 'jump'; pet.t = 0;
    pet.fromX = pet.x; pet.fromY = pet.y; pet.toX = j.tx; pet.toY = j.ty;
    pet.jumpAfter = j.after; pet.jumpPlat = j.plat || null;
    const dist = Math.hypot(j.tx - pet.x, j.ty - pet.y);
    pet.dur = clamp(dist / 5.2, 24, 42);
    pet.jumpH = clamp(30 + dist * 0.24, 36, 86);
    pet.plat = null;
  }
  function startClimb(dest) {
    pet.y = clamp(pet.y, dest.y, dest.y + dest.h);
    pet.state = 'climb'; pet.t = 0;
    pet.climbPlat = dest;
    pet.fromX = pet.x; pet.fromY = pet.y; pet.toX = pet.x; pet.toY = dest.y;
    pet.dur = clamp(Math.abs(dest.y - pet.y) / 2.0, 36, 460);
    pet.dir = pet.x < dest.x + dest.w / 2 ? 1 : -1; // face the wall
    pet.plat = null;
  }
  function legFeasible(a, b) {
    if (a.el === b.el) return true;
    const overlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    if (b.y > a.y + 46) return overlap > -140;                       // drop down
    if (b.y < a.y - 46) {                                            // up
      // Short jump straight onto the top (text tops included).
      const spanGap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
      if (a.y - b.y <= 165 && spanGap <= 165) return true;
      // Or climb a visibly solid wall whose bottom edge is within a
      // short latch jump — never the wall's extension into air.
      if (a.y - (b.y + b.h) > 165) return false;
      return visibleWalls(b).some((w) => w >= a.x - 175 && w <= a.x + a.w + 175);
    }
    const gap = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
    return gap <= 165;                                               // short gap jump
  }
  function nextPerch(cur, dest) {
    if (cur.el === dest.el) return dest;
    const plats = platforms();
    const byEl = new Map(plats.map((q) => [q.el, q]));
    const prev = new Map([[cur.el, null]]);
    const queue = [cur];
    while (queue.length) {
      const a = queue.shift();
      if (a.el === dest.el) break;
      for (const b of plats) {
        if (!prev.has(b.el) && legFeasible(a, b)) { prev.set(b.el, a.el); queue.push(b); }
      }
    }
    if (!prev.has(dest.el)) return null; // no honest path: caller stays/chooses else
    let node = dest.el;
    while (prev.get(node) && prev.get(node) !== cur.el) node = prev.get(node);
    return byEl.get(node) || dest;
  }
  function planLeg() {
    if (!pet.route) { legDone(); return; }
    const finalDest = freshPlat(pet.route.dest);
    if (!finalDest) { pet.route = null; legDone(); return; }
    pet.route.dest = finalDest;
    const cur = freshPlat(pet.plat);
    if (!cur) { pet.route = null; legDone(); return; }
    pet.plat = cur;
    const dest = nextPerch(cur, finalDest);
    if (!dest) { pet.route = null; legDone(); return; }
    const dPad = insetOf(dest.w, 44);
    const destX = dest.el === finalDest.el
      ? clamp(pet.route.destX, dest.x + dPad, dest.x + dest.w - dPad)
      : clamp(pet.x, dest.x + dPad, dest.x + dest.w - dPad);
    if (dest.el === finalDest.el) pet.route.destX = destX;
    if (cur.el === dest.el) {
      if (Math.abs(pet.x - destX) < 9) { pet.route = null; legDone(); }
      else walkLeg(destX);
      return;
    }
    const cPad = insetOf(cur.w, 36);
    const spanLo = cur.x + cPad, spanHi = cur.x + cur.w - cPad;
    if (dest.y > pet.y + 46) {
      // below: walk to a drop point over/near the destination, then drop
      const dropPad = insetOf(dest.w, 40);
      const dropX = clamp(pet.x, dest.x + dropPad, dest.x + dest.w - dropPad);
      const walkTo = clamp(dropX, spanLo, spanHi);
      const vx = clamp((dest.x + dest.w / 2 - walkTo) * 0.0035, -1.9, 1.9);
      if (Math.abs(pet.x - walkTo) > 10) walkLeg(walkTo, { kind: 'drop', vx });
      else doDrop(vx);
      return;
    }
    if (dest.y < pet.y - 46) {
      // Above. Options, in order: short jump onto the top; climb a
      // visibly solid wall (latch-jumping to its bottom edge first if
      // floating). A text top has no wall — jump or nothing.
      const walls = visibleWalls(dest);
      const bottomGap = pet.y - (dest.y + dest.h);
      const spanGap = Math.max(dest.x - (cur.x + cur.w), cur.x - (dest.x + dest.w));
      if ((!walls.length || bottomGap > 165) && pet.y - dest.y <= 165 && spanGap <= 165) {
        const landPad = insetOf(dest.w, 46);
        const landX = clamp(pet.x, dest.x + landPad, dest.x + dest.w - landPad);
        const edgeX = clamp(landX, spanLo, spanHi);
        const jump = { kind: 'jump', tx: landX, ty: dest.y, after: 'replan', plat: dest };
        if (Math.abs(pet.x - edgeX) > 10) walkLeg(edgeX, jump);
        else startCrouch(jump);
        return;
      }
      if (!walls.length || bottomGap > 165) { pet.route = null; legDone(); return; }
      const walkable = walls.filter((w) => w >= spanLo - 6 && w <= spanHi + 6);
      const wallX = walkable.length
        ? walkable.sort((a, b) => Math.abs(a - pet.x) - Math.abs(b - pet.x))[0]
        : walls.sort((a, b) => Math.abs(a - pet.x) - Math.abs(b - pet.x))[0];
      if (walkable.length) {
        if (bottomGap > 10) {
          // floating wall: walk under its bottom corner, short jump
          // latch onto the visible side, then climb it
          const jump = { kind: 'jump', tx: wallX, ty: dest.y + dest.h - 10, after: 'climb', plat: dest };
          const edgeX = clamp(wallX, spanLo, spanHi);
          if (Math.abs(pet.x - edgeX) > 10) walkLeg(edgeX, jump);
          else startCrouch(jump);
        } else if (Math.abs(pet.x - wallX) > 11) walkLeg(clamp(wallX, spanLo, spanHi), { kind: 'climb', dest });
        else startClimb(dest);
      } else {
        const edgeX = clamp(wallX, spanLo, spanHi);
        const gap = Math.abs(wallX - edgeX);
        if (gap <= 175) {
          // wall just past our edge: walk there, short jump onto the
          // visible wall segment, climb
          const jump = { kind: 'jump', tx: wallX, ty: clamp(pet.y - 16, dest.y + 30, dest.y + dest.h - 8), after: 'climb', plat: dest };
          if (Math.abs(pet.x - edgeX) > 10) walkLeg(edgeX, jump);
          else startCrouch(jump);
        } else {
          // too far sideways: drop to a lower perch and come up from there
          const vx = clamp((wallX - edgeX) * 0.0035, -1.9, 1.9);
          if (Math.abs(pet.x - edgeX) > 10) walkLeg(edgeX, { kind: 'drop', vx });
          else doDrop(vx);
        }
      }
      return;
    }
    // same level: short gap jump from the edge, else drop and re-approach
    const destCenter = dest.x + dest.w / 2;
    const edgeX = pet.x < destCenter ? spanHi : spanLo;
    const landX = pet.x < destCenter ? dest.x + 46 : dest.x + dest.w - 46;
    const gap = Math.abs(landX - edgeX);
    if (gap <= 165) {
      const jump = { kind: 'jump', tx: landX, ty: dest.y, after: 'replan', plat: dest };
      if (Math.abs(pet.x - edgeX) > 10) walkLeg(edgeX, jump);
      else startCrouch(jump);
    } else {
      const vx = clamp((destCenter - edgeX) * 0.0035, -1.9, 1.9);
      if (Math.abs(pet.x - edgeX) > 10) walkLeg(edgeX, { kind: 'drop', vx });
      else doDrop(vx);
    }
  }
  function land(power) {
    spawn(pet.x, pet.y - 6, 'leafB', Math.round(6 * power), 1.4, ['#58b368', '#8fd07a'], 1.8);
    pet.squash = Math.min(1, 0.55 * power);
    pet.landT = 22;   // landing beat: body drops, feet splay, then it recovers
  }

  /* ---------- interaction ---------- */
  let mouseX = innerWidth / 2, mouseY = innerHeight / 2, lastMouseT = 0;
  addEventListener('pointermove', (e) => {
    mouseX = e.clientX; mouseY = e.clientY; lastMouseT = performance.now();
    lastInteractT = lastMouseT;
    if (pet.drag) { pet.drag.x = e.clientX + scrollX; pet.drag.y = e.clientY + scrollY; }
    else if (pet.state === 'sleep' && !reduced
        && Math.hypot(mouseX - (pet.x - scrollX), mouseY - (pet.y - scrollY - 50)) < 150) wake();
  }, { passive: true, signal });
  document.addEventListener('pointerdown', (e) => {
    lastInteractT = performance.now();
    const px = e.clientX + scrollX, py = e.clientY + scrollY;
    if (Math.abs(px - pet.x) < 58 && py > pet.y - H - 4 && py < pet.y + 6 && !reduced) {
      pet.route = null; pet.legAfter = null; casting = null; pendingCast = null; markActiveBtn(null);
      restoreAllHostTouches();
      pet.act = null; pet.sleepKind = null;
      pet.drag = { x: px, y: py, moved: 0, sx: px, sy: py };
      pet.state = 'drag'; pet.flashUntil = performance.now() + 500; pet.flashStrength = 0.3; setMood('surprised', 600);
    }
  }, { signal });
  document.addEventListener('pointerup', () => {
    if (!pet.drag) return;
    const d = pet.drag; pet.drag = null;
    lastInteractT = performance.now();
    if (d.moved < 8) pokeReact();   // poke: blush, squash-hop, happy (3rd poke: display + walk off)
    else {
      pet.state = 'fall'; pet.vy = 1; pet.vx *= 0.6; pet.fallFromY = pet.y - 30; setMood('surprised', 800);
    }
  }, { signal });
  let lastScrollY = scrollY, lastScrollT = performance.now();
  addEventListener('scroll', () => {
    const now = performance.now(), dy = Math.abs(scrollY - lastScrollY);
    lastInteractT = now;
    if (dy > 260 && now - lastScrollT < 300 && pet.state !== 'cast' && !pet.drag && !reduced) {
      if (pet.state === 'sleep' || pet.state === 'sit') wake();
      pet.act = null;
      pet.startleUntil = now + 1100; pet.flashUntil = now + 700; pet.flashStrength = 0.5;
      pet.gazeUntil = now + 950; pet.gazeDir = scrollY > lastScrollY ? 1 : -1;
      setMood('surprised', 900); say('!', 800);
      spawn(pet.x, pet.y - 46, 'leafB', 12, 2.2, ['#58b368', '#8fd07a'], 2.8);
    }
    lastScrollY = scrollY; lastScrollT = now;
  }, { passive: true, signal });

  (function settle() {
    const plats = platforms();
    const spawnEl = options.spawnSelector ? document.querySelector(options.spawnSelector) : null;
    const h1 = plats.find((p) => spawnEl && p.el === spawnEl)
      || plats.find((p) => p.el.tagName === 'H1') || plats[0];
    if (h1) {
      pet.plat = h1;
      const cx = h1.w > 190 ? Math.min(h1.x + h1.w - 96, innerWidth - 104) : (h1.x + h1.w * 0.5);
      pet.x = clamp(cx, h1.x + Math.min(44, h1.w * 0.4), h1.x + h1.w - Math.min(44, h1.w * 0.4));
      pet.y = h1.y; pet.groundY = h1.y; pet.color = NATURAL.slice(); pet.colorTarget = NATURAL.slice();
    }
    if (reduced && isNight()) { pet.state = 'sleep'; pet.sleepKind = 'night'; pet.sleepK = 1; }
  })();

  /* ---------- main loop ---------- */
  let lastNow = performance.now();
  const easeOut = (k) => 1 - Math.pow(1 - k, 3);
  function frame(now) {
    if (destroyed) return;
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(3, (now - lastNow) / 16.7); lastNow = now;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const modal = detectModalOverlay();
    modalYield = modal.active;
    privacyYield = !modalYield && isSensitiveFocused();
    canvas.style.opacity = modalYield ? '0.28' : '1';
    canvas.style.zIndex = modalYield ? String(Math.max(1, modal.minZ - 1)) : '998';
    if ((privacyYield || modalYield) && (casting || pendingCast || pet.route)) {
      casting = null; pendingCast = null; pet.route = null; pet.legAfter = null;
      markActiveBtn(null); restoreAllHostTouches();
      if (pet.state !== 'drag' && pet.state !== 'fall' && pet.state !== 'sleep') pet.state = 'idle';
    }
    const frozen = hitStop > 0; if (frozen) hitStop--;
    const curPlatId = pet.plat ? (pet.plat.id || null) : null;
    if (curPlatId !== lastPlatId) {
      lastPlatId = curPlatId;
      if (world && typeof world.onActivePlatformChange === 'function') {
        try { world.onActivePlatformChange(curPlatId); } catch (_) {}
      }
    }
    if (onStateChange) {
      const sk = `${modalYield ? 'yielding_modal' : privacyYield ? 'yielding_form' : pet.state}|${curPlatId || (pet.plat ? 1 : 0)}`;
      if (sk !== lastStateKey) {
        lastStateKey = sk;
        try {
          onStateChange({
            mode: modalYield ? 'yielding_modal' : privacyYield ? 'yielding_form' : pet.state,
            brainState: modalYield ? 'yielding_modal' : privacyYield ? 'yielding_form' : pet.state,
            x: pet.x, y: pet.y, dir: pet.dir, mood: pet.mood,
            platformId: curPlatId,
            platformEl: pet.plat ? pet.plat.el : null,
          });
        } catch (_) {}
      }
    }
    const flashing = now < pet.flashUntil;
    const startled = now < pet.startleUntil;

    if (!reduced && !frozen && !privacyYield && !modalYield) {
      /* skin glides toward the resident color: green by default,
       * changed only by casting camouflage, then persistent */
      const k = 1 - Math.pow(0.94, dt);
      pet.color = mix(pet.color, pet.colorTarget, k);
      if (now > pet.moodUntil && pet.mood !== 'normal' && pet.state !== 'sleep') pet.mood = 'normal';
      if (pet.pokeT > 0) pet.pokeT -= dt;
      if (pet.landT > 0) pet.landT -= dt;
      /* sit / sleep posture eases in and out, never snaps */
      const sitTarget = (pet.state === 'sit' || (casting && casting.phase === 'shade')) ? 1 : 0;
      pet.sitK += Math.max(-dt / 13, Math.min(dt / 13, sitTarget - pet.sitK));
      const sleepTarget = pet.state === 'sleep' ? 1 : 0;
      pet.sleepK += Math.max(-dt / 26, Math.min(dt / 26, sleepTarget - pet.sleepK));
      /* blink: lids close over turrets, sometimes one at a time */
      if (pet.state !== 'sleep' && now > pet.blinkAt) {
        pet.blinkAt = now + 2000 + Math.random() * 3400;
        pet.lidA = 1; if (Math.random() < 0.6) pet.lidB = 1;
      }
      pet.lidA = Math.max(0, pet.lidA - 0.14 * dt);
      pet.lidB = Math.max(0, pet.lidB - 0.11 * dt);
      /* gaze: near turret tracks cursor/target; far turret wanders —
       * unless the cursor is close (both converge, curious), it is
       * falling/climbing (look where it is going), or startled by a
       * scroll (look the way the page jumped) */
      let gx = pet.dir * 0.55, gy = 0.1;
      const mouseDist = Math.hypot(mouseX - (pet.x - scrollX), mouseY - (pet.y - scrollY - 52));
      if (casting && casting.tx != null) {
        gx = Math.max(-1, Math.min(1, (casting.tx - pet.x) / 220)) * pet.dir;
        gy = Math.max(-0.8, Math.min(0.8, (casting.ty - (pet.y - 50)) / 200));
      } else if (now < pet.gazeUntil) {
        gx = 0.25; gy = pet.gazeDir * 0.8;
      } else if (pet.state === 'fall' || pet.state === 'jump') {
        gx = 0.72; gy = 0.78;
      } else if (pet.state === 'climb') {
        gx = 0.45; gy = -0.82;
      } else if (pet.state === 'turn' && pet.turnTo) {
        gx = 0.85; gy = 0;
      } else if (now - lastMouseT < 4500) {
        gx = Math.max(-1, Math.min(1, (mouseX - (pet.x - scrollX)) / 200)) * pet.dir;
        gy = Math.max(-0.8, Math.min(0.8, (mouseY - (pet.y - scrollY - 52)) / 190));
      }
      pet.eyeA.x += (gx - pet.eyeA.x) * 0.16 * dt;
      pet.eyeA.y += (gy - pet.eyeA.y) * 0.16 * dt;
      if (mouseDist < 300 && now - lastMouseT < 4500 && pet.state !== 'sleep') {
        pet.eyeB.x += (gx - pet.eyeB.x) * 0.13 * dt;   // both turrets on you
        pet.eyeB.y += (gy - pet.eyeB.y) * 0.13 * dt;
        pet.eyeBT = now + 1400;
      } else if (now > pet.eyeBT) {
        pet.eyeBT = now + 900 + Math.random() * 2200;
        pet.eyeB = { x: (Math.random() * 2 - 1) * 0.9, y: (Math.random() * 2 - 1) * 0.7 };
      }

      /* ----- rest / sleep / idle-act brain ----- */
      if (pet.act && pet.state === 'idle') {
        pet.actT += dt;
        if (pet.actT >= pet.actDur) { pet.act = null; pet.actAt = now + 6000 + Math.random() * 7000; }
      }
      const idleish = pet.state === 'idle' || pet.state === 'sit';
      if (idleish && !pet.route && !pendingCast && !casting && !startled) {
        if (isNight() && now - lastInteractT > 12000) enterSleep('night');
        else if (now - lastInteractT > 75000 && now > pet.sleepAt) enterSleep('nap');
      }
      if (pet.state === 'sit' && now > pet.sitUntil) {
        pet.state = 'idle'; pet.idleSince = now;
        pet.nextThink = now + 900 + Math.random() * 1800;
        pet.actAt = now + 1500;
      }
      if (pet.state === 'sleep') {
        if (now > pet.zzzAt) { say('z z', 1900); pet.zzzAt = now + 4200; }
        if (pet.sleepKind === 'nap' && now > pet.sleepUntil) { pet.sleepAt = now + 90000; wake(); }
        else if (pet.sleepKind === 'night' && !isNight()) wake();   // morning stretch
      }
      if (pet.state === 'idle' && !pet.route && !pendingCast && !pet.act && !startled
          && pet.landT <= 0 && now > pet.actAt && now - lastInteractT < 70000) {
        const acts = ['look', 'yawn', 'puff', 'stretch', 'scratch'].filter((a) => a !== pet.lastAct);
        startAct(acts[Math.random() * acts.length | 0]);
      }

      if (pendingCast && pet.state === 'idle' && !pet.route && !startled) {
        const id = pendingCast; pendingCast = null; beginCast(id);
      }
      else if (!startled && pet.state === 'idle' && pet.route && now > pet.routeAt && pet.landT <= 0) planLeg();
      else if (autonomy && !startled && now > pet.nextThink && pet.state === 'idle' && !pet.route && !pet.act && pet.landT <= 0) {
        const hour = new Date().getHours();
        const sitP = isNight() ? 0.5 : hour >= 21 ? 0.45 : 0.32;
        if (!pendingCast && Math.random() < sitP) enterSit();
        else think(now);
      }
      if (autonomy && skillsOn && now > pet.castAt && pet.state === 'idle' && !pet.route && !pet.act && !pet.drag && !document.hidden
          && pet.y > scrollY + 90 && pet.y < scrollY + innerHeight - 30) {
        const ids = Object.keys(SKILLS).filter((i) => i !== pet.lastSkill);
        const pickId = ids[Math.random() * ids.length | 0];
        pet.lastSkill = pickId;
        castSkill(pickId, true);
        pet.castAt = now + (26000 + Math.random() * 14000) / freqFactor;
      }
      pet.t += dt;
      /* gait blend: feet ease between idle stance and stride targets */
      const gaitTarget = (pet.state === 'walk' || pet.state === 'climb' || pet.state === 'turn') && !startled ? 1 : 0;
      pet.gaitBlend += Math.max(-dt / 10, Math.min(dt / 10, gaitTarget - pet.gaitBlend));
      if (pet.state === 'turn' && !startled) {
        pet.turnT += dt;
        pet.gait += dt * 0.028;                       // shuffling steps in place
        if (pet.turnT >= 7 && pet.turnTo) pet.dir = pet.turnTo.dir;  // flip mid-turn, body edge-on
        if (pet.turnT >= 15 && pet.turnTo) {
          const { tx, after } = pet.turnTo; pet.turnTo = null;
          walkLeg(tx, after);
        }
      } else if (pet.state === 'walk' && !startled) {
        /* deliberate pace with soft start/stop; phase advances from the
         * distance actually travelled, so planted feet never skate */
        const remain = pet.targetX - pet.x;
        const cruise = 1.85;
        const want = Math.min(cruise, Math.max(0.55, Math.abs(remain) / 26));
        pet.walkV += Math.max(-0.09 * dt, Math.min(0.07 * dt, want - pet.walkV));
        let dx = pet.dir * pet.walkV * dt;
        if (Math.abs(dx) >= Math.abs(remain)) dx = remain;   // arrive, no snap
        pet.x += dx; pet.vx = dx / Math.max(dt, 0.01);
        pet.gait += Math.abs(dx) / STRIDE;
        if (pet.plat) { pet.y = pet.plat.y; pet.groundY = pet.plat.y; }
        if (dx === remain) { pet.walkV = Math.min(pet.walkV, 0.6); finishWalkLeg(); }
      } else if (pet.state === 'crouch') {
        if (pet.t > 13) startJump();
      } else if (pet.state === 'jump') {
        const kk = Math.min(1, pet.t / pet.dur);
        const e = kk < 0.5 ? 2 * kk * kk : 1 - Math.pow(-2 * kk + 2, 2) / 2;
        pet.x = pet.fromX + (pet.toX - pet.fromX) * e;
        pet.y = pet.fromY + (pet.toY - pet.fromY) * kk - Math.sin(kk * Math.PI) * (pet.jumpH || 60);
        if (kk >= 1) {
          pet.groundY = pet.y;
          if (pet.jumpAfter === 'climb' && pet.jumpPlat) {
            spawn(pet.x, pet.y - 8, 'leafB', 5, 1.3, ['#58b368', '#8fd07a'], 1.5);
            startClimb(freshPlat(pet.jumpPlat) || pet.jumpPlat);
          } else {
            pet.plat = freshPlat(pet.jumpPlat) || pet.jumpPlat;
            land(1); legDone();
          }
          pet.jumpAfter = null; pet.jumpPlat = null;
        }
      } else if (pet.state === 'fall') {
        pet.vy = Math.min(13, pet.vy + 0.62 * dt);
        if (pet.route) { // drift honestly toward the destination while dropping
          const dc = pet.route.dest.x + pet.route.dest.w / 2;
          pet.vx += clamp((dc - pet.x) * 0.0006, -0.03, 0.03) * dt;
          pet.vx = clamp(pet.vx, -2.6, 2.6);
        }
        const prevY = pet.y;
        pet.x += pet.vx * dt; pet.y += pet.vy * dt;
        pet.x = clamp(pet.x, 40, document.documentElement.scrollWidth - 40);
        const plats = platforms().filter((q) => pet.x > q.x - 12 && pet.x < q.x + q.w + 12
          && q.y > (pet.fallFromY == null ? -1e9 : pet.fallFromY + 6));
        plats.sort((a, b) => a.y - b.y);
        const ground = plats.find((q) => prevY <= q.y + 2 && pet.y >= q.y);
        if (ground) {
          pet.y = ground.y; pet.plat = ground; pet.groundY = pet.y; pet.vx = 0; pet.vy = 0;
          land(1.1); setMood('happy', 900); legDone();
        } else if (pet.y > document.documentElement.scrollHeight + 240) {
          // safety net only (footer spans the page, so this should not fire):
          // fall onto the lowest element rather than teleporting to the top
          const all = platforms().sort((a, b) => b.y - a.y);
          if (all.length) { pet.plat = all[0]; pet.x = clamp(pet.x, all[0].x + 50, all[0].x + all[0].w - 50); pet.y = all[0].y; pet.groundY = pet.y; pet.route = null; legDone(); }
        }
      } else if (pet.state === 'drag' && pet.drag) {
        const d = pet.drag;
        d.x = Math.max(scrollX + 86, Math.min(scrollX + innerWidth - 86, d.x));
        d.y = Math.max(scrollY + 110, Math.min(scrollY + innerHeight - 30, d.y));
        pet.vx = (d.x - pet.x) * 0.32; pet.vy = (d.y + 46 - pet.y) * 0.32;
        pet.x += pet.vx * dt; pet.y += pet.vy * dt;
        d.moved = Math.max(d.moved, Math.hypot(d.x - d.sx, d.y - d.sy));
        pet.dir = pet.vx >= 0 ? 1 : -1;
      } else if (pet.state === 'climb') {
        const kk = Math.min(1, pet.t / pet.dur);
        const prevClimbY = pet.y;
        pet.y = pet.fromY + (pet.toY - pet.fromY) * kk;
        /* grip-by-grip: phase from vertical travel, planted feet hold
         * their spot on the wall; body sways off the wall, not along it */
        pet.gait += Math.abs(pet.y - prevClimbY) / (STRIDE * 0.92);
        pet.x = pet.toX + Math.sin(pet.gait * Math.PI * 2) * 1.3;
        if (kk >= 1) {
          const dest = freshPlat(pet.climbPlat) || pet.climbPlat;
          pet.plat = dest; pet.y = dest.y; pet.groundY = dest.y;
          land(0.5);
          // step onto the top on foot — no snap
          const destX = pet.route ? pet.route.destX : dest.x + dest.w / 2;
          walkLeg(clamp(destX, dest.x + 44, dest.x + dest.w - 44));
        }
      } else if (pet.state === 'cast' && casting) {
        casting.t += dt;
        const c = casting;
        if (c.phase === 'aim' && c.t > 22) { c.phase = 'extend'; c.t = 0; }
        else if (c.phase === 'extend' && c.t >= 6) { c.phase = 'hold'; c.t = 0; tongueHit(); }
        else if (c.phase === 'hold' && c.t > 16) { c.phase = 'retract'; c.t = 0; }
        else if (c.phase === 'retract' && c.t >= 13) { c.phase = 'gulp'; c.t = 0; c.grabbed = null; setMood('happy', 1300); }
        else if (c.phase === 'gulp' && c.t > 20) endCast();
        else if (c.phase === 'camo') {
          // hue wave rolls tail->head three times, pattern flips behind it,
          // throat fan displays; then skin settles into the element color
          if (c.t > 176) { endCast(); } // color stays resident until next cast/reset
        }
        else if (c.phase === 'shed') {
          // 0-20 shiver/crack, 20-104 shell peels back, 104-168 drift+dissolve
          if (c.t > 24 && c.t < 120 && (c.t | 0) % 4 === 0)
            spawn(pet.x + (Math.random() * 120 - 60), pet.y - 34 - Math.random() * 56,
              'chip', 2, 0.8, ['#dff0c8', '#b9dc9a', '#f4f9e8'], 0.1);
          if (c.t > 168) {
            spawn(pet.x - pet.dir * 70, pet.y - 80, 'chip', 10, 1.5, ['#dff0c8', '#b9dc9a', '#8fd07a'], 0.6);
            setMood('happy', 1600); endCast();
          }
        }
        else if (c.phase === 'shade') {
          if (c.t > 40 && (c.t | 0) % 42 === 0) spawn(pet.x + (Math.random() * 90 - 45), pet.y - 112, 'leafB', 1, 0.5, ['#58b368', '#8fd07a'], 0.2);
          if (c.t > 196) {
            particles.push({ x: pet.x + pet.dir * 40, y: pet.y - 116, vx: pet.dir * 2.2, vy: -2.4, stamp: STAMPS.leaf,
              color: '#58b368', size: 11, rot: 0.4, vr: 0.05, life: 1.6, decay: 0.008, grav: 0.05, flutter: true });
            endCast();
          }
        }
        else if (c.phase === 'search') {
          if (c.t > 112) { c.phase = 'lock'; c.t = 0; hitStop = 3; }
        }
        else if (c.phase === 'lock') {
          if (c.t > 42) {
            addStain(c.tx, c.ty + 6, 54, 'rgba(255,209,102,0.8)', 0.36);
            spawn(c.tx, c.ty, 'chip', 5, 1.4, ['#ffb020', '#ffd166'], 1.6);
            touchHostStyle(c.target.el, 'boxShadow', '0 0 0 3px #d99a35, 0 10px 24px rgba(217,154,53,.35)',
              'box-shadow .25s', 900);
            setMood('happy', 1400); say(getLocale() === 'zh-CN' ? '找到了！' : 'Found it!', 1300);
            endCast();
          }
        }
        else if (c.phase === 'reach') {
          // tail uncurls, stretches out and coils around the corner
          if (c.t > 38) {
            c.phase = 'grip'; c.t = 0;
            const a = c.anchor;
            spawn(a.x, a.y, 'leaf', 6, 1.9, ['#58b368', '#8fd07a', '#3e8e4f'], 2.0);
            addStain(a.x, a.y + 10, 40, rgbCss(mix(pet.color, [255, 255, 255], 0.3)), 0.22);
            c.tugTouch = touchHostStyle(c.target.el, 'transform', 'translateY(4px)', 'transform .25s ease-out', 0);
          }
        }
        else if (c.phase === 'grip') {
          // coil squeezes, element tugs, then the tail takes the weight
          if (c.t > 16) {
            c.phase = 'hang'; c.t = 0; hitStop = 3;
            const a = c.anchor;
            c.R = Math.max(150, Math.min(255, Math.hypot(c.fromX - a.x, c.fromY - 40 - a.y), scrollY + innerHeight - 70 - a.y));
            c.th0 = Math.atan2(c.fromX - a.x, (c.fromY - 40) - a.y);
            c.th0 = Math.max(-0.82, Math.min(0.82, c.th0));
            if (Math.abs(c.th0) < 0.5) c.th0 = (c.th0 < 0 ? -1 : 1) * 0.5;
            setMood('happy', 2600);
          }
        }
        else if (c.phase === 'hang') {
          // whole body pendulum-swings, hanging by the coiled tail
          const DUR = 190, kk = Math.min(1, c.t / DUR);
          const liftRaw = Math.min(1, c.t / 46);
          const lift = liftRaw * liftRaw * (3 - 2 * liftRaw);
          const th = c.th0 * Math.cos(kk * Math.PI * 1.15) * (0.35 + 0.65 * lift);
          const a = c.anchor;
          const hangX = a.x + Math.sin(th) * c.R;
          const hangY = a.y + Math.cos(th) * c.R + 42;
          const prevX = pet.x, prevY = pet.y;
          pet.x = c.fromX + (hangX - c.fromX) * lift;
          pet.y = c.fromY + (hangY - c.fromY) * lift + Math.sin(lift * Math.PI) * 14;
          pet.vx = (pet.x - prevX) / Math.max(dt, 0.01);
          pet.vy = (pet.y - prevY) / Math.max(dt, 0.01);
          pet.dir = pet.vx >= 0 ? 1 : -1;
          if (kk >= 1) {
            if (c.tugTouch) c.tugTouch.restore();
            spawn(a.x, a.y, 'leafB', 7, 1.8, ['#58b368', '#8fd07a'], 1.6);
            casting = null; pet.state = 'fall'; pet.vx *= 1.1; pet.vy = Math.min(pet.vy, 2);
            markActiveBtn(null);
            emitSkillDone('tailwrap', c.target);
            pet.fallFromY = pet.y - 30;
            const below = platforms().filter((q) => pet.x > q.x - 12 && pet.x < q.x + q.w + 12 && q.y >= pet.y - 6)
              .sort((p1, p2) => p1.y - p2.y)[0];
            pet.groundY = below ? below.y : pet.y + 220;
            say('♪', 800);
          }
        }
      }
    }

    /* ----- stains: tint ripple left on target ----- */
    for (let i = stains.length - 1; i >= 0; i--) {
      const s = stains[i];
      if (!frozen) { s.bloom = Math.min(1, s.bloom + 0.05 * dt); s.life -= 0.006 * dt; }
      if (s.life <= 0) { stains.splice(i, 1); continue; }
      const b = 0.55 + easeOut(s.bloom) * 0.45;
      ctx.globalAlpha = s.alpha * s.life; ctx.fillStyle = s.color;
      s.blobs.forEach((bl) => ctx.fillRect(Math.round((s.x - scrollX + bl.dx * b - bl.w * b / 2) / 3) * 3, Math.round((s.y - scrollY + bl.dy * b - bl.h / 2) / 3) * 3, Math.round(bl.w * b / 3) * 3, Math.round(bl.h / 3) * 3));
      ctx.globalAlpha = 1;
    }
    /* ----- particles: leaves flutter, bits fall ----- */
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (!frozen) {
        p.vy += p.grav * dt;
        if (p.flutter) { p.vx += Math.sin(now / 130 + p.rot * 6) * 0.05 * dt; p.vx *= 0.985; p.vy = Math.min(p.vy, 1.5); }
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.rot += p.vr * dt; p.life -= p.decay * dt;
      }
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      drawStamp({ ...p, x: p.x - scrollX, y: p.y - scrollY });
    }

    /* ----- shadow ----- */
    const sx = pet.x - scrollX, sy = pet.y - scrollY;
    const heightAbove = Math.max(0, pet.groundY - pet.y);
    const shScale = Math.max(0.45, 1 - heightAbove / 260);
    if (heightAbove < 240 && pet.state !== 'climb') {
      ctx.fillStyle = `rgba(38,50,56,${(0.17 * shScale).toFixed(3)})`;
      const shY = (pet.groundY - scrollY) - 3;
      ctx.fillRect(sx - 42 * shScale, shY, 84 * shScale, 5);
      ctx.fillRect(sx - 28 * shScale, shY - 3, 56 * shScale, 3);
    }

    /* ----- sprite ----- */
    const walking = (pet.state === 'walk' || pet.state === 'turn') && !startled;
    const gaitAng = pet.gait * Math.PI * 2;
    const climbing = pet.state === 'climb';
    const camoing = casting && casting.phase === 'camo';
    const shading = casting && casting.phase === 'shade';
    const hanging = casting && ['hang', 'reach', 'grip'].includes(casting.phase);
    const searching = casting && ['search', 'lock'].includes(casting.phase);
    const shedding = casting && casting.phase === 'shed';
    const sleeping = pet.state === 'sleep';
    const actK = pet.act && pet.state === 'idle'
      ? Math.sin(Math.min(1, pet.actT / pet.actDur) * Math.PI) : 0;
    const startleK = startled ? Math.min(1, (pet.startleUntil - now) / 650) : 0;
    const landK = pet.landT > 0 ? pet.landT / 22 : 0;
    const pokeK = pet.pokeT > 0 ? Math.sin(Math.min(1, pet.pokeT / 26) * Math.PI) : 0;
    /* expression: mood/state -> face. Every setMood in the brain and
     * every skill phase lands here, so feelings are drawn, not stored. */
    let expr = 'normal';
    if (sleeping || pet.sleepK > 0.5) expr = 'sleepy';
    else if (startled || pet.mood === 'surprised'
        || pet.state === 'drag' || (pet.state === 'fall' && pet.vy > 6.5)) expr = 'surprised';
    else if (pet.mood === 'happy' || shading || shedding || pokeK > 0.25) expr = 'happy';
    else if (pet.mood === 'display' || pet.act === 'puff') expr = 'display';
    else if (pet.mood === 'aim' || searching || pet.state === 'crouch'
        || (casting && ['aim', 'extend', 'hold', 'reach', 'grip'].includes(casting.phase))) expr = 'focused';
    else if (pet.mood === 'sleepy' || pet.act === 'yawn') expr = 'sleepy';
    const mouth = expr === 'happy' ? 'smile'
      : expr === 'surprised' ? 'o'
      : pet.act === 'yawn' && actK > 0.25 ? 'yawn'
      : expr === 'focused' ? 'flat' : null;
    const blush = expr === 'happy' || shading;
    const pupilK = expr === 'surprised' ? 1.35 : expr === 'focused' ? 0.72
      : expr === 'happy' ? 0.9 : expr === 'sleepy' ? 0.85 : 1;
    /* color emotion: skin saturation/lightness follows the feeling,
     * on top of camouflage (sleep pales, happy/display saturate) */
    const flashK = flashing ? pet.flashStrength * (0.55 + 0.45 * Math.sin(now / 130)) : 0;
    const freshK = (casting && casting.phase === 'shed') ? Math.min(1, Math.max(0, (casting.t - 18) / 60)) : 0;
    let baseCol = freshK ? hslRgb(rgbHsl(pet.color)[0], Math.min(0.85, rgbHsl(pet.color)[1] + 0.22 * freshK), Math.min(0.6, rgbHsl(pet.color)[2] + 0.05 * freshK)) : pet.color;
    {
      const [eh, es, el] = rgbHsl(baseCol);
      if (sleeping || pet.sleepK > 0.3) baseCol = hslRgb(eh, es * (1 - 0.45 * pet.sleepK), el - 0.045 * pet.sleepK);
      else if (expr === 'happy') baseCol = hslRgb(eh, Math.min(0.88, es + 0.08), el + 0.015);
      else if (expr === 'display') baseCol = hslRgb(eh, Math.min(0.9, es + 0.12), el + 0.02);
      else if (expr === 'surprised') baseCol = hslRgb(eh, es, el + 0.03);
    }
    const P = palette(baseCol, flashK);
    // turret search: eyes scan in opposite directions, then lock on target
    let eyeA = pet.eyeA, eyeB = pet.eyeB;
    if (searching) {
      const locking = casting.phase === 'lock';
      const k = locking ? 1 : Math.min(1, casting.t / 112);
      const sweep = Math.sin(casting.t / 11) * (1 - k * 0.8);
      const lockX = Math.max(-1, Math.min(1, (casting.tx - pet.x) / 260)) * pet.dir;
      const lockY = Math.max(-0.8, Math.min(0.8, (casting.ty - (pet.y - 66)) / 220));
      eyeA = { x: sweep + lockX * k * k, y: Math.cos(casting.t / 15) * 0.5 * (1 - k) + lockY * k };
      eyeB = { x: -sweep * 0.92 + lockX * k * k, y: -Math.cos(casting.t / 13) * 0.55 * (1 - k) + lockY * k };
    }
    if (casting && ['aim', 'extend', 'hold'].includes(casting.phase)) {
      // both turrets lock onto the tongue target during anticipation
      const lx = Math.max(-1, Math.min(1, (casting.tx - pet.x) / 240)) * pet.dir;
      const ly = Math.max(-0.8, Math.min(0.8, (casting.ty - (pet.y - 66)) / 200));
      eyeA = { x: lx, y: ly }; eyeB = { x: lx * 0.9, y: ly };
    }
    if (pet.act === 'look' && pet.state === 'idle') {
      // idle look-around: turrets sweep opposite ways, then converge
      const sweep = Math.sin(pet.actT / 13) * (1 - Math.min(1, pet.actT / pet.actDur) * 0.75);
      eyeA = { x: sweep, y: Math.cos(pet.actT / 17) * 0.45 };
      eyeB = { x: -sweep * 0.9, y: -Math.cos(pet.actT / 15) * 0.5 };
    }
    /* lids: blink base + droop by feeling (sleep shut, sleepy/sit/shade
     * half-mast, yawn squeezes shut at the peak) */
    let lidA = pet.lidA, lidB = pet.lidB;
    if (sleeping || privacyYield) { lidA = lidB = 1; }
    else {
      const droop = shading ? 0.42
        : pet.act === 'yawn' ? actK * 0.78
        : expr === 'sleepy' ? 0.6
        : pet.state === 'sit' ? 0.3 + Math.sin(now / 2600) * 0.12
        : expr === 'happy' ? 0.16 : 0;
      lidA = Math.max(lidA, droop); lidB = Math.max(lidB, droop * 0.92);
    }
    const aimK = casting && casting.phase === 'aim' ? Math.min(1, casting.t / 22) : 0;
    const gulpK = casting && casting.phase === 'gulp' ? Math.sin(Math.min(1, casting.t / 20) * Math.PI) : 0;
    const shiverK = shedding && casting.t < 24 ? Math.sin(casting.t * 2.4) * (1 - casting.t / 24) : 0;
    const lockK = casting && casting.phase === 'lock' ? Math.min(1, casting.t / 10) : 0;
    const armAct = pet.act === 'scratch' || pet.act === 'stretch';
    sg.clearRect(0, 0, GW, GH);
    drawCham(sg, P, {
      headX: -aimK * 1.6 + lockK * 1.8 + shiverK * 0.7
        + (pet.act === 'stretch' ? actK * 2.3 : 0)
        + (pet.act === 'yawn' ? -actK * 1.3 : 0)
        + (pet.act === 'look' ? Math.sin(pet.actT / 16) * 1.3 * actK : 0)
        + pokeK * 1.1,
      gulp: gulpK,
      armK: shading ? Math.min(1, casting.t / 22)
        : armAct ? Math.min(1, pet.actT / 16) * Math.min(1, (pet.actDur - pet.actT) / 14 + 0.25) : 1,
      armMode: shading ? 'leaf' : pet.act,
      ripple: camoing ? (casting.t % 58) / 58 : null,
      ripplePal: camoing
        ? palette(hslRgb(rgbHsl(pet.color)[0] + [0, 24, -20][Math.floor(casting.t / 58) % 3], 0.45, 0.5), 0.2)
        : null,
      pattern: camoing ? (Math.floor(casting.t / 58) % 2) : 0,
      puff: camoing ? Math.sin(Math.min(1, casting.t / 176) * Math.PI)
        : pet.act === 'puff' ? actK * 0.95
        : expr === 'display' ? 0.55
        : sleeping ? 0.1 + Math.sin(now / 1500) * 0.07 : 0,
      sit: pet.sitK,
      sleep: pet.sleepK,
      startle: startleK,
      air: pet.state === 'jump' ? 0.75 : pet.state === 'fall' ? Math.min(1, pet.vy / 11) : 0,
      landK,
      expr, mouth, blush, pupilK,
      armUp: shading || armAct,
      hang: hanging && casting.phase === 'hang',
      tailHide: !!hanging,
      t: now, gait: pet.gait, gaitBlend: pet.gaitBlend, walking: walking || climbing,
      tailSway: walking || climbing ? Math.sin(gaitAng + Math.PI) * 1.7
        : sleeping ? Math.sin(now / 2100) * 0.5
        : pet.act === 'stretch' ? -actK * 2.2 : 0,
      bob: reduced ? 0
        : sleeping ? Math.sin(now / 1500) * 0.7
        : landK > 0 ? landK * 2.1
        : pokeK > 0 ? -pokeK * 1.7
        : pet.act === 'yawn' ? actK * 1.15
        : pet.act === 'stretch' ? actK * 1.5
        : pet.state === 'sit' ? Math.sin(now / 760) * 0.35
        : pet.state === 'idle' ? Math.sin(now / 520) * 0.55 + (expr === 'happy' ? Math.abs(Math.sin(now / 190)) * -0.55 : 0)
        : walking ? Math.abs(Math.cos(gaitAng)) * -0.8
        : pet.state === 'crouch' ? 1.9
        : aimK ? aimK * 1.7
        : casting && casting.phase === 'extend' ? -0.9
        : gulpK ? -gulpK * 0.7
        : casting && ['reach', 'grip'].includes(casting.phase) ? 2.2 : 0,
      rock: walking ? Math.sin(gaitAng) * 1.0
        : searching ? Math.sin(casting.t / 13) * 0.55
        : pet.act === 'look' ? Math.sin(pet.actT / 16) * 0.8
        : pokeK > 0 ? Math.sin(pet.pokeT / 4.2) * pokeK * 1.1
        : pet.state === 'idle' || pet.state === 'sit' ? Math.sin(now / 1500) * 0.35 : 0,
      tailCurl: sleeping ? 1
        : pet.state === 'sit' ? 0.92
        : startled ? 0.98
        : pet.act === 'stretch' ? 0.3
        : pet.act === 'yawn' ? 0.9
        : pet.state === 'crouch' ? 0.95
        : pet.state === 'jump' ? 0.22
        : pet.state === 'drag' || pet.state === 'fall' ? 0.92
        : climbing ? 0.88 + Math.sin(now / 800) * 0.08
        : walking ? 0.62 + Math.sin(gaitAng * 0.5) * 0.14
        : pet.state === 'cast' ? 0.85
        : 0.72 + Math.sin(now / 1350) * 0.17,
      eyeA, eyeB, lidA, lidB,
      flash: flashing || camoing, aim: pet.state === 'cast',
      mouthOpen: !!(casting && ['extend', 'hold', 'retract'].includes(casting.phase) || (casting && casting.phase === 'aim' && casting.t > 14)),
      climb: climbing, dangle: pet.state === 'drag' || pet.state === 'fall',
    });
    // shed skin: snapshot the fresh body, the old skin peels off it
    if (shedding && !casting.shedCanvas) {
      const sc = document.createElement('canvas'); sc.width = GW; sc.height = GH;
      const sctx = sc.getContext('2d');
      sctx.drawImage(sprite, 0, 0);
      sctx.globalCompositeOperation = 'source-atop';
      sctx.fillStyle = 'rgba(232,244,214,0.88)';
      sctx.fillRect(0, 0, GW, GH);
      // scale-chip speckle so the shell reads as skin, not a ghost
      sctx.fillStyle = 'rgba(120,170,95,0.55)';
      for (let i = 0; i < 260; i++) sctx.fillRect((hash2(i, 7) / 100) * GW, (hash2(i, 13) / 100) * GH, 1.6, 1.2);
      casting.shedCanvas = sc;
      const oc = document.createElement('canvas'); oc.width = GW; oc.height = GH;
      const octx = oc.getContext('2d');
      octx.drawImage(sprite, 0, 0);
      octx.globalCompositeOperation = 'source-in';
      octx.fillStyle = 'rgba(38,56,40,0.95)';
      octx.fillRect(0, 0, GW, GH);
      casting.shedOutline = oc;
    }
    ctx.save();
    ctx.translate(Math.round(sx), Math.round(sy));
    if (climbing) ctx.rotate(pet.dir * -1.18);        // body up the wall
    else if (walking && !reduced) ctx.rotate(Math.sin(gaitAng) * 0.03);
    else if (pet.state === 'jump') ctx.rotate(pet.dir * -0.10);
    else if (hanging && casting.phase === 'hang') ctx.rotate(Math.max(-0.55, Math.min(0.55, pet.vx * 0.05)) + pet.dir * 0.12);
    const turnSquash = pet.state === 'turn'
      ? Math.max(0.16, Math.abs(Math.cos(Math.min(1, pet.turnT / 15) * Math.PI))) : 1;
    if (!frozen) pet.squash = Math.max(0, (pet.squash || 0) - 0.045 * dt);
    const sq = Math.sin(Math.min(1, pet.squash || 0) * Math.PI);
    ctx.scale(pet.dir * turnSquash * (1 + 0.07 * sq), 1 - 0.09 * sq);
    ctx.imageSmoothingEnabled = false;
    if (shedding && casting.shedCanvas && casting.t > 18) {
      // old skin peels off backwards in an arc, crumples, dissolves;
      // dark silhouette edge keeps it readable on pale backgrounds
      const k = Math.min(1, (casting.t - 18) / 150);
      const peel = Math.min(1, k * 1.6);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 0.92 * (1 - Math.max(0, k - 0.45) * 1.7));
      ctx.translate(-peel * 74, -Math.sin(peel * Math.PI * 0.72) * 46 + Math.sin(casting.t / 15) * 4 * k);
      ctx.rotate(-peel * 0.42);
      const scX = 1 - k * 0.34, scY = 1 + peel * 0.06 - k * 0.2;
      for (const [dx, dy] of [[-4, 0], [4, 0], [0, -4], [0, 4], [-3, -3], [3, 3]])
        ctx.drawImage(casting.shedOutline, -W / 2 * scX + dx, -H * scY + dy, W * scX, H * scY);
      ctx.drawImage(casting.shedCanvas, -W / 2 * scX, -H * scY, W * scX, H * scY);
      ctx.restore(); ctx.globalAlpha = 1;
    }
    ctx.drawImage(sprite, -W / 2, -H, W, H);
    ctx.restore();
    /* ----- leaf-shade canopy: a real leaf, held by the raised foot ----- */
    if (shading) {
      const unfurl = Math.min(1, casting.t / 24);
      const grow = unfurl < 1 ? (1 + 2.7 * Math.pow(unfurl - 1, 3) + 1.7 * Math.pow(unfurl - 1, 2)) : 1; // easeOutBack
      const swayA = Math.sin(now / 640) * 0.045 + pet.dir * -0.16;
      const cxp = sx + pet.dir * 40, cyp = Math.max(76, sy - H - 4) + Math.sin(now / 520) * 2;
      // dithered shade pool on the element below
      ctx.fillStyle = 'rgba(38,50,56,0.22)';
      for (let ry = 0; ry < 3; ry++) for (let rx = -72; rx < 72; rx += 6) {
        if (Math.abs(rx) > 72 - ry * 16) continue;
        if (((rx / 6 + ry) | 0) % 2 === 0) ctx.fillRect(sx + rx, sy - 5 + ry * 3, 6, 3);
      }
      ctx.save(); ctx.translate(cxp, cyp); ctx.rotate(swayA); ctx.scale(pet.dir * grow, grow);
      const LW = 148, LH = 56;
      for (let ry = 0; ry < LH; ry += 3) {
        const v = ry / LH;                       // 0 tip-top .. 1 stem-bottom
        const half = Math.pow(Math.sin(Math.pow(v, 0.62) * Math.PI * 0.94), 0.72) * LW / 2;
        const curl = Math.pow(Math.abs(v - 0.45), 2) * 26;  // leaf cups upward at edges
        for (let rx = -half; rx < half; rx += 3) {
          const edgeK = Math.abs(rx) / Math.max(1, half);
          const y = ry - LH / 2 - edgeK * edgeK * 13 + curl * 0.3;
          const edge = edgeK > 0.93 || ry < 5 || ry > LH - 8;
          const vein = Math.abs(rx) < 3 || (Math.abs(Math.abs(rx) - (LH - ry) * 1.35) < 3 && ry > 10);
          ctx.fillStyle = edge ? '#1f5c33' : vein ? '#9bd984'
            : ((rx / 3 + ry / 3) | 0) % 2 ? '#58b368' : '#4da65e';
          if (hash2(rx | 0, ry | 0) < 7) ctx.fillStyle = '#3e8e4f';
          if (hash2(rx | 0, (ry + 40) | 0) < 4) ctx.fillStyle = '#7cc46f';
          ctx.fillRect(rx, y, 3, 3);
        }
      }
      ctx.fillStyle = '#2f7a44'; ctx.fillRect(-2.5, LH / 2 - 4, 5, 24); // stem down to the raised foot
      ctx.fillStyle = '#58b368'; ctx.fillRect(-2.5, LH / 2 - 4, 2, 24);
      ctx.restore();
    }
    /* ----- tail wrap: banded tail stretches out and coils the corner ----- */
    if (hanging) {
      const a = casting.anchor;
      const reachK = casting.phase === 'reach' ? easeOut(Math.min(1, casting.t / 38)) : 1;
      const gripK = casting.phase === 'grip' ? Math.min(1, casting.t / 16) : casting.phase === 'hang' ? 1 : 0;
      const rear = rearPos();
      const tipX = rear.x + (a.x - rear.x) * reachK;
      const tipY = rear.y + (a.y - rear.y) * reachK;
      const sag = Math.sin(reachK * Math.PI) * 58;
      const n = Math.max(6, Math.round(Math.hypot(tipX - rear.x, tipY - rear.y) / 4));
      const tube = (x, y, w, i) => {
        ctx.fillStyle = P.outline; ctx.fillRect(x - w / 2 - 1, y - w / 2 - 1, w + 2, w * 0.86 + 2);
        ctx.fillStyle = (i % 7 === 3 || i % 7 === 4) ? P.bar : P.body;
        ctx.fillRect(x - w / 2, y - w / 2, w, w * 0.86);
        ctx.fillStyle = P.light; ctx.fillRect(x - w / 2, y - w / 2, w, 2.2);
        ctx.fillStyle = P.deep; ctx.fillRect(x - w / 2, y + w * 0.3, w, 2);
      };
      for (let i = 0; i <= n; i++) {
        const kk = i / n;
        const x = rear.x + (tipX - rear.x) * kk - scrollX;
        const y = rear.y + (tipY - rear.y) * kk + Math.sin(kk * Math.PI) * sag * (casting.phase === 'reach' ? 1 : 0.22) - scrollY
          + Math.sin(now / 90 + kk * 7) * 1.3 * kk;
        tube(x, y, 11.5 - kk * 8, i);
      }
      if (reachK > 0.8) {
        // coil wraps the corner: grows during reach, squeezes on grip
        const coilK = Math.min(1, (reachK - 0.8) / 0.2) * 0.7 + gripK * 0.3;
        // one continuous spiral: radius and tube width shrink together
        // so the coil visibly wraps and the fine tip tucks inside
        const steps = Math.round(52 * coilK);
        for (let st = 0; st < steps; st++) {
          const kk2 = st / 52;
          const ang = -Math.PI / 2 - kk2 * Math.PI * 4.1;
          const rr = (29 - kk2 * 19) * (1 - gripK * 0.16);
          const x = a.x - scrollX + Math.cos(ang) * rr;
          const y = a.y - scrollY + Math.sin(ang) * rr * 0.74;
          tube(x, y, 8.5 - kk2 * 5.2, st + 7);
        }
      }
    }
    /* ----- turret search: eyes scan apart, sight-lines converge ----- */
    if (searching) {
      const e = eyePos();
      const locking = casting.phase === 'lock';
      const k = locking ? 1 : Math.min(1, casting.t / 112);
      const sweep = Math.sin(casting.t / 11) * 130 * (1 - k * 0.85);
      const fx = casting.tx + sweep * 0.55, fy = casting.ty + Math.cos(casting.t / 14) * 30 * (1 - k);
      // no sight-lines: the turret eyes themselves do the searching
      // focus brackets tighten onto the found spot
      const br = locking ? 34 - Math.min(1, casting.t / 12) * 9 : 50 - k * 14;
      const bx = (locking ? casting.tx : fx) - scrollX, byy = (locking ? casting.ty : fy) - scrollY;
      const L = 20, T = 6;
      ctx.fillStyle = '#263238';
      for (const [cx2, cy2, dx, dy] of [[-1, -1, 1, 1], [1, -1, -1, 1], [-1, 1, 1, -1], [1, 1, -1, -1]]) {
        ctx.fillRect(bx + cx2 * br - (dx < 0 ? L : 0) - 2, byy + cy2 * br - T / 2 - 2, L + 4, T + 4);
        ctx.fillRect(bx + cx2 * br - T / 2 - 2, byy + cy2 * br - (dy < 0 ? L : 0) - 2, T + 4, L + 4);
      }
      ctx.fillStyle = '#ffb020';
      for (const [cx2, cy2, dx, dy] of [[-1, -1, 1, 1], [1, -1, -1, 1], [-1, 1, 1, -1], [1, 1, -1, -1]]) {
        ctx.fillRect(bx + cx2 * br - (dx < 0 ? L : 0), byy + cy2 * br - T / 2, L, T);
        ctx.fillRect(bx + cx2 * br - T / 2, byy + cy2 * br - (dy < 0 ? L : 0), T, L);
      }
      if (locking) drawStamp({ x: bx, y: byy - 26, stamp: STAMPS.star, color: '#ffb020', size: 5, rot: Math.sin(now / 120) * 0.3, life: 1 });
    }
    /* ----- camo show: color ripple ring spreads over the element ----- */
    if (camoing) {
      const wave = (casting.t % 58) / 58;
      const rr = 30 + wave * 120;
      ctx.fillStyle = rgbCss(mix(pet.color, [255,255,255], 0.25));
      for (let a = 0; a < Math.PI * 2; a += 0.16) {
        if (((a * 10) | 0) % 2) continue;
        ctx.globalAlpha = 0.5 * (1 - wave);
        ctx.fillRect(sx + Math.cos(a) * rr - 3, sy - 4 + Math.sin(a) * rr * 0.22 - 2, 6, 4);
      }
      ctx.globalAlpha = 1;
    }
    if (casting && casting.phase === 'aim') {
      const pulse = 1 + Math.sin(now / 90) * 0.15;
      drawStamp({ x: casting.tx - scrollX, y: casting.ty - scrollY - 8, stamp: STAMPS.chip,
        color: rgbCss(sampleElementColor(casting.target.el)), size: 8 * pulse, rot: 0.2, life: 1 });
    }
    /* ----- tongue: only for Tongue Grab ----- */
    if (casting && ['extend', 'hold', 'retract'].includes(casting.phase)) {
      const m = mouthPos();
      let k = 1;
      if (casting.phase === 'extend') { const u = Math.min(1, casting.t / 6); k = 1 - Math.pow(1 - u, 2.4); }
      else if (casting.phase === 'retract') { const u = Math.min(1, casting.t / 13); k = 1 - (u * u * (3 - 2 * u)); }
      const tipX = m.x + (casting.tx - m.x) * k;
      const tipY = m.y + (casting.ty - m.y) * k - Math.sin(k * Math.PI) * 10;
      const n = Math.max(4, Math.round(Math.hypot(tipX - m.x, tipY - m.y) / 3));
      for (let i = 0; i <= n; i++) {
        const kk = i / n;
        const x = m.x + (tipX - m.x) * kk - scrollX;
        const y = m.y + (tipY - m.y) * kk - Math.sin(kk * Math.PI) * 10 * k - scrollY
          + Math.sin(now / 55 + kk * 9) * 1.5 * kk;
        const w = 10.5 - kk * 6;
        ctx.fillStyle = TONGUE_D; ctx.fillRect(x - w / 2 - 1, y - w / 2 - 0.5, w + 2, w * 0.8 + 1.5);
        ctx.fillStyle = TONGUE; ctx.fillRect(x - w / 2, y - w / 2, w, w * 0.8);
        ctx.fillStyle = 'rgba(255,214,224,0.85)'; ctx.fillRect(x - w / 2, y - w / 2, w, 2.2);
        ctx.fillStyle = TONGUE_D; ctx.fillRect(x - w / 2, y + w * 0.16, w, 2);
      }
      // sticky club tip
      drawStamp({ x: tipX - scrollX, y: tipY - scrollY, stamp: STAMPS.drop, color: TONGUE, size: 7, rot: 0, life: 1 });
      drawStamp({ x: tipX - scrollX - 5, y: tipY - scrollY - 8, stamp: STAMPS.speck, color: '#ffd6e0', size: 4, rot: 0, life: 1 });
      if (casting.grabbed && casting.phase !== 'extend') {
        const swing = casting.phase === 'retract' ? Math.sin(casting.t / 3.2) * 7 : 0;
        drawStamp({ x: tipX - scrollX + swing, y: tipY - scrollY + 18, stamp: STAMPS[casting.grabbed.kind],
          color: casting.grabbed.color || '#ffb020', size: 10,
          rot: Math.sin(now / 90) * 0.4, life: 1 });
      }
    }

    if (now < bubbleUntil) {
      const bw = bubble.offsetWidth || 220;
      bubble.style.left = Math.max(8, Math.min(innerWidth - bw - 8, sx - bw / 2)) + 'px';
      const lift = (casting && casting.phase === 'shade') ? 74 : 34;
      bubble.style.top = (sy - H - lift < 64 ? Math.max(8, sy - 118) : sy - H - lift) + 'px';
    } else { bubble.style.opacity = 0; bubble.style.transform = 'translateY(4px) scale(.92)'; }
  }
  rafId = requestAnimationFrame(frame);

  return {
    pack,
    pet,
    skills: Object.keys(SKILLS),
    castSkill: (id) => castSkill(id, false),
    startAct,
    setMood,
    enterSit,
    enterSleep,
    wake,
    poke: pokeReact,
    say,
    platforms,
    sampleElementColor,
    resetColor,
    isNight,
    getState() {
      return {
        mode: modalYield ? 'yielding_modal' : privacyYield ? 'yielding_form' : pet.state,
        x: pet.x, y: pet.y, dir: pet.dir,
        mood: pet.mood, casting: casting ? casting.id : null,
        platformId: pet.plat ? (pet.plat.id || null) : null,
        platformEl: pet.plat ? pet.plat.el : null,
        color: pet.color.map(Math.round),
        colorTarget: pet.colorTarget.map(Math.round),
      };
    },
    goToElement(el) {
      const dest = platforms().find((q) => q.el === el)
        || platforms().find((q) => el && q.el.contains(el));
      if (!dest || pet.drag || isSensitiveFocused() || detectModalOverlay().active) return false;
      if (casting || pendingCast) {
        casting = null; pendingCast = null; markActiveBtn(null); restoreAllHostTouches();
        if (pet.state === 'cast') pet.state = 'idle';
      }
      if (pet.state === 'sleep' || pet.state === 'sit') wake();
      pet.act = null;
      const pad = Math.min(56, Math.max(12, dest.w * 0.25));
      pet.route = { dest, destX: clamp(pet.x, dest.x + pad, dest.x + dest.w - pad) };
      pet.nextThink = performance.now() + 1e9;
      planLeg();
      return true;
    },
    setDayNight(mode) {
      nightOverride = mode === 'night' ? true : mode === 'day' ? false : null;
      if (nightOverride === true && (pet.state === 'idle' || pet.state === 'sit')) enterSleep('night');
      if (nightOverride === false) wake();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      restoreAllHostTouches();
      abort.abort();
      cancelAnimationFrame(rafId);
      canvas.remove();
      bubble.remove();
    },
  };
}

// ===== packages/puppet/src/index.js =====
/**
 * 通用木偶运行时引擎入口（纯引擎，不绑定任何具体宠物数据）
 * 外部程序用法：PetPuppet.createPetPuppet(container, petPackJson)
 */




/**
 * 加载任意标准宠物包 JSON 并在容器中启动宠物
 * @param {HTMLElement} container
 * @param {object} petPack 标准宠物包对象 (.petpack.json)
 */
function createPetPuppet(container, petPack, options = {}) {
  if (!petPack || typeof petPack !== 'object') {
    throw new Error(pawgeI18n.t('puppet', 'err.invalidPetPackArg'));
  }
  // Pixel packs (renderer: 'pixel') are drawn procedurally and carry
  // their own perception/brain; the container is unused for them.
  if (petPack.renderer === 'pixel') return createPixelPet(petPack, options);
  const renderer = new SvgPuppetRenderer();
  const engine = new PetPuppetEngine(container, renderer, petPack);
  engine.start();
  return engine;
}


  const api = {
    createPetPuppet,
    PetPuppetEngine,
    SvgPuppetRenderer,
    SpringValue,
    PhysicsChain,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.PetPuppet = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
