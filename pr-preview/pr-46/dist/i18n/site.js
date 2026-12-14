/*!
 * Pawge App i18n Runtime + "site" Slice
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
pawgeI18n.register("site", {"zh-CN":{"site.meta.title":"Pawge — 让小生物住进网页","site.meta.desc":"纯离线 SVG 网页宠物组件。顺着页面台沿散步，密码输入前自觉转身捂眼。","nav.homeAria":"Pawge 首页","nav.top":"首页","nav.safety":"隐私避让","nav.studio":"Studio","lang.switchAria":"切换语言","hero.title":"让一只小生物，\n住进你的网页。","bar.scanning":"感知页面中…","bar.statsTpl":"{p} 台沿 · {z} 禁区 · {state}","bar.visShow":"看它眼中的页面","bar.visHide":"收起透视","bar.loadErr":"请先在根目录运行 npm run build","slot.title":"点我互动，或拎起放到页面元素上","state.platformStanding":"停在「{kind}」","state.climbCrest":"翻上「{kind}」","state.climbPause":"挂在边缘","state.climbDown":"爬下「{kind}」","state.climbUp":"爬上「{kind}」","state.jump":"跃向台沿","state.air":"下落中","state.drag":"被拎起","state.ground":"地面踱步","kind.heading":"标题","kind.quote":"引文","kind.image":"图片","kind.button":"按钮","kind.code":"代码块","kind.card":"卡片","kind.nav":"导航","kind.table":"表格","kind.platform":"台沿","safety.title":"遇到隐私信息，\n看它转身捂眼。","safety.quote":"“拎起来，放到这里试试。”","safety.labelSite":"普通输入","safety.placeholderSite":"任意内容","safety.labelPassword":"密码输入","safety.legendPay":"卡号样本","safety.labelCard":"卡号","safety.labelExpiry":"有效期","safety.labelCvc":"CVC","safety.labelCaptcha":"验证码 (P4W6)","safety.captchaAlt":"离线验证码 P4W6","safety.btnSubmit":"校验","safety.btnReset":"清空","safety.statusBadCaptcha":"样本验证码为 P4W6","safety.statusOk":"校验通过","safety.statusCleared":"已清空","adapters.tabScript":"Script","adapters.tabNpm":"npm","adapters.tabReact":"React","adapters.tabVue":"Vue","adapters.tabSvelte":"Svelte","adapters.tabAngular":"Angular","adapters.tabWordPress":"WordPress","copy.btn":"复制","copy.done":"已复制 ✓","copy.fallback":"Ctrl+C","footer.tagline":"Apache-2.0 · 离线网页宠物","nav.features":"特性","theme.toggleAria":"切换深浅色","features.title":"页面即世界","features.lead":"标题、按钮、卡片、图片，都是它活动的场所。","features.f1.title":"页面感知","features.f1.body":"感知页面元素的真实位置，在其上行走、攀爬，并随页面滚动跟随移动。","features.f2.title":"隐私与不打扰","features.f2.body":"在密码与支付输入前转身避让，弹窗时退至背景，始终不干扰页面使用。","features.f3.title":"行为与表情","features.f3.body":"三十余种动作、十一种表情与昼夜作息，支持拖拽与点击互动。","hero.sub":"Pawge 是离线网页宠物组件库：一行脚本接入，它感知你的页面，在元素上生活，懂隐私、不打扰。","footer.github":"GitHub","footer.docs":"文档","footer.license":"许可证"},"en":{"site.meta.title":"Pawge — Tiny creatures for your webpage","site.meta.desc":"Pure-offline SVG web pet component. Walks on headings, catches scroll gusts, covers eyes at passwords.","nav.homeAria":"Pawge Home","nav.top":"Overview","nav.safety":"Privacy","nav.studio":"Studio","lang.switchAria":"Switch language","hero.title":"Let a tiny creature\nlive in your webpage.","bar.scanning":"Scanning…","bar.statsTpl":"{p} ledges · {z} zones · {state}","bar.visShow":"See its world","bar.visHide":"Hide overlay","bar.loadErr":"Run npm run build in repo root first.","slot.title":"Click to interact, or drag onto page elements","state.platformStanding":"standing on {kind}","state.climbCrest":"climbing onto {kind}","state.climbPause":"hanging on the edge","state.climbDown":"climbing down {kind}","state.climbUp":"climbing up {kind}","state.jump":"leaping to a ledge","state.air":"falling","state.drag":"being carried","state.ground":"patrolling","kind.heading":"heading","kind.quote":"quote","kind.image":"image","kind.button":"button","kind.code":"code block","kind.card":"card","kind.nav":"nav","kind.table":"table","kind.platform":"ledge","safety.title":"Private info?\nWatch it look away.","safety.quote":"“Pick it up and drop it here.”","safety.labelSite":"Text field","safety.placeholderSite":"Anything","safety.labelPassword":"Password","safety.legendPay":"Card sample","safety.labelCard":"Card number","safety.labelExpiry":"Expiry","safety.labelCvc":"CVC","safety.labelCaptcha":"CAPTCHA (P4W6)","safety.captchaAlt":"Offline CAPTCHA P4W6","safety.btnSubmit":"Verify","safety.btnReset":"Clear","safety.statusBadCaptcha":"Sample code is P4W6","safety.statusOk":"Verified locally","safety.statusCleared":"Cleared","adapters.tabScript":"Script","adapters.tabNpm":"npm","adapters.tabReact":"React","adapters.tabVue":"Vue","adapters.tabSvelte":"Svelte","adapters.tabAngular":"Angular","adapters.tabWordPress":"WordPress","copy.btn":"Copy","copy.done":"Copied ✓","copy.fallback":"Ctrl+C","footer.tagline":"Apache-2.0 · Offline web pet","nav.features":"Features","theme.toggleAria":"Toggle dark mode","features.title":"The page is its world","features.lead":"Headings, buttons, cards, and images are where it lives.","features.f1.title":"Page perception","features.f1.body":"It senses where page elements actually are, walks and climbs on them, and follows as you scroll.","features.f2.title":"Privacy, without disturbance","features.f2.body":"It turns away at password and payment fields and fades behind modals — never in the way.","features.f3.title":"Behaviour and expression","features.f3.body":"Thirty-plus poses, eleven expressions, a day–night rhythm, and drag-and-poke interaction.","hero.sub":"Pawge is an offline web-pet component library: one script tag, and it perceives your page, lives on its elements, and respects privacy.","footer.github":"GitHub","footer.docs":"Docs","footer.license":"License"}});
    return pawgeI18n;
  })();
  const pawgeI18nApp = pawgeI18n.bindApp("site");

  global.PAWGE_I18N = pawgeI18nApp;
})(typeof window !== 'undefined' ? window : globalThis);
