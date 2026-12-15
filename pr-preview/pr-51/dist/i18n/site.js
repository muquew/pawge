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
pawgeI18n.register("site", {"zh-CN":{"site.meta.title":"Pawge — 让网页成为桌宠的栖息地","site.meta.desc":"零依赖离线网页宠物引擎：真实 DOM 感知、像素与 SVG 双渲染、隐私自动回避。","nav.homeAria":"Pawge 首页","nav.playground":"互动舞台","nav.manners":"隐私礼仪","nav.install":"快速接入","lang.switchAria":"切换语言","theme.toggleAria":"切换深浅色","hero.badge":"OFFLINE WEB PET ENGINE","hero.title":"页面不再只是背景，\n而是它的栖息地。","hero.sub":"零外部依赖的本地网页宠物引擎。真实识别页面标题、图文与代码块，爬上台沿、施展可逆技能，并在输入敏感信息时主动避让。","hero.ctaPlay":"召唤至舞台","hero.ctaInstall":"一行代码接入","hero.hint":"直接点击宠物唤出轮盘，或拖拽放到任意元素上","bar.xray":"感知透视","bar.scanning":"正在感知页面…","bar.statsTpl":"{p} 个台沿 · {z} 处禁区 · {state}","bar.loadErr":"请先在根目录运行 npm run build","pets.bookmark.name":"书签纸灵","pets.bookmark.desc":"SVG 矢量骨架 · PageWorld 物理平台行走与可逆页面技能","pets.chameleon.name":"像素变色龙","pets.chameleon.desc":"全代码像素绘制 · 独立转瞳、拟态采色变色与吐舌交互","pets.skills":"技能","pets.actions":"动作","pets.expressions":"表情","pets.summon":"召唤","pets.day":"白天","pets.night":"夜晚","pets.castRetry":"当前姿态或禁区下暂不可施放，试试召唤或换个位置","stage.tag":"LIVE HABITAT","stage.title":"技能直接落在真实内容上","stage.body":"划重点、折页角、盖章、摘字、放大镜与书签丝带都在这里实时上演——一切视觉效果均可逆复原。","stage.figAlt":"像素风景插画：太阳、群山与青草地","camo.title":"拟态栖木","camo.reset":"复原绿","camo.liveAria":"当前体色","camo.coral":"珊瑚红","camo.amber":"琥珀金","camo.sage":"鼠尾绿","camo.navy":"深海蓝","pillars.p1Title":"真实 DOM 感知","pillars.p1Desc":"只站立并攀爬可见边界，透明容器与遮罩弹窗绝不误踏。","pillars.p2Title":"双渲染统一世界","pillars.p2Desc":"SVG 骨骼与代码像素共享同一套 World 感知、透视浮层与保护纪律。","pillars.p3Title":"全离线零外链","pillars.p3Desc":"单包本地运行，无需请求云端模型或第三方资源。","manners.title":"天生的屏幕礼仪","manners.sub":"靠近密码框、支付卡号或验证码时自动转身捂眼，弹出模态窗口时悄然让位。","safety.labelSite":"普通文本","safety.placeholderSite":"正常输入时宠物自由活动","safety.labelPassword":"密码框","safety.legendPay":"支付卡信息","safety.labelCard":"卡号","safety.labelExpiry":"有效期","safety.labelCvc":"安全码","safety.labelCaptcha":"验证码 (P4W6)","safety.captchaAlt":"离线验证码 P4W6","safety.btnSubmit":"校验","safety.btnReset":"清空","safety.statusIdle":"待命中 · 宠物自由探索页面","safety.statusNormal":"普通输入框 · 允许正常停留","safety.statusProtected":"隐私回避生效 · 宠物已捂眼退避","safety.statusBadCaptcha":"样本验证码请输入 P4W6","safety.statusOk":"校验通过","safety.statusCleared":"已清空","install.title":"一行接入任意站点","install.sub":"自动适配当前所选宠物，支持原生脚本与主流前端框架。","adapters.tabScript":"Script","adapters.tabNpm":"npm","adapters.tabReact":"React","adapters.tabVue":"Vue","adapters.tabSvelte":"Svelte","adapters.tabAngular":"Angular","adapters.tabWordPress":"WordPress","copy.btn":"复制代码","copy.done":"已复制 ✓","copy.fallback":"Ctrl+C 复制","footer.github":"GitHub","footer.docs":"开发文档","footer.license":"开源许可","slot.title":"点击唤出轮盘，或拖拽放到页面台沿上","state.platformStanding":"停在「{kind}」","state.climbCrest":"翻上「{kind}」","state.climbPause":"攀附边缘","state.climbDown":"爬下「{kind}」","state.climbUp":"爬上「{kind}」","state.jump":"跃向台沿","state.air":"下落中","state.drag":"被拎起","state.ground":"地面漫步","kind.heading":"标题","kind.quote":"引文","kind.image":"图片","kind.button":"按钮","kind.code":"代码块","kind.card":"卡片","kind.nav":"导航","kind.table":"表格","kind.list":"列表","kind.platform":"台沿","pets.act.sit":"坐下","pets.act.sleep":"睡觉","pets.act.read":"读书","pets.act.yawn_stretch":"打哈欠伸懒腰","pets.act.look_around":"四处看","pets.act.wave":"招手","pets.act.groom":"理毛","pets.act.eat":"吃东西","pets.act.bounce":"蹦跳","pets.act.pounce":"扑跳","pets.act.cover_eyes":"捂眼","pets.act.look":"张望","pets.act.yawn":"打哈欠","pets.act.puff":"喉扇展示","pets.act.stretch":"伸懒腰","pets.act.scratch":"挠头","pets.expr.neutral":"平静","pets.expr.happy":"开心","pets.expr.sad":"难过","pets.expr.angry":"生气","pets.expr.surprised":"惊讶","pets.expr.sleepy":"困倦","pets.expr.shy":"害羞","pets.expr.dizzy":"晕乎","pets.expr.smug":"得意","pets.expr.thinking":"思考","pets.expr.content":"满足","pets.expr.focused":"专注","pets.expr.display":"展示"},"en":{"site.meta.title":"Pawge — Your Page Is the Habitat","site.meta.desc":"Zero-dependency offline web pet engine with real DOM perception, dual SVG/Pixel renderers, and built-in privacy manners.","nav.homeAria":"Pawge Home","nav.playground":"Playground","nav.manners":"Privacy","nav.install":"Install","lang.switchAria":"Switch language","theme.toggleAria":"Toggle dark mode","hero.badge":"OFFLINE WEB PET ENGINE","hero.title":"The page isn't a backdrop.\nIt's a habitat.","hero.sub":"Zero-dependency local web pets. They read real headings, images, and code blocks, climb visible ledges, cast reversible skills, and cover their eyes around sensitive fields.","hero.ctaPlay":"Summon to Stage","hero.ctaInstall":"One-Line Install","hero.hint":"Click a pet for its quick wheel, or drag it onto any ledge","bar.xray":"X-ray","bar.scanning":"Scanning page…","bar.statsTpl":"{p} ledges · {z} zones · {state}","bar.loadErr":"Run npm run build in repo root first.","pets.bookmark.name":"Bookmark Sprite","pets.bookmark.desc":"SVG vector rig · PageWorld physics locomotion & reversible DOM skills","pets.chameleon.name":"Pixel Chameleon","pets.chameleon.desc":"Procedural pixel art · Turret eyes, sampled camouflage & tongue skills","pets.skills":"Skills","pets.actions":"Actions","pets.expressions":"Expressions","pets.summon":"Summon","pets.day":"Day","pets.night":"Night","pets.castRetry":"Can't cast in this spot or state — try summoning first.","stage.tag":"LIVE HABITAT","stage.title":"Skills land right on your content","stage.body":"Highlight, dog-ear, read stamp, pluck glyphs, magnifier, and bookmark ribbon play out right here—every visual touch restores cleanly.","stage.figAlt":"Pixel landscape with sun, peaks, and green hills","camo.title":"Color Perches","camo.reset":"Reset","camo.liveAria":"Current pigment","camo.coral":"Coral","camo.amber":"Amber","camo.sage":"Sage","camo.navy":"Navy","pillars.p1Title":"Real DOM Perception","pillars.p1Desc":"Walks and climbs only visible edges—never floating on invisible wrappers.","pillars.p2Title":"Unified World Base","pillars.p2Desc":"SVG rigs and procedural pixel pets share one perception layer, overlay, and guard system.","pillars.p3Title":"100% Offline","pillars.p3Desc":"Runs locally in a single lightweight bundle with zero external network calls.","manners.title":"Built-in Screen Manners","manners.sub":"Automatically looks away from passwords, cards, and CAPTCHAs—and yields behind open modals.","safety.labelSite":"Regular input","safety.placeholderSite":"Free to roam nearby","safety.labelPassword":"Password","safety.legendPay":"Payment fields","safety.labelCard":"Card number","safety.labelExpiry":"Expiry","safety.labelCvc":"CVC","safety.labelCaptcha":"CAPTCHA (P4W6)","safety.captchaAlt":"Offline CAPTCHA P4W6","safety.btnSubmit":"Verify","safety.btnReset":"Clear","safety.statusIdle":"Standby · Pets roam freely","safety.statusNormal":"Ordinary input · Normal presence","safety.statusProtected":"Privacy shield active · Eyes covered & yielding","safety.statusBadCaptcha":"Enter P4W6 for the sample CAPTCHA","safety.statusOk":"Verified","safety.statusCleared":"Cleared","install.title":"One line into any stack","install.sub":"Automatically reflects the selected pet—drop-in script or framework wrapper.","adapters.tabScript":"Script","adapters.tabNpm":"npm","adapters.tabReact":"React","adapters.tabVue":"Vue","adapters.tabSvelte":"Svelte","adapters.tabAngular":"Angular","adapters.tabWordPress":"WordPress","copy.btn":"Copy","copy.done":"Copied ✓","copy.fallback":"Ctrl+C","footer.github":"GitHub","footer.docs":"Docs","footer.license":"License","slot.title":"Click for wheel, or drag onto page elements","state.platformStanding":"on {kind}","state.climbCrest":"cresting {kind}","state.climbPause":"holding edge","state.climbDown":"climbing down {kind}","state.climbUp":"climbing up {kind}","state.jump":"leaping to ledge","state.air":"falling","state.drag":"held","state.ground":"ground stroll","kind.heading":"Heading","kind.quote":"Quote","kind.image":"Image","kind.button":"Button","kind.code":"Code","kind.card":"Card","kind.nav":"Nav","kind.table":"Table","kind.list":"List","kind.platform":"Ledge","pets.act.sit":"Sit","pets.act.sleep":"Sleep","pets.act.read":"Read","pets.act.yawn_stretch":"Yawn & stretch","pets.act.look_around":"Look around","pets.act.wave":"Wave","pets.act.groom":"Groom","pets.act.eat":"Eat","pets.act.bounce":"Bounce","pets.act.pounce":"Pounce","pets.act.cover_eyes":"Cover eyes","pets.act.look":"Look","pets.act.yawn":"Yawn","pets.act.puff":"Throat display","pets.act.stretch":"Stretch","pets.act.scratch":"Scratch","pets.expr.neutral":"Calm","pets.expr.happy":"Happy","pets.expr.sad":"Sad","pets.expr.angry":"Angry","pets.expr.surprised":"Surprised","pets.expr.sleepy":"Sleepy","pets.expr.shy":"Shy","pets.expr.dizzy":"Dizzy","pets.expr.smug":"Smug","pets.expr.thinking":"Thinking","pets.expr.content":"Content","pets.expr.focused":"Focused","pets.expr.display":"Display"}});
    return pawgeI18n;
  })();
  const pawgeI18nApp = pawgeI18n.bindApp("site");

  global.PAWGE_I18N = pawgeI18nApp;
})(typeof window !== 'undefined' ? window : globalThis);
