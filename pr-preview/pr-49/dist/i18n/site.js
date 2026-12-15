/*!
 * Pawge App i18n Runtime + "site" Slice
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
pawgeI18n.register("site", {"zh-CN":{"site.meta.title":"Pawge — 住在页面上的离线网页宠物","site.meta.desc":"一行脚本，两只零依赖小生物住进真实 DOM：感知台沿、可逆技能、隐私自动避让。","nav.homeAria":"Pawge 首页","nav.habitat":"栖息台","nav.manners":"礼仪","nav.install":"接入","lang.switchAria":"切换语言","theme.toggleAria":"切换深浅色","bar.xray":"感知透视","bar.scanning":"感知页面中…","bar.statsTpl":"{p} 台沿 · {z} 禁区 · {state}","bar.loadErr":"请先在根目录运行 npm run build","hero.title":"页面不是背景，\n是它的栖息地。","hero.sub":"一行脚本，两只零依赖小生物住进真实 DOM——自己认路爬台沿、对内容施放可逆技能、见密码转身捂眼。","hero.ctaInstall":"获取接入代码","dock.summon":"招回舞台","dock.camoHint":"点色块叫变色龙走上去，再点「变色伪装秀」：","pets.bookmark.name":"书签纸灵","pets.bookmark.tag":"SVG 木偶","pets.bookmark.desc":"用纸边、回形针和红丝带与文章轻互动，停留片刻即原样复原。","pets.chameleon.name":"像素变色龙","pets.chameleon.tag":"Pixel 代码绘","pets.chameleon.desc":"零图片纯像素绘制；施放伪装技能后取周围色彩常驻。","pets.skills":"技能","pets.actions":"动作","pets.expressions":"表情","pets.day":"白天","pets.night":"夜晚","pets.castRetry":"当前状态暂无法施放，已招回舞台请再试。","stage.cardHeading":"可逆的页面互动","stage.cardBody":"划重点、折页角、盖下已阅印章、借一个字玩一会儿再放回原位——所有效果只在顶层画布停留几秒，不改动宿主布局与文本。","stage.swatchCoral":"珊瑚红","stage.swatchCobalt":"钴蓝","stage.swatchSage":"鼠尾草","stage.swatchAmber":"琥珀黄","slot.title":"点击打开快捷菜单，或拖拽放到任意元素上","state.platformStanding":"停在「{kind}」","state.climbCrest":"翻上「{kind}」","state.climbPause":"挂在边缘","state.climbDown":"爬下「{kind}」","state.climbUp":"爬上「{kind}」","state.jump":"跃向台沿","state.air":"下落中","state.drag":"被拎起","state.ground":"地面踱步","kind.heading":"标题","kind.quote":"引文","kind.image":"图片","kind.button":"按钮","kind.code":"代码块","kind.card":"卡片","kind.nav":"导航","kind.table":"表格","kind.list":"列表","kind.platform":"台沿","manners.title":"隐私面前自动退让","manners.desc":"聚焦密码、银行卡或敏感区域时，两只宠物都会立即中止动作、转身避让；不提供关闭此保护的开关。","safety.labelSite":"普通备注框（不避让）","safety.placeholderSite":"随便输入点什么…","safety.labelPassword":"密码框（自动捂眼避让）","safety.labelPay":"支付安全区（data-pawge-zone=\"payment\"）","safety.statusIdle":"宠物正在自由活动","safety.statusNormal":"普通输入框内——宠物继续正常生活","safety.statusProtected":"检测到敏感输入聚焦——已自动避让并捂眼","install.title":"一行接入","install.sub":"选择下方宠物会同步切换引入包名，全端 API 一致、零外部请求。","adapters.tabScript":"Script","adapters.tabNpm":"npm","adapters.tabReact":"React","adapters.tabVue":"Vue","adapters.tabSvelte":"Svelte","adapters.tabAngular":"Angular","adapters.tabWordPress":"WordPress","copy.btn":"复制","copy.done":"已复制 ✓","copy.fallback":"请按 Ctrl+C 复制","footer.note":"Apache-2.0 开源 · 离线零遥测","footer.github":"GitHub","footer.docs":"接入文档","footer.license":"许可证","pets.act.sit":"坐下","pets.act.sleep":"睡觉","pets.act.read":"阅读","pets.act.yawn_stretch":"伸懒腰","pets.act.look_around":"张望","pets.act.wave":"招手","pets.act.groom":"梳理","pets.act.eat":"吃东西","pets.act.bounce":"弹跳","pets.act.pounce":"前扑","pets.act.cover_eyes":"捂眼","pets.act.look":"四处看","pets.act.yawn":"打哈欠","pets.act.puff":"鼓喉扇","pets.act.stretch":"舒展","pets.act.scratch":"挠头","pets.expr.neutral":"平静","pets.expr.happy":"开心","pets.expr.sad":"难过","pets.expr.angry":"生气","pets.expr.surprised":"惊讶","pets.expr.sleepy":"困倦","pets.expr.shy":"害羞","pets.expr.dizzy":"晕眩","pets.expr.smug":"得意","pets.expr.thinking":"思考","pets.expr.content":"满足","pets.expr.focused":"专注","pets.expr.display":"炫耀"},"en":{"site.meta.title":"Pawge — Offline pets living on your page","site.meta.desc":"One script tag puts two zero-dependency companions inside your real DOM with page perception, reversible skills, and strict privacy manners.","nav.homeAria":"Pawge home","nav.habitat":"Habitat","nav.manners":"Privacy","nav.install":"Install","lang.switchAria":"Switch language","theme.toggleAria":"Toggle dark mode","bar.xray":"X-ray","bar.scanning":"Scanning DOM…","bar.statsTpl":"{p} ledges · {z} zones · {state}","bar.loadErr":"Run npm run build in repo root first.","hero.title":"Your page is\ntheir habitat.","hero.sub":"One script tag brings two zero-dependency pets into real DOM geometry—climbing ledges, casting reversible content marks, and shielding their eyes at passwords.","hero.ctaInstall":"Get Install Code","dock.summon":"Summon Here","dock.camoHint":"Click a swatch to walk the chameleon there, then cast Camouflage Show:","pets.bookmark.name":"Bookmark Sprite","pets.bookmark.tag":"SVG Puppet","pets.bookmark.desc":"Interacts lightly with text using paper folds, stamps, glyphs, and ribbon—then restores everything verbatim.","pets.chameleon.name":"Pixel Chameleon","pets.chameleon.tag":"Code Pixel","pets.chameleon.desc":"Zero image assets; casting camouflage adopts the color of its current perch until the next cast.","pets.skills":"Skills","pets.actions":"Actions","pets.expressions":"Moods","pets.day":"Day","pets.night":"Night","pets.castRetry":"Busy right now — summoned back to the stage.","stage.cardHeading":"Reversible content skills","stage.cardBody":"Highlights a sentence, folds a corner, stamps it read, or borrows one glyph to play with—all marks rest briefly on an overlay and restore your page untouched.","stage.swatchCoral":"Coral","stage.swatchCobalt":"Cobalt","stage.swatchSage":"Sage","stage.swatchAmber":"Amber","slot.title":"Click for quick menu, or drag onto any element","state.platformStanding":"on {kind}","state.climbCrest":"cresting {kind}","state.climbPause":"holding ledge","state.climbDown":"climbing down {kind}","state.climbUp":"climbing up {kind}","state.jump":"leaping","state.air":"falling","state.drag":"held","state.ground":"on ground","kind.heading":"Heading","kind.quote":"Quote","kind.image":"Image","kind.button":"Button","kind.code":"Code","kind.card":"Card","kind.nav":"Nav","kind.table":"Table","kind.list":"List","kind.platform":"Ledge","manners.title":"Respects private inputs","manners.desc":"Focusing passwords, cards, or sensitive zones immediately halts casts and turns pets away—never bypassable via config.","safety.labelSite":"Ordinary note (stays active)","safety.placeholderSite":"Type anything…","safety.labelPassword":"Password field (shields eyes)","safety.labelPay":"Payment zone (data-pawge-zone=\"payment\")","safety.statusIdle":"Pets are roaming freely","safety.statusNormal":"Inside ordinary input — pets stay relaxed","safety.statusProtected":"Sensitive input focused — pets yielded and shielded eyes","install.title":"One line in","install.sub":"Snippets follow whichever pet is selected above; same options across CDN and frameworks.","adapters.tabScript":"Script","adapters.tabNpm":"npm","adapters.tabReact":"React","adapters.tabVue":"Vue","adapters.tabSvelte":"Svelte","adapters.tabAngular":"Angular","adapters.tabWordPress":"WordPress","copy.btn":"Copy","copy.done":"Copied ✓","copy.fallback":"Press Ctrl+C","footer.note":"Apache-2.0 · Offline, zero telemetry","footer.github":"GitHub","footer.docs":"Docs","footer.license":"License","pets.act.sit":"Sit","pets.act.sleep":"Sleep","pets.act.read":"Read","pets.act.yawn_stretch":"Stretch","pets.act.look_around":"Look around","pets.act.wave":"Wave","pets.act.groom":"Groom","pets.act.eat":"Snack","pets.act.bounce":"Bounce","pets.act.pounce":"Pounce","pets.act.cover_eyes":"Cover eyes","pets.act.look":"Look","pets.act.yawn":"Yawn","pets.act.puff":"Throat display","pets.act.stretch":"Stretch","pets.act.scratch":"Scratch","pets.expr.neutral":"Calm","pets.expr.happy":"Happy","pets.expr.sad":"Sad","pets.expr.angry":"Angry","pets.expr.surprised":"Surprised","pets.expr.sleepy":"Sleepy","pets.expr.shy":"Shy","pets.expr.dizzy":"Dizzy","pets.expr.smug":"Smug","pets.expr.thinking":"Thinking","pets.expr.content":"Content","pets.expr.focused":"Focused","pets.expr.display":"Display"}});
    return pawgeI18n;
  })();
  const pawgeI18nApp = pawgeI18n.bindApp("site");

  global.PAWGE_I18N = pawgeI18nApp;
})(typeof window !== 'undefined' ? window : globalThis);
